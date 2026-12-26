"""Use two temporary Chrome profiles and a real QR exchange; no camera, no account."""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import sync_playwright, expect

from link_smoke import Side, pair


def exercise(a, b, folder):
    a.l(".cover-title").click()
    a.l(".sql-demo").wait_for()
    pair(a, b, a.opt.case == "offline", folder)
    a.pic("pad-receiver")
    b.click("随堂按键", b.dlg)
    pad = b.dlg.locator(".press-pad")
    b.pic("pad-empty")
    b.click("没跟上 课后回听", pad)
    expect(a.dlg).to_contain_text("确认标记")
    expect(b.dlg).to_contain_text("等待对方确认课堂")
    a.click("拒绝接收", a.dlg)
    expect(b.dlg).to_contain_text("未接受标记")
    expect(b.dlg).to_contain_text("还可请求 59 次")
    expect(pad.locator("button").last).to_be_disabled()
    a.close()
    expect(a.l(".page-notes")).not_to_contain_text("没跟上：重修")
    a.click("设备互联")
    b.click("记重点 星标笔记", pad)
    expect(a.dlg).to_contain_text("放到「聚合与分组」P3 · 00:26")
    a.pic("pad-permission")
    a.close()
    a.click("下一页")
    a.click("设备互联")
    a.click("确认标记", a.dlg)
    expect(b.dlg).to_contain_text("对方已标记 · P3 · 00:26")
    a.click("查看笔记", a.dlg)
    expect(a.dlg).to_contain_text("重点：重修一门课，该怎么数？")
    a.close()
    print("PASS manual decision + original position after flipping", flush=True)

    a.dlg.locator(".peer-stamp .toggle").click()
    a.close()
    b.click("没跟上 课后回听", pad)
    expect(b.dlg).to_contain_text("对方已标记 · P4")
    expect(pad.locator("button").first).to_be_enabled()
    b.pic("pad-saved")
    expect(a.l(".page-notes")).to_contain_text("没跟上：没选课")
    a.pic("pad-question")
    b.close()
    a.click("设备互联")
    b.click("发送便笺", b.dlg)
    b.dlg.locator("textarea").fill("这不是随堂按键")
    b.click("发给对方", b.dlg)
    expect(a.dlg).to_contain_text("接收文字便笺")
    a.click("拒绝接收", a.dlg)
    expect(b.dlg).to_contain_text("已拒绝")
    a.close()
    print("PASS opt-in question saved without opening panel; free text still asks", flush=True)

    a.click("返回")
    a.click("课程资料")
    a.p.get_by_role("button", name=re.compile("导数的几何意义")).first.click()
    a.click("闭卷复习")
    a.click("回到课堂")
    a.click("设备互联")
    expect(a.dlg.locator(".peer-stamp input")).not_to_be_checked()
    b.click("随堂按键", b.dlg)
    b.click("没跟上 课后回听", pad)
    expect(a.dlg).to_contain_text("确认标记")
    a.click("拒绝接收", a.dlg)
    a.click("断开", a.dlg)
    expect(b.dlg).to_contain_text("原连接已结束")
    print("PASS class change revoked permission; stale pad locked", flush=True)
    a.p.reload()
    a.l(".cover-title").wait_for()
    a.click("课程资料")
    a.p.get_by_role("button", name=re.compile("聚合与分组")).first.click()
    a.click("闭卷复习")
    a.click("回到课堂")
    expect(a.l(".page-notes")).to_contain_text("没跟上：没选课")
    a.click("上一页")
    expect(a.l(".page-notes")).to_contain_text("重点：重修一门课")
    print("PASS both notes present after reload", flush=True)
    assert not a.errors and not b.errors, (a.errors, b.errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", choices=["wifi", "bridge", "offline"], default="offline")
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--out", type=Path)
    o = parser.parse_args()
    o.url = "https://icebearhound.github.io/MindGap/" if o.live else f"http://127.0.0.1:{o.port}/"
    if o.out:
        o.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, tempfile.TemporaryDirectory(prefix="mg-keys") as folder:
        left = pw.chromium.launch(channel="chrome", headless=True)
        right = pw.chromium.launch(channel="chrome", headless=True)
        try:
            exercise(Side(left, o), Side(right, o, True), Path(folder))
        finally:
            left.close()
            right.close()
