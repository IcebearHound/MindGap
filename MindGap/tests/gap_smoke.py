"""Exercise an unanswered question, a real notebook commit and a cited follow-up on isolated Vite."""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


SOURCE = "本学期读书会在主楼演讲厅举行。"
QUESTION = "本学期读书会有多少名学生参加？"
NOTE = "本学期读书会有 38 名学生参加。"


def snapshot(a):
    # Read the persisted workspace as well as the one searched by the tutor.
    state = a.page.evaluate("""async () => {
        const { data, flush } = await import('/src/core/vault.ts');
        await flush();
        const lesson = w => w.lessons.find(l => l.id === w.active);
        return new Promise((resolve, reject) => {
          const open = indexedDB.open('MindGap.Studio');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const get = db.transaction('meta').objectStore('meta').get('active');
            get.onerror = () => reject(get.error);
            get.onsuccess = () => {
              db.close();
              resolve({visible: lesson(data()), saved: lesson(get.result.workspace)});
            };
          };
        });
    }""")
    assert state["visible"] == state["saved"]
    return state["saved"]


def abort_next_note(a):
    # Abort exactly one real write transaction, inside this temporary browser context.
    a.page.evaluate("""() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, ...args) {
        const request = put.call(this, value, ...args);
        if (this.name === 'meta' && value.workspace?.lessons.some(
            x => x.id === value.workspace.active && x.notes.some(n => n.type === 'note'))) {
          IDBObjectStore.prototype.put = put;
          this.transaction.abort();
        }
        return request;
      };
    }""")


