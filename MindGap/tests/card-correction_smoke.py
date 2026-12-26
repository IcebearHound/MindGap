"""Local Vite only. A checked note already has a reviewed card and a custom one."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from client_smoke import App
from corrections.smoke import HERE, OLD, NEW, record
from gap_smoke import abort_next_note, snapshot


QUESTION = "采访结束时，怎样处理录音？"
OTHER = "采访收尾有哪些准备？"
CUSTOM = "我还要给音频文件起名，并备份到硬盘。"
REPLY = "别马上停，保持话筒不动。"


def run(a, tag):
    def act(name):
        a.tap(name, a.top)

    def reload():
        a.page.reload(wait_until="domcontentloaded", timeout=90000)
        a.l(".cover-title").wait_for(timeout=30000)

    def review():
        reload()
        a.tap("复习")
        a.tap("全部", a.l('[aria-label="复习队列"]'))

    def row(question):
        return a.l(".review-row").filter(has_text=question)

    def open_card(question):
        a.tap("练习", row(question))
        expect(a.top.locator(".card-check")).to_have_count(0)
        for text in [OLD, NEW, CUSTOM]:
            expect(a.top).not_to_contain_text(text)
        a.top.locator("textarea").fill(REPLY)
        act("翻开卡背")
        expect(a.top.locator(".card-reply")).to_contain_text(REPLY)

    # A shared dev server can reload the whole page mid-attempt. Keep the
    # local Vite HMR socket out of the reloaded, disposable test page.
    a.page.route_web_socket(f"ws://127.0.0.1:{a.port}/**", lambda socket: None)
    if tag == "phone":
        a.tap("更多功能")
        a.top.locator("button").filter(has_text="学习画像").first.click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    a.enter(HERE / "采访收音.md")
    a.tab("转写")
    a.pick("导入字幕", HERE / "采访收音.srt")
    expect(a.top).to_contain_text("8 段文字")
    act("采用这版对齐")
    a.l(".cue-list .cue").first.wait_for()
    a.tab("笔记")
    record(a, OLD)
    original = a.l(".note-item").filter(has_text=OLD).locator(".note-copy")
    original.click()
    for prompt, answer in [(QUESTION, OLD), (OTHER, CUSTOM)]:
        act("复习卡")
        expect(a.top.locator("[name=answer]")).to_have_value(OLD)
        a.top.locator("[name=question]").fill(prompt)
        a.top.locator("[name=answer]").fill(answer)
        act("加入复习")
        expect(a.top).to_contain_text("核对笔记")
    assert len(snapshot(a)["cards"]) == 2
    review()
    open_card(QUESTION)
    act("能独立解释")
    expect(a.top).to_contain_text("下次复习 · 明天")
    before = snapshot(a)
    assert before["cards"][0]["step"] == 1
    reload()
    a.l(".cover-title").click()
    a.tab("笔记")
    original.click()
    act("核对笔记")
    act("对照课堂原文")
    expect(a.top.locator(".answer-head")).to_contain_text("笔记核对", timeout=110000)
    act("写订正")
    a.top.locator("[name=answer]").fill(NEW)
    act("保存订正")
    expect(a.top).to_contain_text("我的订正")
    saved = snapshot(a)
    assert before["cards"] == saved["cards"] and before["attempts"] == saved["attempts"]
    review()
    expect(row(QUESTION)).to_contain_text("旧卡背待核对")
    expect(row(OTHER)).to_contain_text("关联笔记有订正")
    row(OTHER).locator(".review-source").click()
    expect(a.top).not_to_contain_text(NEW)
    act("对照卡背和我的订正")
    expect(a.top).to_contain_text(CUSTOM)
    expect(a.top).to_contain_text(NEW)
    a.shot(tag + "-details")
    act("用这条更新卡背")
    expect(a.top).to_contain_text("替换卡背")
    a.close()
    a.close()
    assert saved == snapshot(a)

    open_card(QUESTION)
    expect(a.top).to_contain_text("旧卡背 · 待核对")
    expect(a.top).to_contain_text(OLD)
    expect(a.top.locator(".card-correction")).to_contain_text(NEW)
    expect(a.b("能独立解释", a.top)).to_have_count(0)
    a.shot(tag + "-compare")
    a.top.locator(".card-correction summary").click()
    a.top.locator(".card-correction .cite").first.click()
    expect(a.top.locator(".citation-context mark")).to_contain_text("停止键")
    a.close()
    expect(a.top.locator(".card-reply")).to_contain_text(REPLY)
    act("用这条更新卡背")
    if tag == "desktop":
        abort_next_note(a)
        act("更新并安排重练")
        expect(a.top).to_contain_text("原资料已保留")
        assert snapshot(a) == saved
        a.b("更新并安排重练", a.top).evaluate("b => {b.click(); b.click()}")
    else:
        act("更新并安排重练")
    expect(a.top).to_contain_text("本次回答不计自评")
    expect(a.top).not_to_contain_text(OLD)
    expect(a.top).to_contain_text(NEW)
    a.shot(tag + "-updated")
    after = snapshot(a)
    fixed, custom = after["cards"]
    note = after["notes"][-1]
    assert fixed["id"] == saved["cards"][0]["id"] and custom == saved["cards"][1]
    assert fixed["step"] == 0 and fixed["support"] == "solution" and fixed["question"] == QUESTION
    assert fixed["note"] == note["id"] and fixed["answer"] == NEW
    assert fixed["basis"] == {"kind": "response", "refs": note["refs"]}
    assert fixed["due"] == before["attempts"][0]["day"]
    for field in ["attempts", "notes", "history"]:
        assert after[field] == saved[field]
    review()
    expect(row(QUESTION)).to_contain_text("卡背已更新 · 待重练")
    open_card(QUESTION)
    expect(a.top).not_to_contain_text(OLD)
    act("看过答案后能解释")
    expect(a.top).to_contain_text("明天再试一次")
    last = snapshot(a)
    old, assisted = last["attempts"]
    assert old == before["attempts"][0] and old["answer"] == OLD
    assert assisted["self"] and assisted["hint"] and assisted["answer"] == NEW
    assert last["cards"][0]["step"] == 0
    if tag == "desktop":
        # A correction can itself be edited. While the confirmation sheet is
        # open, simulate another writer removing that very note in the vault.
        reload()
        a.l(".cover-title").click()
        a.tab("笔记")
        a.l(".note-item.type-recall .note-copy").click()
        act("编辑内容与时间")
        amended = "再录十秒。别动话筒，留一段干净的底噪。"
        a.top.locator("textarea").first.fill(amended)
        act("保存更改")
        expect(a.top).to_contain_text(amended)
        review()
        row(QUESTION).locator(".review-source").click()
        act("对照卡背和我的订正")
        expect(a.top).to_contain_text(NEW)
        expect(a.top).to_contain_text(amended)
        act("用这条更新卡背")
        a.page.evaluate("""async id => {
            const { data, change, flush } = await import('/src/core/vault.ts');
            change(data().active, l => { l.notes = l.notes.filter(n => n.id !== id) });
            await flush();
        }""", note["id"])
        act("更新并安排重练")
        expect(a.top).to_contain_text("卡背或订正已经变化")
        removed = snapshot(a)
        assert removed["cards"] == last["cards"] and removed["attempts"] == last["attempts"]
        a.close()
        expect(a.b("对照卡背和我的订正", a.top)).to_have_count(0)
    print("PASS", tag, "old and custom backs, citation, update, retained attempts, assisted retry", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4187)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--only", choices=["desktop", "phone"])
    opt = parser.parse_args()
    opt.output.mkdir(parents=True, exist_ok=True)
    expect.set_options(timeout=18000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for tag, w, h in [("desktop", 1366, 845), ("phone", 390, 844)]:
            if opt.only and tag != opt.only:
                continue
            app = App(browser, opt.port, opt.output, w, h)
            try:
                run(app, tag)
                assert not app.failures, app.failures
            except Exception:
                print(app.l("body").inner_text()[-1200:], app.failures[:4], flush=True)
                app.page.screenshot(path=opt.output / (tag + "-failure.png"))
                raise
            finally:
                app.exit()
        browser.close()
