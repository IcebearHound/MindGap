"""Replace and delete real attachments in an isolated, synthetic browser library."""
from pathlib import Path
import argparse
import re
import secrets
import tempfile

from playwright.sync_api import expect, sync_playwright
from client_smoke import App
from reading_position_smoke import at

WAV = Path(__file__).resolve().parents[1]/'assets/lecture.wav'


def attach(a, wav, replace=False):
    a.tap('课堂工具')
    a.top.get_by_role('button', name=re.compile('关联课堂资料')).click()
    with a.page.expect_file_chooser() as event:
        a.top.get_by_role('button',name=re.compile('关联录音')).click()
    event.value.set_files(wav)
    expect(a.top).to_contain_text('确认关联音频')
    if replace:
        expect(a.top).to_contain_text('仍将播放旧音轨')
    a.tap('关联录音',a.top)
    expect(a.top).to_have_count(0)
    expect(a.l('.play-clock')).to_be_visible()


def home(a):
    a.l('.back-lesson').click()
    expect(a.l('.cover-title')).to_be_visible()


def row(a):
    if a.l('.day-tabs').is_visible():
        a.l('.day-tabs button').filter(has_text='待复习').click()
    return a.l('.review-row').filter(has=a.l('.vc-kind')).first.locator('.review-source')


def transfer(a):
    if a.b("更多功能").is_visible():
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("^资料接力")).click()
    else:
        a.tap("资料接力")


def roundtrip(a, folder, previous, waveform):
    """Transfer two identically sized tracks, preserving the retired original."""
    transfer(a)
    a.tap("备份全部")
    expect(a.top).to_contain_text("知隙 0.13.0 或更高版本")
    expect(a.top).to_contain_text("完整录音文件")
    secret = secrets.token_urlsafe(12)
    a.top.locator("input[name=key]").fill(secret)
    a.top.locator("input[name=again]").fill(secret)
    package = folder / "two-tracks.mgpack"
    with a.page.expect_download(timeout=60000) as result:
        a.tap("导出学习包", a.top)
    result.value.save_as(package)
    for port in [previous, a.port]:
        dest = App(a.browser, port, a.output, 390, 844)
        try:
            transfer(dest)
            dest.pick("接收学习包", package)
            dest.top.locator("input[type=password]").fill(secret)
            dest.tap("查看内容", dest.top)
            if port == previous:
                expect(dest.l("body")).to_contain_text("版本不兼容", timeout=30000)
                expect(dest.b("接收并继续")).to_have_count(0)
                print("PASS prior reader declined the new format before replacing data", flush=True)
            else:
                dest.tap("接收并继续", dest.top)
                expect(dest.l(".lesson-name")).to_contain_text("观测练习")
                dest.l(".back-lesson").click()
                dest.tap("今日")
                dest.l(".cover-title").wait_for()
                dest.page.reload()
                dest.l(".cover-title").wait_for()
                row(dest).click()
                dest.tap("先听原声", dest.top)
                expect(dest.top).to_contain_text("建卡时的录音")
                wave = dest.top.locator(".vc-wave")
                expect(wave).to_have_attribute("data-resolution", "selection", timeout=15000)
                assert wave.locator("path").first.get_attribute("d") == waveform
                dest.tap("播放卡片原声", dest.top)
                audio = dest.top.locator("audio").element_handle()
                dest.page.wait_for_function("a=>!a.paused && a.currentTime > .3", arg=audio)
                dest.shot("transferred-original")
                print("PASS mobile import, reload and replay of the original track", flush=True)
            assert not dest.failures, dest.failures
        finally:
            dest.exit()
    a.page.reload()
    a.l(".cover-title").wait_for()


