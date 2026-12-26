"""Follow real answer citations and resume their exact branch in fresh local profiles."""
import argparse
import json
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


INPUT = Path(__file__).resolve().parent / "holdout" / "inputs"
CASES = {x["id"]: x for x in json.loads((INPUT / "cases.json").read_text(encoding="utf-8"))}


def ask(a, text):
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(text)
    a.tap("发送问题")
    a.l(".thread .answer-head").wait_for(timeout=95000)


def resume(a, question, *, touch=False):
    back = a.page.get_by_role("button", name="回到提问", exact=True)
    expect(back).to_have_count(1)
    expect(back).to_be_in_viewport(ratio=0.99)
    expect(back).to_contain_text(question)
    if touch:
        back.tap()
    else:
        back.press("Enter")
    expect(a.l("dialog[open]")).to_have_count(1)
    expect(a.top.locator(".prompt-box")).to_have_text(question)


def cross_page(a, phone):
    mode = "phone" if phone else "desktop"
    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    task = CASES["H04"]
    prompt = task["question"]
    path = INPUT / (task["course"] + ".md")
    a.enter(path)
    expect(a.l(".question-return")).to_have_count(0)
    ask(a, prompt)
    a.l(".claim-source").last.click()
    a.tap("回到课件", a.top)
    expect(a.l(".page-rocker b")).to_have_text("3")
    a.page.wait_for_function("""quote => [...CSS.highlights.get('citation') || []].some(r =>
      r.toString().includes(quote) && r.getBoundingClientRect().top >=
        document.querySelector('.question-return').getBoundingClientRect().bottom)
    """, arg=task["evidence"][-1][1], timeout=4500)
    a.shot("return-" + mode)

    a.tab("AI 讲解")
    expect(a.l(".recent-questions .count")).to_have_text("0")
    draft = "这页的新问题，暂时不发送。"
    a.l(".chat-input textarea").fill(draft)
    resume(a, prompt, touch=phone)
    expect(a.top.locator(".badge").first).to_contain_text("P1")
    a.tap("追问", a.top)
    expect(a.top.locator(".branch-head")).to_have_text(prompt)
    expect(a.top.locator(".source-title .badge")).to_have_text("P1")
    follow = CASES["H03"]["question"]
    a.top.locator("textarea").fill(follow)
    a.shot("return-" + mode + "-follow")
    a.tap("生成讲解", a.top)
    a.top.locator(".answer-head").wait_for(timeout=95000)
    expect(a.top.locator(".item-row").filter(has_text="上一个问题")).to_contain_text(prompt)
    a.close()
    a.close()
    expect(a.l(".page-rocker b")).to_have_text("3")
    expect(a.l(".chat-input textarea")).to_have_value(draft)
    expect(a.l(".recent-questions .count")).to_have_text("0")

    # Reopen the saved child, not the most recent answer or the root.
    resume(a, prompt, touch=phone)
    a.top.locator(".item-row").filter(has_text=follow).click()
    expect(a.top.locator(".prompt-box")).to_have_text(follow)
    expect(a.top.locator(".badge").first).to_contain_text("P1")
    more = a.top.locator(".citations summary")
    if more.count():
        more.click()
    a.top.locator(".cite").filter(has_text="P2").first.click()
    a.tap("回到课件", a.top)
    expect(a.l(".page-rocker b")).to_have_text("2")
    resume(a, follow, touch=phone)
    a.close()
    if phone:
        a.tap("收起提问入口")
        expect(a.l(".question-return")).to_have_count(0)
    a.tap("上一页")
    expect(a.l(".question-return")).to_have_count(0)
    a.tab("AI 讲解")
    expect(a.l(".recent-questions .count")).to_have_text("2")
    a.tap("下一页")
    expect(a.l(".question-return")).to_have_count(0)
    if not phone:
        # Identical file, course, title and prompt, but a different lesson and asking page.
        a.tap("返回")
        a.enter(path)
        a.tap("下一页")
        ask(a, prompt)
        a.l(".claim-source").last.click()
        a.tap("回到课件", a.top)
        resume(a, prompt)
        expect(a.top.locator(".badge").first).to_contain_text("P2")
        expect(a.top.locator(".item-row").filter(has_text=follow)).to_have_count(0)
        a.top.locator(".item-row").filter(has_text="回到课堂").click()
        expect(a.l(".page-rocker b")).to_have_text("2")
        expect(a.l(".question-return")).to_have_count(0)


def note(a):
    a.enter({"name": "物理课堂.md", "mimeType": "text/markdown",
             "buffer": "# 运动学\n讨论路程与位移。".encode("utf-8")})
    quote = "平均速度是位移与时间的比值。"
    prompt = "什么是平均速度？"
    a.tap("记一笔")
    a.top.locator("textarea").first.fill(quote)
    a.tap("保存笔记", a.top)
    for remove in ("question", "source"):
        ask(a, prompt)
        a.l(".thread .cite").filter(has_text=quote).click()
        a.tap("回到笔记", a.top)
        expect(a.l(".highlight-note")).to_contain_text(quote)
        resume(a, prompt)
        if remove == "question":
            a.tap("删除这个分支", a.top)
        else:
            a.close()
            a.tap("笔记详情")
            a.tap("删除这条记录", a.top)
        a.tap("确认删除", a.top)
        expect(a.l(".question-return")).to_have_count(0)
        expect(a.l(".note-item")).to_have_count(1 if remove == "question" else 0)


def voice(a):
    a.l(".cover-title").click()
    quote = "按行计数是两次。先对课程号去重，才知道是同一门课。"
    ask(a, quote)
    if a.l(".citations summary").count():
        a.l(".citations summary").click()
    a.l(".thread .cite").filter(has_text=quote).first.click()
    a.tap("回到转写", a.top)
    expect(a.l(".cue.speaking")).to_contain_text(quote)
    expect(a.l(".cue.speaking")).to_be_in_viewport(ratio=0.95)
    a.shot("return-transcript")
    a.tap("播放")
    expect(a.l(".play-primary")).to_have_attribute("aria-label", "暂停")
    resume(a, quote, touch=True)
    clock = a.l(".play-clock b")
    expect(clock).not_to_have_text(clock.inner_text())
    a.close()
    expect(a.l(".play-primary")).to_have_attribute("aria-label", "暂停")
    a.tap("暂停")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4196)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for name, w, h in [("desktop", 1400, 940), ("phone", 340, 780),
                           ("notes", 1240, 850), ("transcript", 390, 844)]:
            a = App(browser, args.port, args.output, w, h)
            try:
                if name == "notes":
                    note(a)
                elif name == "transcript":
                    voice(a)
                else:
                    cross_page(a, name == "phone")
                assert not a.failures, a.failures
                print("PASS return to question", name, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-900:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failed-" + name + ".png"))
                raise
            finally:
                a.exit()
        browser.close()
