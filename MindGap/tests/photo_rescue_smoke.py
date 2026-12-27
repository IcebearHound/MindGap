"""Local Vite, offline WebRTC. One Android bridge stub, no real camera or file picker."""
import argparse
from base64 import b64decode
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from photo_invite_smoke import Device, invite, pair


class Android:
    def __init__(self, browser):
        self.browser = browser

    def new_page(self, **kwargs):
        p = self.browser.new_page(**kwargs)
        p.add_init_script("""{
            window.markers = [];
            window.exports = [];
            window.MindGapNative = {postMessage(raw) {
                const {id, op, data} = JSON.parse(raw);
                const reply = (ok=true, data={}) =>
                    dispatchEvent(new CustomEvent('mindgap-native', {detail:{ok, id, data}}));
                if (op === 'link.pick') {
                    markers.push(data);
                    const mode = window.pickMode;
                    if (mode === 'timeout') return;
                    setTimeout(() => {
                        markers.push(mode || 'ready');
                        reply(mode !== 'old');
                    }, 50);
                    return;
                }
                if (op === 'export.begin') return reply(true, {token: 'test'});
                if (op === 'export.chunk') exports.push(data.base64);
                reply();
            }};
            document.addEventListener('click', e => {
                if (e.target.type === 'file') markers.push('chooser');
            }, true);
        }""")
        return p


def pick(b, label, mode="ready"):
    b.p.evaluate("mode => { window.pickMode = mode; markers.length = 0; }", mode)
    choice = b.choose(label)
    expected = [{}] + ([] if mode == "timeout" else [mode]) + ["chooser"]
    assert b.p.evaluate("markers") == expected
    return choice


def reconnect(a, b):
    for d in (a, b):
        d.p.wait_for_function("test.state().stage !== 'ready'")
        d.click("关闭")
    pair(a, b)
    for d in (a, b):
        assert d.p.evaluate("test.state().stage === 'ready'")
    assert not b.p.evaluate("!!test.state().to")
    assert not a.p.evaluate("!!test.state().from")


