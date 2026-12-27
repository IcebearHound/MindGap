"""Offline WebRTC with a synthetic camera photo, Android picker stub and two isolated Chrome profiles."""
import argparse
from base64 import b64decode
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

from auto_frame_smoke import fixture
from peer_mobile_smoke import check, size
from photo_rescue_smoke import Android, Device, invite, pair, reconnect

REPLY = "确认回传板面"
SEND = "确认发送板面"


def wire(device, expression):
    """Read a test-origin file (preview, held copy, inbox or saved attachment)."""
    return b64decode(device.p.evaluate("""async () => {
        const file = await (""" + expression + """);
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = reject;
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(file);
        });
    }"""))


def board(b, camera=False, ordinary=False):
    b.click("只发板面")
    if ordinary:
        b.click("另发普通照片")
    b.p.evaluate("markers.length = 0")
    with b.p.expect_file_chooser() as event:
        b.click("拍板书" if camera else "从相册选")
    chooser = event.value
    assert b.p.evaluate("markers") == [{}, "ready", "chooser"]
    assert chooser.element.get_attribute("capture") == ("environment" if camera else None)
    return chooser


def preview(b, label):
    expect(b.dlg.get_by_role("button", name=label, exact=True)).to_be_enabled(timeout=35000)
    raw = wire(b, "fetch(document.querySelector('.peer-board-preview img').src).then(r=>r.blob())")
    assert b"Exif" not in raw and b"SYNTHETIC-CAMERA" not in raw
    assert not Image.open(BytesIO(raw)).getexif()
    return raw


def held(b, expected):
    expect(b.dlg).to_contain_text("板面已暂存")
    expect(b.dlg).not_to_contain_text("原图已暂存")
    assert b.p.evaluate("test.state().photoDraft.boardOnly && test.state().photoDraft.file.name === '板面.jpg'")
    assert wire(b, "test.state().photoDraft.file") == expected


def untouched(a, b):
    assert not b.p.evaluate("!!test.state().to || !!test.state().photoDraft")
    assert not a.p.evaluate("!!test.state().from || !!test.state().inbox.length")


def drag(b, start, end):
    b.click("重画")
    box = b.dlg.locator(".pc-image").bounding_box()
    for point in (start, end):
        b.p.mouse.move(box["x"] + box["width"] * point[0], box["y"] + box["height"] * point[1])
        if point is start:
            b.p.mouse.down()
        else:
            b.p.mouse.up()
    b.click("预览矫正")
    b.click("使用这张")


def two_panels():
    img = Image.new("RGB", (960, 600), "#606673")
    pen = ImageDraw.Draw(img)
    for x in (50, 510):
        pen.rectangle((x, 126, x+400, 406), fill="#fff")
        pen.text((x+50, 170), "A = B + C", fill="#272847", font_size=32)
    out = BytesIO()
    img.save(out, "PNG")
    return {"name": "private.png", "mimeType": "image/png", "buffer": out.getvalue()}