def run(a, folder, phone):
    prefix = "phone-" if phone else "desktop-"
    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    path = folder / "读书会通知.md"
    path.write_text(("# 序言\n这是一份活动通知。\n\n---\n\n# 读书会\n" if phone else "") + SOURCE,
                    encoding="utf-8")
    a.enter(path)
    if phone:
        a.tap("下一页")
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(QUESTION)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("资料不足", timeout=95000)
    for label in ("复习卡", "摘录", "没看懂", "换个讲法"):
        expect(a.b(label, a.l(".thread"))).to_have_count(0)
    expect(a.l(".thread .cite")).to_have_count(0)
    a.b("补充依据").scroll_into_view_if_needed()
    a.shot(prefix + "missing")
    before = snapshot(a)
    parent, = before["history"]
    assert parent["question"] == QUESTION and parent["refs"] == [] and not before["notes"]
    assert parent["page"] == (1 if phone else 0)
    if phone:
        assert parent["time"] > 0
        a.b("记为疑问").tap()
        a.b("查看疑问").tap()
        expect(a.top.locator(".gap-trace")).to_contain_text("查看讲解 · 1 次提问")
        a.shot("phone-tracked")
        a.close()
        # Open the P2 question from the notebook while the classroom remains on P1.
        a.tap("上一页")
        a.tab("笔记")
        a.tap("全部 1 条")
        a.tap("笔记详情", a.top)
        a.top.locator(".gap-trace button").filter(has_text="查看讲解").tap()
        expect(a.top.locator(".answer-head")).to_contain_text("资料不足")
        before = snapshot(a)
        pending, = before["notes"]
        parent, = before["history"]
        assert before["page"] == 0 and parent["page"] == 1
        assert pending["type"] == "question" and pending["text"] == QUESTION and not pending.get("solved")
        assert parent["note"] == pending["id"] and parent["refs"] == []
        a.b("补充依据", a.top).tap()
    else:
        a.tap("补充依据")
    draft = a.top.locator("textarea")
    draft.fill(NOTE)
    expect(a.top).to_contain_text("个人课堂笔记")
    a.shot(prefix + "draft")
    assert snapshot(a) == before
    a.tap("取消", a.top)
    expect(a.top).to_contain_text("放弃这次编辑")
    a.close()
    expect(draft).to_have_value(NOTE)
    if not phone:
        a.page.keyboard.press("Escape")
        a.tap("放弃更改", a.top)
        assert snapshot(a) == before
        a.tap("补充依据")
        expect(draft).to_have_value("")
        draft.fill(NOTE)
        abort_next_note(a)
        a.tap("保存笔记", a.top)
        expect(a.top.get_by_role("alert")).to_contain_text("写入失败")
        expect(draft).to_have_value(NOTE)
        a.shot("desktop-failure")
        assert snapshot(a) == before
        a.top.locator("form").evaluate("form => {form.requestSubmit(); form.requestSubmit()}")
    else:
        a.b("保存笔记", a.top).tap()
    expect(a.top).to_contain_text("已保存个人课堂笔记")
    a.shot(prefix + "saved")
    after = snapshot(a)
    assert after["history"] == before["history"] and after["slides"] == before["slides"]
    assert after["pos"] == before["pos"] and after["page"] == before["page"]
    assert after["notes"][:-1] == before["notes"]
    note = after["notes"][-1]
    assert note["text"] == NOTE and note["type"] == "note" and not note.get("refs")
    assert note["time"] == parent["time"] and note["pinnedPage"] == parent["page"]
    if not phone:
        a.tap("稍后再问", a.top)
        expect(a.l("dialog[open]")).to_have_count(0)
        a.tap("补充依据")
        draft.fill(NOTE)
        a.tap("保存笔记", a.top)
        expect(a.top).to_contain_text("未重复保存")
        a.tap("稍后再问", a.top)
        assert snapshot(a) == after
        a.tap("再问原题")
        expect(a.top.locator(".chat-input textarea")).to_have_value(QUESTION)
        a.close()
        assert snapshot(a) == after
        a.tap("再问原题")
    else:
        a.b("再问原题", a.top).tap()
    expect(a.top.locator(".chat-input textarea")).to_have_value(QUESTION)
    expect(a.top.locator(".branch-head")).to_have_text(QUESTION)
    assert snapshot(a) == after
    a.tap("生成讲解", a.top)
    expect(a.top.locator(".answer-head")).to_be_visible(timeout=95000)
    a.shot(prefix + "answer")
    expect(a.top.locator(".rich").first).to_contain_text(NOTE)
    expect(a.top.locator(".cite")).to_have_count(1)
    expect(a.top.locator(".cite-meta")).to_contain_text("笔记 · P" + str(parent["page"] + 1))
    final = snapshot(a)
    original, branch = final["history"]
    assert original == parent and branch["parentId"] == original["id"]
    assert final["slides"] == before["slides"] and final["notes"] == after["notes"]
    assert all(branch.get(k) == original.get(k) for k in ["question", "page", "time", "note"])
    ref, = branch["refs"]
    assert ref["kind"] == "笔记" and ref["note"] == note["id"] and ref["quote"] == NOTE
    if phone:
        a.close()
        child = a.top.locator(".item-row").filter(has_text="再问原题 · 原句答疑")
        expect(child).to_have_count(1)
        a.shot("phone-branch")
        child.tap()
    a.top.locator(".cite").click()
    expect(a.top.locator(".citation-context mark")).to_have_text(NOTE)
    a.shot(prefix + "source")
    a.tap("回到笔记", a.top)
    expect(a.l(".highlight-note")).to_contain_text(NOTE)
    expect(a.l(".highlight-note")).to_have_id("note-" + note["id"])
    expect(a.l(".highlight-note")).to_be_in_viewport()
    if a.output:
        # Capture the existing two-second focus ring before disabling animations.
        a.page.screenshot(path=a.output / (prefix + "focus.png"))
    a.shot(prefix + "return")
    print("PASS", prefix, original["mode"], "→", branch["mode"], "P" + str(ref["page"] + 1),
          ref["time"], ref["kind"], ref["quote"], flush=True)


def already_pending(a, folder):
    path = folder / "读书会地点.md"
    path.write_text(SOURCE, encoding="utf-8")
    a.enter(path)
    a.tap("记一笔")
    a.tap("我的疑问", a.top)
    a.top.locator("textarea").first.fill(QUESTION)
    a.tap("保存笔记", a.top)
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(QUESTION)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("资料不足", timeout=95000)
    expect(a.l(".thread .cite")).to_have_count(0)
    expect(a.b("记为疑问")).to_have_count(0)
    before = snapshot(a)
    assert len(before["notes"]) == 1 and before["history"][0]["refs"] == []
    a.tap("查看疑问")
    expect(a.top).to_contain_text(QUESTION)
    a.close()
    assert snapshot(a) == before
    print("PASS existing question is neither evidence nor duplicated", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4211)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--case", choices=["desktop", "phone", "pending"])
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mindgap-gap-") as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for name, width, height in (("desktop", 1400, 920), ("phone", 340, 780), ("pending", 1400, 920)):
            if args.case and name != args.case:
                continue
            a = App(browser, args.port, args.output, width, height)
            try:
                if name == "pending":
                    already_pending(a, Path(folder))
                else:
                    run(a, Path(folder), name == "phone")
                assert not a.failures, a.failures
            except Exception:
                print(a.l("body").inner_text()[-1400:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-" + name + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
