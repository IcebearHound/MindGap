"""Run against Vite in a fresh local Chrome profile with synthetic photos only."""
import argparse
from base64 import b64encode
from math import hypot
from pathlib import Path
import re
from playwright.sync_api import expect, sync_playwright


def fixture(page, name):
    page.goto(Path(__file__).with_name("photo-fixture.html").resolve().as_uri() + "?" + name)
    with page.expect_download() as event:
        page.locator("#download[download]").click()
    corners = [(float(x), float(y)) for x, y in re.findall(
        r"\(([\d.]+), ([\d.]+)\)", page.locator("#corners").text_content())]
    assert len(corners) == 4
    return b64encode(event.value.path().read_bytes()).decode(), corners


def button(page, name):
    return page.locator("dialog[open]").last.get_by_role("button", name=name, exact=True)


def points(page):
    pts = page.locator(".pc-point").evaluate_all("""els => els.map(e =>
        [parseFloat(e.style.left) / 100, parseFloat(e.style.top) / 100])""")
    assert len(pts) == 4
    return pts


def rotated(pts):
    return [[1 - y, x] for x, y in pts[-1:] + pts[:-1]]


def measure(page, expected, turned=False):
    w, h = (1200, 1920) if turned else (1920, 1200)
    errors = [hypot((x - u) * w, (y - v) * h) for (x, y), (u, v) in zip(points(page), expected)]
    assert max(errors) < 8, errors
    return [round(n, 2) for n in errors]


def shoot(page, target, name):
    page.evaluate("document.fonts.ready")
    bad = page.locator(".sheet-content:has(.pc-sheet), .pc-sheet button").evaluate_all("""els =>
        els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.slice(0, 30))""")
    assert not bad, bad
    if target:
        page.screenshot(path=target / (name + ".png"), animations="disabled")


def open_photo(page, data):
    page.evaluate("""async encoded => {
        const {photoNote} = await import('/src/ui/Notes.tsx');
        const {data, getLesson} = await import('/src/core/vault.ts');
        let image;
        if (!['two', 'paper'].includes(encoded)) {
            image = new File([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))],
                             'board.jpg', {type: 'image/jpeg'});
        } else {
            const c = document.createElement('canvas');
            c.width = 960; c.height = 600;
            const ctx = c.getContext('2d');
            ctx.fillStyle = encoded === 'two' ? '#606673' : '#fff';
            ctx.fillRect(0, 0, 960, 600);
            for (const x of [50, 510]) {
                ctx.fillStyle = '#fff';
                ctx.fillRect(x, 126, 400, 280);
                ctx.fillStyle = '#272847';
                ctx.font = 'bold 32px sans-serif';
                ctx.fillText('边界条件', x + 50, 201);
            }
            image = new File([await new Promise(resolve => c.toBlob(resolve))],
                             'two.png', {type: 'image/png'});
        }
        photoNote(getLesson(data().active), image, false, {page:0, time:0});
    }""", data)
    editor = page.locator(".photo-editor")
    editor.locator("textarea").first.fill("原图文字")
    expect(button(page, "重新提取文字")).to_be_enabled(timeout=35000)
    if data not in ("two", "paper"):
        expect(button(page, "用原图")).to_be_visible()
        expect(editor).to_contain_text("AI 已校正")
    else:
        expect(editor).not_to_contain_text("AI 已校正")
    button(page, "框选矫正").click()
    page.locator(".pc-image").wait_for()
    expect(button(page, "找边框" if data in ("two", "paper") else "撤销找框")).to_be_visible()
    return editor


def close_photo(page):
    button(page, "关闭").click()
    button(page, "放弃更改").click()
    expect(page.locator("dialog[open]")).to_have_count(0)