def exercise(a, b, raw):
    assert b"SYNTHETIC-CAMERA" in raw and b"Exif" in raw
    photo = {"name": "private-name.jpg", "mimeType": "image/jpeg", "buffer": raw}
    a.p.locator(".cover-title").click()
    a.p.locator(".example-slide").first.wait_for()
    for device in (a, b):
        device.prepare(b"")
    b.p.evaluate("""() => {
        test.offers = [];
        test.peer.useLink.subscribe((s, previous) => {
            if (s.to?.file && s.to.file !== previous.to?.file) test.offers.push(s.to.file.name);
            if (s.photoDraft && s.photoDraft !== previous.photoDraft)
                test.offers.push(s.photoDraft.boardOnly && s.photoDraft.file.name);
        });
    }""")
    pair(a, b)
    size(b, 320, 568, True)
    check(b, "board-ready", "随堂按键", "拍照传送", "只发板面")
    expect(b.dlg.locator(".peer-stamp .toggle")).to_be_in_viewport(ratio=0.98)
    board(b).set_files(dict(photo, buffer=b"invalid"))
    expect(b.dlg).to_contain_text("照片未发送")
    expect(b.dlg.get_by_role("button", name=SEND)).to_have_count(0)
    b.click("关闭")
    board(b).set_files(two_panels())
    expect(b.dlg.locator(".pc-pick")).to_have_count(2, timeout=24000)
    expect(b.dlg.get_by_role("button", name="预览矫正")).to_be_disabled()
    b.picture("board-choices-320")
    b.click("重新选图")
    expect(b.dlg.get_by_role("button", name="拍板书")).to_be_enabled()
    b.click("关闭")
    untouched(a, b)
    board(b, camera=True).set_files(photo)
    preview(b, SEND)
    check(b, "board-confirm-320", SEND, "调整四角", "取消")
    b.click("取消")
    untouched(a, b)
    print("PASS failed decode and cancelled camera capture never entered sender or recovery", flush=True)

    a.seek(3, 26.123456)
    invite(a, b)
    check(b, "board-invite-320", "只发板面", "相册回图", "拍照传送")
    board(b).set_files(two_panels())
    expect(b.dlg.locator(".pc-pick")).to_have_count(2, timeout=24000)
    b.click("选中边框 2")
    a.click("取消拍照邀请")
    expect(b.dlg).to_contain_text("拍照邀请已失效")
    expect(b.dlg.locator(".pc-image")).to_have_count(0)
    b.click("返回设备互联")
    untouched(a, b)
    invite(a,b)
    old = board(b)
    a.click("取消拍照邀请")
    old.set_files(photo)
    expect(b.dlg).to_contain_text("拍照邀请已失效")
    b.click("返回设备互联")
    invite(a, b)
    board(b).set_files(photo)
    preview(b, REPLY)
    for device in (a, b):
        device.p.evaluate("test.offset += 6000")
    a.click("在此重新邀请")
    expect(b.dlg).to_contain_text("拍照邀请已失效")
    b.click("返回设备互联")
    untouched(a, b)
    assert not b.p.evaluate("test.offers")
    print("PASS cancelled picker and replaced invitation at preview cannot fall back to ordinary", flush=True)

    size(b, 390, 844)
    board(b, camera=True).set_files(photo)
    copy = preview(b, REPLY)
    image = Image.open(BytesIO(copy))
    w, h = image.size
    assert 1.60 < w / h < 1.95 and w < 800 and h < 500, image.size
    # All four registration dots are retained. The neighbouring bulletin and desks are outside.
    for u, v, colour in [(0.04, 0.065, (250, 64, 84)), (0.96, 0.065, (60, 187, 255)),
                         (0.96, 0.935, (255, 162, 30)), (0.04, 0.935, (151, 101, 255))]:
        pixel = image.getpixel((round(w * u), round(h * v)))
        assert max(abs(a - b) for a, b in zip(pixel, colour)) < 35
    check(b, "board-confirm", REPLY, "核对取景", "取消")
    b.click("对照原图")
    expect(b.dlg.locator(".board-mask")).to_be_visible()
    b.picture("board-boundary")
    b.click("关闭")
    size(b, 740, 360)
    check(b, "board-landscape", REPLY, "调整四角", "取消", "核对取景")
    size(b, 390, 844)
    a.seek(4, 44.75)
    untouched(a, b)
    b.click(REPLY)
    expect(a.dlg).to_contain_text("邀请时 · 聚合与分组 · P3 · 00:26")
    assert a.p.evaluate("test.state().from.file.name === '板面.jpg' && !!test.state().from.file.photoFor")
    assert a.p.evaluate("test.state().from.bytes === 0 && !test.state().inbox.length")
    a.click("接收课堂照片")
    b.p.wait_for_function("test.state().to?.state === 'delivered' && !test.state().photoDraft")
    assert wire(a, "test.state().inbox[0].file") == copy
    assert a.p.evaluate("test.state().inbox[0].spot.time") == 26.123456
    print("PASS invited camera: receiver gets preview bytes, generic name, no EXIF, P3 @ 26.123456", image.size, flush=True)

    a.toggle()
    a.seek(2, 14.125)
    invite(a, b)
    board(b, ordinary=True).set_files(photo)
    copy = preview(b, SEND)
    a.seek(4, 44.75)
    b.click(SEND)
    saved = [["demo-sql", 3, 44.75]]
    a.shots(saved)
    assert a.p.evaluate("!!test.state().invite && !test.state().from.file.photoFor")
    board(b).set_files(photo)
    preview(b, REPLY)
    b.click("调整四角")
    b.dlg.locator(".pc-image").wait_for()
    expect(b.dlg.get_by_role("button", name="全图")).to_have_count(0)
    b.dlg.get_by_role("button", name="左上角").press("Shift+ArrowRight")
    b.click("旋转")
    b.click("预览矫正")
    b.click("使用这张")
    manual = preview(b, REPLY)
    assert manual != copy
    b.click("核对取景")
    b.click("原图选区")
    mask = b.dlg.locator(".board-mask polygon").first
    pts = mask.evaluate("p => [...p.points].map(q=>[q.x,q.y])")
    assert pts[0][0] < pts[1][0] and pts[0][1] < pts[3][1]
    b.click("关闭")
    b.click(REPLY)
    saved.append(["demo-sql", 1, 14.125])
    a.shots(saved)
    assert wire(a, """test.vault.readFile(test.vault.getLesson('demo-sql').notes
                    .find(n=>n.type==='photo' && n.time===14.125).file)""") == manual
    a.toggle()
    print("PASS separate ordinary album vs invited album, manual rotation and exact auto-saved bytes", flush=True)

    size(b, 360, 740)
    board(b).set_files(two_panels())
    expect(b.dlg.locator(".pc-pick")).to_have_count(2, timeout=24000)
    expect(b.dlg.get_by_role("button", name=SEND)).to_have_count(0)
    b.picture("board-ambiguous")
    b.dlg.locator(".pc-image").wait_for()
    preview_action = b.dlg.get_by_role("button", name="预览矫正")
    expect(preview_action).to_be_disabled()
    b.click("选中边框 2")
    expect(preview_action).to_be_enabled()
    b.click("旋转")
    b.click("撤销找框")
    expect(preview_action).to_be_disabled()
    b.click("复位")
    expect(preview_action).to_be_disabled()
    drag(b, (0.003, 0.003), (1.01, 1.01))
    expect(b.dlg).to_contain_text("选区接近全图")
    b.click("继续调整")
    drag(b, (0.07, 0.23), (0.45, 0.64))
    manual = preview(b, SEND)
    b.click(SEND)
    a.click("拒绝接收")
    held(b, manual)
    check(b, "board-declined", "另存板面", "预览", "放弃")
    b.click("发普通照片")
    expect(b.dlg).to_contain_text("只重发暂存的板面")
    b.click("确认发送")
    b.click("取消传送")
    held(b, manual)
    invite(a, b)
    b.click("回复当前邀请")
    b.click("确认回图")
    a.click("接收课堂照片")
    b.p.wait_for_function("test.state().to?.state === 'delivered' && !test.state().photoDraft")
    assert wire(a, "test.state().inbox[0].file") == manual
    print("PASS ambiguous manual crop, full-frame refusal, decline, cancel and retry never retain source", flush=True)

    invite(a, b)
    board(b).set_files(photo)
    copy = preview(b, REPLY)
    # Expire only after confirmation, between the two session guards.
    b.p.evaluate("""() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function() {
            if (this.name === '板面.jpg') {
                File.prototype.arrayBuffer = read;
                test.offset += 181000;
            }
            return read.call(this);
        };
    }""")
    b.click(REPLY)
    held(b, copy)
    assert b.p.evaluate("test.state().photoDraft.reason === 'unsent'")
    assert a.p.evaluate("!!test.state().invite")
    b.click("放弃")
    b.click("确认放弃")
    a.click("取消拍照邀请")
    b.p.wait_for_function("!test.state().asked")
    for device in (a, b):
        device.p.evaluate("test.offset = 0")
    board(b).set_files(photo)
    copy = preview(b, SEND)
    b.click(SEND)
    a.p.wait_for_function("test.state().from?.state === 'waiting'")
    a.click("断开")
    a.click("断开")
    held(b, copy)
    assert b.p.evaluate("test.state().stage === 'error' && !test.state().pairId")
    reconnect(a, b)
    b.click("发普通照片")
    expect(b.dlg).to_contain_text("连接已改变")
    assert not a.p.evaluate("!!test.state().from")
    b.click("确认发送")
    a.click("接收课堂照片")
    b.p.wait_for_function("test.state().to?.state === 'delivered' && !test.state().photoDraft")
    assert wire(a, "test.state().inbox[0].file") == copy
    assert set(b.p.evaluate("test.offers")) == {"板面.jpg"}
    print("PASS timeout, disconnect, explicit retry on new pairing", flush=True)

    # The private action is opt-in per picture. Direct sending still needs
    # just one picker and sends the full, metadata-cleaned photograph.
    for action in ["传送照片", "拍照传送"]:
        invited = action == "拍照传送"
        if invited:
            invite(a, b)
        b.choose(action).set_files(photo)
        a.p.wait_for_function("test.state().from?.state === 'waiting'")
        assert a.p.evaluate("!!test.state().from.file.photoFor") == invited
        assert a.p.evaluate("test.state().from.file.name") == photo["name"]
        a.click("接收课堂照片")
        b.p.wait_for_function("test.state().to?.state === 'delivered' && !test.state().photoDraft")
        full = wire(a, "test.state().inbox[0].file")
        assert Image.open(BytesIO(full)).size == (1920, 1200)
        assert b"Exif" not in full and b"SYNTHETIC-CAMERA" not in full
    print("PASS default ordinary album and invited camera still send full pictures in one step", flush=True)
    received = a.p.evaluate("test.state().inbox.length")
    assert received > 0
    b.click("断开")
    a.p.wait_for_function("test.state().stage !== 'ready'")
    for d in (a, b):
        assert d.p.evaluate("test.state().stage === 'idle' && !test.state().pairId && !test.state().status")
        expect(d.dlg.locator(".error-line")).to_have_count(0)
    assert a.p.evaluate("test.state().inbox.length") == received
    print("PASS intentional disconnect returns both peers to idle and keeps the received pictures", flush=True)
    assert not (a.errors or b.errors), (a.errors, b.errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    url = f"http://127.0.0.1:{args.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=["--disable-gpu"])
        try:
            fixture_page = browser.new_page()
            jpeg, _ = fixture(fixture_page, "clutter")
            fixture_page.context.close()
            exercise(Device(browser, url, 1400, args.output),
                     Device(Android(browser), url, 360, args.output), b64decode(jpeg))
        finally:
            browser.close()
