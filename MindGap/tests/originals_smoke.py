"""Search lesson sources after an incomplete answer, using a packaged build offline."""
import argparse
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
import pwa_upgrade as web

ROOT = Path(__file__).resolve().parents[1]
COURSE = ROOT / 'tests/scope/inputs/图书角借阅统计.md'
QUESTION = '每位读者最多可以同时借几本书？'


def exercise(a, width):
    if width == 320:
        a.tap('更多功能')
        a.top.get_by_role('button', name=re.compile('学习画像')).click()
        a.tap('大字')
        a.tap('深色')
        a.tap('今日')
    a.enter(COURSE)
    a.tab('AI 讲解')
    a.l('.chat-input textarea').fill(QUESTION)
    a.tap('发送问题')
    expect(a.l('.answer-head')).to_contain_text('资料不足', timeout=95000)
    expect(a.l('.thread > .rich')).to_contain_text('上限')
    expect(a.l('.thread .cite')).to_have_count(0)
    a.b('查本课原文').scroll_into_view_if_needed()
    a.shot(f'gap-bounds-{width}')
    if width == 320:
        # A WebView can ship without a dictionary-based Chinese segmenter.
        a.page.evaluate("Object.defineProperty(Intl, 'Segmenter', {value: undefined, configurable: true})")
    a.tap('查本课原文')
    s = a.l('.lookup')
    box = s.get_by_role('searchbox', name='搜索本课课件', exact=True)
    expect(s.locator('.original-prompt')).not_to_contain_text('转写')
    expect(s.locator('.original-prompt')).to_contain_text(QUESTION)
    expect(box).to_have_value('读者')
    expect(s.locator('.lookup-block')).to_have_count(1)
    expect(s.locator('.source-row')).to_have_count(3)
    expect(s.locator('select')).to_have_count(0)
    expect(s.locator('.lookup-block')).not_to_contain_text(QUESTION)
    a.shot(f'originals-{width}')
    a.tap('最多', s.locator('.original-words'))
    expect(s).to_contain_text('没有完全匹配')
    expect(a.b('查找全部课堂', s)).to_have_count(0)
    box.fill('COUNT')
    expect(s).to_contain_text('没有完全匹配')
    expect(s.locator('.source-row')).to_have_count(0)
    box.fill('读者')
    if width == 390:
        a.tap('语义搜索',s)
        expect(s).to_contain_text('意思相近的课堂片段', timeout=95000)
        expect(s.locator('.source-row').first).to_contain_text('课件')
        expect(s.locator('.source-row').first).not_to_contain_text(QUESTION)
        a.tap('按原文查找',s)
    a.close()
    expect(a.l('.thread .prompt-box')).to_have_text(QUESTION)
    a.tap('记为疑问')
    expect(a.b('查看疑问')).to_be_visible()
    a.tap('查本课原文')
    expect(box).to_have_value('读者')
    expect(s.locator('.source-row')).to_have_count(3)
    a.tap('对照',s.locator('.compare-hit').first)
    box.fill('去重')
    a.tap('对照',s.locator('.compare-hit').first)
    expect(a.l('.compare-pair article')).to_have_count(2)
    expect(a.l('.compare-pair article').last).to_contain_text('去重')
    a.tap('更换摘录 B',a.l('.compare-pair'))
    a.tap('清空对照',s)
    box.fill('去重')
    expect(s.locator('.source-row')).to_have_count(1)
    box.press('ArrowDown')
    expect(s.locator('.source-row')).to_be_focused()
    a.page.keyboard.press('Enter')
    expect(a.b('第 2 页，共 3 页')).to_be_visible()
    expect(a.l('.paper-slide')).to_contain_text('书号去重')
    a.page.wait_for_function("""() => [...CSS.highlights.get('citation')||[]]
       .some(r=>document.querySelector('.paper-slide')?.contains(r.startContainer)&&r.toString().includes('去重'))""")
    a.shot(f'originals-source-{width}')
    expect(a.l('.question-return')).to_contain_text(QUESTION)
    a.tap('回到提问')
    expect(a.top.locator('.prompt-box').first).to_have_text(QUESTION)
    expect(a.top.locator('.answer-head').first).to_contain_text('资料不足')
    expect(a.top.locator('.citations .cite')).to_have_count(0)
    if width == 390:
        a.tap('查本课原文', a.top)
        a.tap('对照', s.locator('.compare-hit').first)
        box.fill('未还')
        a.tap('对照', s.locator('.compare-hit').first)
        a.tap('核对原文', a.l('.compare-pair article').last)
        a.tap('回到课件', a.top)
        expect(a.b('第 3 页，共 3 页')).to_be_visible()
        expect(a.l('.question-return')).to_contain_text(QUESTION)
        a.tap('回到提问')
        expect(a.top.locator('.prompt-box').first).to_have_text(QUESTION)
        expect(a.top.locator('.citations .cite')).to_have_count(0)
    assert not a.failures, a.failures
    print('PASS', width, 'example withheld, only this class, compare, P2 highlight, return to original question', flush=True)


def transcript(a):
    question = '每名学生最多能选几门课程？'
    a.tap('继续回放')
    a.tap('暂停')
    a.tab('AI 讲解')
    a.l('.chat-input textarea').fill(question)
    a.tap('发送问题')
    expect(a.l('.answer-head').first).to_contain_text('资料不足', timeout=95000)
    a.tap('查本课原文')
    s = a.l('.lookup')
    expect(s.locator('.original-prompt')).to_contain_text('转写')
    s.get_by_role('searchbox', name='搜索本课课件和转写').fill('课程号')
    s.get_by_role('button', name=re.compile('^转写')).click()
    expect(s.locator('.lookup-block')).to_have_count(1)
    s.locator('.source-row').first.click()
    expect(a.l('.cue.speaking').first).to_contain_text('课程号')
    expect(a.l('.question-return')).to_contain_text(question)
    a.shot('originals-transcript-390')
    a.tap('回到提问')
    expect(a.top.locator('.prompt-box').first).to_have_text(question)
    expect(a.top.locator('.citations .cite')).to_have_count(0)
    assert not a.failures, a.failures
    print('PASS transcript jump, accurate cue and question return', flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build',type=Path,default=ROOT/'dist')
    parser.add_argument('--channel',default='chrome')
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True,exist_ok=True)
    build=web.Build(args.build,'local')
    print('Testing',build.release,flush=True)
    web.SCOPE='/'
    with web.local_site(build) as server, sync_playwright() as pw:
        browser=pw.chromium.launch(channel=args.channel,headless=True)
        for w,h in [(1366,844),(390,844),(320,640)]:
            app=App(browser,server.server_port,args.output,w,h)
            try:
                exercise(app,w)
            except Exception:
                if args.output:
                    app.page.screenshot(path=args.output/f'failed-originals-{w}.png',animations='disabled')
                print(app.l('body').inner_text()[-660:],app.failures,flush=True)
                raise
            finally:
                app.exit()
        app = App(browser, server.server_port, args.output, 390, 844)
        try:
            transcript(app)
        except Exception:
            if args.output:
                app.page.screenshot(path=args.output / 'failed-transcript.png', animations='disabled')
            print(app.l('body').inner_text()[-660:], app.failures, flush=True)
            raise
        finally:
            app.exit()
        browser.close()


if __name__=='__main__':
    main()
