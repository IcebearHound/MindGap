"""Fetch only the reading pack, then study fresh local documents offline.

Uses the production build under /MindGap/ on loopback. All lesson material
is generated for this test in a new, disposable browser context.
"""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from find_page_smoke import slides, pptx, lens
import pwa_upgrade as web

MATH = "# 平均速率\n用路程除以时间。\n$v=\\frac{s}{t}$".encode()


def retry(browser, site, pdf, output):
    """A failed first open must not permanently poison the reader in this tab."""
    context = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 850})
    try:
        p = web.open_home(context, site.url, site.build, "聚合与分组")
        errors, offline = [], []
        p.on("pageerror", lambda exc: errors.append(str(exc)))
        p.on("requestfailed", lambda req: offline.append(req.url) if req.url.startswith("http:") else None)

        def choose(file):
            with p.expect_file_chooser() as select:
                web.button(p.locator(".home-tools"), "导入课件").click()
            select.value.set_files(file)

        context.set_offline(True)
        choose(pdf)
        expect(web.dialog(p)).to_contain_text("下载阅读包")
        expect(web.dialog(p)).not_to_contain_text("检查格式")
        web.snap(p, output, "reading-unavailable")
        web.button(web.dialog(p), "知道了").click()
        choose(dict(name="等式练习.md", mimeType="text/markdown", buffer=MATH))
        web.button(web.dialog(p), "进入课堂").click()
        expect(p.locator(".rich-equation .math").first).to_contain_text("frac")
        p.locator(".back-lesson").click()
        context.set_offline(False)
        web.button(p, "学习画像").click()
        p.get_by_role("button", name=re.compile("安装与离线使用")).first.click()
        web.dialog(p).get_by_role("button", name=re.compile("下载阅读包")).click()
        expect(web.dialog(p)).to_contain_text("阅读包已就绪", timeout=60000)
        web.button(web.dialog(p), "关闭").click()
        web.button(p, "今日学习").click()
        assert any("/assets/pdf-" in url for url in offline), offline
        offline.clear()
        context.set_offline(True)
        web.button(p, "继续学习").click()
        fraction = p.locator(".katex .mfrac").first
        expect(fraction).to_be_visible()
        expect(fraction.locator(".frac-line").first).to_have_css("border-bottom-style", "solid")
        p.locator(".back-lesson").click()
        choose(pdf)
        web.button(web.dialog(p), "进入课堂").click()
        expect(p.locator(".slide-document .mg-reader-pdf").first).to_be_visible()
        assert not errors and not offline, (errors, offline)
        print("PASS missing reader guidance, install and retry PDF and math in the same tab", flush=True)
    finally:
        context.close()


def panel(a):
    a.l(".preferences").get_by_role("button", name=re.compile("安装与离线使用")).first.click()
    expect(a.top.locator("progress")).to_be_visible()
    return a.top


