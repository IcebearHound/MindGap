"""Verify the published Pages build in a new, isolated Chrome profile.

Run in MindGap with --live. --full also downloads the opt-in offline models.
Does not log in, open local data or install an app on the host.
"""
import argparse
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

URL = "https://icebearhound.github.io/MindGap/"


def exercise(context, options):
    page = context.new_page()
    page.set_default_timeout(40000)
    errors, traffic = [], []
    page.on("pageerror", lambda e: errors.append(str(e)[:180]))
    context.on("request", lambda r: traffic.append(urlsplit(r.url).path))
    context.on("response", lambda r: print("HTTP", r.status, urlsplit(r.url).path, flush=True)
               if r.status >= 400 else None)

    def click(label):
        page.get_by_role("button", name=label, exact=True).first.click()

    def snap(name):
        if options.out:
            page.screenshot(path=options.out / (name + ".png"), animations="disabled")

    def files():
        return page.evaluate("""async () => {
            const cache = await caches.open("mindgap-offline:1:" + location.origin + "/MindGap/");
            return (await cache.keys()).map(r => r.url.split(/\\.offline\\/[a-f0-9]+\\//)[1]);
        }""")

    def home():
        response = page.goto(URL, wait_until="domcontentloaded", timeout=120000)
        assert response and response.ok, "Pages did not return the application"
        expect(page.locator(".cover-title")).to_contain_text("聚合与分组", timeout=90000)
        release = page.locator('meta[name="mindgap-release"]').get_attribute("content")
        assert release and re.fullmatch(r"[0-9a-f]{24}", release)
        if options.match_build:
            local = Path(__file__).resolve().parents[1] / "dist" / "index.html"
            assert 'name="mindgap-release" content="' + release + '"' in local.read_text(encoding="utf-8"), release
        # Avoid wait_for_function's eval in a production page with a strict CSP.
        page.evaluate("""async () => {
            const sw = navigator.serviceWorker;
            if (sw.controller) return;
            await new Promise((ready, fail) => {
              const limit = setTimeout(() => fail(new Error('Service worker timeout')), 90000);
              sw.addEventListener('controllerchange', () => {
                clearTimeout(limit); ready();
              }, { once: true });
            });
        }""")
        assert page.evaluate("navigator.serviceWorker.controller.scriptURL") == URL + "mindgap-sw.js"
        return release

    release = home()
    page.evaluate("document.fonts.ready")
    snap("page-home")
    assert not any("/models/" in path or path.endswith(".wasm") for path in traffic)
    assert "index.html" in files()
    cdp = context.new_cdp_session(page)
    manifest = cdp.send("Page.getAppManifest")
    assert manifest["url"] == URL + "manifest.webmanifest" and not manifest.get("errors")
    print("PASS", release, "· active service worker, manifest, no model prefetch", flush=True)
    click("学习画像")
    if options.match_build:
        package = Path(__file__).resolve().parents[1] / "package.json"
        version = json.loads(package.read_text(encoding="utf-8"))["version"]
        about = page.get_by_role("button", name=re.compile("关于知隙")).first
        expect(about).to_contain_text("MindGap " + version)
        about.click()
        expect(page.locator("dialog[open]").last).to_contain_text("浏览器 · " + version)
        snap("page-version")
        click("关闭")
        print("PASS visible version", version, flush=True)
    page.get_by_role("button", name=re.compile("安装与离线使用")).first.click()
    panel = page.locator("dialog[open]").last
    expect(panel).to_contain_text("已存")
    snap("page-cache")
    if options.full:
        page.get_by_role("button", name=re.compile("下载离线包")).click()
        page.get_by_text("已存完整包", exact=True).or_(
            page.locator("dialog [role=alert]")).first.wait_for(timeout=900000)
        snap("page-complete")
        expect(panel).to_contain_text("已存完整包", timeout=5000)
        cache = files()
        assert "models/bge/model_quantized.onnx" in cache and "reader/pdf/worker.js" in cache
        print("PASS full package", len(cache), "resources", flush=True)
    context.set_offline(True)
    assert home() == release
    if options.full:
        sample = next(f for f in cache if f.endswith(".wav"))
        status, length, header = page.evaluate("""async f => {
          const response = await fetch(f, { headers: { Range:'bytes=0-3' } });
          return [response.status, (await (await fetch('models/bge/model_quantized.onnx')).arrayBuffer()).byteLength, await response.text()];
        }""", sample)
        assert status == 206 and header == "RIFF" and length > 1000000
        page.locator(".cover-title").click()
        page.get_by_role("button", name="记一笔", exact=True).first.click()
        editor = page.locator("dialog[open]").last
        editor.locator("textarea").first.fill("离线测试：按课程号去重。")
        editor.get_by_role("button", name="保存笔记", exact=True).click()
        expect(page.locator(".page-notes")).to_contain_text("离线测试")
        snap("page-offline")
        assert home() == release
        page.locator(".cover-title").click()
        expect(page.locator(".page-notes")).to_contain_text("离线测试")
        print("PASS offline model, recording range, note after offline reload", flush=True)
    assert not errors, errors
    print("PASS offline entry", flush=True)


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--live", required=True, action="store_true")
    args.add_argument("--full", action="store_true")
    args.add_argument("--match-build", action="store_true")
    args.add_argument("--out", type=Path)
    options = args.parse_args()
    if options.out:
        options.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        context = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 900})
        try:
            exercise(context, options)
        finally:
            context.close()
            browser.close()


if __name__ == "__main__":
    main()
