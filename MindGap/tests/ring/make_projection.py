"""Rebuild the original illustrated course and a cropped projection with local Chrome."""

from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / "assets"


def main():
    source = HERE / "projection.html"
    assert (HERE.parents[1] / "node_modules/@fontsource-variable/noto-sans-sc/index.css").exists()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        page = browser.new_page(viewport={"width": 1280, "height": 720}, locale="zh-CN")
        failures = []
        page.on("pageerror", lambda e: failures.append(str(e)))
        page.on("request", lambda r: failures.append(r.url) if not r.url.startswith("file:") else None)
        page.on("requestfailed", lambda r: failures.append(r.url))
        page.goto(source.as_uri())
        page.evaluate("window.ready")
        assert not failures, failures
        assert page.evaluate("""() => Array.from(document.querySelectorAll('section')).every(el =>
            el.clientHeight === 720 && el.scrollHeight === el.clientHeight &&
            el.querySelector('h1').scrollWidth <= el.querySelector('h1').clientWidth)""")
        pdf = page.pdf(prefer_css_page_size=True, print_background=True)
        assert b"file:///" not in pdf and b"/Type /Page" in pdf
        image = page.locator("canvas").nth(1).screenshot(animations="disabled")
        browser.close()
    (ASSETS / "queue-lesson.pdf").write_bytes(pdf)
    (ASSETS / "queue-projection.png").write_bytes(image)
    print("Illustrated queue PDF and projection", len(pdf), len(image))


if __name__ == "__main__":
    main()