def prepare(a, site):
    p = a.page
    assert web.wait_for_control(p) == site.url + web.WORKER
    a.tap("学习画像")
    settings = panel(a)
    small = settings.get_by_role("button", name=re.compile("下载阅读包"))
    sample = settings.get_by_role("button", name=re.compile("下载示例录音"))
    full = settings.get_by_role("button", name=re.compile("下载离线包"))
    expect(small).to_be_enabled()
    a.shot("reading-choices")
    a.close()
    a.tap("大字")
    a.tap("深色")
    panel(a)
    for w, h in [(390, 844), (320, 640), (740, 360)]:
        p.set_viewport_size({"width": w, "height": h})
        a.shot(f"reading-large-{w}")
        for choice in [small, sample, full]:
            assert choice.evaluate("""button => [button, ...button.children]
                .every(el => !el.clientWidth || el.scrollWidth <= el.clientWidth + 1)""")
    p.set_viewport_size({"width": 1366, "height": 850})
    a.close()
    a.tap("浅色")
    a.tap("标准")
    panel(a)

    initial = web.cache_keys(p)
    assert not any("/reader/" in key for key in initial)
    before = full.inner_text()
    p.context.set_offline(True)
    expect(small).to_be_disabled()
    expect(sample).to_be_disabled()
    expect(full).to_be_disabled()
    expect(settings).to_contain_text("当前离线")
    p.context.set_offline(False)
    expect(small).to_be_enabled()
    with p.context.expect_event("request", predicate=lambda r: "/assets/MathText-" in r.url):
        small.click()
    site.cancelling = True
    try:
        a.tap("取消", a.top)
        expect(small).to_be_enabled()
    finally:
        site.cancelling = False
    expect(small).to_be_focused()
    expect(a.top.locator(".offline-read")).to_have_count(0)
    partial = {k.split("/", 1)[1] for k in web.cache_keys(p)} & site.build.readers
    resumed = len(site.build.requests)
    small.click()
    expect(settings).to_contain_text("阅读包已就绪", timeout=60000)
    expect(settings.locator(".offline-read")).to_be_focused()
    expect(small).to_have_count(0)
    expect(sample).to_be_enabled()
    expect(full).to_be_enabled()
    assert before != full.inner_text()
    cached = web.cache_keys(p)
    read = {name.split("/", 1)[1] for name in cached}
    assert site.build.readers and site.build.readers <= read
    assert not partial.intersection(site.build.requests[resumed:])
    print("PASS cancel and resume without fetching", len(partial), "completed resources again", flush=True)
    assert "reader/pdf/worker.js" in read
    assert any(name.startswith("assets/powerpoint-") for name in read)
    assert any(name.startswith("assets/KaTeX_") for name in read)
    assert not any(name.startswith(("models/", "ort/")) or name.endswith(".wav")
                   for name in site.build.requests)
    assert cached <= site.build.keys.keys()
    saved = sum(site.build.keys[k] for k in cached)
    expect(settings.locator("progress")).to_have_attribute("value", str(saved))
    a.shot("reading-ready")
    print("PASS reading pack without models or recording", len(cached), "cached resources", saved, "bytes",
          flush=True)


def study(a, materials):
    p = a.page
    p.context.set_offline(True)
    failures = []
    p.on("requestfailed", lambda r: failures.append(r.url) if r.url.startswith("http:") else None)
    for deck, reader in materials:
        assert p.reload().from_service_worker
        a.l(".cover-title").wait_for()
        a.enter(deck)
        a.tap("下一页")
        expect(a.l(".page-rocker b")).to_have_text("2")
        view = a.l(".slide-document .mg-reader-" + reader).first
        expect(view).to_be_visible(timeout=30000)
        a.shot("reading-offline-" + deck.suffix[1:])
        assert not failures, failures
    assert p.reload().from_service_worker
    a.l(".cover-title").wait_for()
    a.enter(dict(name="行程练习.md", mimeType="text/markdown", buffer=MATH))
    expect(a.l(".katex .mfrac").first).to_be_visible()
    a.shot("reading-offline-math")
    assert not failures, failures
    print("PASS offline PDF, PPTX, LectureLens, Markdown and typeset fraction", flush=True)


def cleanup(a):
    p = a.page
    assert p.reload().from_service_worker
    expect(a.l(".cover-title")).to_contain_text("行程练习")
    a.tap("学习画像")
    expect(panel(a)).to_contain_text("阅读包已就绪")
    expect(a.top.get_by_role("button", name=re.compile("下载离线包"))).to_be_disabled()
    a.tap("清理离线资源", a.top)
    a.tap("清理缓存", a.top)
    expect(a.top).to_contain_text("下载阅读包")
    assert not any("/reader/" in k for k in web.cache_keys(p))
    assert p.reload().from_service_worker
    expect(a.l(".cover-title")).to_contain_text("行程练习")
    assert not a.failures, a.failures
    print("PASS clear optional resources offline, retain shell and lessons", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", default="chrome", choices=("chrome", "msedge"))
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    build = web.Build(args.build, "local")
    with web.local_site(build) as site, tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, headless=True)
        folder = Path(tmp)
        pdf, images, *_ = slides(browser, folder)
        materials = [(pdf, "pdf"), (pptx(folder, images), "pptx"), (lens(folder, pdf), "pdf")]
        a = App(browser, site.server_port, args.output, 1366, 850, scope=web.SCOPE)
        try:
            prepare(a, site)
            study(a, materials)
            cleanup(a)
            retry(browser, site, pdf, args.output)
        except Exception:
            print(a.l("body").inner_text()[-420:], a.failures[:3], flush=True)
            if args.output:
                a.page.screenshot(path=args.output / "reading-error.png")
            raise
        finally:
            a.exit()
            browser.close()


if __name__ == "__main__":
    main()
