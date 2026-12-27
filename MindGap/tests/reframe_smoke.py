"""Reopen an auto-filed photo, using the real local receiver and OCR in Vite.

Run against npm run dev; no second device, external service or real camera.
"""
import argparse
from base64 import b64encode
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from client_smoke import App, expect, sync_playwright


class Profile:
    """Reuse the app's smoke helpers, but restart Chrome on the same temporary profile."""

    def __init__(self, pw, folder):
        self.chrome = pw.chromium
        self.profile = folder / "chrome"

    def new_page(self, **options):
        context = self.chrome.launch_persistent_context(
            self.profile, channel="chrome", headless=True, **options,
            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
        )
        return context.pages[0]


def sample(context):
    page = context.new_page()
    page.goto(Path(__file__).with_name("photo-fixture.html").resolve().as_uri() + "?clutter")
    with page.expect_download() as event:
        page.locator("#download[download]").click()
    image = event.value.path().read_bytes()
    corners = [(float(x), float(y)) for x, y in re.findall(
        r"\(([\d.]+), ([\d.]+)\)", page.locator("#corners").text_content())]
    page.close()
    assert len(corners) == 4
    return b64encode(image).decode(), corners


def receive(a, folder, image):
    deck = folder / "数据结构.md"
    deck.write_text("# 顺序查找\n逐个比较。\n---\n# 二分查找的边界\n数组必须保持有序。"
                    "如果目标值更大，移动左端点。左右端点重合时，仍有一个元素。", "utf-8")
    a.enter(deck)
    # P1 is deliberately different from both the clock-based page and OCR's P2.
    a.page.evaluate("""async encoded => {
        const {placePhoto, locationNow} = await import('/src/link/classroom.ts');
        const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
        const file = new File([bytes], '远景.jpg', {type:'image/jpeg'});
        await placePhoto(file, 'fixture', {...locationNow(), page:0, time:64.123456}, () => true);
    }""", image)
    a.l(".page-notes .type-photo img").wait_for()
    a.tap("笔记详情", a.l(".page-notes .type-photo"))


def snapshot(a, original):
    return a.page.evaluate("""async encoded => {
        const {data, readFile} = await import('/src/core/vault.ts');
        const {parsePackage} = await import('/src/core/model.ts');
        const w = parsePackage(data());
        const l = w.lessons.find(x => x.id === w.active);
        const files = l.files.filter(f => f.kind === 'photo');
        const bytes = new Uint8Array(await (await readFile(files[0].id)).arrayBuffer());
        const raw = atob(encoded);
        if (bytes.length !== raw.length || !bytes.every((x,i) => x === raw.charCodeAt(i)))
            throw Error('Original photo bytes changed');
        return {notes:l.notes, files};
    }""", original)


def crop(a, corners):
    a.tap("框选矫正", a.top)
    canvas = a.top.locator(".pc-image")
    canvas.wait_for()
    a.page.wait_for_timeout(300)
    box, mouse = canvas.bounding_box(), a.page.mouse
    for i, (x, y) in enumerate(corners):
        point = canvas.locator(".pc-point").nth(i).bounding_box()
        mouse.move(point["x"] + point["width"] / 2, point["y"] + point["height"] / 2)
        mouse.down()
        mouse.move(box["x"] + box["width"] * x, box["y"] + box["height"] * y, steps=8)
        mouse.up()
    a.tap("预览矫正", a.top)
    a.top.get_by_label("增强字迹").check()
    a.tap("使用这张", a.top)
    expect(a.top.locator("textarea").first).to_have_value("")
    expect(a.top).to_contain_text("未沿用原图文字")


