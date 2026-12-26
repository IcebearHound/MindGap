"""Vite + fresh local Chrome. Answer with two independently chosen sources and check persistence."""
import argparse
from pathlib import Path
import re
import secrets
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from gap_smoke import snapshot
from return_smoke import ask, CASES, INPUT

TASK = CASES["H04"]
PROMPT = TASK["question"]
ANSWER = "右边同学应看向左方，才能和班长对视。插入的空镜交代时间变化，长度也要服从节奏。"
SIDE = TASK["evidence"][0][1]
PACE = "这段空镜头的长度要跟着全片的节奏调整，不能只看素材有多长。"


def abort_response(a):
    # Abort only the first commit containing a response in this disposable profile.
    a.page.evaluate("""() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, ...args) {
          const request = put.call(this, value, ...args);
          if (this.name === 'meta' && value.workspace?.lessons.some(
            l => l.id === value.workspace.active && l.notes.some(n => n.response))) {
            IDBObjectStore.prototype.put = put;
            this.transaction.abort();
          }
          return request;
        };
    }""")


def roundtrip(a, note, card, previous):
    a.close()
    a.close()
    a.tap("返回")
    a.tap("资料接力")
    a.tap("备份全部")
    expect(a.top).to_contain_text("知隙 0.9.6 或更高版本")
    secret = secrets.token_urlsafe(12)
    a.top.locator("input[name=key]").fill(secret)
    a.top.locator("input[name=again]").fill(secret)
    with TemporaryDirectory() as folder:
        with a.page.expect_download(timeout=60000) as ev:
            a.tap("导出学习包",a.top)
        package = Path(folder) / "answer.mgpack"
        ev.value.save_as(package)
        for port in ([previous] if previous else []) + [a.port]:
            t = App(a.browser, port, a.output)
            try:
                t.tap("资料接力")
                t.pick("接收学习包", package)
                t.top.locator("input[type=password]").fill(secret)
                t.tap("查看内容", t.top)
                if port == previous:
                    expect(t.l("body")).to_contain_text("版本不兼容")
                    expect(t.b("接收并继续")).to_have_count(0)
                    print("PASS previous release rejects instead of stripping fields", flush=True)
                else:
                    t.tap("接收并继续", t.top)
                    t.l(".lesson-head").wait_for()
                    result = snapshot(t)
                    assert result["notes"] == [note] and result["cards"] == [card]
                    t.tap("笔记详情")
                    expect(t.top).to_contain_text(ANSWER)
                    expect(t.top.locator(".cite")).to_have_count(2)
                assert not t.failures, t.failures
            except Exception:
                print(t.l("body").inner_text()[-600:],flush=True)
                raise
            finally:
                t.exit()


