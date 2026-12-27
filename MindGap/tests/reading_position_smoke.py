"""Narrow and wide reading, a user's own doubt on the sample, and its replay.

Run on a local preview. Chrome gets a fresh offline-only profile per size.
"""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


def at(a, seconds):
    a.l('.play-clock').click()
    a.top.locator('input[name=to]').fill(str(seconds))
    a.tap('定位', a.top)
    expect(a.top).to_have_count(0)


def reading(a, width):
    body = a.l('.lesson-body')
    number = a.l('.example-slide .sample-index')
    def stable():
        a.page.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(()=>done())))')
    def see_start(target):
        expect(number).to_have_text(target, timeout=9000)
        stable()
        expect(number).to_be_in_viewport()
        if width <= 850:
            assert body.evaluate('b=>b.scrollTop') < 2, 'page title moved offscreen'
    def partly_down():
        body.evaluate('b=>b.scrollTop=115')
        stable()
        assert body.evaluate('b=>b.scrollTop') >= 100

    expect(a.l('.resume-question')).to_have_count(0)
    if width == 360:
        a.tap('更多功能')
        a.top.get_by_role('button', name=re.compile('学习画像')).click()
        a.tap('大字')
        a.tap('深色')
        a.tap('今日')
    a.tap('继续回放')
    a.tap('暂停')
    at(a, 44)
    expect(number).to_have_text('03')
    if width <= 850:
        partly_down()
    a.tap('播放')
    see_start('04')
    assert a.l('.join-values code').last.evaluate(
        "e=>e.getBoundingClientRect().height < 1.5*parseFloat(getComputedStyle(e).lineHeight)")
    a.shot('read-' + str(width))
    a.tap('暂停')
    a.tap('上一页')
    see_start('03')
    if width <= 850:
        partly_down()
    a.tap('下一页')
    see_start('04')
    if width <= 850:
        # Read the transcript instead of the slide as the recording advances.
        at(a, 42)
        a.tap('播放')
        a.tab('转写')
        a.page.wait_for_timeout(620)
        expect(number).to_have_text('03')
        expect(a.page.get_by_role('tab', name='转写')).to_be_in_viewport()
        expect(number).to_have_text('04', timeout=8000)
        stable()
        expect(a.page.get_by_role('tab', name='转写')).to_be_in_viewport()
        expect(a.l('.notebook-content')).to_be_in_viewport()
        assert body.evaluate('b=>b.scrollTop') > 0
        a.shot('follow-' + str(width))
        a.tap('暂停')
        a.tab('笔记')
    at(a, 51)
    a.tap('没跟上')
    a.l('.back-lesson').click()
    strip = a.l('.resume-question')
    expect(strip).to_contain_text('继续解惑')
    expect(strip).to_contain_text('P4')
    expect(strip).to_contain_text('转写：如果某位学生')
    a.shot('resume-' + str(width))
    a.tap('从 00:47 回听这处疑问')
    expect(a.b('暂停')).to_be_visible()
    a.tap('暂停')
    expect(number).to_have_text('04')
    assert '00:47' <= a.l('.play-clock b').inner_text() <= '00:53'
    a.l('.back-lesson').click()
    strip.click()
    expect(a.top).to_contain_text('回到 P4 · 播放 00:47')
    a.tap('我已理解，标为已解决', a.top)
    a.close()
    expect(strip).to_have_count(0)
    a.page.reload()
    a.l('.cover-title').wait_for()
    expect(strip).to_have_count(0)
    assert not a.failures, a.failures
    print('PASS',width,'title after changing pages; notebook; resume own P4 doubt at 00:47; resolve and reload')


def same_name(a):
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / '概率论课堂.md'
        f.write_text('# 条件概率\n核对条件的方向。\n\n---\n\n# 例题\n下雨与带伞。',encoding='utf8')
        a.enter(f)
        label = '概率论课堂'
        expect(a.l('.lesson-name b')).to_have_text(label)
        assert a.l('.lesson-name').inner_text().count(label)==1
        a.tap('没跟上')
        a.l('.back-lesson').click()
        expect(a.l('.cover-title')).to_have_text(label)
        expect(a.l('.resume-question')).to_contain_text('P1')
        expect(a.l('.resume-listen')).to_have_count(0)
        assert a.l('.continue-cover').inner_text().count(label)==1
        a.shot('resume-own-class')
        print('PASS duplicate headings and resume without audio')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port',type=int,default=4177)
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        for width,height in [(320,586),(360,734),(1366,868)]:
            a=App(browser,args.port,args.output,width,height)
            try:
                reading(a,width)
                if width==1366:
                    same_name(a)
            except Exception:
                a.shot('reading-error-'+str(width))
                raise
            finally:
                a.exit()
        browser.close()


if __name__=='__main__':
    main()
