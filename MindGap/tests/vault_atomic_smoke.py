"""Test the ordinary vault with no Android bridge, using fresh local browser contexts."""
import argparse
from pathlib import Path
import re
from secrets import token_urlsafe
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from android_recovery_smoke import COURSE, DB, FAIL_PUT, NOTE, seed, transfer
from client_smoke import App
import pwa_upgrade as web


def exercise(a, folder, package, password, source, width):
    p = a.page
    a.enter(COURSE)
    a.tap('资料')
    before = p.evaluate(DB, 'read')
    assert len(before['digests']) == 1
    # Throw while enqueueing metadata, after the new reference file.
    p.evaluate(FAIL_PUT, ['meta', 1])
    another = folder / '本机参考.txt'
    another.write_text('原件只在接收端保留', 'utf-8')
    with p.expect_file_chooser() as chosen:
        a.top.get_by_role('button', name=re.compile('添加参考文件')).click()
    chosen.value.set_files(another)
    p.wait_for_function('() => window.rejectedWrite')
    expect(a.top.locator('.save-warning')).to_contain_text('尚未保存')
    a.shot(f'atomic-warning-{width}')
    assert p.evaluate(DB, 'read') == before, 'Attachment written without its library entry'
    if width < 720:
        a.tap('重试', a.top)
    else:
        a.close()
        a.tap('重试', a.l('.save-warning'))
    expect(a.l('.save-warning')).to_have_count(0)
    if width < 720:
        a.close()
    local = p.evaluate(DB, 'read')
    assert len(local['digests']) == 2 and local['digests'] != source['digests']
    a.tap('返回')
    if width < 720:
        transfer(a)
    else:
        a.tap('资料接力')
    a.pick('接收学习包', package)
    a.top.locator('input[type=password]').fill(password)
    a.tap('查看内容', a.top)
    a.b('接收并继续', a.top).wait_for()
    current = p.evaluate(DB, 'read')
    assert current['digests'] == local['digests']
    a.top.get_by_text('完全恢复', exact=True).click()
    a.tap('恢复备份', a.top)
    # The final metadata request fails after queuing both incoming files
    # and the removals for the old workspace. None may be committed.
    p.evaluate(FAIL_PUT, ['meta', 1])
    a.tap('确认恢复', a.top)
    expect(a.top.get_by_role('alert')).to_contain_text('原资料已保留')
    assert p.evaluate(DB, 'read') == current, 'Failed import changed the original library'
    assert not a.failures
    a.shot(f'atomic-retry-{width}')
    a.tap('确认恢复', a.top)
    a.l('.lesson-head').wait_for()
    restored = p.evaluate(DB, 'read')
    assert restored['digests'] == source['digests']
    lessons = restored['row']['workspace']['lessons']
    assert any(n['text'] == NOTE for lesson in lessons for n in lesson['notes'])
    p.reload()
    a.l('.cover-title').wait_for()
    assert p.evaluate(DB, 'read')['digests'] == source['digests']
    assert not a.failures, a.failures
    print('PASS', width, 'attachment save, full replace, rollback including removals, retry and reopen', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=Path(__file__).resolve().parents[1] / 'dist')
    parser.add_argument('--channel', default='chrome')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    web.SCOPE = '/'
    build = web.Build(args.build, 'local')
    print('Testing', build.release, flush=True)
    with web.local_site(build) as site, sync_playwright() as pw, TemporaryDirectory() as folder:
        browser = pw.chromium.launch(channel=args.channel, headless=True)
        author = App(browser, site.server_port, None, 390, 844)
        password = token_urlsafe(19)
        try:
            package, source = seed(author, Path(folder), password)
        finally:
            author.exit()
        for w, h in [(390, 844), (1366, 835)]:
            a = App(browser, site.server_port, args.output, w, h)
            try:
                exercise(a, Path(folder), package, password, source, w)
            except Exception:
                print(a.l('body').inner_text()[-440:], a.failures)
                if args.output:
                    a.page.screenshot(path=args.output / f'atomic-failure-{w}.png', animations='disabled')
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == '__main__':
    main()
