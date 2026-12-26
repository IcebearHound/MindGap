"""用一份本地合成课件和字幕检查板书演示、投影更正、选格及原文回跳。"""
import argparse
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from client_smoke import App


def lesson(a, phone):
    a.enter(HERE / "缓冲区.md")
    a.tab("转写")
    a.pick("导入字幕", HERE / "缓冲区.srt")
    expect(a.top).to_contain_text("8 段文字")
    a.tap("采用这版对齐", a.top)
    expect(a.l(".cue-list .cue").first).to_contain_text("八个格子")
    if phone:
        a.tap("下一页")
        expect(a.l(".page-rocker b")).to_have_text("2")
    a.tab("AI 讲解")
    question = "按老师更正后的数据，这道题是队空还是队满？" if phone else "演示的三步做完，front 和 rear 各是多少？"
    a.l(".chat-input textarea").fill(question)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("队列推演", timeout=95000)
    result = a.l(".thread .rich").first
    if phone:
        expect(result).to_contain_text("front = 1，rear = 0")
        expect(result).to_contain_text("队满")
        expect(result.locator(".katex")).to_have_count(1)
    else:
        expect(result).to_contain_text("front = 6，rear = 1")
        expect(result).to_contain_text("R2 → R3 → R4")
    result.evaluate("el => el.scrollIntoView({ block: 'center' })")
    a.shot("phone-answer" if phone else "desktop-answer")


def practice(a, phone):
    name = "phone" if phone else "desktop"
    a.tap("换条件试一圈")
    status = a.top.get_by_role("status")
    expect(a.top).to_contain_text("队空时" if phone else "队满时")
    slots = a.top.get_by_role("group").get_by_role("button")
    expect(slots).to_have_count(8)
    expect(slots.last).to_be_in_viewport()
    a.shot(name + "-choose")
    slots.nth(4).click()
    expect(status).to_contain_text("再试试")
    expect(a.b("换个条件", a.top)).to_be_disabled()
    a.shot(name + "-try")
    slots.nth(1 if phone else 5).click()
    expect(status).to_contain_text("选对了")
    expect(status).to_contain_text("队空" if phone else "队满")
    a.shot(name + "-solved")
    a.tap("换个条件", a.top)
    expect(a.top.locator('[aria-pressed="true"]')).to_have_count(0)
    expect(a.top).to_contain_text("恰好有 1 项" if phone else "队空时")
    slots.nth(2 if phone else 6).click()
    expect(status).to_contain_text("选对了")
    a.shot(name + "-next")
    a.close()


def evidence(a, phone):
    quote = "front 改为一" if phone else "R3 入队"
    link = a.l(".thread .cite").filter(has_text=quote)
    expect(link).to_have_count(1)
    if not link.is_visible():
        a.l(".thread .citations summary").click()
    link.click()
    expect(a.top.locator(".citation-context mark")).to_contain_text(quote)
    a.shot("phone-source" if phone else "desktop-source")
    a.tap("回到转写", a.top)
    row = a.l(".cue.speaking")
    expect(row).to_contain_text(quote)
    expect(row.locator(".stamp")).to_have_text("00:13" if phone else "00:22")
    expect(row).to_be_in_viewport()
    a.shot("phone-cue" if phone else "desktop-cue")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for width, height in ((1366, 820), (360, 780)):
            app = App(browser, args.port, args.output, width, height)
            try:
                for stage in (lesson, practice, evidence):
                    stage(app, width < 720)
                print("通过：", width, "px · 队列推演、选格反馈、换条件、转写回跳", flush=True)
            except Exception:
                print(app.l("body").inner_text()[-1800:], app.failures[:4], flush=True)
                if args.output:
                    app.page.screenshot(path=args.output / f"failure-{width}.png")
                raise
            finally:
                app.exit()
        browser.close()
