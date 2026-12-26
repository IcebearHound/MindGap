"""Verify three conflicting sources through the real, loopback-only client UI.

From MindGap, preview the built client, then run:
py -B -X utf8 tests/versions_smoke.py --port 4177 --output ../.work/versions/preview
"""
import argparse
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


DEMO = Path(__file__).resolve().with_name("versions")
QUESTION = "看展时从哪扇门进？"
SLIDE = "看展时请从北门进入展馆。"
CUE = "看展时请从南门进入。"
NOTE = "看展时请从西门进入。"
SOURCES = (
    ("课件", "课件上", SLIDE, "slide"),
    ("转写", "老师的原话里", CUE, "cue"),
    ("笔记", "笔记里", NOTE, "note"),
)


def ask(a: App, question):
    a.l(".chat-input textarea").fill(question)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_be_visible(timeout=95000)
    expect(a.l(".prompt-box")).to_have_text(question)


def check_recording(a: App):
    # Positive control with the bundled lesson, separate from our silent SRT.
    a.l(".cover-title").click()
    a.tap("笔记详情", a.l("#note-demo-n3"))
    nearby = a.top.locator(".item-row").filter(has_text="附近的原声 · 00:32")
    expect(nearby).to_contain_text("按行计数是两次。")
    a.shot("desktop-audio")
    nearby.click()
    expect(a.l(".play-clock b")).to_have_text(re.compile("00:3[2-8]"))
    a.tap("暂停")
    a.tab("转写")
    expect(a.l(".cue.speaking")).to_contain_text("按行计数是两次。")
    a.shot("desktop-audio-origin")
    a.tap("返回")
    print("PASS built-in recording → 附近的原声 · 00:32", flush=True)


