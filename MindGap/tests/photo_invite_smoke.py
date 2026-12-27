"""Real offline WebRTC on local Vite. Two isolated Chrome profiles, synthetic board and audio only."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from position_smoke import Side, pair


class Device(Side):
    def prepare(self, png):
        self.choices = []
        self.p.on("filechooser", lambda event: self.choices.append(event))
        self.picture_file = {"name": "板书.png", "mimeType": "image/png", "buffer": png + b"CAMERA-MARK"}
        self.p.evaluate("""async () => {
            const peer = await import(performance.getEntriesByType('resource')
                .find(r => new URL(r.name).pathname === '/src/link/session.ts').name);
            test.peer = peer; test.state = peer.useLink.getState;
            test.offset = 0;
            const now = Date.now;
            Date.now = () => now() + test.offset;
            test.shots = () => test.vault.data().lessons.flatMap(l =>
                l.notes.filter(n => n.type === 'photo').map(n => [l.id,n.pinnedPage,n.time]));
        }""")

    def choose(self, action):
        with self.p.expect_file_chooser() as event:
            self.click(action)
        chooser = event.value
        capture = chooser.element.get_attribute("capture")
        assert capture == ("environment" if action == "拍照传送" else None)
        return chooser

    def send(self, action):
        self.choose(action).set_files(self.picture_file)

    def discard(self):
        expect(self.dlg).to_contain_text("原图已暂存")
        self.click("放弃")
        self.click("确认放弃")
        self.p.wait_for_function("!test.state().photoDraft")

    def seek(self, page, seconds):
        self.p.evaluate("([p,s]) => test.media.seek(s,p)", [page - 1, seconds])

    def shots(self, expected):
        self.p.wait_for_function("n => test.shots().length >= n", arg=len(expected))
        saved = self.p.evaluate("async () => { await test.vault.flush(); return test.shots(); }")
        assert saved == expected, saved

    def toggle(self):
        self.dlg.locator(".peer-direct .toggle").click()

    def replay(self):
        self.p.evaluate("""async () => {
            const photo = new File(['stale'], 'old.png', {type:'image/png'});
            await test.peer.link().replyPhoto(photo, test.old);
        }""")
        self.p.wait_for_function("test.state().to?.state === 'failed'")


def invite(a, b, replace=False):
    # Advance only the synthetic wall clock, not WebRTC or media clocks.
    for device in (a, b):
        device.p.evaluate("test.offset += 6000")
    count = len(b.choices)
    b.p.evaluate("test.prior = test.state().asked")
    a.click("在此重新邀请" if replace else "请手机拍照")
    b.p.wait_for_function("test.state().asked?.anchored && test.state().asked !== test.prior")
    expect(b.dlg).to_contain_text("对方希望你拍张课堂照片")
    assert len(b.choices) == count
    b.p.evaluate("test.old = test.state().asked.id")


def exercise(a, b):
    a.p.locator(".cover-title").click()
    slide = a.p.locator(".example-slide").first
    slide.wait_for()
    png = slide.screenshot(animations="disabled")
    for device in (a, b):
        device.prepare(png)
    pair(a, b)
    a.seek(3, 26.123456)
    invite(a, b)
    expect(a.dlg).to_contain_text("等待回图 · P3 · 00:26")
    expect(b.dlg).not_to_contain_text("聚合与分组")
    a.picture("invite")
    b.picture("reply")
    a.click("关闭")
    a.p.get_by_role("button", name="下一页", exact=True).first.click()
    a.p.wait_for_function("test.media.player().page === 3")
    b.send("拍照传送")
    a.open()
    expect(a.dlg).to_contain_text("邀请时 · 聚合与分组 · P3 · 00:26")
    a.shots([])
    a.click("接收课堂照片")
    expect(b.dlg).to_contain_text("已送达对方收件箱")
    b.picture("delivered")
    a.click("查看")
    a.shots([])
    assert a.p.evaluate("""async () => {
        const {file} = test.state().inbox[0];
        return !(await file.text()).includes('CAMERA-MARK');
    }""")
    a.picture("manual")
    a.dlg.get_by_role("button").filter(has_text="放入当前课堂").first.click()
    expect(a.dlg.locator(".photo-position")).to_contain_text("邀请时 · P3 · 00:26")
    expect(a.dlg.locator("select")).to_have_value("2")
    a.picture("pinned")
    a.click("保存笔记")
    saved = [["demo-sql", 2, 26.123456]]
    a.shots(saved)
    a.p.locator(".note-form-img").wait_for(state="hidden")
    a.click("关闭")
    print("PASS consent, metadata stripping, exact original page and fractional time on manual save", flush=True)

    a.toggle()
    a.seek(2, 14.125)
    invite(a, b)
    a.seek(4, 44.75)
    b.send("传送照片")
    expect(a.dlg).to_contain_text("已存入课堂 · P4 · 00:44")
    expect(a.dlg).to_contain_text("收到请求时 · 聚合与分组")
    expect(a.dlg).to_contain_text("等待回图 · P2 · 00:14")
    saved.append(["demo-sql", 3, 44.75])
    a.shots(saved)
    b.send("相册回图")
    expect(a.dlg).to_contain_text("已存入课堂 · P2 · 00:14")
    expect(a.dlg).to_contain_text("邀请时 · 聚合与分组")
    saved.append(["demo-sql", 1, 14.125])
    a.shots(saved)
    a.picture("saved")
    a.click("查看笔记")
    expect(a.dlg).to_contain_text("回到 P2")
    a.click("关闭")
    b.replay()
    a.shots(saved)
    print("PASS ordinary album vs invitation reply, durable receipt, replay rejected", flush=True)

    invite(a, b)
    b.click("忽略")
    a.p.wait_for_function("!test.state().invite")
    b.replay()
    invite(a, b)
    old_picker = b.choose("拍照传送")
    a.seek(3, 29)
    invite(a, b, replace=True)
    old_picker.set_files(b.picture_file)
    expect(b.p.locator("body")).to_contain_text("照片未发送")
    assert b.p.evaluate("test.state().asked.id === test.old")
    a.click("取消拍照邀请")
    b.p.wait_for_function("!test.state().asked")
    b.discard()
    b.replay()
    invite(a, b)
    a.p.evaluate("test.offset += 181000")
    b.replay()
    a.shots(saved)
    print("PASS ignored, replaced during capture, cancelled and expired invitations", flush=True)

    invite(a, b)
    a.toggle()
    a.toggle()
    b.send("拍照传送")
    a.click("拒绝接收")
    expect(b.dlg).to_contain_text("已拒绝")
    b.discard()
    b.replay()
    a.shots(saved)
    # Pause the real receiving decoder while the previous grant is revoked.
    a.p.evaluate("""() => {
        const decode = window.createImageBitmap;
        window.createImageBitmap = (...args) => new Promise(resolve => {
            test.resume = () => { window.createImageBitmap = decode; resolve(decode(...args)); };
        });
    }""")
    invite(a, b)
    b.send("拍照传送")
    a.p.wait_for_function("!!test.resume")
    a.toggle()
    a.toggle()
    a.p.evaluate("test.resume()")
    expect(a.p.locator("body")).to_contain_text("照片仍在收件箱")
    a.shots(saved)
    a.click("查看")
    a.p.evaluate("test.vault.change('demo-sql', l => {l.slides[2].text = '替换的课件';})")
    expect(a.dlg).to_contain_text("无法放回邀请位置")
    expect(a.dlg).not_to_contain_text("放入当前课堂")
    a.picture("replaced-page")
    a.click("关闭")
    invite(a, b)
    a.p.evaluate("""() => {
        test.vault.update(w => { w.active = 'demo-calc'; });
        test.vault.update(w => { w.active = 'demo-sql'; });
    }""")
    b.p.wait_for_function("!test.state().asked")
    assert not a.p.evaluate("test.state().cameraTarget")
    b.replay()
    a.shots(saved)
    print("PASS refusal, re-authorization before/during receive, replaced page, class ABA", flush=True)

    invite(a, b)
    stale = b.choose("拍照传送")
    a.click("断开")
    b.p.wait_for_function("test.state().stage !== 'ready'")
    for device in (a, b):
        device.click("关闭")
        # The expired-invitation fixture advanced just the receiver; real Wi-Fi
        # signals require clocks within a minute of each other for a fresh pair.
        device.p.evaluate("test.offset = 0")
    pair(a, b)
    stale.set_files(b.picture_file)
    expect(b.p.locator("body")).to_contain_text("连接已改变")
    assert not b.p.evaluate("!!test.state().to")
    assert not a.p.evaluate("!!test.state().from")
    b.discard()
    print("PASS no forwarding to a new peer after reconnection", flush=True)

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
    a.p.wait_for_function("test.media.player().time > 1")
    a.open()
    a.toggle()
    invite(a, b)
    at = a.p.evaluate("test.state().invite.spot.time")
    a.click("关闭")
    a.p.evaluate("test.media.goPage(1)")
    a.p.wait_for_function("test.media.player().page === 1")
    b.send("拍照传送")
    saved.insert(0, ["synthetic-recording", 0, at])
    a.shots(saved)
    a.open()
    expect(a.dlg).to_contain_text("已存入课堂 · P1")
    a.picture("recording")
    invite(a, b)
    a.p.evaluate("test.media.finishTake()")
    b.p.wait_for_function("!test.state().asked")
    b.replay()
    a.shots(saved)
    print("PASS fake-mic live recording, page turn, original time", at, "and recording rollover", flush=True)
    assert not (a.errors or b.errors), (a.errors, b.errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--width", type=int, default=390)
    options = parser.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    base = f"http://127.0.0.1:{options.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        ])
        try:
            exercise(Device(browser, base, 1400, options.output), Device(browser, base, options.width, options.output))
        finally:
            browser.close()
