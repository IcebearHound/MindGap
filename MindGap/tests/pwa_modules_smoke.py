"""First install in a blank profile, then open secondary views with no network.
Uses the real Pages path on a temporary loopback server. No optional models.
"""

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from pwa_upgrade import Build, local_site


def retry(browser, site, suffix, module="Session"):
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

        page.route(re.compile(r"/assets/" + module + r"-[\w-]+\." + suffix + r"(?:\?.*)?$"), emulate_outage)
        page.goto(site.url, wait_until="domcontentloaded")
        if module == "Session":
            page.locator(".cover-rewind").click()
        else:
            page.locator(".home-tools button").filter(has_text="AI 讲解").click()
            # Answer tools may be unavailable, but entry, focus and the draft
            # must keep working even before the very first response.
            editor = page.locator("dialog .chat-input textarea")
            expect(editor).to_be_focused()
            page.keyboard.type("COUNT(*)")
            expect(editor).to_have_value("COUNT(*)")
            page.get_by_role("button", name="发送问题", exact=True).click()
        retry = page.get_by_role("button", name="重新载入")
        expect(retry).to_be_visible(timeout=30000)
        blocked = False
        retry.click()
        if module == "Session":
            expect(page.get_by_role("button", name="播放复盘片段")).to_be_enabled()
            expect(page.locator(".rewind")).to_have_css("display", "grid")
        else:
            expect(page.locator(".thread")).to_contain_text("COUNT(*)")
        assert len(misses) >= 2, misses
        print(f"PASS interrupted {module} {suffix} load, recovered the view on retry")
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
            "Conversation",
            "Trial",
            "Export",
            "RecoveryScreen",
            "audio.worker",
            "picture.worker",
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
        p.locator(".voice-trial-open").click()
        tap("行数 0，非空课程号 0")
        expect(p.locator("dialog .vc-wave")).to_have_attribute("data-resolution", "selection")
        tap("关闭")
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
        home()
        p.locator(".cover-title").click()
        p.get_by_role("tab", name="转写", exact=True).click()
        tap("原声制卡")
        line = p.locator(".cue-choose").filter(has_text="按行计数是两次")
        line.click()
        p.locator(".vc-tokens button").first.click()
        tap("撤销挖空")
        tap("点字挖空")
        letters = p.locator(".vc-letters button")
        letters.filter(has_text="重").first.click()
        letters.filter(has_text="课").first.click()
        expect(p.locator(".vc-outcome")).to_contain_text("课程号去重")
        tap("遮住所选")
        expect(p.locator(".vc-words").locator("mark")).to_have_count(1)
        expect(p.locator(".vc-said")).not_to_contain_text("课程号去重")
        tap("加入复习")
        expect(line).to_contain_text("查看原声卡")
        line.click()
        p.locator(".vc-export-link").click()
        with p.expect_download() as exported:
            tap("保存 HTML")
        assert exported.value.suggested_filename == "知隙-原声卡-6.4秒.html"
        assert "data:audio/wav;base64," in exported.value.path().read_text("utf-8")
        assert not failures, failures
        print("PASS offline cold opens, keyword answer, cached voice trial, tap-to-cloze and single-card HTML")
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
        retry(browser, site, "js", "Conversation")
        run(browser, site, opts.output)
        browser.close()
