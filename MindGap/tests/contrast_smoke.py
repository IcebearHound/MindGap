"""Verify comparison layout offline without first visiting the conversation map."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from pwa_upgrade import Build, SCOPE, local_site, wait_for_control
from window_support import check


def compare(a, args, width):
    p = a.page
    p.on("requestfailed", lambda r: a.failures.append((r.url, r.failure)))
    wait_for_control(p)
    p.context.set_offline(True)
    if width < 700:
        a.tap("更多功能")
        a.top.get_by_text("学习画像", exact=True).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    a.tap("验算三种计数")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("条件复算")
    a.tap("没看懂")
    a.tap("换个讲法")
    a.tap("生成新讲解", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("同题重讲")
    a.tap("对照原讲解", a.top)
    pair = a.top.locator(".pair-columns")
    expect(pair).to_have_css("display", "grid")
    prompt = a.top.locator(".pair-prompt h3").inner_text()
    assert prompt and a.top.inner_text().count(prompt) == 1
    expect(pair.locator("h3")).to_have_text(["原讲解", "新讲解"])
    sides = pair.locator("article")
    expect(sides).to_have_count(2)
    p.wait_for_timeout(250)
    check(p, args, str(width) + "-both")
    first, last = sides.first.bounding_box(), sides.last.bounding_box()

    def jump(name):
        index = 0 if name == "A" else 1
        a.tap("讲解 " + name, a.top)
        expect(sides.nth(index)).to_be_focused()
        expect(sides.nth(index).locator("h3")).to_be_in_viewport()
        assert sides.nth(index).bounding_box()["y"] >= a.top.locator(".pair-switch").bounding_box()["y"] + 40

    if width < 700:
        assert first["y"] + first["height"] < last["y"]
        jump("B")
        check(p, args, str(width) + "-jump")
        jump("A")
    else:
        assert first["x"] + first["width"] < last["x"]
        expect(a.top.locator(".pair-jump").first).to_be_hidden()
    a.tap("遮住讲解", a.top)
    expect(pair.locator(".pair-answer,.pair-source")).to_have_count(0)
    expect(a.top.locator(".pair-actions")).to_have_count(0)
    assert a.top.evaluate("""el=>{
        const s = getComputedStyle(el, '::backdrop');
        return s.backgroundColor.startsWith('rgb(') && s.backdropFilter==='none';
    }""")
    check(p, args, str(width) + "-covered")
    a.tap("核对 B", a.top)
    expect(sides.last).to_be_focused()
    expect(sides.first.locator(".pair-answer")).to_have_count(0)
    expect(sides.last.locator(".pair-answer")).to_be_visible()
    check(p, args, str(width) + "-single")
    a.tap("展开全部", a.top)
    expect(pair.locator(".pair-answer")).to_have_count(2)
    a.tap("做成对照卡", a.top)
    question = a.top.locator('textarea[name="question"]').input_value()
    answer = a.top.locator('textarea[name="answer"]').input_value()
    assert question.count(prompt) == 1 and "A 原讲解" in answer and "B 新讲解" in answer
    a.close()
    a.tap("记下疑问", a.top)
    assert a.top.locator("textarea").first.input_value().count(prompt) == 1
    a.close()
    expect(a.top).to_contain_text("同题对照")
    a.close()
    expect(a.b("对照原讲解", a.top)).to_be_visible()
    assert not a.failures, a.failures
    print("PASS", width, "offline without map, recall, jump and focus", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--build", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--axe", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as pw, local_site(Build(args.build, "current")) as site:
        browser = pw.chromium.launch(channel=args.channel)
        for w, h in ((1366, 860), (390, 844), (320, 568), (768, 768)):
            a = App(browser, site.server_port, args.output, w, h, scope=SCOPE)
            try:
                compare(a, args, w)
            except Exception:
                a.page.screenshot(path=args.output / f"{w}-failed.png")
                print(a.failures[:4], flush=True)
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
