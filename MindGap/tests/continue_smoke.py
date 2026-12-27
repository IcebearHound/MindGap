"""Use the app while a question is running. Chrome profiles, no remote model.

The WebView2 channel is substituted by the local study_smoke fixture. Pass
--mobile with Vite to also exercise the in-browser generator on a small screen.
"""
import argparse
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright
from client_smoke import App
from generation_smoke import PROMPT, setup, mobile, waiting
from reteach_smoke import snapshot
from study_smoke import prepare, send, second, note, question


def change_note(a, old, new):
    a.l(".page-notes .note-item").filter(has_text=old).locator(".note-copy").click()
    a.tap("编辑内容与时间", a.top)
    a.top.locator("textarea").first.fill(new)
    a.tap("保存更改", a.top)
    a.close()
    expect(a.l(".page-notes")).to_contain_text(new)


def hold(a, n, notes=False):
    index = send(a, n, notes)
    a.tap("收起等待")
    expect(a.b("查看讲解进度")).to_be_in_viewport()
    expect(a.l(".chat-input textarea")).to_have_value("")
    assert a.page.evaluate("inbox.length") == n
    return index


def desktop(a, folder):
    prepare(a, folder)
    ref = hold(a, 1, True)
    a.l(".chat-input textarea").fill("边等边写的另一道题")
    a.tap("发送问题")
    expect(a.top).to_contain_text("上一题还在生成")
    a.tap("这一题用课堂导学", a.top)
    expect(a.l(".answer-head")).to_contain_text("仅本次", timeout=90000)
    expect(a.b("查看讲解进度")).to_be_in_viewport()
    assert a.page.evaluate("inbox.length===1 && !cancelled.length")
    a.tap("新提问")
    a.tap("下一页")
    expect(a.l(".page-rocker b")).to_have_text("2")
    a.tab("笔记")
    a.tap("记一笔")
    a.top.locator("textarea").first.fill("新的补充")
    a.tap("保存笔记", a.top)
    change_note(a, "新的补充", "等答复时继续修改新笔记。")
    a.shot("desk-while")
    a.page.evaluate("inbox[0].stage('writing')")
    a.tap("查看讲解进度")
    expect(a.top).to_contain_text("P1")
    expect(a.top).to_contain_text(question)
    expect(a.top).to_contain_text("正在撰写")
    a.shot("desk-phase")
    a.close()
    a.page.evaluate("v=>inbox[0].finish(v)", f"**改用绿色**。[E{ref}]")
    expect(a.b("查看讲解")).to_be_in_viewport()
    expect(a.l(".page-rocker b")).to_have_text("2")
    expect(a.l(".page-notes")).to_contain_text("修改新笔记")
    a.shot("desk-ready")
    a.tap("查看讲解", a.l(".held-bar"))
    expect(a.l(".held-bar")).to_have_count(0)
    expect(a.top).to_contain_text(question)
    expect(a.top.locator(".study-answer")).to_contain_text("改用绿色")
    a.top.locator(".claim-source").first.click()
    expect(a.top.locator("mark")).to_have_text(second)
    a.shot("desk-proof")
    a.tap("回到课件", a.top)
    t = snapshot(a, question)["turns"]
    assert len(t) == 1 and t[0]["page"] == 0 and t[0]["time"] == 0, t
    a.page.reload()
    a.l(".cover-title").click()
    assert snapshot(a, question)["turns"] == t
    if a.l(".page-rocker b").inner_text() == "2":
        a.tap("上一页")
    a.tab("AI 讲解")
    hold(a, 1)
    a.tap("停止这次讲解")
    expect(a.b("讲解已停止")).to_be_visible()
    assert a.page.evaluate("cancelled.length===1 && cancelled[0]===inbox[0].id")
    a.tap("讲解已停止")
    a.tap("重新提问", a.top)
    expect(a.top.locator("textarea").first).to_have_value(question)
    expect(a.top.locator(".read-options input")).not_to_be_checked()
    a.close()
    hold(a, 2)
    a.page.evaluate("inbox[0].stage('writing');inbox[0].finish('不应保存的取消回复')")
    a.tap("查看讲解进度")
    a.tap("改用课堂导学", a.top)
    expect(a.top).to_contain_text("讲解已放回原课堂", timeout=90000)
    a.page.evaluate("inbox[1].finish('不应保存的替换回复')")
    a.tap("查看讲解", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("仅本次")
    assert a.page.evaluate("cancelled.length===2 && cancelled[1]===inbox[1].id")
    a.close()
    new = snapshot(a, question)
    assert new["prefs"]["model"] == "test:local" and len(new["turns"]) == 2
    assert all("不应保存" not in h["answer"] for h in new["turns"])
    hold(a, 3, True)
    a.tab("笔记")
    change_note(a, note, "把原来的想法改正为绿色。")
    expect(a.b("讲解未完成")).to_be_visible()
    a.tap("讲解未完成")
    expect(a.top).to_contain_text("原材料或引擎有变化")
    a.page.evaluate("inbox[2].finish('过期回复')")
    assert a.page.evaluate("cancelled.length===3 && cancelled[2]===inbox[2].id")
    assert snapshot(a, question) == new
    a.tap("收起", a.top)
    a.tab("AI 讲解")
    hold(a, 4)
    a.tap("返回")
    a.tap("学习画像")
    a.page.evaluate("inbox[3].finish('已回到正确的课。')")
    a.tap("查看讲解", a.l(".held-bar"))
    expect(a.top.locator(".study-answer")).to_contain_text("已回到正确的课")
    a.shot("desk-return")
    assert len(snapshot(a, question)["turns"]) == 3
    a.close()
    a.tap("今日学习")
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    hold(a, 5)
    a.page.evaluate("inbox[4].finish('')")
    a.tap("讲解未完成")
    a.tap("重新提问", a.top)
    expect(a.top.locator("textarea").first).to_have_value(question)
    expect(a.b("改用课堂导学", a.top)).to_be_in_viewport()
    a.tap("改用课堂导学", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("仅本次", timeout=90000)
    assert a.page.evaluate("inbox.length===5")
    a.shot("desk-recovered")
    assert len(snapshot(a, question)["turns"]) == 4
    print("PASS reading: no duplicate, position, new note edits, citation, cancel, guide, revision, return, recover", flush=True)


def phone(a, folder):
    setup(a, mobile)
    a.tab("AI 讲解")
    a.tap("帮我推导这页")
    a.tap("发送问题")
    waiting(a, 1)
    a.shot("phone-choose")
    a.tap("收起等待")
    expect(a.l("dialog[open]")).to_have_count(0)
    expect(a.b("查看讲解进度")).to_be_in_viewport()
    a.tap("下一页")
    a.shot("phone-while")
    a.tap("查看讲解进度")
    expect(a.top).to_contain_text(PROMPT)
    a.shot("phone-phase")
    a.page.evaluate("sim.emit('每一行都要数。'); sim.finish()")
    expect(a.top).to_contain_text("讲解已放回原课堂")
    a.close()
    a.shot("phone-ready")
    a.tap("查看讲解", a.l(".held-bar"))
    expect(a.top).to_contain_text("每一行都要数")
    a.close()
    assert a.page.evaluate("sim.calls.length===1 && !sim.stops")
    assert len(snapshot(a, PROMPT)["turns"]) == 1
    a.tab("AI 讲解")
    a.tap("帮我推导这页")
    a.tap("发送问题")
    waiting(a, 2)
    a.tap("收起等待")
    a.tap("停止这次讲解")
    a.page.wait_for_function("sim.stops===1 && sim.signal.aborted")
    a.page.evaluate("sim.emit('临时内容')")
    a.tap("收起讲解消息")
    expect(a.l(".held-bar")).to_have_count(0)
    assert len(snapshot(a, PROMPT)["turns"]) == 1
    print("PASS in-browser Qwen: inline, continue, complete, stop worker, dismiss", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default=4177, type=int)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--mobile", action="store_true", help="include Wllama (requires Vite dev)")
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        cases = [(desktop, 1366, 820)]
        if args.mobile:
            cases.append((phone, 360, 780))
        for case, width, height in cases:
            a = App(browser, args.port, args.output, width, height)
            try:
                case(a, Path(tmp))
                assert not a.failures, a.failures
            except Exception:
                print(a.l("body").inner_text()[-850:], a.failures[:4], flush=True)
                a.page.screenshot(path=args.output / (case.__name__ + "-failure.png"))
                raise
            finally:
                a.exit()
        browser.close()
