"""Exercise the shared update UI with scripted native messages and an isolated profile."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BRIDGE = """
// The mobile viewport is still 980 CSS pixels before the viewport meta tag.
const phone = screen.width < 600;
window.requests = [];
window.feed = {current:'0.10.0',version:'0.11.0',summary:'课件和录音有了新的回看方式。更新后，已保存的课堂笔记会留在原处。',size:147456789};
let listener;
function send(data) {
    if (phone) dispatchEvent(new CustomEvent('mindgap-native',{detail:data}));
    else listener({data});
}
let downloading;
window.finishDownload = () => send({id:downloading,ok:true,data:true});
function postMessage(raw) {
    const {op,id,data} = phone ? JSON.parse(raw) : raw;
    requests.push({op,data});
    if (op === 'update.download') {
        downloading=id;
        return queueMicrotask(()=>send({event:'update',data:{percent:43}}));
    }
    if (op === 'update.cancel') send({id:downloading,ok:false,error:'已取消下载。'});
    const result = op === 'update.check' ? window.feed : op==='update.install'? {permission:phone}:
        op === 'migration.available' ? {available:phone && window.oldApp===true} : {};
    queueMicrotask(()=>send({id,ok:!!result,data:result,error:'未能连接 GitHub。'}));
}
if(phone) window.MindGapNative={postMessage};
else Object.defineProperty(window.chrome,'webview',{value:{postMessage,addEventListener:(_,f)=>listener=f}});
"""


def run(browser, url, output, phone):
    size = (360, 740) if phone else (1200, 820)
    p = browser.new_page(viewport=dict(zip(('width', 'height'), size)), locale="zh-CN")
    p.set_default_timeout(35000)
    errors = []
    p.on('pageerror', lambda exc: errors.append(str(exc)))
    p.add_init_script(BRIDGE)
    p.goto(url)
    panel = p.locator('.native-updates')

    def click(name):
        p.get_by_role('button', name=name, exact=True).last.click()

    def capture(key):
        p.evaluate("document.fonts.ready")
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.screenshot(path=output / f"{key}-{size[0]}.png", animations="disabled")

    expect(panel).to_be_visible()
    expect(p.locator(".migration-note")).to_have_count(0)
    capture('available')
    click('跳过此版本')
    expect(panel).to_have_count(0)
    p.evaluate("localStorage.removeItem('mindgap.update.checked')")
    p.reload()
    expect(p.locator('.cover-title')).to_be_visible(timeout=35000)
    p.wait_for_timeout(2300)
    assert p.evaluate("requests.some(r=>r.op==='update.check')")
    expect(panel).to_have_count(0)
    if phone:
        click("更多功能")
        p.locator('dialog[open]').get_by_text("学习画像", exact=True).click()
    else:
        p.get_by_text("学习画像", exact=True).first.click()
    p.get_by_text("版本与更新", exact=True).first.click()
    expect(panel).to_contain_text("已跳过")
    click('检查更新')
    panel.get_by_text("下载更新", exact=False).first.click()
    expect(panel.get_by_role('progressbar')).to_have_attribute('value','43')
    click("取消下载")
    panel.get_by_text("自动检查更新", exact=True).click()
    click("关闭自动检查")
    assert p.evaluate("localStorage.getItem('mindgap.update.automatic')") == "off"
    p.evaluate("window.feed.version = null")
    click("检查更新")
    expect(panel).to_contain_text("已是最新版")
    p.evaluate("window.feed = null")
    click("检查更新")
    expect(panel).to_contain_text("未能连接")
    p.evaluate("window.feed={version:'0.11.1',summary:'改善录音回放。',size:123456789}")
    click("检查更新")
    panel.get_by_text("下载更新", exact=False).first.click()
    p.evaluate("window.finishDownload()")
    expect(panel).to_contain_text('校验通过')
    capture('ready')
    action = "安装更新" if phone else "重启并更新"
    p.evaluate("document.body.dataset.unsaved='true'")
    click(action)
    expect(panel).to_contain_text("保存编辑")
    assert not p.evaluate("requests.some(r=>r.op==='update.install')")
    p.evaluate("delete document.body.dataset.unsaved")
    click(action)
    expect(panel.get_by_text("保存编辑", exact=False)).to_have_count(0)
    assert p.evaluate("requests.some(r=>r.op==='update.install' && r.data.version==='0.11.1')")
    if phone:
        expect(panel).to_contain_text("请允许知隙")
    p.reload()
    p.wait_for_timeout(2200)
    assert not p.evaluate("requests.some(r=>r.op==='update.check')")
    assert not errors, errors
    p.close()


def migration(browser, url, output):
    p = browser.new_page(viewport={"width":320,"height":675}, has_touch=True, is_mobile=True, locale="zh-CN")
    p.add_init_script(BRIDGE + "\nwindow.oldApp=true; window.feed=null;")
    p.goto(url)
    notice = p.locator(".migration-note")
    expect(notice).to_have_count(1)
    notice.locator("button").first.tap()
    modal = p.locator("dialog[open]").last
    expect(modal.locator(".migration-steps li")).to_have_count(3)
    expect(modal).to_contain_text("完全恢复")
    expect(modal).to_contain_text("请先不要卸载")
    assert modal.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    p.screenshot(path=output / "android-migrate-320.png", animations="disabled")
    modal.get_by_role("button", name="关闭", exact=True).tap()
    notice.get_by_role("button", name="关闭迁入提示").tap()
    p.reload()
    p.locator(".cover-title").wait_for()
    expect(notice).to_have_count(0)
    p.get_by_role("button", name="更多功能").tap()
    modal.get_by_role("button", name="资料接力", exact=True).tap()
    expect(notice).to_have_count(1)
    notice.locator("button").first.tap()
    expect(modal.get_by_role("button", name="选择旧版学习包")).to_be_enabled()
    assert p.evaluate("requests.filter(r=>r.op==='migration.available').length===1")
    p.close()
    print("PASS old Android detected, optional dismissal and migration from Transfer")


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4177)
    parser.add_argument('--output', type=Path, default=Path('test-results/updates'))
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        url = f'http://127.0.0.1:{args.port}/'
        for phone in [True, False]:
            run(browser, url, args.output, phone)
        migration(browser, url, args.output)
        page = browser.new_page()
        page.goto(url)
        page.get_by_text("学习画像", exact=True).first.click()
        expect(page.locator('.preferences')).to_be_visible()
        expect(page.get_by_text('版本与更新', exact=True)).to_have_count(0)
        browser.close()
    print('Android / Windows / web update flows OK')
