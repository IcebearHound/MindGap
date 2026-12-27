"""Pairing and Cloudflare round trips with two isolated browser contexts.
Default: start a local Worker with DEV_CORS:true, then build with
VITE_MINDGAP_API=http://127.0.0.1:8799 and preview on 4177. No user profile,
real camera, persistent keys or existing account. --live requires explicit use.
For a slow manual handoff, use --case bridge --idle. It waits 70 seconds at
the QR and 90 more after pairing before asking the phone to take a picture.
"""
import argparse, re, time, tempfile, secrets
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlsplit

class Side:
    def __init__(self,browser,options,phone=False):
        self.opt=options
        self.phone=phone
        self.errors=[]
        self.links=[]
        self.p=p=browser.new_page(locale='zh-CN',accept_downloads=True,is_mobile=phone,has_touch=phone,viewport=({"width":390,"height":844} if phone else {"width":1400,"height":940}))
        self.l=p.locator
        p.on('pageerror',lambda e:self.errors.append(str(e)[:140]))
        p.on('response',lambda r:self.response(r))
        p.on('websocket',lambda ws:self.links.append(ws.url))
        p.set_default_timeout(25000 if options.live else 14000)
        p.goto(options.url,timeout=120000,wait_until='domcontentloaded')
        self.l('.cover-title').wait_for(timeout=90000)
        origin=p.evaluate("async()=>await (await fetch('./network.txt')).text()")
        endpoints=origin.strip().splitlines()
        if not options.live:
            assert endpoints[0]=='http://127.0.0.1:8799', "Build a local network version first."
        if options.case=='bridge':
            assert endpoints[1]==('wss://mindgap-study-bridge.campuslink-pairing.workers.dev'
                                  if options.live else 'ws://127.0.0.1:8797')
            self.socket=endpoints[1]+'/v1/link'
        self.root=endpoints[0]
    def response(self,r):
        if '/v1/' in r.url and r.status>=400 and not ('/pair/' in r.url and r.status==404):
            self.errors.append('request '+str(r.status)+' '+urlsplit(r.url).path.split('/')[2])
    @property
    def dlg(self):
        return self.l('dialog[open]').last
    def click(self,label,box=None):
        (box or self.p).get_by_role('button',name=label,exact=True).first.click()
    def row(self,fragment):
        self.dlg.get_by_role('button',name=re.compile(re.escape(fragment))).first.click()
    def close(self):
        self.click('关闭', self.dlg)
    def pic(self,label):
        self.p.wait_for_timeout(320)
        assert self.p.evaluate("document.body.scrollWidth<=innerWidth+1")
        assert not self.p.evaluate("""()=>[...document.querySelectorAll('.sheet-content,.cloud-card,.peer-start,.peer-actions,.sync-preview,.code-data')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+5).map(e=>e.className)""")
        if self.opt.out:
            name=label.replace('net-', 'bridge-') if self.opt.case=='bridge' else label
            self.p.screenshot(path=self.opt.out/(name+'.png'),animations='disabled')
    def transfer(self):
        if self.phone:
            self.click('更多功能')
            self.row('资料接力')
        else:
            self.click('资料接力')
        self.l('.direct-card').wait_for()
    def desk(self):
        self.click('今日' if self.phone else '今日学习')
    def sendfile(self,label,file):
        with self.p.expect_file_chooser() as fc:self.click(label,self.dlg)
        fc.value.set_files(file)
    def sync(self,decision=None,*,board=False):
        self.click('立即同步')
        self.l('.sync-preview').wait_for(timeout=70000)
        if board:
            expect(self.l('.sync-preview')).to_contain_text('完整原图')
            expect(self.l('.sync-preview')).to_contain_text('0.10.0 或更高版本')
        if decision:
            self.l('.conflicts').wait_for()
            self.pic('net-conflict')
            self.click(decision,self.dlg)
        self.click('确认同步', self.dlg)
        expect(self.l('.cloud-card .good')).to_contain_text(re.compile('同步完成|已一致'),timeout=90000)
    def editnote(self,before,txt):
        self.desk()
        self.l('.cover-title').click()
        self.l('.page-notes .note-item').filter(has_text=before).get_by_role('button',name='笔记详情').click()
        self.click('编辑内容与时间',self.dlg)
        self.dlg.locator('textarea').first.fill(txt)
        self.click('保存更改',self.dlg)
        self.close()
        expect(self.l('.page-notes')).to_contain_text(txt)
        self.click('返回')
        self.transfer()
    def note(self,txt):
        self.desk()
        self.l('.cover-title').click()
        self.click('记一笔')
        self.dlg.locator('textarea').first.fill(txt)
        self.click('保存笔记',self.dlg)
        expect(self.l('.page-notes')).to_contain_text(txt)
        self.click('返回')
        self.transfer()

