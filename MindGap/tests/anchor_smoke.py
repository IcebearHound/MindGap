"""Use the regular preview server, demo lecture and fresh local browser contexts."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


def recorded(a, width):
    a.l(".cover-title").click()
    a.tap("记一笔")
    a.top.locator("textarea").first.fill("始终放在第三页")
    a.top.locator('input[inputmode="decimal"]').fill("28")
    a.top.get_by_label("关联课件页").select_option("2")
    a.tap("保存笔记", a.top)
    if width > 800:
        a.pick("照片", Path(__file__).resolve().parents[1] / "studio/public/touch.png")
        a.top.get_by_label("标题或说明").fill("板书中的例子")
        a.top.locator('input[inputmode="decimal"]').fill("30")
        a.top.get_by_label("关联课件页").select_option("-1")
        a.tap("保存笔记", a.top)
    a.tap("校正课件与录音")
    editor = a.l(".anchor-editor")
    field = editor.locator("form input")
    expect(field).to_have_value("00:26.345")
    a.tap("更晚的字幕", editor)
    a.tap("回到 00:26.345 附近", editor)
    a.tap("+1 秒", editor)
    a.tap("使用当前时刻 · 00:26", editor)
    expect(field).to_have_value("00:26.345")
    editor.locator(".anchor-cues button").filter(has_text="按行计数").press("Enter")
    expect(field).to_have_value("00:32.934")
    impact = editor.locator(".anchor-impact")
    expect(impact).to_contain_text("00:29 P3 → P2")
    expect(impact).to_contain_text("小林重修")
    expect(impact).to_contain_text("1 条锁页记录留在原页")
    if width > 800:
        expect(impact).to_contain_text("00:30 P3 → P2")
        expect(impact).to_contain_text("课堂照片 板书中的例子")
    clip = editor.locator(".memory-audio")
    expect(editor.locator("form audio")).to_have_count(0)
    slider = clip.get_by_role("slider", name="原声片段进度")
    start = float(slider.get_attribute("min"))
    assert 32.934 < start < 32.935
    audio = clip.locator("audio").element_handle()
    expect(a.b("回听课堂原声", clip)).to_be_enabled()
    assert audio.evaluate("a => a.paused")
    a.shot(f"anchor-cues-{width}")
    a.b("回听课堂原声", clip).press("Space")
    a.page.wait_for_function("([a,t]) => !a.paused && a.currentTime > t+0.1", arg=[audio, start])
    a.b("暂停课堂原声", clip).press("Enter")
    slider.press("ArrowRight")
    a.b("回到片段开头", clip).press("Enter")
    expect(a.l(".play-clock b")).to_have_text("00:26")
    expect(field).to_have_value("00:32.934")
    a.b("固定本页起点", editor).scroll_into_view_if_needed()
    a.shot(f"anchor-impact-{width}")
    a.tap("固定本页起点", editor)
    expect(editor).to_have_count(0)
    expect(a.l(".play-clock b")).to_have_text("00:32")
    expect(a.l(".page-notes")).to_contain_text("始终放在第三页")
    expect(a.l(".page-notes")).not_to_contain_text("小林重修")
    a.tap("上一页")
    expect(a.l(".page-notes")).to_contain_text("小林重修")
    if width > 800:
        expect(a.l(".page-notes")).to_contain_text("板书中的例子")
    a.tap("校正课件与录音")
    editor.get_by_label("选择课件页").select_option("2")
    a.tap("取消固定", editor)
    expect(a.b("恢复自动对齐", editor)).to_be_enabled()
    a.close()
    a.tap("校正课件与录音")
    editor.get_by_label("选择课件页").select_option("2")
    expect(field).to_have_value("00:32.934")
    a.close()


def captions(a, width):
    deck = "# 甲\n案例一\n\n---\n# 乙\n案例二\n\n---\n# 丙\n案例三"
    captions = "\n\n".join(
        f"{i+1}\n00:00:{i*5:02},000 --> 00:00:{i*5+4:02},000\n{line}"
        for i, line in enumerate([
            "我们先听一段声音。", "请注意停顿。", "哪里出现了转折？", "现在换一种方式。", "继续听下去。",
            "这个变化很细微。", "再试一次。", "闭上眼睛。", "仔细回想。", "给出你的判断。"
        ])
    )
    a.enter({"name": "区分练习.md", "mimeType": "text/markdown", "buffer": deck.encode()})
    a.tab("转写")
    a.pick("导入字幕", {"name": "练习.srt", "mimeType": "text/plain", "buffer": captions.encode()})
    a.tap("采用这版对齐", a.top)
    a.tap("校正起点")
    editor = a.l(".anchor-editor")
    expect(editor.locator("audio")).to_have_count(0)
    a.tap("下一处待核对 · P2", editor)
    expect(editor.get_by_label("选择课件页")).to_have_value("1")
    a.shot(f"anchor-review-{width}")
    field = editor.locator("form input")
    field.fill("0")
    expect(a.b("固定本页起点", editor)).to_be_disabled()
    expect(editor.get_by_role("alert")).to_be_visible()
    field.fill("00:13")
    expect(a.b("固定本页起点", editor)).to_be_enabled()
    a.tap("+1 秒", editor)
    expect(field).to_have_value("00:14")
    a.tap("−1 秒", editor)
    expect(field).to_have_value("00:13")
    editor.locator(".anchor-cues button").filter(has_text="现在换一种方式").click()
    expect(field).to_have_value("00:15")
    a.shot(f"anchor-subtitles-{width}")
    a.tap("固定本页起点", editor)
    a.tap("核对 P3", a.l(".toast"))
    expect(editor.get_by_label("选择课件页")).to_have_value("2")
    a.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for case, width, height in [(recorded, 1366, 860), (recorded, 320, 720), (captions, 360, 800)]:
            app = App(browser, args.port, args.output, width, height)
            try:
                case(app, width)
                assert not app.failures, app.failures
                print(f"PASS {case.__name__} {width}")
            finally:
                app.exit()
        browser.close()