def exercise(page, photos, target):
    for name, (data, truth) in photos.items():
        w, h = {"near": (1260, 840), "far": (320, 640), "clutter": (390, 844)}[name]
        page.set_viewport_size({"width": w, "height": h})
        page.evaluate("""dark => {
            const d = document.documentElement.dataset;
            d.scale = dark ? 'large' : 'normal'; d.theme = dark ? 'dark' : 'light';
        }""", name == "far")
        editor = open_photo(page, data)
        print(name, "automatic corner error (camera px)", measure(page, truth))
        button(page, "撤销找框").click()
        assert points(page)[0] == [0.055, 0.055]
        original = editor.locator("img.note-image").get_attribute("src")
        ocr = editor.locator("textarea").first
        button(page, "左上角").press("Shift+ArrowRight")
        before = points(page)
        button(page, "找边框").tap()
        expect(button(page, "撤销找框")).to_be_visible()
        print(name, "corner error (camera px)", measure(page, truth))
        shoot(page, target, name)
        assert not page.locator(".pc-result").count()
        if name == "near":
            auto = points(page)
            button(page, "右上角").press("ArrowDown")
            assert abs((points(page)[1][1] - auto[1][1]) * 1200 - 1) < 0.01
            button(page, "旋转").click()
            button(page, "撤销找框").click()
            assert max(measure(page, rotated(before), True)) < 0.01
            button(page, "找边框").click()
            measure(page, rotated(truth), True)
            button(page, "复位").click()
            assert points(page)[0] == [0.055, 0.055]
            button(page, "找边框").click()
        if name == "clutter":
            # Actual touch pointer capture and magnifier on a small distant board.
            p = button(page, "左上角").bounding_box()
            finger = {"x": p["x"] + p["width"] / 2, "y": p["y"] + p["height"] / 2}
            touch = page.context.new_cdp_session(page)
            for kind, pts in [("touchStart", [finger]), ("touchMove", [{**finger, "x": finger["x"] + 12}])]:
                touch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": pts})
            expect(page.locator(".pc-lens")).to_be_visible()
            touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            touch.detach()
            assert points(page)[0][0] > truth[0][0] + 0.02
            button(page, "撤销找框").tap()
            assert points(page) == before
            button(page, "找边框").tap()
        button(page, "预览矫正").tap()
        expect(button(page, "使用这张")).to_be_enabled()
        expect(ocr).to_have_value("原图文字")
        assert editor.locator("img.note-image").get_attribute("src") == original
        preview = page.get_by_alt_text("矫正后预览")
        size = preview.evaluate("e => [e.naturalWidth, e.naturalHeight]")
        print(name, "preview", size)
        assert 1.60 < size[0] / size[1] < 1.95
        button(page, "继续调整").click()
        measure(page, truth)
        if name == "clutter":
            button(page, "预览矫正").tap()
            expect(button(page, "使用这张")).to_be_enabled()
            shoot(page, target, "preview")
            button(page, "使用这张").tap()
            expect(ocr).to_have_value("")
            assert editor.locator("img.note-image").evaluate(
                "async e => {await e.decode();return [e.naturalWidth,e.naturalHeight]}") == size
            button(page, "恢复原图").click()
        else:
            button(page, "取消").click()
        expect(ocr).to_have_value("原图文字")
        expect(button(page, "框选矫正")).to_be_visible()
        close_photo(page)
    for tag, reason in [("two", "多个"), ("paper", "不够清晰")]:
        open_photo(page, tag)
        assert points(page)[0] == [0.055, 0.055]
        button(page, "右下角").press("Shift+ArrowLeft")
        before = points(page)
        button(page, "找边框").tap()
        expect(page.locator(".pc-tip")).to_contain_text(reason)
        expect(page.locator(".pc-tip")).to_contain_text("保留原框")
        assert points(page) == before
        shoot(page, target, tag)
        if tag == "two":
            # When detection abstains: choose the right-hand panel with a
            # direct finger tap, then the left-hand one by keyboard. Neither
            # interaction commits a photo, overwrites text or disables redraw.
            expect(page.locator(".pc-pick")).to_have_count(2)
            box = page.locator(".pc-image").bounding_box()
            page.touchscreen.tap(box["x"]+box["width"]*.64,box["y"]+box["height"]*.51)
            expect(button(page, "撤销找框")).to_be_visible()
            assert .51 < points(page)[0][0] < .56 and .92 < points(page)[2][0] < .97
            assert not page.locator(".pc-result").count()
            shoot(page,target,"picked-right")
            button(page,"撤销找框").tap()
            assert points(page)==before
            button(page,"旋转").click()
            button(page,"选中边框 1").press("Enter")
            assert .03 < points(page)[0][1] < .08 and .43 < points(page)[2][1] < .49
            button(page,"旋转").click()
            button(page,"撤销找框").click()
            button(page,"选中边框 2").tap()
            assert .03 < points(page)[0][0] < .08 and .30 < points(page)[1][1] < .35
            button(page,"预览矫正").click()
            expect(button(page,"使用这张")).to_be_enabled()
            sz=page.get_by_alt_text("矫正后预览").evaluate("e=>[e.naturalWidth,e.naturalHeight]")
            assert 380 < sz[0] < 420 and 260 < sz[1] < 300,sz
            button(page,"继续调整").click()
            button(page,"撤销找框").tap()
            assert page.locator(".photo-editor textarea").first.input_value()=="原图文字"
        else:
            expect(page.locator(".pc-pick")).to_have_count(0)
        button(page, "重画").click()
        expect(page.locator(".pc-pick")).to_have_count(0)
        box = page.locator(".pc-image").bounding_box()
        page.mouse.move(box["x"] + 0.12 * box["width"], box["y"] + 0.12 * box["height"])
        page.mouse.down()
        page.mouse.move(box["x"] + 0.75 * box["width"], box["y"] + 0.72 * box["height"], steps=5)
        page.mouse.up()
        assert abs(points(page)[0][0] - 0.12) < 0.01
        button(page, "取消").click()
        close_photo(page)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(locale="zh-CN", has_touch=True)
        page.set_default_timeout(15000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        origin = f"http://127.0.0.1:{opts.port}/"
        page.route(re.compile(r"^https?://"), lambda r: r.continue_() if r.request.url.startswith(origin)
                   else (errors.append(r.request.url), r.abort()))
        try:
            photos = {name: fixture(page, name) for name in ("near", "far", "clutter")}
            page.goto(origin, timeout=90000)
            with page.expect_file_chooser() as event:
                page.locator(".home-tools").get_by_role("button", name="导入课件").click(timeout=35000)
            event.value.set_files({"name": "合成课件.md", "mimeType": "text/markdown",
                                   "buffer": "# 课堂示例\n边界条件。".encode()})
            button(page, "进入课堂").click()
            page.locator(".lesson-head").wait_for()
            exercise(page, photos, opts.output)
            assert not errors, errors
        except Exception:
            print(errors, page.locator("dialog[open]").all_inner_texts()[-1:])
            if opts.output:
                page.screenshot(path=opts.output / "failure.png")
            raise
        finally:
            browser.close()
        print("PASS: automatic and explicit search, four corners, touch, undo, rotation, preview, use, restore and abstention")


if __name__ == "__main__":
    main()
