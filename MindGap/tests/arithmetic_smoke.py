"""Isolated Vite fixture and Chrome; only synthetic expressions, no app vault."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright


def check(browser, port, output):
    errors = []
    host = f'127.0.0.1:{port}'
    page = browser.new_page(locale='zh-CN', viewport={'width': 900, 'height': 760})
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('console', lambda m: errors.append(m.text[:200]) if m.type == 'error' else None)

    def local(route):
        if urlsplit(route.request.url).netloc == host:
            route.continue_()
        else:
            errors.append('external request')
            route.abort()

    page.route('**/*', local)
    page.goto('http://' + host + '/')
    page.wait_for_function('typeof window.show === "function"')
    summary = page.locator('summary')
    check_area = page.locator('details')

    def show(answer, theme='light', scale='normal'):
        page.evaluate('args => show(...args)', [answer, theme, scale])
        expect(page.locator('#root > p')).to_have_text(answer)

    def shot(name):
        page.evaluate('document.fonts.ready')
        bad = page.evaluate("""() => [...document.querySelectorAll(
          'body, .sheet-content, details, summary, details div, button, li'
        )].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
          .map(el => el.outerHTML.slice(0,120))""")
        assert not bad, bad
        if output:
            page.screenshot(path=output / (name + '.png'), animations='disabled')

    show('日期：2026-12-27。仅有变量 x + 2 = 3。')
    expect(check_area).to_have_count(0)
    show('代入后 9 − 3 × 2 = 9 − 6 = 4。先算：−5 − (−8) = 3。平均值：1 ÷ 3 = 0.33。')
    expect(summary).to_contain_text('1 式有疑点')
    page.keyboard.press('Tab')
    expect(summary).to_be_focused()
    page.keyboard.press('Enter')
    expect(check_area.get_by_text('第 2 个等号：3 ≠ 4')).to_be_visible()
    expect(check_area.get_by_text('−5 − (−8) = −5 + 8 = 3')).to_be_visible()
    expect(check_area.get_by_text('1/3 ≠ 0.33')).to_be_visible()
    shot('steps')
    page.keyboard.press('Tab')
    page.keyboard.press('Space')
    expect(page.get_by_role('textbox')).to_be_focused()
    expect(page.locator('output')).to_have_text('试算结果：3')
    show('先算：1 ÷ 0 = 3。')
    expect(page.get_by_role('textbox')).to_have_count(0)
    summary.click()
    expect(check_area.get_by_text('除数为 0，等式无定义')).to_be_visible()

    page.set_viewport_size({'width': 320, 'height': 690})
    original = '折后：80 × (1 − 25%) = 65 元。'
    show(original, 'dark', 'large')
    summary.click()
    expect(check_area.get_by_text('60 ≠ 65')).to_be_visible()
    page.get_by_role('button', name='改数试算').click()
    field = page.get_by_role('textbox')
    expect(field).to_be_focused()
    field.fill('80 × (1 − 20%)')
    expect(page.locator('output')).to_have_text('试算结果：64')
    expect(page.locator('#root > p')).to_have_text(original)
    shot('dark-320')
    field.fill('2÷(1-1)')
    expect(page.locator('output')).to_have_text('除数不能为 0')
    field.fill('x+2=3')
    expect(page.locator('output')).to_contain_text('请输入')
    page.get_by_role('button', name='还原').click()
    expect(page.locator('output')).to_have_text('试算结果：60')
    page.get_by_role('button', name='收起试算').click()
    expect(field).to_have_count(0)
    show('结果为 0.1 + 0.2 = 0.30。')
    expect(summary).to_contain_text('1 式数值相符')
    shot('match-320')
    show('90071992547409920000000000000000 + 1 = 90071992547409920000000000000000。', 'light', 'large')
    summary.click()
    page.get_by_role('button', name='改数试算').click()
    shot('wide-numbers-320')
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4198)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        chrome = playwright.chromium.launch(channel='chrome')
        check(chrome, args.port, args.output)
        chrome.close()
    print('Arithmetic: local Chrome, keyboard, trial/reset, dark 320px and large digits passed.')