def run(a, phone, previous):
    mode = "phone-" if phone else "desktop-"

    def press(button):
        button.tap() if phone else button.click()

    def hit(name):
        press(a.b(name, a.top))

    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).tap()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    a.enter(INPUT / (TASK["course"] + ".md"))
    ask(a, PROMPT)
    before = snapshot(a)
    original, = before["history"]
    assert not before["notes"] and not any(PACE in r["quote"] for r in original["refs"])
    a.b("我来答", a.l(".thread")).scroll_into_view_if_needed()
    a.shot(mode+"turn")
    a.tap("我来答", a.l(".thread"))
    draft = a.l(".answer-draft textarea")
    draft.fill(ANSWER)
    hit("添加原文")
    press(a.top.locator(".pick-quote").filter(has_text=SIDE))
    a.shot(mode+"pick")
    hit("按页找")
    a.top.locator("select").select_option("2")
    expect(a.top.locator(".pick-lines")).to_contain_text(PACE)
    hit("搜整节课")
    a.top.get_by_role("searchbox").fill("全片")
    hit("查找")
    row = a.top.locator(".pick-row").filter(has_text=PACE)
    press(row.locator(".pick-quote"))
    a.shot(mode+"search")
    press(row.get_by_role("button", name=re.compile("核对原文")))
    expect(a.top.locator(".citation-context mark")).to_have_text(PACE)
    expect(a.b("回到课件", a.top)).to_have_count(0)
    expect(a.top.locator(".inline-term")).to_have_count(0)
    a.close()
    hit("选好了 · 2")
    expect(draft).to_have_value(ANSWER)
    hit("移除第1条原文")
    expect(a.top.locator(".draft-source")).to_have_count(1)
    hit("重新选择")
    press(a.top.locator(".pick-quote").filter(has_text=SIDE))
    hit("选好了 · 2")
    a.shot(mode+"draft")
    hit("取消")
    expect(a.top).to_contain_text("放弃这次编辑")
    a.close()
    expect(draft).to_have_value(ANSWER)
    expect(a.top.locator(".draft-source")).to_have_count(2)
    if not phone:
        abort_response(a)
        hit("保存作答")
        expect(a.top.get_by_role("alert")).to_contain_text("写入失败")
        assert snapshot(a) == before
        expect(draft).to_have_value(ANSWER)
        expect(a.top.locator(".draft-source")).to_have_count(2)
    hit("保存作答")
    expect(a.top).to_contain_text("我选的原文")
    expect(a.top.locator(".prompt-box")).to_have_text(PROMPT)
    expect(a.top).to_contain_text(ANSWER)
    a.shot(mode+"note")
    current = snapshot(a)
    note, = current["notes"]
    assert note["response"] == {"turn":original["id"], "question":PROMPT}
    assert note["pinnedPage"] == 0 and note["type"] == "recall"
    assert note["text"] == ANSWER and [s["quote"] for s in note["refs"]] == [PACE, SIDE]
    assert current["history"] == before["history"] and not current["attempts"]
    press(a.top.locator(".cite").filter(has_text=PACE))
    hit("回到课件")
    expect(a.l(".page-rocker b")).to_have_text("3")
    a.page.wait_for_function("""quote => [...CSS.highlights.get('citation')||[]]
        .some(r => r.toString().includes(quote))""", arg=PACE, timeout=5000)
    expect(a.b("回到作答")).to_be_in_viewport(ratio=0.99)
    expect(a.b("回到提问")).to_have_count(0)
    a.shot(mode+"return")
    press(a.b("回到作答"))
    expect(a.top).to_contain_text(ANSWER)
    hit("对照原讲解")
    expect(a.top.locator(".prompt-box")).to_have_text(PROMPT)
    hit("我的作答")
    expect(a.top).to_contain_text("2 处原文")
    hit("再答一次")
    expect(draft).to_have_value("")
    hit("取消")
    press(a.top.locator(".item-row").filter(has_text=ANSWER))
    hit("复习卡")
    expect(a.top).to_contain_text("卡背 · 我上次的回答")
    expect(a.top.locator("textarea[name=answer]")).to_have_value(ANSWER)
    hit("加入复习")
    saved = snapshot(a)
    card, = saved["cards"]
    assert card["note"] == note["id"] and card["question"] == PROMPT
    assert card["basis"] == {"kind":"response","refs":note["refs"]}
    assert saved["history"] == before["history"] and not saved["attempts"]
    a.page.reload(wait_until="domcontentloaded", timeout=90000)
    a.l(".cover-title").wait_for(timeout=30000)
    assert snapshot(a)["notes"] == [note]
    assert snapshot(a)["cards"] == [card]
    a.l(".cover-title").click()
    a.tap("上一页")
    a.tap("上一页")
    a.tab("笔记")
    expect(a.l(".page-notes")).to_contain_text("我的作答")
    a.tap("笔记详情")
    expect(a.top).to_contain_text(ANSWER)
    press(a.top.locator(".cite").filter(has_text=SIDE))
    expect(a.top.locator(".citation-context mark")).to_have_text(SIDE)
    a.shot(mode+"reopened")
    if not phone:
        roundtrip(a, note, card, previous)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4194)
    parser.add_argument("--previous-port", type=int, help="optional 0.9.5 production preview")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--only", choices=["desktop", "phone"])
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for mode, width, height in [("desktop",1366,768),("phone",340,780)]:
            if args.only and mode != args.only:
                continue
            a = App(browser, args.port, args.output, width, height)
            try:
                run(a, mode == "phone", args.previous_port)
                assert not a.failures, a.failures
                print("PASS chosen sources, response, card and restart", mode, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-800:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failed-" + mode + ".png"))
                raise
            finally:
                a.exit()
        browser.close()
