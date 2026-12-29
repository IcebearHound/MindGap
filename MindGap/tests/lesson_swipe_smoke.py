"""Vite + local Chrome: native touch dispatch, generated handouts and the bundled class."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from page_evidence import fixtures


def center(locator):
    box = locator.bounding_box()
    assert box
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def touch(client, action, *points):
    client.send('Input.dispatchTouchEvent', {
        'type': action,
        'touchPoints': [dict(id=i + 1, x=x, y=y) for i, (x, y) in enumerate(points)],
    })


def swipe(client, start, dx, dy=0):
    x, y = start
    touch(client, 'touchStart', start)
    for step in (.2, .4, .6, .8, 1):
        touch(client, 'touchMove', (x + step * dx, y + step * dy))
    touch(client, 'touchEnd')


def on_page(a, page):
    expect(a.l('.page-rocker b')).to_have_text(str(page))
    # Let compatibility clicks and the reader's long-press timer fire.
    a.page.wait_for_timeout(270)
    expect(a.l('dialog[open]')).to_have_count(0)
    expect(a.l('.page-rocker b')).to_have_text(str(page))


def sample(a, client):
    a.l('.cover-title').click()
    term = a.l('.example-slide .inline-term').first
    term.wait_for()
    a.shot('swipe-sample-before')
    swipe(client, center(term), -145, 8)
    on_page(a, 4)
    expect(a.l('.play-clock b')).to_have_text('00:45')
    a.shot('swipe-sample-after')
    term.tap()
    expect(a.top.locator('.concept h2')).to_have_text('LEFT JOIN')
    a.close()
    swipe(client, center(term), 145)
    on_page(a, 3)
    expect(a.l('.play-clock b')).to_have_text('00:26')

    y = center(term)[1]
    for origin, dx in [((24, y), 130), ((366, y), -130), ((200, y), 30),
                       (center(a.l('.dataset-rows select')), -140),
                       (center(a.l('.sql-metrics button').first), 120)]:
        swipe(client, origin, dx)
        on_page(a, 3)
    # A timeline jump while the finger is still down cancels the old swipe.
    touch(client, 'touchStart', (250, y))
    a.page.evaluate("async () => (await import('/src/core/media.ts')).goPage(3)")
    expect(a.l('.page-rocker b')).to_have_text('4')
    touch(client, 'touchMove', (110, y))
    touch(client, 'touchEnd')
    on_page(a, 4)
    a.tap('上一页')
    swipe(client, (260, y + 70), -90, -145)
    a.page.wait_for_function("document.querySelector('.lesson-body').scrollTop > 30")
    on_page(a, 3)
    a.tab('课件')
    a.tap('文字')
    a.tab('课件')
    plain = a.l('.paper-slide .rich')
    plain.wait_for()
    a.page.emulate_media(reduced_motion='reduce')
    swipe(client, center(plain), -130)
    on_page(a, 4)
    a.tap('闭卷复习')
    swipe(client, center(a.l('.recall-mask textarea')), -130)
    on_page(a, 4)
    a.tap('回到课堂')

    # Simulate recording state without opening a microphone or starting a take.
    a.page.evaluate("""async () => {
        const {usePlayer} = await import('/src/core/media.ts');
        usePlayer.setState({recording:'live'});
    }""")
    expect(a.l('.record-clock')).to_contain_text('录音中')
    swipe(client, center(plain), -130)
    on_page(a, 4)
    a.shot('swipe-recording')
    a.page.evaluate("async () => (await import('/src/core/media.ts')).usePlayer.setState({recording:'off'})")
    a.tap('手写')
    canvas = a.l('.ink-canvas')
    canvas.wait_for()
    swipe(client, center(canvas), -110)
    expect(a.b('保存笔迹')).to_be_enabled()
    expect(a.l('.page-rocker b')).to_have_text('4')
    a.shot('swipe-ink')


def slider(a, client):
    a.page.evaluate("async () => (await import('/src/core/open.ts')).openLesson('demo-calc')")
    control = a.l('.slope-controls input[type=range]')
    control.scroll_into_view_if_needed()
    initial = float(control.input_value())
    swipe(client, center(control), -100)
    on_page(a, 2)
    assert float(control.input_value()) < initial
    a.shot('swipe-slider')


def handout(a, client):
    raw = '# 记号\n先检查单位。\n$$' + '+'.join(f'x_{{{j}}}' for j in range(40)) + '$$\n---\n# 下一页\n结论。'
    a.enter(dict(name='推导.md', mimeType='text/markdown', buffer=raw.encode()))
    equation = a.l('.katex-display')
    equation.wait_for()
    swipe(client, center(equation), -105)
    on_page(a, 1)
    assert equation.evaluate('e=>e.scrollLeft > 0')
    a.shot('swipe-math')
    swipe(client, center(a.l('.slide-h')), 98)
    on_page(a, 1)
    a.l('.paper-slide .rich').evaluate('el => getSelection().selectAllChildren(el)')
    assert '检查单位' in a.page.evaluate('getSelection().toString()')
    swipe(client, (258, center(a.l('.slide-h'))[1]), -125)
    on_page(a, 1)
    a.page.evaluate('getSelection().removeAllRanges()')
    swipe(client, (258, center(a.l('.slide-h'))[1]), -125)
    on_page(a, 2)
    a.shot('swipe-handout')
    a.page.set_viewport_size({'width': 844, 'height': 390})
    # An immediate rightward gesture used to navigate the browser back to
    # about:blank while the compositor was changing orientation.
    swipe(client, center(a.l('.slide-h')), 155)
    on_page(a, 1)
    assert a.page.url.startswith(f'http://127.0.0.1:{a.port}/')


def original(a, client, file):
    a.enter(file)
    name = file.suffix[1:]
    paper = a.l('.mg-reader-' + name)
    paper.wait_for(timeout=30000)
    word = paper.get_by_text('路程', exact=True)
    word.wait_for()
    x, y = center(paper)
    for action, d in [('touchStart', 32), ('touchMove', 45), ('touchMove', 68)]:
        touch(client, action, (x - d, y), (x + d, y))
    touch(client, 'touchEnd')
    expect(a.l('.mg-reader-zoomed')).to_be_visible()
    before = paper.evaluate('e=>e.style.transform')
    swipe(client, (x + 80, y), -150)
    on_page(a, 1)
    assert paper.evaluate('e=>e.style.transform') != before
    a.shot('swipe-' + name + '-pan')
    a.b('还原页面缩放').tap()
    word.tap()
    expect(a.top.locator('.concept h2')).to_have_text('路程')
    a.close()
    swipe(client, center(word), -103)
    on_page(a, 2)
    paper.get_by_text('实验记录').wait_for(timeout=20000)
    a.shot('swipe-' + name + '-next')
    swipe(client, center(paper), 130)
    on_page(a, 1)
    word.wait_for(timeout=20000)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4176)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--disable-gpu', '--mute-audio'])
        pdf, pptx = fixtures(browser, Path(folder))
        for check, files in [(sample, []), (slider, []), (handout, []), (original, [pdf]), (original, [pptx])]:
            a = App(browser, args.port, args.output, 390, 844)
            try:
                check(a, a.page.context.new_cdp_session(a.page), *files)
                assert not a.failures, a.failures
                print('PASS', check.__name__, files, flush=True)
            finally:
                a.exit()
        browser.close()
