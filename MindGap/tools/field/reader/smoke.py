"""Exercise the shipped reader via file:// in one isolated, offline Chrome."""
import argparse
import base64
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright


SOURCE = Path(__file__).resolve().parents[4] / "release" / "演示材料" / "数据库系统·聚合与分组"


def compare_material(page, path):
    encoded = re.search(rb'src="data:audio/wav;base64,([^"]+)"', path.read_bytes())
    assert encoded and base64.b64decode(encoded[1], validate=True) == SOURCE.with_suffix(".wav").read_bytes()
    slides = page.locator("article").evaluate_all(
        "rows => rows.map(row => [...row.children].map(child => child.textContent))"
    )
    assert len(slides) == 5
    md = "\n\n".join("# " + title + "\n\n" + "\n".join(lines) for title, *lines in slides)
    assert md == SOURCE.with_suffix(".md").read_text(encoding="utf-8").strip()
    rows = page.locator("#cues button").evaluate_all("""rows => rows.map(row => [
        +row.dataset.start, +row.dataset.end, row.firstElementChild.textContent, row.lastElementChild.textContent
    ])""")

    def stamp(value):
        seconds, ms = divmod(round(value * 1000), 1000)
        return f"00:{seconds // 60:02}:{seconds % 60:02},{ms:03}"

    lines = []
    for n, (start, end, label, text) in enumerate(rows, 1):
        assert label == stamp(start)[3:8]
        lines.append(f"{n}\n{stamp(start)} --> {stamp(end)}\n{text}")
    assert len(lines) == 11
    assert "\n\n".join(lines) == SOURCE.with_suffix(".srt").read_text(encoding="utf-8").strip()
    print("PASS identical MD, all SRT lines/timestamps and original WAV bytes", flush=True)


def check(browser, args, width, height):
    phone = min(width, height) <= 420
    p = browser.new_page(offline=True, viewport={"width": width, "height": height},
                         locale="zh-CN", is_mobile=phone, has_touch=phone)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text[:180]) if m.type == "error" else None)
    p.on("request", lambda r: errors.append(r.url[:96]) if r.resource_type != "document" else None)
    p.goto(args.html.resolve().as_uri())
    p.wait_for_function("document.querySelector('audio').readyState >= 2")
    locate = p.locator
    audio = locate("audio")
    query = p.get_by_role("textbox", name="搜索课件和字幕")

    def click(selector):
        target = locate(selector)
        target.tap() if phone else target.click()

    def screenshot(name):
        assert p.evaluate("""() => {
          const root = document.documentElement;
          const areas = document.querySelectorAll('.top, main, .bar, #paper, #cues, .player, nav');
          return root.scrollWidth <= innerWidth && root.scrollHeight <= innerHeight + 1
            && [...areas].every(e => e.scrollWidth <= e.clientWidth + 1);
        }"""), (width, height, name)
        if args.output:
            p.screenshot(path=args.output / f"reader-{width}-{name}.png")

    def clean():
        expect(locate("#page")).to_have_text("P1 / 5")
        expect(locate("#prev")).to_be_disabled()
        expect(query).to_have_value("")
        expect(locate("mark")).to_have_count(0)
        expect(locate("#follow")).to_have_attribute("aria-pressed", "true")
        expect(locate("#rate")).to_have_value("1")
        assert audio.evaluate("a => a.paused && a.currentTime === 0 && a.playbackRate === 1")
        assert locate("#cues").evaluate("e => e.scrollTop === 0")
        assert p.evaluate("!localStorage.length && !sessionStorage.length")
        assert not errors, errors

    if width == 1366:
        compare_material(p, args.html)
    clean()
    expect(locate(".course")).to_contain_text("模拟课堂 · 合成音频")
    expect(locate("#duration")).to_have_text("01:15")
    screenshot("open")
    click("#next")
    expect(locate("#page")).to_have_text("P2 / 5")
    click("#prev")
    if locate("#menu").is_visible():
        click("#menu")
    click("#contents button:last-child")
    expect(locate("#next")).to_be_disabled()
    expect(locate("article:visible h2")).to_have_text("换到图书馆试一试")
    if not phone:
        p.keyboard.press("ArrowLeft")
        expect(locate("#page")).to_have_text("P4 / 5")
        p.keyboard.press("Control+f")
        expect(query).to_be_focused()
    query.fill("count(*)")
    expect(locate("#count")).to_have_text("课件 1/3")
    query.press("Enter")
    expect(locate("#page")).to_have_text("P3 / 5")
    query.press("Shift+Enter")
    click("#prevHit")
    expect(locate("#page")).to_have_text("P4 / 5")
    query.fill(".*")
    expect(locate("#count")).to_have_text("无结果")
    query.fill("重修")
    click("#nextHit")
    expect(locate("article:visible h2 mark.current")).to_have_text("重修")
    click("#nextHit")
    click("#nextHit")
    expect(locate("#count")).to_have_text("字幕 4/4")
    expect(locate("#cues mark.current")).to_be_in_viewport()
    assert audio.evaluate("a => a.paused && a.currentTime === 0")
    screenshot("search")
    click("#clear")
    locate("#rate").select_option("1.5")
    click("#cues button:nth-child(6)")
    p.wait_for_function("""() => {
      const a = document.querySelector('audio');
      return !a.paused && a.playbackRate === 1.5 && a.currentTime > 33.1;
    }""")
    click("#play")
    at = audio.evaluate("a => a.currentTime")
    assert 33.1 <= at < 39.483 and audio.evaluate("a => a.paused")
    expect(locate('#cues [aria-current="time"] time')).to_have_text("00:32")
    expect(locate("#page")).to_have_text("P3 / 5")
    screenshot("listen")
    click("#back")
    assert abs(audio.evaluate("a => a.currentTime") - at + 5) < .05
    click("#forward")
    assert abs(audio.evaluate("a => a.currentTime") - at) < .05
    box = locate("#seek").bounding_box()
    y = box["y"] + box["height"] / 2
    p.mouse.move(box["x"] + box["width"] * .25, y)
    p.mouse.down()
    p.mouse.move(box["x"] + box["width"] * .92, y, steps=6)
    p.mouse.up()
    assert audio.evaluate("a => a.paused && 68 <= a.currentTime && a.currentTime < 73")
    expect(locate('#cues [aria-current="time"] time')).to_have_text("01:07")
    expect(locate('#cues [aria-current="time"]')).to_be_in_viewport()
    expect(locate("#page")).to_have_text("P3 / 5")
    query.fill("书目")
    click("#play")
    expect(locate("#play")).to_have_attribute("aria-label", "暂停")
    click("#reset")
    clean()
    print("PASS offline file, navigation, search, playback, seek and reset", width, height, flush=True)
    p.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="离线验收同材阅读器")
    parser.add_argument("html", type=Path, help="生成的 HTML 文件")
    parser.add_argument("--output", type=Path, help="可选的截图目录")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            for viewport in [(1366, 865), (390, 844), (320, 568), (768, 960), (844, 390), (568, 320)]:
                check(browser, args, *viewport)
        finally:
            browser.close()
