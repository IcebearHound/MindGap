"""Use a fresh browser profile. Exercise production search without private data or a network index."""

import argparse
import re
import tempfile
from pathlib import Path

from client_smoke import App
from playwright.sync_api import expect, sync_playwright


def check(app, width):
    a = app
    p = a.page
    if width == 320:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    a.tap("搜索全部资料")
    root = a.l(".lookup")
    box = root.locator("input[type=search]")
    types = root.locator(".lookup-types")
    box.fill("COUNT(*)")
    expect(root.locator(".match-word").first).to_have_text("COUNT(*)")
    expect(root.locator(".lookup-scope")).to_contain_text("条匹配")
    types.get_by_role("button", name=re.compile("^课件")).click()
    expect(root.locator("section")).to_have_count(1)
    box.fill("COUNT")
    a.shot(f"lookup-{width}")
    box.press("ArrowDown")
    expect(root.locator(".source-row").first).to_be_focused()
    p.keyboard.press("ArrowUp")
    expect(box).to_be_focused()
    box.press("ArrowDown")
    p.keyboard.press("Enter")
    expect(a.l(".example-slide .sample-index")).to_have_text("02")
    a.l(".back-lesson").click()
    a.tap("搜索全部资料")
    box.fill("COUNT(*)")
    a.tap("对照", root.locator(".compare-hit").first)
    expect(root.locator(".compare-held")).to_contain_text("聚合与分组")
    box.fill("切线")
    expect(root.locator(".compare-hit").first).to_contain_text("切线")
    if width == 390:
        a.tap("语义搜索", root)
        expect(root).to_contain_text("意思相近的课堂片段", timeout=90000)
        expect(root.locator(".lookup-block")).to_have_count(0)
        a.tap("按原文查找", root)
        expect(root.locator(".compare-held")).to_contain_text("聚合与分组")
    a.tap("对照", root.locator(".compare-hit").first)
    pair = a.l(".compare-pair")
    expect(pair.locator("article")).to_have_count(2)
    expect(pair.locator("article").first).to_contain_text("COUNT(*)")
    expect(pair.locator("article").last).to_contain_text("切线")
    a.shot(f"lookup-compare-{width}")
    a.tap("更换摘录 B", pair)
    expect(root.locator(".compare-held")).to_contain_text("聚合与分组")
    a.tap("清空对照", root)
    a.close()
    with tempfile.TemporaryDirectory() as temp:
        file = Path(temp) / "测量与校准.md"
        file.write_text(
            "\n\n---\n\n".join(f"# 测量 {i}\n第 {i} 组光电门计时，读数 {i} 毫秒。" for i in range(1, 44)),
            encoding="utf-8",
        )
        a.enter(file)
        a.tap("没跟上")
        a.l(".back-lesson").click()
    a.tap("搜索全部资料")
    box.fill("光电门")
    expect(root.locator(".lookup-scope")).to_contain_text("43 条匹配")
    expect(root.locator(".source-row")).to_have_count(4)
    a.tap("全部课件", root)
    expect(root.locator(".source-row")).to_have_count(20)
    a.tap("下一页", root)
    expect(root.locator(".source-row").first).to_contain_text("第 21 组")
    a.tap("下一页", root)
    expect(root.locator(".source-row")).to_have_count(3)
    expect(root.locator(".source-row").last).to_contain_text("第 43 组")
    expect(a.b("下一页", root)).to_be_disabled()
    a.shot(f"lookup-last-{width}")
    root.locator(".source-row").last.click()
    expect(a.l(".paper-slide")).to_contain_text("第 43 组")
    a.l(".back-lesson").click()
    a.tap("搜索全部资料")
    select = root.locator("select")
    selected = select.locator("option").filter(has_text="测量与校准").get_attribute("value")
    select.select_option(selected)
    box.fill("count")
    expect(root).to_contain_text("没有完全匹配的结果")
    a.tap("查找全部课堂", root)
    expect(root.locator(".source-row").first).to_contain_text("COUNT")
    types.get_by_role("button", name=re.compile("^转写")).click()
    expect(root.locator(".lookup-block")).to_have_count(1)
    root.locator(".source-row").first.click()
    expect(a.l(".cue.speaking").first).to_contain_text("COUNT")
    assert not a.failures, a.failures
    print(
        "PASS",
        width,
        "scope, source, keyboard, cross-class comparison, pagination, exact slide and transcript",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome", headless=True)
        for w, h in [(1366, 840), (390, 844), (320, 568)]:
            a = App(b, args.port, args.output, w, h)
            try:
                check(a, w)
            except Exception:
                if args.output:
                    a.page.screenshot(path=args.output / f"failed-lookup-{w}.png")
                print(a.l("body").inner_text()[-720:], a.failures)
                raise
            finally:
                a.exit()
        b.close()


if __name__ == "__main__":
    main()
