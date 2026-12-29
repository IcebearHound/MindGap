"""First install in a blank profile, then open secondary views with no network.
Uses the real Pages path on a temporary loopback server. No optional models.
"""

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from pwa_upgrade import Build, local_site


def retry(browser, site, suffix):
    context = browser.new_context(service_workers="block")
    try:
        page = context.new_page()
        misses = []
        blocked = True

        def emulate_outage(route):
            misses.append(route.request.url)
            if blocked:
                route.abort("internetdisconnected")
            else:
                route.continue_()

        page.route(re.compile(r"/assets/Session-[\w-]+\." + suffix + r"(?:\?.*)?$"), emulate_outage)
        page.goto(site.url, wait_until="domcontentloaded")
        page.locator(".cover-rewind").click()
        retry = page.get_by_role("button", name="重新载入")
        expect(retry).to_be_visible()
        blocked = False
        retry.click()
        expect(page.get_by_role("button", name="播放复盘片段")).to_be_enabled()
        expect(page.locator(".rewind")).to_have_css("display", "grid")
        assert len(misses) >= 2, misses
        print(f"PASS interrupted {suffix} load, recovered the functional view and grid on retry")
    finally:
        context.close()


def run(browser, site, output):
    ctx = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 820})
    p = ctx.new_page()
    p.set_default_timeout(10000)
    failures, fetched = [], []
    p.on("pageerror", lambda err: failures.append(str(err)))
    p.on("request", lambda req: fetched.append(req.url))

    def tap(label):
        p.get_by_role("button", name=label, exact=True).first.click()

    def home():
        response = p.goto(site.url, wait_until="domcontentloaded")
        assert response and response.ok
        p.locator(".cover-title").wait_for()

    try:
        home()
        p.evaluate("""async () => {
            if (navigator.serviceWorker.controller) return;
            await new Promise((resolve, reject) => {
                const id = setTimeout(() => reject(Error("service worker activation timed out")), 60000);
                navigator.serviceWorker.addEventListener('controllerchange', () => {
                    clearTimeout(id);
                    resolve();
                }, {once:true});
            });
        }""")
        assert not any("/models/" in url for url in fetched)
        required = p.locator('meta[name="mindgap-shell"]').get_attribute("content").split()
        for name in [
            "Brief",
            "Map",
            "Digest",
            "Preferences",
            "Sketch",
            "Session",
            "Proofreading",
            "Handout",
            "Lookup",
            "Peer",
            "reply",
        ]:
            assert any(path.startswith("assets/" + name + "-") and path.endswith(".js") for path in required)
            assert not any("/assets/" + name + "-" in url for url in fetched), (
                name,
                "loaded before navigation",
            )
        # Simulate one online access to the optional demo recording. No other
        # modules are loaded until after switching off the network and reloading.
        (audio,) = (Path(__file__).resolve().parents[1] / "dist/assets").glob("*.wav")
        assert (
            p.evaluate("async f=>(await (await fetch(f)).blob()).size", "./assets/" + audio.name)
            == audio.stat().st_size
        )
        ctx.set_offline(True)
        home()
        p.locator(".cover-rewind").click()
        expect(p.get_by_role("button", name="播放复盘片段")).to_be_enabled()
        tap("关闭")
        tap("搜索全部资料")
        p.locator("input[type=search]").fill("COUNT")
        expect(p.locator(".lookup .match-word").first).to_have_text("COUNT")
        tap("关闭")
        tap("设备互联")
        expect(p.locator(".peer-panel")).to_be_visible()
        tap("关闭")
        for name, target in [
            ("学习日报", ".digest-page"),
            ("对话地图", ".branch-panel"),
            ("学习画像", ".preferences"),
            ("AI 日报", ".brief"),
        ]:
            home()
            tap(name)
            p.locator(target).wait_for()
            assert not failures, failures
        home()
        p.locator(".cover-title").click()
        p.locator(".example-slide").wait_for()
        tap("手写")
        p.locator(".ink-canvas").wait_for()
        tap("关闭")
        p.get_by_role("tab", name="转写", exact=True).click()
        tap("对照课件听校")
        tap("手动查词")
        expect(p.get_by_placeholder("听错的词")).to_be_visible()
        tap("关闭")
        tap("课堂工具")
        p.get_by_role("button", name=re.compile("^随课讲义")).first.click()
        p.locator(".handout").wait_for()
        assert not failures, failures
        assert not any("/models/" in url for url in fetched), "expected no model download"
        layers = p.locator("dialog[open]")
        for _ in range(layers.count()):
            layers.last.get_by_role("button", name="关闭", exact=True).first.click()
        p.get_by_role("tab", name="AI 讲解").click()
        p.locator(".chat-input textarea").fill("重修一门课，怎么区分记录数和课程数？")
        with p.expect_response(re.compile(r"/assets/reply-[\w-]+\.js$")) as response:
            tap("发送问题")
        assert response.value.ok and response.value.from_service_worker
        expect(p.locator(".thread")).to_contain_text("COUNT", timeout=30000)
        assert not failures, failures
        print(
            "PASS offline cold opens: 11 deferred features, keyword answer, sample slide and cached recording"
        )
    except Exception:
        if output:
            output.mkdir(exist_ok=True, parents=True)
            p.screenshot(path=output / "offline-error.png")
        print(p.locator("body").inner_text()[-700:], failures, flush=True)
        raise
    finally:
        ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    opts = parser.parse_args()
    build = Build(Path(__file__).resolve().parents[1] / "dist", "local")
    with local_site(build) as site, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        retry(browser, site, "css")
        retry(browser, site, "js")
        run(browser, site, opts.output)
        browser.close()
