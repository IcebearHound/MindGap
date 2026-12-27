"""Replay a note across a page turn, without moving the main playhead.
Use a loopback dev server or release preview. All data is synthetic.
"""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from reading_position_smoke import at


def listen(a, width, picture):
    if width == 360:
        a.tap('更多功能')
        a.top.get_by_role('button', name=re.compile('学习画像')).click()
        a.tap('大字')
        a.tap('深色')
        a.tap('今日')
    a.tap('继续回放')
    a.tap('暂停')
    at(a, 44)
    # Reuse the built-in board example, not a real student's photo.
    a.l('#note-demo-n3 .board-demo').screenshot(path=picture, animations='disabled')
    a.pick('照片',picture)
    a.top.locator('textarea').last.fill('两条选课记录，课程号相同。')
    a.tap('保存笔记',a.top)
    expect(a.top).to_have_count(0)
    at(a,58)
    a.l('#note-demo-n4 .note-copy').click()
    a.shot(f'detail-{width}')
    a.top.locator('.moment-link').click()
    m = a.l('.moment')
    expect(m.locator('.moment-open')).to_contain_text('P4')
    clock = m.locator('audio').element_handle()
    slider = m.get_by_role('slider',name='原声片段进度')
    expect(a.b('回听课堂原声',m)).to_be_enabled()
    expect(slider).to_have_attribute('aria-valuetext','00:48')
    assert slider.evaluate('s=>[+s.min,+s.max]')==[38,68]
    expect(m.locator('.moment-mark')).to_contain_text('没选过课的学生')
    expect(m.locator('.moment-row img.note-image').first).to_have_js_property('complete',True)
    active_cue = m.locator('.is-cue[aria-current=time]')
    expect(active_cue).to_contain_text('如果某位学生')
    expect(active_cue).to_be_in_viewport(ratio=0.92)
    a.shot(f'moment-{width}')
    if width < 740:
        def fit():
            expect(active_cue).to_be_in_viewport(ratio=.92)
            expect(m.locator('.excerpt-controls')).to_be_in_viewport(ratio=.96)
            assert a.top.locator('.sheet-content').evaluate(
                "s=>s.scrollHeight<=s.clientHeight+2"), 'The timeline should own the vertical scroll'
            assert m.evaluate("""m=>{
              const r=m.querySelector('.moment-sequence').getBoundingClientRect()
              const c=m.querySelector('.excerpt-controls').getBoundingClientRect()
              return r.right<=c.left+1 || r.left>=c.right-1 || r.bottom<=c.top+1
            }""")
        fit()
        m.locator('.moment-glance').tap()
        expect(a.top).to_contain_text('COUNT(*)')
        a.close()
        if width == 360:
            a.page.set_viewport_size({'width':844,'height':390})
            a.page.wait_for_timeout(300)
            fit()
            a.shot('moment-landscape')
            a.page.set_viewport_size({'width':360,'height':734})
            a.page.wait_for_timeout(300)
            fit()
    pic = m.locator('.moment-row').filter(has_text='两条选课记录，课程号')
    if width==1366:
        m.locator('.moment-still').click()
        expect(a.top.locator('.full-photo img')).to_have_js_property('complete',True)
        a.close()
    pic.locator('.moment-time').click()
    expect(slider).to_have_attribute('aria-valuetext','00:44')
    expect(m.locator('.moment-open')).to_contain_text('P3')
    a.shot(f'photo-{width}')
    a.tap('回听课堂原声',m)
    expect(m.locator('.moment-open')).to_contain_text('P4',timeout=7000)
    assert 45 <= clock.evaluate('a=>a.currentTime') < 51
    pic.locator('.moment-text').click()
    expect(a.top).to_contain_text('整理照片与识字')
    a.page.wait_for_function('a=>a.paused', arg=clock)
    paused = clock.evaluate('a=>a.currentTime')
    a.top.locator('.enlarge').click()
    expect(a.top.locator('img')).to_have_js_property('complete',True)
    a.close()
    a.close()
    expect(a.b('回听课堂原声',m)).to_be_visible()
    assert abs(paused-clock.evaluate('a=>a.currentTime'))<0.03
    m.locator('.moment-return').click()
    expect(slider).to_have_attribute('aria-valuetext','00:48')
    m.locator('.is-cue .ico-btn').first.click()
    expect(a.top.locator('h2').first).to_have_text(re.compile('释义与关联|原文与关联'))
    a.close()
    slider.press('End')
    expect(slider).to_have_attribute('aria-valuetext','01:08')
    expect(m.locator('.moment-open')).to_contain_text('P5')
    a.tap('回听课堂原声',m)
    a.page.wait_for_function('a=>a.currentTime>38 && a.currentTime<41 && !a.paused', arg=clock)
    a.close()
    expect(a.top).to_contain_text('我已理解')
    a.close()
    expect(a.l('.play-clock b')).to_have_text('00:58')
    expect(a.b('播放')).to_be_visible()
    a.l('#note-demo-n4 .note-copy').click()
    a.top.locator('.moment-link').click()
    m.locator('.moment-time').first.click()
    m.locator('.moment-open').click()
    expect(a.top).to_have_count(0)
    expect(a.l('.example-slide .sample-index')).to_have_text('03')
    assert '00:38' <= a.l('.play-clock b').inner_text() <= '00:44'
    expect(a.b('播放')).to_be_visible()
    assert not a.failures, a.failures
    print('PASS', width, 'time-stamped board, P3→4, nested photo pause/return, source popover, start/end, independent clock and explicit jump')


