"""Exercise the opt-in handout flow in a fresh browser, then disconnect
before opening the generated file. Uses only MindGap's built-in lesson.
"""
import argparse
import base64
import io
from pathlib import Path
import re
import tempfile
import wave

from client_smoke import App, expect, sync_playwright


def create(browser, port, dest):
    app = App(browser, port, dest)
    try:
        app.l(".cover-title").click()
        app.tap("课堂工具")
        app.top.get_by_role("button", name=re.compile("^随课讲义")).click()
        expect(app.b("预览讲义")).to_be_disabled()
        expect(app.l(".handout input:checked")).to_have_count(0)
        app.tap("全选 · 4")
        app.l(".ho-rows label").filter(has_text="小林重修").click()
        for label in ("附上课件摘录", "附上原声片段"):
            app.l(".ho-options label").filter(has_text=label).click()
        app.shot("scope")
        app.tap("预览讲义")
        expect(app.l(".ho-preview .record")).to_have_count(3, timeout=30000)
        app.shot("proof")
        with app.page.expect_download() as download:
            app.tap("保存 HTML")
        file = dest / "handout.html"
        download.value.save_as(file)
        assert not app.failures, app.failures
        return file
    finally:
        app.exit()


def verify(browser, file, width, scripts):
    raw = file.read_text("utf-8")
    assert "小林重修" not in raw and "demo-n" not in raw and "blob:" not in raw
    assert "Content-Security-Policy" in raw and "default-src 'none'" in raw
    audio = base64.b64decode(re.search(r'data:audio/wav;base64,([^"]+)', raw).group(1))
    with wave.open(io.BytesIO(audio)) as pcm:
        # 00:03–00:18, 00:33–00:48 and 00:45–01:00. Overlap is stored once.
        assert pcm.getframerate() == 16000 and pcm.getnchannels() == 1
        assert pcm.getnframes() == 42 * 16000
    p = browser.new_page(java_script_enabled=scripts, viewport={"width": width, "height": 850},
                         has_touch=width < 700, is_mobile=width < 700, offline=True)
    failures = []
    p.on("pageerror", lambda exc: failures.append(str(exc)))
    p.on("console", lambda m: failures.append(m.text[:160]) if m.type == "error" else None)
    p.on("request", lambda r: failures.append(r.url[:80]) if r.url.startswith(("http:", "https:")) else None)
    try:
        p.goto(file.as_uri())
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        expect(p.locator("article")).to_have_count(3)
        p.get_by_role("link", name="P3").click()
        assert p.url.endswith("#page-3")
        if scripts:
            btn = p.get_by_role("button", name="回听片段", exact=True).last
            btn.click()
            p.wait_for_function("""() => {
                const a = document.querySelector('audio');
                return !a.paused && a.currentTime > 27.07 && a.currentTime < 28.5
            }""", timeout=6000)
            p.get_by_role("button", name="暂停片段").click()
            if width > 700:
                p.pdf(path=file.with_suffix(".pdf"), format="A4", print_background=True)
        else:
            expect(p.locator(".play").first).to_be_hidden()
            expect(p.locator("audio")).to_be_visible()
        assert not failures, failures
        p.screenshot(path=file.parent / f"reader-{width}.png")
    finally:
        p.context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as pw:
        dest = (options.output or Path(directory)).resolve()
        dest.mkdir(exist_ok=True, parents=True)
        browser = pw.chromium.launch(channel="chrome", headless=True)
        file = create(browser, options.port, dest)
        for size in [1280, 360, 320]:
            verify(browser, file, size, size != 320)
        browser.close()
        print("PASS handout")
