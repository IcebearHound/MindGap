"""Vite: exercise the real return button with fixed quotes, independent of tutor ranking."""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


NAME = "读数与换算"
HEADING = "## " + NAME + "\n\n"
INTRO = "**平均速率**是路程与时间的比值。\n记录在 `speed` 列。"
FORMULA = r"$v=\frac{s}{t}$"
EXAMPLE = "用 " + FORMULA + " 检查单位。"
REPEAT = "每组做三次。"
QUOTES = [
    HEADING + INTRO,
    "换算\n\n**平均速率**是路程",
    "在 `speed` 列。\n\n" + EXAMPLE,
    FORMULA[1:-1],
    REPEAT,
    "**" + REPEAT + "**",
    NAME,
]


def seed(a, folder):
    path = folder / "物理量的记录.md"
    path.write_text("# 数据整理\n先检查单位。\n\n---\n\n" + HEADING + INTRO + "\n\n" + EXAMPLE
                    + "\n\n" + REPEAT + "\n**" + REPEAT + "**", encoding="utf-8")
    a.enter(path)
    # Only this fresh, local browser context receives the synthetic saved answer.
    a.page.evaluate("""async quotes => {
      const {data, change} = await import('/src/core/vault.ts');
      const {pageSource} = await import('/src/intelligence/search/passages.ts');
      const w = data();
      const l = w.lessons.find(x => x.id === w.active);
      const source = pageSource(l, 1);
      change(l.id, item => item.history.push({
        id: 'fixed-source', parentId: null, page: 0, time: 0, day: l.date, createdAt: new Date().toISOString(),
        question: '这些记录如何核对？', answer: '对照读数、单位与次数。', mode: '原文导学',
        refs: quotes.map(quote => ({...source, quote})),
      }));
    }""", QUOTES)


def check(a, n, mobile=False):
    a.page.evaluate("""async () => {
      const {data, getLesson} = await import('/src/core/vault.ts');
      const {showTurn} = await import('/src/ui/Chat.tsx');
      showTurn(getLesson(data().active), 'fixed-source');
    }""")
    if n >= 2:
        a.top.locator(".citations summary").click()
    trigger = a.top.locator(".cite").nth(n)
    if mobile:
        trigger.tap()
    else:
        trigger.click()
    if n == 4:
        expect(a.top).to_contain_text("有多处相同文字")
        expect(a.b("回到课件", a.top)).to_have_count(0)
        a.close()
        a.close()
        return
    expect(a.top.locator("mark")).to_have_count(1)
    a.tap("回到课件", a.top)
    expect(a.l(".paper-slide h2")).to_have_text(NAME)


def highlight(a, expected):
    a.page.wait_for_function("""expected => {
        const host = document.querySelector('.paper-slide');
        const ranges = Array.from(CSS.highlights.get('citation') || []);
        return ranges.length === expected.length && ranges.every((range, i) =>
          host.contains(range.startContainer) && host.contains(range.endContainer)
          && !range.collapsed && range.toString() === expected[i]);
    }""", arg=expected, timeout=3500)


def verify(a, folder, mobile):
    if mobile:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    seed(a, folder)
    check(a, 0, mobile)
    highlight(a, [NAME, INTRO.replace("**", "").replace("`", "")])
    a.shot("heading-phone" if mobile else "heading-desktop")
    a.tap("平均速率", a.l(".paper-slide"))
    expect(a.top.locator(".concept h2")).to_have_text("平均速率")
    a.close()
    a.tap("上一页")
    expect(a.l(".paper-slide h2")).to_have_text("数据整理")
    highlight(a, [])
    if mobile:
        return
    check(a, 1)
    highlight(a, ["换算", "平均速率是路程"])
    a.shot("clipped")
    check(a, 2)
    highlight(a, ["在 speed 列。\n\n用 ", " 检查单位。"])
    expect(a.l(".rich-equation.citing .katex .mfrac")).to_have_count(1)
    a.shot("formula")
    a.l(".paper-slide .math").click()
    expect(a.top.locator(".concept h2")).to_have_text(FORMULA)
    a.close()
    check(a, 3)
    expect(a.l(".toast")).to_contain_text("无法在当前排版中准确标出")
    highlight(a, [])
    expect(a.l(".rich-equation.citing")).to_have_count(0)
    a.shot("formula-cut")
    check(a, 4)
    check(a, 5)
    highlight(a, [REPEAT])
    assert a.page.evaluate("Array.from(CSS.highlights.get('citation'))[0].startContainer.parentElement.tagName === 'STRONG'")
    a.shot("same-visible-text")
    check(a, 6)
    highlight(a, [NAME])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4211)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="mindgap-quotes-") as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for mobile, dims in [(False, (1400, 920)), (True, (340, 780))]:
            a = App(browser, args.port, args.output, *dims)
            try:
                verify(a, Path(folder), mobile)
                assert not a.failures, a.failures
                print("PASS", dims, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-900:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / "failed-focus.png")
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