class IdleCheck:
    """Count only the fixed control messages. Never log pairing or file data."""
    def __init__(self, side):
        self.side = side
        self.sent = self.received = 0
        side.p.on('websocket', self.watch)

    def watch(self, socket):
        if socket.url == self.side.socket:
            socket.on('framesent', self.send)
            socket.on('framereceived', self.receive)

    def send(self, frame):
        if frame == 'mg:ping':
            self.sent += 1

    def receive(self, frame):
        if frame == 'mg:pong':
            self.received += 1

    def check(self, stage):
        assert self.side.links == [self.side.socket], 'unexpected reconnect'
        assert self.sent >= 2 and self.received >= 2, (stage, self.sent, self.received)
        print('PASS', stage, 'phone' if self.side.phone else 'desktop', self.sent, 'probes,',
              self.received, 'responses', flush=True)
        self.sent = self.received = 0


def pair(a,b,manual,folder,*,idle=False):
    bridge=a.opt.case=='bridge'
    if idle:
        assert bridge
        check_host, check_guest = IdleCheck(a), IdleCheck(b)
    if a.l('.lesson-head .peer-quick').count(): a.click('设备互联')
    else:
        a.click('课堂工具'); a.row('设备互联')
    b.click('设备互联')
    a.pic('net-pair-start')
    assert not a.links and not b.links
    if bridge:
        a.click('跨网',a.dlg)
        b.click('跨网',b.dlg)
        expect(a.dlg).to_contain_text('Cloudflare 临时转发')
        b.pic('net-choice')
        assert not a.links and not b.links
        a.click('生成接力码',a.dlg)
    elif manual:a.row('无外网，离线配对')
    else:a.click('发起配对',a.dlg)
    b.click('扫码或输码加入',b.dlg)
    if manual:
        first=a.dlg.locator('.code-data textarea').input_value()
        b.dlg.locator('[name=pair-code]').fill(first)
    else:
        digits=a.dlg.locator('.pair-digits').inner_text()
        assert len(digits)==19
        if idle:
            a.p.wait_for_timeout(70_000)
            check_host.check('70s at invite')
            assert not b.links
            assert a.dlg.locator('.pair-digits').inner_text() == digits
        a.dlg.locator('.local-qr img').wait_for()
        if not a.opt.live:a.pic('net-code')
        png=folder/'join-qr.png'
        a.dlg.locator('.local-qr img').screenshot(path=png)
        b.sendfile('识别二维码图片',png)
        expect(b.dlg.locator('[name=pair-code]')).to_have_value(('MGR1.' if bridge else '')+digits)
        assert not b.links
    b.click('加入跨网接力' if bridge else '加入连接',b.dlg)
    if manual:
        code=b.dlg.locator('.code-data textarea').input_value()
        a.dlg.locator('[name=pair-code]').fill(code)
        a.click('核对回应',a.dlg)
    left=a.l('.verify-pin').inner_text(timeout=45000)
    assert left==b.l('.verify-pin').inner_text(timeout=45000)
    for side in (a,b):
        assert side.l('.verify-pin').get_attribute('aria-label')=='核对码 '+' '.join(re.sub(r'\s','',left))
    if not a.opt.live:b.pic('net-check')
    a.click('数字一致，确认连接',a.dlg)
    expect(a.dlg).to_contain_text('等待另一端确认')
    b.click('数字一致，确认连接',b.dlg)
    for side in (a,b):
        expect(side.dlg).to_contain_text('跨网接力中' if bridge else 'Wi-Fi 已直连',timeout=18000)
        assert side.links==([side.socket] if bridge else [])
    if idle:
        a.p.wait_for_timeout(90_000)
        for check in (check_host, check_guest):
            expect(check.side.dlg).to_contain_text('跨网接力中')
            check.check('90s after confirmation')
    print('PASS','opt-in relay QR and confirmation' if bridge else 'two-way offline handshake' if manual else 'short-code QR and two-sided handshake',flush=True)

