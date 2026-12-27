"""Capture the original classroom illustration at a fixed virtual camera position."""
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def main():
    assert (ROOT / "node_modules/@fontsource-variable/noto-sans-sc/index.css").is_file()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 960}, locale="zh-CN")
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: errors.append(r.url) if not r.url.startswith("file:") else None)
        page.on("requestfailed", lambda r: errors.append(r.url))
        page.goto((HERE / "blackboard.html").as_uri())
        page.evaluate("document.fonts.ready")
        page.evaluate("window.ready")
        assert not errors, errors
        bounds = page.locator(".board").bounding_box()
        assert bounds["x"] > 0 and bounds["y"] > 0 and bounds["x"] + bounds["width"] < 1440
        assert bounds["y"] + bounds["height"] < 960
        assert page.locator(".main").evaluate("p=>p.offsetHeight<100")
        picture = page.screenshot(animations="disabled", type="jpeg", quality=91)
        browser.close()
    (ROOT/"assets/queue-chalk.jpg").write_bytes(picture)
    print("Chalkboard exercise", len(picture), "bytes", bounds)


if __name__ == "__main__":
    main()