def check(a: App, mobile):
    prefix = "phone-" if mobile else "desktop-"

    def activate(button):
        if mobile:
            button.tap()
        else:
            button.focus()
            button.press("Enter")

    if mobile:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).tap()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    else:
        check_recording(a)
    a.enter(DEMO / "看展须知.md")
    expect(a.l(".paper-slide")).to_contain_text(SLIDE)
    a.tap("记一笔")
    a.top.locator("textarea").first.fill(NOTE)
    a.tap("保存笔记", a.top)
    note = a.l(".page-notes .note-item").filter(has_text=NOTE)
    expect(note).to_have_count(1)
    note_id = note.get_attribute("id")
    assert note_id and note_id.startswith("note-")
    a.tab("转写")
    a.pick("导入字幕", DEMO / "行前说明.srt")
    expect(a.top).to_contain_text("2 段文字")
    expect(a.top.locator(".preview-cues b")).to_have_text("P1 入馆路线")
    expect(a.top.locator(".preview-cues p")).to_have_text("请带好学生证。")
    a.shot(prefix + "alignment")
    a.tap("采用这版对齐", a.top)
    expect(a.l(".cue-list .cue")).to_have_count(2)
    expect(a.l(".cue-list .cue").last).to_contain_text(CUE)

    a.tab("AI 讲解")
    ask(a, QUESTION)
    expect(a.l(".answer-head")).to_contain_text("出处对照")
    expect(a.l(".linked-claim")).to_have_count(4)
    expect(a.l(".linked-claim").first).to_contain_text(re.compile("不一致|不同"))
    expect(a.l(".linked-claim").first).not_to_contain_text(re.compile("[北南西]门"))
    expect(a.l(".claim-source")).to_have_count(3)
    expect(a.l(".claim-source .lucide-captions")).to_have_count(1)
    directions = a.l(".linked-claim strong").filter(has_text=re.compile("^[北南西]门?$"))
    expect(directions).to_have_text([re.compile(x) for x in "北南西"])
    expect(a.l(".thread .gap-actions")).to_contain_text("记为疑问")
    for label in ("补充依据", "复习卡", "摘录"):
        expect(a.b(label, a.l(".thread"))).to_have_count(0)
    a.l(".linked-answer").evaluate("el => el.scrollIntoView({block: 'center'})")
    expect(a.l(".linked-answer")).to_be_in_viewport(ratio=1)
    expect(a.l(".toast")).to_be_hidden()
    a.shot(prefix + "comparison")
    summary = a.l(".citations summary")
    activate(summary)
    expect(a.l(".cite-quote")).to_have_text([SLIDE, CUE, NOTE])
    activate(summary)
    activate(a.b("记为疑问"))
    activate(a.b("查看疑问"))
    expect(a.top.locator(".gap-trace")).to_contain_text("查看讲解 · 1 次提问")
    expect(a.top.locator(".gap-trace")).to_contain_text(QUESTION)
    nearby = a.top.locator(".item-row").filter(has_text="附近的转写 · 00:01")
    expect(nearby).to_contain_text("请带好学生证。")
    expect(a.top).not_to_contain_text("原声")
    expect(a.l(".toast")).to_be_hidden()
    a.shot(prefix + "tracked")
    activate(nearby)
    expect(a.l("dialog[open]")).to_have_count(0)
    expect(a.page.get_by_role("tab", name="转写", exact=True)).to_have_attribute("aria-selected", "true")
    expect(a.l(".cue.speaking")).to_contain_text("请带好学生证。")
    expect(a.l(".cue.speaking .stamp")).to_have_text("00:01")
    expect(a.l(".cue.speaking")).to_be_in_viewport(ratio=0.95)
    a.shot(prefix + "nearby")
    print("PASS", prefix + "tracked question → 附近的转写 · 00:01", flush=True)

    for i, (kind, _, quote, name) in enumerate(SOURCES, 1):
        # Reopen the saved answer. No new generation or fabricated citations.
        a.tab("AI 讲解")
        activate(a.l(".recent-questions .item-row").filter(has_text=QUESTION))
        expect(a.top.locator(".answer-head")).to_contain_text("出处对照")
        claim = a.l(".linked-claim").filter(has_text=quote)
        button = claim.locator(".claim-source")
        expect(button).to_have_accessible_name(f"核对第{i}条依据，{kind}第1页")
        activate(button)
        heading = a.top.locator(".citation-heading")
        expect(heading).to_contain_text(kind)
        expect(heading).to_contain_text("P1")
        expect(a.top.locator(".citation-context mark")).to_have_text(quote)
        if kind == "转写":
            expect(heading).to_contain_text("00:07.25")
            expect(heading.locator(".lucide-captions")).to_have_count(1)
            expect(a.top.locator("audio")).to_have_count(0)
            expect(a.top.locator(".citation-neighbor")).to_contain_text("请带好学生证。")
        a.shot(prefix + name + "-source")
        activate(a.b("回到" + kind, a.top))
        expect(a.l("dialog[open]")).to_have_count(0)
        if kind == "课件":
            a.page.wait_for_function("""quote => [...(CSS.highlights.get('citation') || [])].some(r =>
                document.querySelector('.paper-slide')?.contains(r.startContainer)
                && r.toString() === quote)""", arg=SLIDE)
            target = a.l(".paper-slide > .rich")
        elif kind == "转写":
            target = a.l(".cue.speaking")
            expect(target.locator(".stamp")).to_have_text("00:07")
        else:
            target = a.l(".highlight-note")
            expect(target).to_have_id(note_id)
        expect(target).to_contain_text(quote)
        expect(target).to_be_in_viewport(ratio=0.95)
        if kind == "笔记" and a.output:
            # Capture the animated focus ring before App.shot disables animations.
            a.page.screenshot(path=a.output / (prefix + "note-focus.png"))
        a.shot(prefix + name + "-origin")
        print("PASS", prefix + name, "→", kind, quote, flush=True)

    a.tab("AI 讲解")
    for kind, lead, quote, name in SOURCES:
        ask(a, lead + "，" + QUESTION)
        expect(a.l(".answer-head")).to_contain_text("原句答疑")
        expect(a.l(".thread > .rich")).to_have_text(quote)
        expect(a.l(".thread .cite")).to_have_count(1)
        expect(a.l(".cite-meta")).to_contain_text(kind + " · P1")
        expect(a.l(".cite-quote")).to_have_text(quote)
        a.l(".thread .cite").evaluate("el => el.scrollIntoView({block: 'center'})")
        a.shot(prefix + "only-" + name)
        print("PASS", prefix + lead, "→", quote, flush=True)
        a.tap("新提问")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            channel="chrome", headless=True,
            args=["--mute-audio", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
        )
        try:
            for mode, width, height in (("desktop", 1400, 940), ("phone", 360, 800)):
                a = App(browser, args.port, args.output, width, height)
                try:
                    check(a, mode == "phone")
                    assert not a.failures, a.failures
                except Exception:
                    print(a.l("body").inner_text()[-1300:], a.failures[:4], flush=True)
                    if a.output:
                        a.page.screenshot(path=a.output / ("failure-" + mode + ".png"))
                    raise
                finally:
                    a.exit()
        finally:
            browser.close()


if __name__ == "__main__":
    main()
