"""Two isolated Chrome profiles on local Vite, offline WebRTC, synthetic lessons and audio."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from position_smoke import Side, pair


class Device(Side):
    def prepare(self):
        self.p.evaluate("""async () => {
            const loaded = performance.getEntriesByType('resource')
                .find(r => new URL(r.name).pathname === '/src/link/session.ts');
            const peer = await import(loaded.name);
            test.peer = peer; test.state = peer.useLink.getState;
            test.sql = () => test.vault.getLesson('demo-sql');
            const now = Date.now;
            test.offset = 0;
            Date.now = () => now() + test.offset;
        }""")

    def mark(self, star=False):
        self.click("记重点 星标笔记" if star else "没跟上 课后回听")
        self.p.wait_for_function("test.state().recentMark && test.state().recentMark.key !== test.old")
        self.dlg.get_by_role("button", name="补一句", exact=True).wait_for()
        self.p.evaluate("test.old = test.state().recentMark.key")

    def send(self, text, capture=False):
        self.click("补一句")
        expect(self.dlg.get_by_role("button", name="发送补充", exact=True)).to_be_disabled()
        self.dlg.locator("textarea").fill(text)
        if capture:
            self.picture("write")
        self.click("发送补充")
        expect(self.dlg).to_contain_text("补充待对方接收")

    def receive(self, text):
        self.dlg.get_by_role("button", name="接收并查看补充", exact=True).wait_for()
        expect(self.dlg).not_to_contain_text(text)
        self.click("接收并查看补充")
        expect(self.dlg.locator(".mark-arrived")).to_contain_text(text)

    def latest(self):
        return self.p.evaluate("async () => {await test.vault.flush(); return test.sql().notes.at(-1)}")

    def replay(self):
        self.p.evaluate("test.peer.link().addLine('旧请求', test.old)")
        self.p.wait_for_function("test.state().to?.state === 'failed'")

    def toggle(self):
        self.dlg.locator(".peer-stamp .toggle").click()


def exercise(a, b):
    a.p.locator(".cover-title").click()
    a.p.locator(".example-slide").first.wait_for()
    pair(a, b)
    for side in (a, b):
        side.prepare()
    a.p.evaluate("test.media.seek(26.123456, 2)")
    b.click("随堂按键")
    b.click("没跟上 课后回听")
    expect(a.dlg).to_contain_text("确认标记")
    expect(b.dlg).not_to_contain_text("补一句")
    a.click("拒绝接收")
    expect(b.dlg).to_contain_text("对方未接受标记")
    expect(b.dlg).not_to_contain_text("补一句")
    a.toggle()
    b.mark()
    before = a.latest()
    assert before["pinnedPage"] == 2 and before["time"] == 26.123456
    expect(b.dlg).to_contain_text("对方已标记 · P3 · 00:26")
    expect(b.dlg).not_to_contain_text("聚合与分组")
    expect(b.dlg).not_to_contain_text(before["text"])
    b.picture("pad", True)
    a.click("关闭")
    a.p.get_by_role("button", name="下一页", exact=True).first.click()
    a.p.wait_for_function("test.media.player().page === 3")
    line = "为什么不是两门课？"
    b.send(line, True)
    a.open()
    expect(a.dlg).to_contain_text("接收并查看补充")
    assert not a.p.evaluate("test.state().inbox.length")
    assert a.latest() == before
    a.picture("consent", True)
    a.receive(line)
    expect(b.dlg).to_contain_text("补充已送达，尚未确认保存")
    expect(a.dlg).to_contain_text("聚合与分组 · P3 · 00:26.123")
    expect(a.dlg).to_contain_text(before["text"])
    assert a.latest() == before
    b.picture("delivered")
    a.picture("preview", True)
    a.dlg.get_by_role("button", name="补到原标记", exact=True).evaluate("e => { e.click(); e.click(); }")
    expect(b.dlg).to_contain_text("对方已补到原标记")
    expect(a.dlg).to_contain_text("已补到原标记 · P3 · 00:26")
    b.picture("stored")
    saved = a.latest()
    assert saved == {**before, "text": before["text"] + "\n" + line, "updated": saved["updated"]}
    assert not a.p.evaluate("test.state().inbox.length")
    b.replay()
    assert a.latest() == saved
    print("PASS fixed-mark grant excludes text; exact P3/26.123456 after P4, review, double tap, replay", flush=True)

    b.mark(True)
    first = a.latest()
    b.send("关键条件是去重。")
    a.receive("关键条件是去重。")
    expect(b.dlg).to_contain_text("补充已送达")
    a.p.evaluate("test.media.seek(14.375, 1)")
    b.mark()
    second = a.latest()
    a.dlg.locator(".item-row").filter(has_text="标记补充").first.click()
    expect(a.dlg).to_contain_text("关键条件是去重。")
    a.click("补到原标记")
    expect(a.dlg).to_contain_text("标记直入本课")
    assert a.latest() == second
    memo = a.p.evaluate("id => test.sql().notes.find(n => n.id === id)", first["id"])
    assert memo["star"] and memo["text"] == first["text"] + "\n关键条件是去重。"
    expect(b.dlg).not_to_contain_text("对方已补到原标记")
    b.send("不接收这条")
    a.click("拒绝接收")
    expect(b.dlg).to_contain_text("对方未接收补充")
    b.replay()
    assert a.latest() == second
    b.mark()
    b.send("先不发了")
    expect(a.dlg).to_contain_text("接收并查看补充")
    b.click("取消发送")
    expect(b.dlg).to_contain_text("补充已取消")
    expect(a.dlg).not_to_contain_text("接收并查看补充")
    b.replay()
    assert not a.p.evaluate("test.state().inbox.length")
    b.mark()
    b.p.evaluate("test.prior = test.old")
    b.mark()
    b.p.evaluate("test.old = test.prior")
    b.replay()
    assert not a.p.evaluate("test.state().inbox.length")
    print("PASS prior inbox item still points to its own star; separate receipt, refusal, cancel and replaced token", flush=True)

    for action in ("edit", "delete", "expiry", "switch"):
        b.mark()
        pending = a.latest()
        text = "别写入：" + action
        b.send(text)
        a.receive(text)
        expect(b.dlg).to_contain_text("补充已送达")
        if action == "edit":
            a.p.evaluate("test.vault.change('demo-sql', l => { l.notes.at(-1).text = '本机已编辑'; })")
            assert a.latest()["text"] == "本机已编辑"
        elif action == "delete":
            a.p.evaluate("test.vault.change('demo-sql', l => { l.notes.pop(); })")
            assert a.latest()["id"] != pending["id"]
        elif action == "expiry":
            a.p.evaluate("test.offset += 301000; test.vault.change('demo-sql', l => { l.pos += .01; })")
        else:
            a.p.evaluate("""() => {
                test.vault.update(w => { w.active = 'demo-calc'; });
                test.vault.update(w => { w.active = 'demo-sql'; });
            }""")
            assert not a.p.evaluate("test.state().markTarget")
        expect(a.dlg).to_contain_text("不能补入")
        expect(a.dlg).not_to_contain_text("补到原标记")
        assert not a.p.evaluate("t => test.sql().notes.some(n => n.text.includes(t))", text)
        if action == "edit":
            a.picture("changed")
        a.click("移除补充")
        a.click("移出")
        a.p.wait_for_function("!test.state().inbox.length")
    print("PASS manual edits, deletion, expiry and switch away/back prevent writes", flush=True)

    a.toggle()
    b.mark()
    b.send("断开后不再保存")
    a.receive("断开后不再保存")
    expect(b.dlg).to_contain_text("补充已送达")
    a.click("断开")
    b.p.wait_for_function("test.state().stage !== 'ready'")
    expect(b.dlg).to_contain_text("原连接已结束")
    assert not a.p.evaluate("test.state().inbox.length || test.state().markTargets.length")
    b.click("关闭")
    for side in (a, b):
        side.click("关闭")
        side.p.evaluate("test.offset = 0")
    pair(a, b)
    b.replay()
    assert not a.p.evaluate("test.state().inbox.length")
    print("PASS disconnect erases pending text; no reuse after reconnect", flush=True)

    a.click("关闭")
    a.p.evaluate("""async () => {
        const {newLesson} = await import('/src/core/model.ts');
        const {openLesson} = await import('/src/core/open.ts');
        const l = newLesson('物理', '板书实录', [{title:'速度', text:''}, {title:'路程', text:''}],
            'iris', '2026-12-01');
        l.id = 'synthetic-recording';
        test.vault.update(w => { w.lessons.unshift(l); });
        openLesson(l.id);
    }""")
    a.p.wait_for_function("test.media.player().id === 'synthetic-recording'")
    a.p.evaluate("test.media.startTake('synthetic-recording')")
    a.p.wait_for_function("test.media.player().time > 4.4")
    a.open()
    b.click("随堂按键")
    b.click("没跟上 课后回听")
    a.click("确认标记")
    expect(b.dlg).to_contain_text("补一句")
    at = a.p.evaluate("test.vault.getLesson('synthetic-recording').notes.at(-1).time")
    assert at > 0 and at != round(at)
    a.p.evaluate("test.media.goPage(1)")
    a.p.wait_for_function("test.media.player().page === 1")
    b.send("速度的单位呢？")
    a.receive("速度的单位呢？")
    a.click("补到原标记")
    expect(b.dlg).to_contain_text("对方已补到原标记")
    recorded = a.p.evaluate("test.vault.getLesson('synthetic-recording').notes.at(-1)")
    assert recorded["pinnedPage"] == 0 and recorded["time"] == at and recorded["text"].endswith("速度的单位呢？")
    b.click("没跟上 课后回听")
    a.click("确认标记")
    expect(b.dlg).to_contain_text("补一句")
    b.send("录音已结束")
    a.receive("录音已结束")
    a.p.evaluate("test.media.finishTake()")
    expect(a.dlg).to_contain_text("不能补入")
    print("PASS fake-mic rewind and page turn at", at, "seconds; recording rollover", flush=True)
    a.p.reload()
    a.p.locator(".cover-title").wait_for()
    assert a.p.evaluate("""async id => {
        const src = performance.getEntriesByType('resource')
            .find(r => new URL(r.name).pathname === '/src/core/vault.ts');
        return (await import(src.name)).getLesson('demo-sql').notes.find(n => n.id === id);
    }""", saved["id"]) == saved
    assert not (a.errors or b.errors), (a.errors, b.errors)
    print("PASS original note persisted exactly once after reload", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    base = f"http://127.0.0.1:{options.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        ])
        try:
            exercise(Device(browser, base, 1366, options.output), Device(browser, base, 360, options.output))
        finally:
            browser.close()