def exercise(a, b):
    a.p.locator(".cover-title").click()
    png = a.p.locator(".example-slide").first.screenshot(animations="disabled")
    for d in (a, b):
        d.prepare(png)
    pair(a, b)
    for d in (a, b):
        assert d.p.evaluate("test.state().stage === 'ready'")
    camera = pick(b, "拍照传送")
    a.click("断开")
    b.p.wait_for_function("test.state().stage !== 'ready'")
    assert b.p.evaluate("test.state().stage === 'idle' && !test.state().pairId && !test.state().status")
    camera.set_files(b.picture_file)
    expect(b.dlg).to_contain_text("原图已暂存")
    expect(b.dlg.locator("img")).to_have_count(0)
    expect(b.dlg.locator("[name=pair-code]")).to_have_count(0)
    b.click("预览")
    b.dlg.locator(".note-image").wait_for()
    b.click("关闭")
    b.click("另存原图")
    expect(b.dlg).to_contain_text("拍摄地点")
    b.click("另存原图")
    b.p.wait_for_function("exports.length > 0")
    assert b"".join(map(b64decode, b.p.evaluate("exports"))) == b.picture_file["buffer"]
    b.shots([])
    b.picture("camera-return")
    reconnect(a, b)
    b.click("发普通照片")
    expect(b.dlg).to_contain_text("连接已改变")
    assert not a.p.evaluate("!!test.state().from")
    a.click("断开")
    b.p.wait_for_function("test.state().stage !== 'ready'")
    b.click("确认发送")
    expect(b.dlg.locator(".error-line")).to_contain_text("连接已改变")
    b.click("关闭")
    reconnect(a, b)
    print("PASS disconnected picker, private preview, original export, stale pair confirmation", flush=True)

    invite(a, b)
    b.click("回复当前邀请")
    # Replace the invitation while the user is reading the confirmation.
    for d in (a, b):
        d.p.evaluate("test.offset += 6000")
    a.click("在此重新邀请")
    b.p.wait_for_function("test.state().asked && test.state().asked.id !== test.old")
    b.click("确认回图")
    expect(b.p.locator("body")).to_contain_text("拍照邀请已失效")
    assert not b.p.evaluate("!!test.state().to")
    b.click("收起提示")
    b.picture("new-invitation")
    b.click("发普通照片")
    expect(b.dlg).to_contain_text("不绑定邀请")
    b.picture("confirm-ordinary")
    b.click("确认发送")
    a.p.wait_for_function("test.state().from?.state === 'waiting'")
    assert a.p.evaluate("!test.state().from.file.photoFor && !!test.state().invite")
    a.click("拒绝接收")
    expect(b.dlg).to_contain_text("对方已拒绝")
    expect(b.dlg.get_by_role("button", name="传送照片", exact=True)).to_be_disabled()
    b.click("回复当前邀请")
    b.picture("confirm-reply")
    b.click("确认回图")
    a.p.wait_for_function("test.state().from?.state === 'waiting'")
    assert a.p.evaluate("test.state().from.file.photoFor") == b.p.evaluate("test.state().to.file.photoFor")
    assert a.p.evaluate("!!test.state().from.file.photoFor && !test.state().invite")
    a.click("接收课堂照片")
    b.p.wait_for_function("test.state().to?.state === 'delivered' && !test.state().photoDraft")
    assert a.p.evaluate("async () => !(await test.state().inbox[0].file.text()).includes('CAMERA-MARK')")
    print("PASS current invitation vs ordinary retry, refusal, cleaned delivery and release", flush=True)

    pick(b, "发送文件", "old").set_files(b.picture_file)
    a.click("拒绝接收")
    b.p.wait_for_function("test.state().to?.state === 'declined'")
    assert not b.p.evaluate("!!test.state().photoDraft")
    pick(b, "传送照片", "timeout").set_files(b.picture_file)
    b.click("取消传送")
    b.discard()
    for action in ("相册回图", "拍照传送"):
        invite(a, b)
        pick(b, action).set_files(b.picture_file)
        a.click("接收课堂照片")
        b.p.wait_for_function("test.state().to?.state === 'delivered' && !test.state().photoDraft")
    a.send("传送照片")
    b.click("拒绝接收")
    expect(a.dlg).to_contain_text("原图已暂存")
    a.p.locator(".toast").wait_for(state="hidden")
    a.picture("declined")
    a.click("另存原图")
    with a.p.expect_download() as event:
        a.click("另存原图")
    assert event.value.path().read_bytes() == a.picture_file["buffer"]
    a.discard()
    print("PASS Android chooser order, legacy/timeout fallback, cancellation and desktop save", flush=True)

    pick(b, "传送照片").set_files(dict(b.picture_file, buffer=b"broken-image"))
    expect(b.dlg).to_contain_text("原图已暂存")
    assert not a.p.evaluate("test.state().from?.state === 'waiting'")
    b.discard()
    pick(b, "传送照片").set_files(b.picture_file)
    a.p.wait_for_function("test.state().from?.state === 'waiting'")
    a.click("断开")
    a.click("断开")
    expect(b.dlg).to_contain_text("未确认送达")
    b.shots([])
    b.p.reload(wait_until="domcontentloaded")
    b.p.locator(".cover-title").wait_for()
    b.open()
    expect(b.dlg).not_to_contain_text("原图已暂存")
    assert not (a.errors or b.errors), (a.errors, b.errors)
    print("PASS malformed image, interruption before consent and reload clears original", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--width", type=int, default=360)
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    url = f"http://127.0.0.1:{options.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        try:
            exercise(Device(browser, url, 1400, options.output),
                     Device(Android(browser), url, options.width, options.output))
        finally:
            browser.close()