def direct(a,b,folder,manual):
    a.transfer();a.pic('net-transfer');a.desk()
    a.l('.cover-title').click()
    b.transfer();b.pic('net-mobile-transfer')
    pair(a,b,manual,folder,idle=getattr(a.opt,'idle',False))
    a.click('请手机拍照',a.dlg)
    expect(b.dlg).to_contain_text('对方希望你拍张课堂照片')
    png=folder/'board.png'
    a.l('.example-slide').first.screenshot(path=png)
    b.pic('net-mobile-send')
    b.sendfile('拍照传送',png)
    expect(a.dlg).to_contain_text('接收课堂照片')
    a.pic('net-receive')
    a.click('接收课堂照片',a.dlg)
    expect(b.dlg).to_contain_text('已送达对方收件箱')
    a.row('board.png')
    a.row('放入当前课堂')
    a.dlg.locator('.note-form-img img').wait_for()
    a.pic('net-photo')
    a.click('保存笔记',a.dlg)
    a.close()
    a.dlg.locator('.peer-direct .toggle').click()
    b.sendfile('传送照片',png)
    expect(a.dlg).to_contain_text('已存入课堂 · P')
    a.pic('net-auto')
    a.click('查看笔记',a.dlg)
    expect(a.dlg).to_contain_text('课堂照片')
    a.close()
    b.sendfile('发送文件',png)
    a.dlg.get_by_role('button',name='接收文件',exact=True).wait_for()
    a.click('拒绝接收',a.dlg)
    expect(b.dlg).to_contain_text('已拒绝')
    print('PASS opt-in photo saved to page, manual confirmation for other files',flush=True)
    a.click('发送便笺',a.dlg)
    a.dlg.locator('textarea').fill('充要条件分两个方向。')
    a.click('发给对方',a.dlg)
    b.click('接收文字便笺',b.dlg)
    b.row('课堂便笺.txt')
    expect(b.dlg).to_contain_text('充要条件分两个方向。')
    b.close()
    print('PASS photo → classroom, reply memo',flush=True)
    a.click('传课堂与进度',a.dlg)
    a.row('聚合与分组')
    a.click('发送',a.dlg)
    b.click('接收单节课堂',b.dlg)
    expect(b.dlg.locator('.item-row').first).to_contain_text('.mgpack')
    b.row('聚合与分组.mgpack')
    b.click('查看学习包并合并',b.dlg)
    b.click('接收并继续',b.dlg)
    expect(b.l('.page-notes .note-item img').first).to_be_visible()
    b.pic('net-restored-phone')
    b.click('记一笔')
    b.dlg.locator('textarea').first.fill('手机核对：先排除空值。')
    b.click('保存笔记',b.dlg)
    expect(b.l('.page-notes')).to_contain_text('手机核对：')
    b.click('设备互联')
    a.click('双向同步',a.dlg)
    a.click('发起同步',a.dlg)
    b.click('接收同步资料',b.dlg)
    b.click('核对资料',b.dlg)
    expect(b.dlg).to_contain_text('合并并回传')
    b.pic('net-peer-review')
    b.click('合并并回传',b.dlg)
    b.click('确认回传全部',b.dlg)
    a.click('接收回传结果',a.dlg)
    a.click('核对资料',a.dlg)
    expect(a.dlg).to_contain_text('保存回传结果')
    a.dlg.locator('.changes summary').click()
    expect(a.dlg).to_contain_text('手机核对：')
    a.pic('net-peer-reply')
    a.click('保存回传结果',a.dlg)
    a.l('.direct-card').wait_for()
    a.desk()
    a.l('.cover-title').click()
    expect(a.l('.page-notes')).to_contain_text('手机核对：')
    a.click('设备互联')
    b.click('设备互联')
    print('PASS two-way sync, peer review + reply, duplicate photos verified',flush=True)
    b.click('断开',b.dlg)
    expect(a.dlg).to_contain_text('生成接力码' if a.opt.case=='bridge' else '发起配对',timeout=50000)
    if a.opt.case != 'bridge':
        expect(a.dlg.locator('.error-line')).to_have_count(0)
        expect(a.dlg).not_to_contain_text('数据通道出错')
    print('PASS single-lesson merge, photo persisted, orderly disconnect',flush=True)

question = '平均速度和平均速率怎么区分？'
my_answer = '平均速度用位移，平均速率用路程，分母都是时间。'

def attach_response(a):
    a.p.get_by_role('tab',name='AI 讲解',exact=True).click()
    a.l('.chat-input textarea').fill(question)
    a.click('发送问题')
    a.l('.thread .answer-head').wait_for(timeout=95000)
    a.click('我来答',a.l('.thread'))
    a.dlg.locator('textarea[name=answer]').fill(my_answer)
    a.click('添加原文',a.dlg)
    a.click('按页找',a.dlg)
    for term in ('位移','路程'):
        a.dlg.locator('.pick-quote').filter(has_text=term).click()
    a.click('选好了 · 2',a.dlg)
    a.click('保存作答',a.dlg)
    expect(a.dlg).to_contain_text('我选的原文')
    a.close()

