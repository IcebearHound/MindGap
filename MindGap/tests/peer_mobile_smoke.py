"""Phone-sized Android bridge stub + desktop Chrome. Local Vite, offline WebRTC and synthetic data."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from photo_rescue_smoke import Android, Device, invite, pick


def size(side, width, height, large=False):
    side.p.set_viewport_size({"width": width, "height": height})
    side.p.evaluate("""large => {
        const root = document.documentElement;
        root.dataset.scale = large ? 'large' : 'normal';
        root.dataset.theme = large ? 'dark' : 'light';
    }""", large)


def check(side, label, *first_screen):
    """The important decision should not require scrolling. Never capture pairing data."""
    side.p.wait_for_timeout(280)
    side.p.evaluate("document.fonts.ready")
    issues = side.dlg.evaluate("""el => [...el.querySelectorAll(
        '.sheet-content,.peer-panel,.peer-start,.peer-actions,.peer-tools,.link-status,.peer-receiving,' +
        '.verify-pin,.code-data,.mg-read-actions,.sync-preview,.press-pad,.mark-last,.segments,button'
    )].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)""")
    assert not issues, (label, issues)
    issues = side.dlg.evaluate("""el => [...el.querySelectorAll(
        '.peer-panel button,.peer-panel label.toggle,.peer-panel summary,.peer-pad button,.peer-review button'
    )].filter(n => n.offsetHeight && (n.offsetHeight < 44 || n.offsetWidth < 44))
      .map(n => [n.className, n.offsetWidth, n.offsetHeight])""")
    assert not issues, (label, issues)
    for name in first_screen:
        control = side.dlg.get_by_role("button", name=name, exact=True)
        expect(control).to_be_in_viewport(ratio=0.98)
    if side.out:
        side.p.screenshot(path=side.out / f"{label}.png", animations="disabled", mask_color="#959aaa", mask=[
            side.p.locator(".local-qr,.code-data textarea,.pair-digits,.verify-pin,[name=pair-code]")
        ])


def exercise(a, b):
    a.p.locator(".cover-title").click()
    png = a.p.locator(".example-slide").first.screenshot(animations="disabled")
    for device in (a, b):
        device.prepare(png)
        device.open()
    size(b, 320, 568, True)
    check(b, "wifi-320", "扫码或输码加入")
    b.p.evaluate("""() => {
        const original = MindGapNative.postMessage;
        MindGapNative.postMessage = raw => {
            const {id, op} = JSON.parse(raw);
            if (op !== "ble.supported") return original(raw);
            dispatchEvent(new CustomEvent("mindgap-native", {detail:{id,ok:true,data:{supported:true}}}));
        };
    }""")
    b.click("蓝牙")
    expect(b.dlg.get_by_role("button", name="等待连接")).to_be_enabled()
    check(b, "bluetooth-320", "等待连接")
    b.click("跨网")
    expect(b.dlg).to_contain_text("Cloudflare 临时转发")
    check(b, "bridge-320", "扫码或输码加入")
    b.click("扫码或输码加入")
    expect(b.dlg.get_by_role("button", name="加入跨网接力")).to_be_disabled()
    check(b, "reader-320", "拍摄二维码", "识别二维码图片")
    b.click("Wi-Fi")
    size(b, 360, 740)
    check(b, "wifi-360", "发起配对", "扫码或输码加入")
    a.dlg.get_by_role("button").filter(has_text="无外网，离线配对").first.click()
    b.click("扫码或输码加入")
    check(b, "reader-360", "拍摄二维码", "识别二维码图片", "加入连接")
    # Exchange only test-origin signals in memory, and check both screens before consenting.
    b.dlg.locator("[name=pair-code]").fill(a.dlg.locator(".code-data textarea").input_value())
    b.click("加入连接")
    response = b.dlg.locator(".code-data textarea").input_value()
    b.dlg.locator(".local-qr img").wait_for()
    check(b, "respond-360", "复制配对码")
    a.dlg.locator("[name=pair-code]").fill(response)
    a.click("核对回应")
    assert a.dlg.locator(".verify-pin").inner_text() == b.dlg.locator(".verify-pin").inner_text()
    check(b, "verify-360", "数字一致，确认连接", "取消配对")
    b.click("数字一致，确认连接")
    expect(b.dlg).to_contain_text("等待另一端确认")
    a.click("数字一致，确认连接")
    for device in (a, b):
        expect(device.dlg).to_contain_text("Wi-Fi 已直连")
        expect(device.dlg.get_by_role("switch").first).not_to_be_checked()
        expect(device.dlg.get_by_role("switch").last).not_to_be_checked()
    check(a, "desktop", "随堂按键", "请手机拍照")
    for width, height, large in [(320, 568, True), (740, 360, False), (390, 844, True), (360, 740, False)]:
        size(b, width, height, large)
        check(b, f"ready-{width}", "随堂按键", "拍照传送")
        if height > width:
            expect(b.dlg.locator(".peer-stamp .toggle")).to_be_in_viewport(ratio=0.98)
    print("PASS pairing choices, confirmation, touch targets, ready layout", flush=True)

    b.click("随堂按键")
    check(b, "pad-360", "没跟上 课后回听", "记重点 星标笔记")
    b.click("没跟上 课后回听")
    a.click("确认标记")
    expect(b.dlg).to_contain_text("对方已标记")
    check(b, "marked-360", "补一句")
    size(b, 320, 568, True)
    check(b, "marked-320", "补一句")
    b.click("关闭")
    size(b, 360, 740)
    invite(a, b)
    check(b, "reply-360", "拍照传送", "相册回图", "忽略")
    pick(b, "拍照传送").set_files(b.picture_file)
    a.click("拒绝接收")
    expect(b.dlg).to_contain_text("原图已暂存")
    invite(a, b)
    for name in ("拍照传送", "相册回图"):
        expect(b.dlg.get_by_role("button", name=name, exact=True)).to_have_count(0)
    expect(b.dlg.get_by_role("button", name="传送照片", exact=True)).to_be_disabled()
    check(b, "recovery-360", "回复当前邀请", "发普通照片", "预览", "另存原图", "放弃")
    b.click("回复当前邀请")
    expect(b.dlg).to_contain_text("可能自动入课")
    check(b, "confirm-360", "确认回图")
    b.click("确认回图")
    a.click("接收课堂照片")
    expect(b.dlg).to_contain_text("已送达对方收件箱")
    check(b, "sent-360", "随堂按键", "拍照传送")
    print("PASS mark, invitation, refusal, held draft and confirmed retry", flush=True)

    size(b, 320, 568, True)
    filename = "实验课堂-" + "longfilename" * 9 + ".txt"
    a.choose("发送文件").set_files({"name": filename, "mimeType": "text/plain", "buffer": b"lesson"})
    expect(b.dlg).to_contain_text("接收文件")
    expect(b.dlg.locator(".peer-transfer").filter(has_text=filename)).to_have_count(1)
    check(b, "file-320", "拒绝接收", "接收文件")
    b.click("接收文件")
    b.click("查看")
    expect(b.dlg).to_contain_text(filename)
    check(b, "inbox-320")
    b.click("关闭")
    size(b, 390, 844)
    a.click("双向同步")
    a.click("发起同步")
    b.click("接收同步资料")
    b.click("核对资料")
    expect(b.dlg).to_contain_text("合并并回传")
    check(b, "sync-390")
    if b.dlg.locator(".conflict").count():
        expect(b.dlg.get_by_role("button", name="合并并回传")).to_be_disabled()
        expect(b.dlg).to_contain_text("覆盖")
        b.click("冲突选本机")
    b.click("合并并回传")
    expect(b.dlg).to_contain_text("合并会更新本机资料")
    b.click("确认回传全部")
    a.click("接收回传结果")
    a.click("核对资料")
    expect(a.dlg).to_contain_text("保存回传结果")
    assert not (a.errors or b.errors), (a.errors, b.errors)
    print("PASS long filename, manual receive and explicit sync review", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    url = f"http://127.0.0.1:{options.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        try:
            exercise(Device(browser, url, 1400, options.output),
                     Device(Android(browser), url, 360, options.output))
        finally:
            browser.close()
