"""Run against a local preview. Only the bundled class and a synthetic handout are used."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


def touch_targets(a):
    """Check actual hit testing. Playwright's click alone auto-scrolls hidden controls into view."""
    issues = a.page.evaluate("""() => {
      const targets = document.querySelectorAll('.note-tabs button, .lesson-head button, ' +
        '.capture-bar button, .page-rocker button, .play-primary, .expand-tape');
      return [...targets].filter(el => {
        const b = el.getBoundingClientRect();
        return b.width && (b.width < 44 || b.height < 44 || b.right > innerWidth + 1 ||
          b.bottom > innerHeight + 1 || b.top < 0 || b.left < 0 ||
          !el.contains(document.elementFromPoint(b.left + b.width/2, b.top + b.height/2)));
      }).map(el => el.getAttribute('aria-label') || el.innerText);
    }""")
    assert not issues, issues


def phone(a):
    a.l('.cover-title').click()
    expect(a.l('.page-rocker b')).to_have_text('3')
    expect(a.l('.note-tabs [aria-selected=true]')).to_have_text('课件')
    a.shot('phone-lesson')
    touch_targets(a)
    a.tap('展开播放控制')
    expect(a.page.get_by_role('slider', name='录音进度')).to_be_in_viewport()
    a.tap('前进 5 秒')
    expect(a.l('.play-clock b')).to_have_text('00:31')
    a.tap('后退 5 秒')
    a.tap('收起播放控制')
    a.tab('转写')
    expect(a.l('.cue.speaking')).to_be_in_viewport()
    a.tap('下一页')
    expect(a.l('.cue.speaking')).to_be_in_viewport()
    expect(a.l('.note-tabs [aria-selected=true]')).to_have_text('转写')
    a.tap('没跟上')
    a.tab('笔记')
    expect(a.l('.page-notes')).to_contain_text('没跟上：')
    a.tap('上一页')
    a.tab('课件')
    expect(a.l('.sample-index')).to_be_in_viewport()
    a.tab('AI 讲解')
    a.tap('验算三种计数')
    field = a.l('.chat-input textarea')
    expect(field).to_be_focused()
    draft = field.input_value()
    assert 'COUNT' in draft
    # Simulate a resized WebView while the native keyboard is up, then rotate.
    for width, height in [(390, 370), (844, 218)]:
        a.page.set_viewport_size({'width': width, 'height': height})
        expect(field).to_be_focused()
        expect(a.l('.chat-input')).to_be_in_viewport(ratio=.99)
        expect(field).to_have_value(draft)
        if width == 390:
            assert field.evaluate("""e => e.clientHeight >= 3 * parseFloat(getComputedStyle(e).lineHeight) - 1
                && e.scrollHeight <= e.clientHeight + 1"""), 'the last line of the preset must be readable'
        a.shot('phone-input-' + str(width))
    a.b('发送问题').tap()
    expect(a.l('.thread .answer-head')).to_contain_text('条件复算')
    a.page.set_viewport_size({'width': 844, 'height': 390})
    a.tab('AI 讲解')
    a.shot('phone-rotated')
    touch_targets(a)
    a.page.set_viewport_size({'width': 390, 'height': 844})
    a.tab('AI 讲解')
    expect(a.l('.thread .prompt-box')).to_have_text(draft)
    a.tap('追问')
    expect(a.top.locator('.branch-head')).to_have_text(draft)
    a.close()
    a.tab('课件')
    a.tap('返回')

    title = '第一章：' + '带边界条件的分类讨论' * 6
    a.enter(dict(name=title + '.md', mimeType='text/markdown',
                 buffer=('# ' + title + '\n' + '记录数据，检查条件。' * 120 + '\n---\n# 结论\n核对变化。').encode()))
    a.page.set_viewport_size({'width': 320, 'height': 586})
    a.shot('phone-handout')
    touch_targets(a)
    a.tap('下一页')
    expect(a.l('.slide-h h2')).to_have_text('结论')
    expect(a.l('.slide-h h2')).to_be_in_viewport()
    a.tap('记一笔')
    a.top.locator('textarea').first.fill('这条笔记在第二页')
    a.tap('保存笔记', a.top)
    a.tab('笔记')
    expect(a.l('.page-notes')).to_contain_text('这条笔记在第二页')
    a.shot('phone-notes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4177)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--disable-gpu', '--mute-audio'])
        a = App(browser, args.port, args.output, 390, 844)
        try:
            phone(a)
            assert not a.failures, a.failures
            print('PASS phone classroom navigation, playback, keyboard, rotation, follow-up, long handout')
        finally:
            a.exit()
            browser.close()
