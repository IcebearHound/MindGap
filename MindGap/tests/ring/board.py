"""Try the slanted board through the public web UI with a real local OCR model."""
import argparse
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from client_smoke import App


def exercise(a):
    a.tap("更多功能")
    a.tap("使用指南", a.top)
    a.top.get_by_role("button", name=re.compile("^用半张投影找页")).click()
    setup = a.l(".projection-example")
    expect(setup).to_contain_text("8 句模拟字幕", timeout=30000)
    a.tap("斜拍黑板", setup)
    expect(setup.locator("img")).to_have_js_property("naturalWidth", 1440)
    a.shot("chalk-start")
    a.tap("新建练习并打开照片", setup)
    form = a.l(".photo-editor")
    stamp = form.get_by_label(re.compile("课堂秒数"))
    start = stamp.input_value()
    expect(form).to_contain_text("P2")
    expect(form).to_contain_text("AI 已校正", timeout=35000)
    a.shot("chalk-ready")
    img = form.locator(".board-preview img")
    corrected = img.evaluate("async e => {await e.decode();return [e.naturalWidth,e.naturalHeight]}")
    assert corrected[0] > 800 and corrected[1] > 390, corrected
    a.tap("核对取景", form)
    a.tap("原图选区", a.top)
    expect(a.top.locator(".board-mask")).to_be_visible()
    expect(a.top.locator("img")).to_have_js_property("naturalWidth",1440)
    a.shot("chalk-compare")
    a.close()
    a.tap("用原图", form)
    expect(img).to_have_js_property("naturalWidth", 1440)
    a.shot("chalk-original")
    a.tap("用板面", form)
    expect(img).to_have_js_property("naturalWidth", corrected[0])
    # A web profile without an offline pack must wait for consent.
    text = form.locator("textarea").first
    expect(text).to_have_value("")
    a.tap("识别图中文字", form)
    expect(text).to_have_value(re.compile("循环队列"), timeout=125000)
    actual = text.input_value()
    print("OCR", repr(actual), "page start", start, "px", corrected, flush=True)
    assert "通知" not in actual and "招新" not in actual and "队首" in actual
    expect(stamp).to_have_value(start)
    a.shot("chalk-read")
    quote = form.locator(".photo-speech")
    expect(quote).to_contain_text("00:13")
    quote.click()
    expect(a.top.locator('.photo-point[aria-pressed="true"]')).to_contain_text("front 改为一")
    a.tap("对齐到 00:13", a.top)
    expect(stamp).to_have_value("13")
    a.tap("保存笔记", form)
    expect(form).to_have_count(0)
    expect(a.l(".note-copy")).to_contain_text("队首")
    a.tap("笔记详情", a.l(".type-photo"))
    expect(a.top).to_contain_text("00:13")
    expect(a.top).to_contain_text("front 改为一")
    expect(a.b("看原图", a.top)).to_be_visible()
    a.shot("chalk-note")
    print("PASS board example, actual recognition, OCR, no outside notice, quote at 00:13")
    a.close()
    a.tap("返回")
    a.tap("AI 日报")
    expect(a.l(".brief")).to_be_visible()
    a.tap("今天的板书")
    first = a.l(".msg-turn").first
    photos = first.locator(".panel-photos")
    expect(photos).to_contain_text("循环队列")
    expect(photos).to_contain_text("P2 · 00:13")
    assert not photos.locator('img').count()
    a.tap("看图", photos)
    readout = photos.locator(".brief-photo-read")
    expect(readout.locator("img")).to_have_js_property("naturalWidth", corrected[0], timeout=24000)
    expect(readout.locator(".moment-caption")).to_contain_text("00:13")
    expect(readout.locator(".moment-caption")).to_contain_text("front 改为一")
    assert a.page.evaluate("document.body.scrollWidth<=innerWidth")
    a.shot("chalk-message")

    # The OCR excerpt, the timestamp, and the caption are independent tap
    # targets. Keep all three readable with the phone's large-text theme.
    theme = a.page.evaluate("""() => {
        const root = document.documentElement.dataset;
        const state = [root.theme, root.scale];
        Object.assign(root, {theme:'dark', scale:'large'});
        return state;
    }""")
    a.page.set_viewport_size({"width": 320, "height": 568})
    readout.evaluate("el=>el.scrollIntoView({block:'end'})")
    a.shot("chalk-message-small")
    widths = photos.locator(".brief-photo, .brief-photo-links, .moment-caption").evaluate_all(
        "els => els.map(e => [e.className, e.clientWidth, e.scrollWidth])"
    )
    assert len(widths) == 3 and all(s <= w+1 for _, w, s in widths), widths
    assert photos.locator(".brief-photo-links button").evaluate_all(
        "els => els.every(e => e.getBoundingClientRect().height >= 44)"
    )
    field = a.page.get_by_label("问知隙 AI", exact=True)
    send = a.page.get_by_role("button", name="发送给知隙", exact=True)
    # The placeholder can wrap inside a textarea without widening the page.
    assert field.evaluate("e => e.scrollHeight <= e.clientHeight + 1")
    buttons = a.l(".msg-suggest button, .msg-field button").evaluate_all(
        """els => els.map(e => {
          const {top, right, width, height} = e.getBoundingClientRect();
          return [top, right, width, height];
        })"""
    )
    assert len(buttons) == 4 and all(r <= 320 and w >= 44 and h >= 44 for _, r, w, h in buttons), buttons
    assert len({round(b[0]) for b in buttons[:3]}) == 1, buttons
    a.tap("搜原词")
    expect(field).to_be_focused()
    expect(field).to_have_value("板书里搜：")
    expect(send).to_be_disabled()
    field.press("Enter")
    expect(a.l(".msg-turn")).to_have_count(1)
    # Rotate without another keystroke. The draft must contract to a single line,
    # then expand on portrait without losing the last line or moving the send key offscreen.
    draft = "板书里搜：从队尾往前试走一格，会碰到队首吗"
    field.fill(draft)
    a.page.wait_for_function("""() => {
        const e = document.querySelector('.msg-field textarea');
        return e.clientHeight > 50 && e.scrollHeight <= e.clientHeight + 1;
    }""")
    a.page.set_viewport_size({"width": 720, "height": 360})
    a.page.wait_for_function("() => document.querySelector('.msg-field textarea').clientHeight <= 48")
    a.page.set_viewport_size({"width": 320, "height": 568})
    a.page.wait_for_function("""() => {
        const e = document.querySelector('.msg-field textarea');
        return e.clientHeight > 50 && e.scrollHeight <= e.clientHeight + 1;
    }""")
    expect(field).to_have_value(draft)
    expect(send).to_be_in_viewport()
    a.shot("chalk-search-draft")
    field.fill("")
    a.page.evaluate("([theme,scale])=>Object.assign(document.documentElement.dataset,{theme,scale})", theme)
    a.page.set_viewport_size({"width":390,"height":844})
    a.tap("放大板面", readout)
    expect(a.top.locator("img")).to_have_js_property("naturalWidth", corrected[0], timeout=24000)
    a.close()
    readout.locator(".moment-caption").click()
    expect(a.top.locator(".moment")).to_contain_text("front 改为一")
    a.close()
    a.tap("结合课件讲解", readout)
    expect(a.top).to_contain_text("课堂讲解")
    expect(a.top.locator("textarea").first).to_have_value(re.compile("解释这条课堂笔记"))
    a.close()
    a.tap("收起", photos)
    expect(photos.locator('img')).to_have_count(0)
    photos.locator(".brief-photo > button").first.click()
    expect(a.top).to_contain_text("00:13")
    expect(a.top).to_contain_text("front 改为一")
    a.close()
    a.tap("昨天呢？")
    expect(a.l(".msg-turn").last).to_contain_text("没有找到已保存的课堂照片")
    expect(photos).to_contain_text("循环队列")
    a.tap("回到 P2 · 00:13", photos)
    expect(a.l(".lesson-head")).to_be_visible()
    a.tab("笔记")
    expect(a.l(".type-photo")).to_contain_text("队首")
    a.tap("返回")
    expect(a.l(".msg-turn")).to_have_count(2)
    print("PASS AI daily: lookup by save date, open note, day follow-up and return to the saved page")
    a.tap("搜原词")
    a.page.keyboard.insert_text("FRONT改为一")
    expect(field).to_have_value("板书里搜：FRONT改为一")
    send.click()
    hit = a.l(".msg-turn").last
    expect(hit.locator(".panel-photos mark")).to_have_text(re.compile(r"front\s*改为一"))
    expect(hit).to_contain_text("识别文字")
    expect(hit.locator("img")).to_have_count(0)
    a.shot("chalk-keyword")
    field.fill("板书里搜：社团活动通知")
    field.press("Enter")
    expect(a.l(".msg-turn").last).to_contain_text("没找到「社团活动通知」")
    assert a.l(".brief-photo").count() == 2
    print("PASS exact local board text search without revealing the notice outside the crop")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path, required=True)
    opt = parser.parse_args()
    opt.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        app = App(b, opt.port, opt.output, 390, 844)
        try:
            exercise(app)
            assert not app.failures, app.failures
        except Exception:
            print(app.failures[:3], app.l("body").inner_text()[-610:])
            app.page.screenshot(path=opt.output / "chalk-failure.png")
            raise
        finally:
            app.exit()
            b.close()