def exercise(a, folder, image, corners):
    receive(a, folder, image)
    a.shot("photo-detail")
    a.tap("整理照片与识字", a.top)
    # A paired photo arrives with the invited position and reversible board;
    # use the full frame here specifically to test the outside lettering.
    a.tap("用原图", a.top)
    a.tap("识别图中文字", a.top)
    ocr = a.top.locator("textarea").first
    expect(ocr).to_have_value(re.compile("通知"), timeout=90000)
    expect(a.top.locator("select")).to_have_value("0")
    a.shot("photo-original-ocr")
    a.tap("保存更改", a.top)
    expect(a.top).to_contain_text("图片提取文字")
    before = snapshot(a, image)
    assert len(before["notes"]) == len(before["files"]) == 1
    original = before["notes"][0]
    assert original["time"] == 64.123456 and original["pinnedPage"] == 0

    a.tap("整理照片与识字", a.top)
    a.tap("重新提取文字", a.top)
    a.tap("重新提取", a.top)
    a.tap("取消识别", a.top)
    expect(ocr).to_have_value(original["ocr"])
    crop(a, corners)
    a.tap("恢复原图", a.top)
    expect(ocr).to_have_value(original["ocr"])
    crop(a, corners)
    a.page.keyboard.press("Escape")
    a.tap("放弃更改", a.top)
    expect(a.top).to_contain_text("图片提取文字")
    assert snapshot(a, image) == before

    a.tap("整理照片与识字", a.top)
    crop(a, corners)
    a.tap("识别图中文字", a.top)
    expect(ocr).to_have_value(re.compile("二分查找"), timeout=90000)
    clean = ocr.input_value()
    assert "目标值" in clean and "通知" not in clean and "社团" not in clean, clean
    expect(a.top).to_contain_text("照片可能对应 P2")
    expect(a.top.locator("select")).to_have_value("0")
    a.shot("photo-corrected")
    a.tap("保存为校正版", a.top)
    expect(a.top.locator(".enlarge img")).to_be_visible()
    expect(a.top).to_contain_text("课堂照片 · 校正版")
    after = snapshot(a, image)
    assert len(after["notes"]) == len(after["files"]) == 2
    old, new = after["notes"]
    assert old == original and old["file"] != new["file"]
    assert new["time"] == old["time"] and new["pinnedPage"] == 0 and new["ocr"] == clean
    assert {n["file"] for n in after["notes"]} == {f["id"] for f in after["files"]}
    return after


def reopen(a, image, saved):
    a.l(".cover-title").click()
    expect(a.l(".page-notes .type-photo img")).to_have_count(2)
    assert snapshot(a, image) == saved
    a.tap("笔记详情", a.l(".page-notes .type-photo").last)
    a.shot("photo-mobile-detail")
    a.tap("整理照片与识字", a.top)
    a.shot("photo-mobile-editor")
    a.tap("框选矫正", a.top)
    a.top.locator(".pc-image").wait_for()
    a.shot("photo-mobile-crop")
    a.tap("取消", a.top)
    a.tap("固定到这一页，保留原时间", a.top)
    a.close()
    expect(a.top).to_contain_text("放弃这次编辑")
    a.close()
    a.tap("保存更改", a.top)
    expect(a.top).to_contain_text("· P2")
    updated = snapshot(a, image)
    assert updated["files"] == saved["files"]
    assert updated["notes"][0] == saved["notes"][0]
    assert updated["notes"][1]["time"] == 64.123456 and updated["notes"][1]["pinnedPage"] == 1
    a.tap("删除这条记录", a.top)
    a.tap("确认删除", a.top)
    expect(a.l("dialog[open]")).to_have_count(0)
    remaining = snapshot(a, image)
    assert remaining == {"files": saved["files"][:1], "notes": saved["notes"][:1]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(prefix="mindgap-reframe-") as d, sync_playwright() as pw:
        browser = Profile(pw, Path(d))
        a = App(browser, opts.port, opts.output)
        try:
            image, corners = sample(a.page.context)
            saved = exercise(a, Path(d), image, corners)
            assert not a.failures, a.failures
            a.exit()
            a = App(browser, opts.port, opts.output, 375, 812)
            reopen(a, image, saved)
            assert not a.failures, a.failures
            print("PASS saved photo: OCR, cancel, restore, corrected copy, cold open, explicit page change, deletion")
        except Exception:
            if not a.page.is_closed():
                print(a.failures, a.l("body").inner_text()[-550:])
                if opts.output:
                    a.page.screenshot(path=opts.output / "reframe-failure.png")
            raise
        finally:
            a.exit()


if __name__ == "__main__":
    main()
