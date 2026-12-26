"""Check in-answer citations on the local built client, with a fresh profile."""
from pathlib import Path
import argparse
import json
import re
from playwright.sync_api import sync_playwright, expect
from client_smoke import App

HERE = Path(__file__).resolve().parent
INPUT = HERE / 'holdout' / 'inputs'


def check(a: App, phone: bool):
    mode = 'touch' if phone else 'desktop'
    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    task = next(c for c in json.loads((INPUT / 'cases.json').read_text('utf-8')) if c['id'] == 'H04')
    a.enter(INPUT / (task['course'] + '.md'))
    a.tab('AI 讲解')
    a.l('.chat-input textarea').fill(task['question'])
    a.tap('发送问题')
    expect(a.l('.answer-head')).to_contain_text('原句答疑', timeout=95000)
    tags = a.l('.claim-source')
    expect(tags).to_have_count(2)
    a.l('.linked-answer').scroll_into_view_if_needed()
    a.shot('claims-' + mode)
    for i, (page, quote) in enumerate(task['evidence']):
        button = tags.nth(i)
        expect(button).to_contain_text('P' + str(page))
        expect(button).to_have_accessible_name(f'核对第{i+1}条依据，课件第{page}页')
        if phone:
            button.tap()
        else:
            button.focus()
            button.press("Enter")
        mark = a.top.locator('.citation-context mark')
        expect(mark).to_contain_text(quote)
        expect(a.top.locator('.citation-heading')).to_contain_text('P' + str(page))
        if i == 0:
            a.close()
            a.l('.citations summary').click()
            expect(a.l('.citations .cite')).to_have_count(2)
            expect(a.l('.citations .cite').nth(1)).to_be_visible()
            a.l('.citations summary').click()
        else:
            a.shot('claims-' + mode + '-source')
            a.tap('回到课件', a.top)
            expect(a.l('.page-rocker b')).to_have_text(str(page))
            a.page.wait_for_function("""s => Array.from(CSS.highlights.get('citation')||[]).some(r=>
              document.querySelector('.paper-slide')?.contains(r.startContainer) && r.toString().includes(s))""",arg=quote)
            a.shot('claims-' + mode + '-origin')
    print('PASS', mode, 'two part answer, direct P2/P3 buttons, source sheet and P3 highlight', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=4177)
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True,channel='chrome')
        for mobile in (False,True):
            app=App(browser,args.port,args.output,340 if mobile else 1400,780 if mobile else 940)
            try:
                check(app,mobile)
            except Exception:
                print(app.l('body').inner_text()[-680:],app.failures[:3],flush=True)
                if app.output:
                    app.page.screenshot(path=app.output/'claims-error.png')
                raise
            finally:
                app.exit()
        browser.close()