def check_response(b):
    b.l('.cover-title').click()
    b.click('笔记详情',b.l('.note-item').filter(has_text=my_answer))
    expect(b.dlg).to_contain_text(my_answer)
    expect(b.dlg.locator('.prompt-box')).to_have_text(question)
    refs=b.dlg.locator('.cite')
    expect(refs).to_have_count(2)
    b.pic('net-cloud-response')
    refs.filter(has_text='路程').tap()
    expect(b.dlg.locator('.citation-context mark')).to_have_text('平均速率是路程与时间的比值。')
    b.close()
    b.click('对照原讲解',b.dlg)
    expect(b.dlg.locator('.prompt-box')).to_have_text(question)
    b.close();b.close()
    b.click('返回')

def add_board(a):
    # A synthetic board only. Exercise the actual capture editor rather than
    # injecting an already-versioned workspace into either account.
    a.desk()
    a.l('.cover-title').click()
    with a.p.expect_file_chooser() as fc:
        a.click('照片')
    fc.value.set_files(Path(__file__).resolve().parents[1] / 'assets' / 'queue-chalk.jpg')
    form = a.l('.photo-editor')
    expect(form).to_contain_text('AI 已校正',timeout=40000)
    img=form.locator('.board-preview img')
    expect(img).to_be_visible()
    dims=img.evaluate("async e=>{await e.decode();return [e.naturalWidth,e.naturalHeight]}")
    assert dims != [1440,960]
    form.locator('textarea').last.fill('跨设备核对取景')
    a.click('保存笔记',form)
    expect(a.l('.page-notes')).to_contain_text('跨设备核对取景')
    a.click('返回')
    a.transfer()
    return dims

def check_board(b,dims):
    b.p.reload(timeout=90000)
    b.l('.cover-title').click()
    b.p.get_by_role('tab',name='笔记',exact=True).click()
    b.click('笔记详情',b.l('.type-photo').filter(has_text='跨设备核对取景'))
    img=b.dlg.locator('.board-detail img')
    expect(img).to_have_js_property('naturalWidth',dims[0],timeout=40000)
    expect(img).to_have_js_property('naturalHeight',dims[1])
    b.click('放大板面',b.dlg)
    b.click('原图选区',b.dlg)
    expect(b.dlg.locator('.board-mask')).to_be_visible()
    expect(b.dlg.locator('img')).to_have_js_property('naturalWidth',1440)
    b.pic('net-board-restore')
    b.close();b.close()
    b.click('返回')
    b.transfer()
    print('PASS reversible board after merge and cold reopen',dims,flush=True)