def run(a,folder,previous=None):
    deck=folder/'观测练习.md'
    deck.write_text('# 聚合实验\n左连接会保留哪一行？','utf-8')
    wav=folder/'课堂甲.wav'
    wav.write_bytes(WAV.read_bytes())
    other=folder/'课堂乙.wav'
    content=bytearray(wav.read_bytes())
    # Identical headers, bytes and duration, but silent instead of speech.
    content[44:]=b'\x00'*(len(content)-44)
    other.write_bytes(content)
    a.enter(deck)
    attach(a,wav)
    at(a,48)
    a.tap('没跟上')
    home(a)
    a.l('.cover-rewind').click()
    a.l('.rewind .vc-save').click()
    expect(a.top.locator('[name=answer]')).to_have_value('')
    a.tap('加入复习',a.top)
    expect(a.l('.rewind .vc-save')).to_contain_text('查看原声卡')
    a.close()
    row(a).click()
    a.tap('先听原声',a.top)
    expect(a.b('播放卡片原声',a.top)).to_be_enabled()
    a.close()
    a.l('.cover-title').click()
    attach(a,other,True)
    home(a)
    a.page.reload()
    a.l('.cover-title').wait_for()
    row(a).click()
    a.tap('先听原声',a.top)
    expect(a.top).to_contain_text('建卡时的录音')
    expect(a.top.locator('.vc-wave')).to_have_attribute('data-resolution','selection',timeout=10000)
    waveform = a.top.locator('.vc-wave path').first.get_attribute('d')
    assert len(set(waveform.split('v'))) > 8
    a.shot('original-track')
    a.close()
    if previous:
        roundtrip(a, folder, previous, waveform)
    # Simulate a same-size media restore error in this disposable profile
    # only. No application code is patched and no real library is opened.
    a.page.evaluate("""async () => {
      const db = await new Promise((ok,bad)=>{
        const r=indexedDB.open('MindGap.Studio'); r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)
      });
      try {
        const q=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
        const tx=db.transaction(['meta','files'],'readwrite');
        const done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});
        const store=tx.objectStore('files');
        const {workspace}=await q(tx.objectStore('meta').get('active'));
        if(workspace.version!==5)throw Error('expected v5');
        const l=workspace.lessons.find(l=>l.title==='观测练习');
        const old=l.cards[0].voice.audio;
        if(old===l.audio || l.files.length!==3)throw Error('expected one deck and two tracks');
        const incoming=await q(store.get(l.audio));
        if(incoming.size!==(await q(store.get(old))).size)throw Error('fixture size mismatch');
        await q(store.put(incoming,old));
        await done;
      } finally {db.close();}
    }""")
    a.page.reload()
    a.l('.cover-title').wait_for()
    row(a).click()
    a.tap('先听原声',a.top)
    expect(a.top).to_contain_text('录音内容已改变')
    expect(a.top.locator('audio')).to_have_count(0)
    a.shot('track-changed')
    a.close()
    a.l('.cover-title').click()
    a.tap('课堂工具')
    a.top.get_by_role('button',name=re.compile('^课堂文件')).click()
    changed=a.top.locator('.file-row').filter(has_text='课堂甲.wav')
    expect(changed).to_contain_text('录音核对未通过')
    a.shot('track-repair')
    for candidate in [other,wav]:
        with a.page.expect_file_chooser() as event:
            changed.get_by_role('button',name=re.compile('重新关联原件')).click()
        event.value.set_files(candidate)
        expect(a.top).to_contain_text('建卡时完全一致')
        a.tap('确认关联',a.top)
        if candidate == other:
            expect(a.top).to_contain_text('与建卡时的录音内容不符')
            a.shot('reject-wrong-file')
            a.close()
            expect(changed).to_contain_text('录音核对未通过')
    expect(a.l('dialog[open]')).to_have_count(0)
    home(a)
    a.page.reload()
    a.l('.cover-title').wait_for()
    row(a).click()
    a.tap('先听原声',a.top)
    expect(a.b('播放卡片原声',a.top)).to_be_enabled()
    expect(a.top.locator('.vc-wave')).to_have_attribute('data-resolution','selection',timeout=10000)
    a.shot('restored')
    a.close()
    a.l('.cover-title').click()
    a.tap('课堂工具')
    a.top.get_by_role('button',name=re.compile('^课堂文件')).click()
    a.top.locator('.file-row').filter(has_text='课堂甲.wav').get_by_role('button',name='移除附件').click()
    expect(a.top).to_contain_text('有 1 张原声卡')
    a.shot('remove-confirm')
    a.tap('确认删除',a.top)
    while a.top.count():
        a.close()
    home(a)
    row(a).click()
    expect(a.top).to_contain_text('建卡时的录音已移除')
    expect(a.top.locator('audio')).to_have_count(0)
    expect(a.top.locator('.vc-export-link')).to_have_count(0)
    a.shot('track-gone')
    assert not a.failures,a.failures
    print('PASS uploaded audio, no subtitles, audio-only back, track replaced, wrong bytes rejected, original restored, detached with confirmation')


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--port',type=int,default=4177)
    ap.add_argument('--output',type=Path)
    ap.add_argument('--channel',default='chrome',choices=['chrome','msedge'])
    ap.add_argument('--width',type=int,default=1366)
    ap.add_argument('--previous',type=int,help='optional loopback port for a pre-0.13.0 release')
    args=ap.parse_args()
    if args.output:args.output.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
        b=pw.chromium.launch(channel=args.channel)
        a=App(b,args.port,args.output,args.width,850)
        a.page.set_default_timeout(9000)
        try:
            run(a,Path(tmp),args.previous)
        except Exception:
            if args.output:a.page.screenshot(path=args.output/'failed.png')
            print(a.l('body').inner_text()[-650:],a.failures)
            raise
        finally:
            a.exit()
            b.close()


if __name__=='__main__':
    main()