def subtitles(a, width, folder):
    render = a.browser.new_page(locale='zh-CN')
    doc = folder/'切换投影片.pdf'
    render.set_content("""<style>@page{size:920px 520px;margin:0}
        body{font:32px "Microsoft YaHei",sans-serif;color:#29253b}
        section{padding:68px;break-after:page}
        h1{font-size:46px}p{padding:25px;background:#ededff;border-radius:18px}
        </style><section><h1>运动与坐标</h1><p>运动是相对的，需要先选取参照物。</p></section>
        <section><h1>位移</h1><p>起点和终点确定后，方向就确定了。</p></section>""")
    render.pdf(path=doc,prefer_css_page_size=True,print_background=True)
    render.context.close()
    a.enter(doc)
    a.tab('转写')
    captions = '1\n00:00:00,000 --> 00:00:06,000\n运动是相对的。\n\n2\n00:00:08,250 --> 00:00:16,000\n位移的方向由起点和终点决定。'
    a.pick('导入字幕',{'name':'运动.srt','mimeType':'text/plain','buffer':captions.encode()})
    a.tap('采用这版对齐',a.top)
    a.tab('笔记')
    a.tap('记一笔')
    a.top.locator('textarea').first.fill('位移的方向怎么判断？')
    a.top.get_by_label(re.compile('课堂秒数')).fill('12')
    a.top.get_by_label('关联课件页').select_option('0')
    a.tap('保存笔记',a.top)
    a.l('.back-lesson').click()
    a.l('.cover-title').click()
    if a.l('.note-copy').filter(has_text='位移的方向怎么').count()==0:
        a.tap('上一页')
    a.l('.note-copy').filter(has_text='位移的方向怎么').click()
    a.top.locator('.moment-link').click()
    m=a.l('.moment')
    expect(m.locator('audio')).to_have_count(0)
    expect(m.locator('.moment-mark')).to_contain_text('P1（固定） · 时间轴 P2')
    expect(m.locator('.moment-open')).to_contain_text('P2')
    expect(m.locator('.mg-reader-pdf')).to_contain_text('位移')
    m.locator('.is-cue .moment-text').first.click()
    expect(m.locator('.moment-open')).to_contain_text('P1')
    expect(m.locator('.mg-reader-pdf')).to_contain_text('运动')
    m.locator('.is-cue .moment-text').last.click()
    expect(m.get_by_role('slider')).to_have_attribute('aria-valuetext','00:08.25')
    expect(m.locator('.mg-reader-pdf')).to_contain_text('位移')
    a.shot(f'moment-silent-{width}')
    a.close()
    expect(a.top).to_contain_text('回到 P1')
    assert not a.failures,a.failures
    print('PASS',width,'PDF/SRT, locked P1 vs P2, partial/millisecond cue, original pages and no playback')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--port',type=int,default=4177)
    p.add_argument('--output', type=Path)
    args=p.parse_args()
    if args.output:
        args.output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as td,sync_playwright() as pw:
        folder=Path(td)
        picture=folder/'板书.png'
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--disable-gpu'])
        for width,height in [(1366,830),(320,586),(360,734)]:
            for case in [listen,subtitles] if width!=320 else [listen]:
                a=App(browser,args.port,args.output,width,height)
                try:
                    case(a,width,picture if case==listen else folder)
                except Exception:
                    if args.output:
                        a.page.screenshot(path=args.output/f'issue-{case.__name__}-{width}.png')
                    raise
                finally:
                    a.exit()
        browser.close()


if __name__=='__main__':
    main()