def cloud(a,b,folder):
    course=folder/'速度讲义.md'
    course.write_text('# 速度\n平均速度是位移与时间的比值。平均速率是路程与时间的比值。','utf-8')
    with a.p.expect_file_chooser() as fc:
        a.click('导入课件',a.l('.home-tools'))
    fc.value.set_files(course)
    a.click('进入课堂',a.dlg)
    a.l('.lesson-head').wait_for()
    attach_response(a)
    a.click('返回')
    a.transfer();b.transfer()
    a.click('创建账号',a.l('.cloud-card'))
    name='try_'+secrets.token_hex(5)
    a.dlg.locator('input[data-focus]').fill(name)
    password=secrets.token_urlsafe(24)
    a.dlg.locator('[name=password]').fill(password)
    a.dlg.locator('[name=repeat]').fill(password)
    a.click('创建账号',a.dlg.locator('footer'))
    a.l('.cloud-card .item-text').get_by_text('@'+name).wait_for(timeout=60000)
    print('PASS account registration',flush=True)
    try:
        a.click('立即同步')
        a.l('.sync-preview').wait_for(timeout=60000)
        expect(a.l('.sync-preview')).to_contain_text('0.9.6 或更高版本')
        a.pic('net-first')
        a.click('确认同步',a.dlg)
        expect(a.l('.cloud-card .good')).to_contain_text('版本 1',timeout=90000)
        b.click('登录',b.l('.cloud-card'))
        b.dlg.locator('[name=username]').fill(name)
        b.dlg.locator('[name=password]').fill(password)
        b.dlg.locator('label.toggle').click()
        b.click('登录',b.dlg.locator('footer'))
        b.l('.cloud-card .item-text').get_by_text('@'+name).wait_for(timeout=60000)
        b.sync()
        b.p.reload(timeout=90000)
        expect(b.l('.cover-title')).to_contain_text('速度')
        check_response(b)
        print('PASS restored personal answer, both citations and linked question',flush=True)
        b.transfer()
        expect(b.l('.cloud-card:not(.direct-card)')).to_contain_text('@'+name)
        b.pic('net-cloud-phone')
        print('PASS encrypted cloud restore + mobile cold reopen',flush=True)
        dims=add_board(a)
        a.note('电脑端：先观察位移。')
        b.note('手机端：路程不一定等于位移大小。')
        a.sync(board=True);b.sync(board=True);a.sync()
        check_board(b,dims)
        a.desk();a.l('.cover-title').click()
        expect(a.l('.page-notes')).to_contain_text('手机端：')
        expect(a.l('.page-notes')).to_contain_text('电脑端：')
        a.pic('net-merge')
        a.click('返回');a.transfer()
        print('PASS three-way concurrent note additions',flush=True)
        a.editnote('电脑端：','位移有方向。')
        b.editnote('电脑端：','两地间的直线距离是位移的大小。')
        a.sync(); b.sync('冲突选本机')
        a.sync()
        a.desk();a.l('.cover-title').click()
        expect(a.l('.page-notes')).to_contain_text('两地间的直线距离')
        expect(a.l('.page-notes')).not_to_contain_text('位移有方向。')
        a.click('返回');a.transfer()
        print('PASS concurrent edit conflict / explicit resolution',flush=True)
        b.click('管理账号')
        b.dlg.locator('label.toggle').click()
        b.close()
        with b.p.expect_response(lambda r:r.url.endswith('/v1/commit') and r.request.method=='POST',timeout=120000) as commit:
            b.note('自动同步：同一份资料，换端接着学。')
        assert commit.value.ok
        expect(b.l('.cloud-card .good')).to_contain_text('同步完成',timeout=25000)
        a.sync()
        a.desk();a.l('.cover-title').click()
        expect(a.l('.page-notes')).to_contain_text('自动同步：')
        print('PASS opt-in automatic publish, pull on other device',flush=True)
    finally:
        # Authentication is restricted to the synthetic account created in this run.
        a.p.reload(timeout=90000)
        a.l('.cover-title').wait_for(timeout=60000)
        a.transfer()
        if a.l('.cloud-card').get_by_text('登录',exact=True).count():
            a.click('登录',a.l('.cloud-card'))
            a.dlg.locator('[name=username]').fill(name)
            a.dlg.locator('[name=password]').fill(password)
            a.click('登录',a.dlg.locator('footer'))
        a.l('.cloud-card .item-text').get_by_text('@'+name).wait_for(timeout=60000)
        a.click('管理账号')
        a.row('注销云端账号')
        a.dlg.locator('[name=confirm]').fill(password)
        a.click('永久注销',a.dlg.locator('footer'))
        expect(a.l('.cloud-card:not(.direct-card)')).to_contain_text('未登录',timeout=60000)
        print('PASS synthetic account removed',flush=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--case',choices=['cloud','wifi','offline','bridge'],required=True)
    parser.add_argument('--live',action='store_true')
    parser.add_argument('--port',type=int,choices=[4177,4186],default=4177,help='local preview port')
    parser.add_argument('--out',type=Path)
    parser.add_argument('--idle',action='store_true',help='pause at the QR and again before sending (--case bridge only)')
    o=parser.parse_args()
    if o.idle and o.case!='bridge':
        parser.error('--idle requires --case bridge')
    o.url='https://icebearhound.github.io/MindGap/' if o.live else f'http://127.0.0.1:{o.port}/'
    if o.out:o.out.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw, tempfile.TemporaryDirectory(prefix='mg-roundtrip') as f:
        args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']
        left=pw.chromium.launch(channel='chrome',headless=True,args=args)
        right=pw.chromium.launch(channel='chrome',headless=True,args=args)
        a=Side(left,o);b=Side(right,o,True)
        try:
            if o.case=='cloud':cloud(a,b,Path(f))
            else:direct(a,b,Path(f),o.case=='offline')
            assert not a.errors and not b.errors,(a.errors,b.errors)
        except Exception:
            for sid,v in zip(('left','right'),(a,b)):
                if not v.l('input[type=password], .account-secret, .code-data, .verify-pin, [name=pair-code]').count():
                    print(sid,v.errors,v.l('body').inner_text()[-310:],flush=True)
            raise
        finally:
            left.close();right.close()
if __name__=='__main__':main()
