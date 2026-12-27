"""Find a cropped projection, place it at a spoken correction and test the corrected result."""

import argparse
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / "assets"
sys.path.insert(0, str(HERE.parent))
from client_smoke import App
from smoke import practice, evidence


def cue_clock(a, form, width):
    time_button = form.locator(".photo-clock-entry button").first
    time_button.click()
    clock = a.l(".photo-clock")
    expect(a.top).to_contain_text("P2 · 选择讲解时刻")
    expect(clock).not_to_contain_text("用八个格子")
    expect(clock).not_to_contain_text("看板书")
    expect(a.b("请选择时刻", clock)).to_be_disabled()
    hit = clock.locator(".photo-point").filter(has_text="front 改为一")
    hit.click()
    expect(hit).to_have_attribute("aria-pressed", "true")
    expect(a.b("对齐到 00:13", clock)).to_be_in_viewport()
    a.shot("projection-clock-" + str(width))
    a.tap("对齐到 00:13", clock)


def placement(a, width):
    if width < 720:
        a.tap("更多功能")
        a.tap("使用指南", a.top)
        entry = a.top.get_by_role("button", name=re.compile("^用半张投影找页"))
        entry.click()
        dialog = a.l(".projection-example")
        expect(dialog).to_contain_text("8 句模拟字幕", timeout=25000)
        expect(dialog.locator("img")).to_have_js_property("naturalWidth", 640)
        a.shot("projection-start-" + str(width))
        a.close()
        expect(entry).to_be_visible()
        entry.click()
        a.tap("新建练习并打开照片", dialog)
    else:
        a.enter(ASSETS / "queue-lesson.pdf")
        a.tab("转写")
        a.pick("导入字幕", HERE / "缓冲区.srt")
        expect(a.top).to_contain_text("8 段文字")
        a.tap("采用这版对齐", a.top)
        expect(a.l(".cue-list .cue").first).to_contain_text("八个格子")
        a.tab("笔记")
        a.pick("补照片", ASSETS / "queue-projection.png")
    form = a.l(".photo-editor")
    pin = form.get_by_label("关联课件页")
    stamp = form.get_by_label(re.compile("课堂秒数"))
    original = stamp.input_value()
    expect(pin).to_have_value("-1")
    a.tap("按画面找页", form)
    finder = a.l(".find-page")
    expect(a.b("固定到 P2", finder)).to_be_enabled(timeout=18000)
    expect(finder.locator(".find-region .mg-reader-pdf")).to_be_visible()
    expect(finder).to_contain_text("局部相似")
    a.shot("projection-match-" + str(width))
    a.tap("固定到 P2", finder)
    expect(pin).to_have_value("1")
    expect(stamp).to_have_value(original)
    a.shot("projection-aligned-" + str(width))
    cue_clock(a, form, width)
    expect(stamp).to_have_value("13")
    a.tap("还原时间", form)
    expect(stamp).to_have_value(original)
    expect(pin).to_have_value("1")
    cue_clock(a, form, width)
    form.locator("textarea").last.fill("这张投影里两个指针都在零")
    a.tap("保存笔记", form)
    expect(form).to_have_count(0)
    expect(a.l(".page-notes .type-photo")).to_have_count(0)
    a.tap("下一页")
    a.tab("笔记")
    a.tap("笔记详情", a.l(".page-notes .type-photo"))
    expect(a.top).to_contain_text("P2")
    expect(a.top).to_contain_text("front 改为一")
    expect(a.top).to_contain_text("00:13")
    a.shot("projection-record-" + str(width))
    a.tap("整理照片与识字", a.top)
    expect(pin).to_have_value("1")
    expect(stamp).to_have_value("13")
    expect(form.locator("textarea").first).to_have_value("")
    a.close()
    a.close()
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill("看投影判断题，改过以后队空还是队满？")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("队列推演", timeout=95000)
    result = a.l(".thread .rich").first
    expect(result).to_contain_text("front = 1，rear = 0")
    expect(result).to_contain_text("队满")
    result.evaluate("e => e.scrollIntoView({block:'center'})")
    a.shot("projection-explanation-" + str(width))
    practice(a, True)
    evidence(a, True)
    print(
        "PASS", width, "cropped projection → P2 → corrected speech at 00:13 → cited answer → changed exercise"
    )


def preview(a, width):
    a.l(".cover-title").click()
    a.tab("笔记")
    a.pick("补照片", ASSETS / "queue-projection.png")
    form = a.l(".photo-editor")
    stamp = form.get_by_label(re.compile("课堂秒数"))
    original = stamp.input_value()
    form.locator(".photo-clock-entry button").first.click()
    clock = a.l(".photo-clock")
    point = clock.locator(".photo-point").last
    point.click()
    a.tap("回听课堂原声", clock)
    audio = clock.locator("audio")
    expect(audio).to_have_js_property("paused", False)
    a.tap("暂停课堂原声", clock)
    a.shot("photo-audio-" + str(width))
    a.tap("返回编辑", clock)
    expect(stamp).to_have_value(original)
    expect(a.l(".photo-clock audio")).to_have_count(0)
    print("PASS", width, "original clip playback and cancel leave the draft time unchanged")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    opt = parser.parse_args()
    if opt.output:
        opt.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu", "--mute-audio"])
        for width, height, case in [(390, 844, placement), (1366, 838, placement), (320, 620, preview)]:
            a = App(browser, opt.port, opt.output, width, height)
            try:
                case(a, width)
                assert not a.failures, a.failures
            except Exception:
                print(a.failures[:4], a.l("body").inner_text()[-760:])
                if opt.output:
                    a.page.screenshot(path=opt.output / f"issue-photo-{width}.png")
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
