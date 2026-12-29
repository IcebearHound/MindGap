"""Open the production build in Chrome. Run from MindGap after npm run build."""
from functools import partial
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


API = "https://api.github.com/repos/IcebearHound/MindGap/releases/latest"
RELEASES = "https://github.com/IcebearHound/MindGap/releases"
FILES = ["MindGap-Windows-x64-1.2.3-Setup.exe", "MindGap-Windows-x64-1.2.3.zip", "MindGap-Android-1.2.3.apk"]


def check(browser, url, width, phone):
    mobile = {"has_touch": True, "user_agent": "Mozilla/5.0 (Linux; Android 13)"} if phone else {}
    page = browser.new_page(viewport={"width": width, "height": 750}, **mobile)
    calls = []
    assets = [{"name": name, "size": 2 ** 20, "state": "uploaded"} for name in FILES]

    def latest(route):
        calls.append(route.request.url)
        assert "referer" not in route.request.headers
        route.fulfill(json={"tag_name": "v1.2.3", "assets": assets}, headers={"Access-Control-Allow-Origin": "*"})

    def shot(name):
        page.screenshot(path=f"test-results/downloads/{width}-{name}.png", animations="disabled")

    page.route(API, latest)
    page.goto(url)
    expect(page.locator(".cover-title")).to_be_visible()
    page.evaluate("document.fonts.ready")
    shot("home")
    assert not calls
    if phone:
        page.get_by_role("button", name="更多功能").click()
        shot("menu")
    entry = page.get_by_role("button", name="下载客户端")
    entry.click()
    dialog = page.locator("dialog[open]").last
    direct = dialog.locator("a.client-file")
    expect(direct).to_have_count(3)
    assert calls == [API]
    expect(dialog).to_contain_text("1.2.3")
    expect(direct.first).to_contain_text("Android" if phone else "Windows 安装版")
    assert {a.get_attribute("href") for a in direct.all()} == {f"{RELEASES}/download/v1.2.3/{f}" for f in FILES}
    for el in [page.locator(".titlebar"), dialog.locator(".sheet-content")]:
        assert el.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    shot("links")
    dialog.get_by_role("button", name="关闭").click()
    assets.pop()
    entry.click()
    expect(dialog.get_by_role("status")).to_contain_text("未能获取")
    expect(dialog.get_by_role("link")).to_have_attribute("href", RELEASES + "/latest")
    expect(direct).to_have_count(0)
    dialog.get_by_role("button", name="关闭").click()
    page.unroute(API)
    version = json.loads((Path(__file__).resolve().parents[1] / "package.json").read_text("utf-8"))["version"]
    page.route(API, lambda route: route.fulfill(status=403, body="rate limited", headers={
        "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-RateLimit-Remaining",
        "X-RateLimit-Remaining": "0"
    }))
    entry.click()
    expect(dialog.get_by_role("status")).to_contain_text("未核实附件状态")
    expect(direct).to_have_count(3)
    assert {a.get_attribute("href") for a in direct.all()} == {
        f"{RELEASES}/download/v{version}/{name.replace('1.2.3',version)}" for name in FILES
    }
    expect(dialog).to_contain_text("请保留旧版")
    expect(direct.first).not_to_contain_text("MB")
    shot("limit")
    page.close()


if __name__ == "__main__":
    serve = partial(Static, directory=str(Path(__file__).resolve().parents[1] / "dist"))
    with ThreadingHTTPServer(("127.0.0.1", 0), serve) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(channel="chrome")
        for width in [1366, 768, 390, 320]:
            check(browser, f"http://127.0.0.1:{server.server_port}/", width, width < 741)
            print("PASS", width)
        browser.close()
        server.shutdown()
