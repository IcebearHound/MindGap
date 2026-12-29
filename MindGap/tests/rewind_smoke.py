"""Real playback, a saved reflection, queue isolation and short-screen checks.
Run against a local Vite build. Uses bundled/synthetic materials only.
"""

import argparse
import re
import tempfile
from pathlib import Path

from client_smoke import App
from playwright.sync_api import expect, sync_playwright
from reading_position_smoke import at


def fit(a, name):
    a.shot(name)
    overflowing = a.top.locator(
        ".rewind, .rw-main, .rw-body, .rw-heading, .rw-actions, .rw-controls, .rw-menu, .rw-phases, .rw-console"
    ).evaluate_all(
        """els=>els.filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1)
        .map(e=>[e.className,e.scrollWidth,e.clientWidth])"""
    )
    assert not overflowing, (name, overflowing)


def listen(a, width):
    p = a.page
    a.l(".cover-rewind").click()
    r = a.l(".rewind")
    expect(r).to_contain_text("没选过课")
    expect(a.b("播放复盘片段", r)).to_be_enabled()
    audio = r.locator("audio").element_handle()
    assert audio.evaluate("a=>a.paused && 45<=a.currentTime && a.currentTime<46")
    expect(r.locator(".rw-lines [aria-current=true]")).to_contain_text("保留这个学生")
    fit(a, f"rewind-{width}")
    r.locator(".rw-controls select").select_option("2")
    a.tap("循环本句", r)
    p.wait_for_function("a=>!a.paused && a.currentTime>46", arg=audio)
    assert audio.evaluate("a=>a.playbackRate===2")
    # Track a real repeat instead of inferring one from the button colour.
    p.wait_for_function("a=>a.currentTime>50", arg=audio, timeout=7000)
    p.wait_for_function("a=>!a.paused && a.currentTime<48", arg=audio, timeout=7000)
    expect(r.locator(".rw-repeat")).to_have_attribute("aria-pressed", "true")
    r.locator(".rw-lines button").last.click()
    expect(r.locator(".rw-repeat")).to_have_attribute("aria-pressed", "false")
    expect(r.locator(".rw-lines [aria-current=true]")).to_contain_text("课程号为空")
    a.tap("暂停复盘", r)
    a.tap("回到疑问标记 00:48", r)
    expect(r.locator(".rw-wave input")).to_have_attribute("aria-valuetext", "00:48")
    r.locator(".rw-wave input").press("ArrowLeft")
    expect(r.locator(".rw-wave input")).to_have_attribute("aria-valuetext", "00:47")
    a.tap("隐藏字幕", r)
    expect(r.locator(".rw-lines")).to_have_count(0)
    a.tap("选段", r)
    edge = r.get_by_role("slider", name="循环起点")
    tail = r.get_by_role("slider", name="循环终点")
    edge.press("ArrowRight")
    tail.press("ArrowLeft")
    expect(edge).to_have_attribute("aria-valuetext", "00:47.1")
    expect(tail).to_have_attribute("aria-valuetext", "00:50.9")
    expect(r.locator(".rw-cut")).to_contain_text("3.8 秒")
    fit(a, f"custom-loop-{width}")
    a.tap("循环选段", r)
    p.wait_for_function("a=>!a.paused && a.currentTime>49.9", arg=audio, timeout=7000)
    p.wait_for_function("a=>!a.paused && a.currentTime<48", arg=audio, timeout=7000)
    edge.press("End")
    expect(edge).to_have_attribute("aria-valuetext", "00:50.5")
    assert audio.evaluate("a=>a.paused")
    a.tap("选取整段", r)
    expect(edge).to_have_attribute("aria-valuetext", "00:45.6")
    expect(tail).to_have_attribute("aria-valuetext", "01:00.3")
    a.tap("退出选段", r)
    a.tap("显示字幕", r)
    expect(r.locator(".rw-lines button")).to_have_count(2)
    r.locator(".rw-wave input").press("Shift+ArrowRight")
    expect(r.locator(".rw-wave input")).to_have_attribute("aria-valuetext", "00:48.6")
    r.locator(".rw-wave input").press("Space")
    p.wait_for_function("a=>!a.paused", arg=audio)
    r.locator(".rw-wave input").press("Space")
    p.wait_for_function("a=>a.paused", arg=audio)
    a.tap("播放复盘片段", r)
    a.tap("我来讲讲", r)
    p.wait_for_function("a=>a.paused", arg=audio)
    text = r.locator("textarea")
    wrong = "COUNT(course_id) 为 1，COUNT(*) 为 0。"
    right = "COUNT(course_id) 为零，COUNT(*) 为一。"
    text.fill(wrong)
    p.keyboard.press("Escape")
    expect(a.top).to_contain_text("保留这次理解")
    a.close()
    expect(text).to_have_value(wrong)
    a.tap("对照原文", r)
    expect(r.locator(".recall-pair")).to_have_count(2)
    fit(a, f"differences-{width}")
    r.locator(".recall-pair").first.click()
    expect(a.top).to_contain_text("00:45")
    a.close()
    a.tap("保存并解决", r)
    expect(a.top).to_contain_text("还有 2 处值得核对")
    a.tap("再改一改", a.top)
    text.fill(right)
    expect(r.locator(".recall-pair")).to_have_count(0)
    a.tap("保存到笔记", r)
    expect(r.locator(".rw-save")).to_contain_text("已保存到 P4")
    text.fill(right + " 空值仍占一行。")
    a.tap("更新笔记", r)
    a.tap("做示例题", r)
    a.top.locator(".answers button").nth(1).click()
    a.tap("提交答案", a.top)
    a.tap("回到复盘", a.top)
    expect(r.locator("textarea")).to_have_value(right + " 空值仍占一行。")
    a.tap("标为已解决", r)
    expect(r.locator(".rw-summary")).to_contain_text("手动解决 1 处")
    a.tap("撤销解决", r)
    expect(r.locator(".rw-summary")).to_contain_text("保留在待解决列表")
    a.tap("完成复盘", r)
    expect(a.l(".cover-meter")).to_contain_text("00:26")
    p.reload()
    a.l(".cover-rewind").click()
    a.tap("我来讲讲", r)
    expect(r.locator(".rw-page:visible")).to_contain_text("上次写的理解")
    a.tap("回课堂", r)
    expect(a.l(".play-clock b")).to_have_text("00:48")
    if width < 740:
        a.tab("笔记")
    expect(a.l(".page-notes .note-item.type-recall")).to_have_count(1)
    expect(a.l(".page-notes")).to_contain_text("空值仍占一行")
    expect(a.l("#note-demo-n4")).to_contain_text("没选过课")
    assert not a.failures, a.failures
    print("PASS", width, "loop, stop, seek, protect, compare, recheck, undo, one stored reflection, playhead")


def queue(a):
    a.l(".cover-title").click()
    at(a, 33)
    a.tap("没跟上")
    at(a, 55)
    a.tap("没跟上")
    a.l(".back-lesson").click()
    expect(a.l(".cover-rewind b")).to_have_text("2")
    a.l(".cover-rewind").click()
    r = a.l(".rewind")
    expect(r.locator(".rw-heading")).to_contain_text("P4")
    expect(r.locator(".rw-queue button")).to_have_count(2)
    expect(r).not_to_contain_text("没选过课的学生")
    a.tap("我来讲讲", r)
    r.locator("textarea").fill("我想明白了，空值也占一行。")
    r.locator(".rw-queue button").nth(1).click()
    a.tap("保存并继续", a.top)
    expect(r.locator(".rw-heading")).to_contain_text("P3")
    a.tap("稍后再看", r)
    expect(r.locator(".rw-heading")).to_contain_text("P4")
    a.tap("核对", r)
    expect(r.locator("textarea")).to_have_value("我想明白了，空值也占一行。")
    a.tap("标为已解决", r)
    expect(r.locator(".rw-summary")).to_contain_text("另有 1 处")
    a.tap("再看未解决的", r)
    expect(r.locator(".rw-heading")).to_contain_text("P3")
    a.close()
    expect(a.l(".cover-rewind b")).to_have_text("1")
    a.shot("rewind-pending")
    a.page.reload()
    a.l(".cover-rewind").click()
    expect(r.locator(".rw-queue button")).to_have_count(1)
    expect(r.locator(".rw-heading")).to_contain_text("P3")
    print(
        "PASS personal marks on a sample lecture stay separate, draft saved on switch, deferred queue persisted"
    )


def compact(a):
    a.tap("更多功能")
    a.top.get_by_role("button", name=re.compile("学习画像")).click()
    a.tap("大字")
    a.tap("深色")
    a.tap("今日")
    a.l(".cover-rewind").tap()
    r = a.l(".rewind")
    for w, h in [(390, 844), (320, 568), (568, 320), (844, 390), (740, 820), (768, 820), (1024, 640)]:
        a.page.set_viewport_size({"width": w, "height": h})
        fit(a, f"review-large-{w}")
        if w == 320:
            a.tap("选段", r)
            fit(a, "custom-large-320")
            a.tap("退出选段", r)
    a.page.set_viewport_size({"width": 360, "height": 740})
    r.locator(".rw-menu").tap()
    a.top.locator(".rw-queue button").first.tap()
    a.tap("我来讲讲", r)
    box = r.locator("textarea")
    box.tap()
    box.fill("小屏草稿")
    a.page.set_viewport_size({"width": 360, "height": 325})
    expect(a.l("html[data-keyboard]")).to_have_count(1)
    fit(a, "rewind-keyboard")
    expect(box).to_be_in_viewport(ratio=0.8)
    a.page.set_viewport_size({"width": 360, "height": 740})
    a.tap("回课堂", r)
    a.tap("放弃更改", a.top)
    expect(a.l(".lesson-head")).to_be_visible()
    a.tab("笔记")
    expect(a.l(".page-notes")).not_to_contain_text("小屏草稿")
    print("PASS large dark, resize, keyboard, discard and return")


def long_question(a):
    a.tap("更多功能")
    a.top.get_by_role("button", name=re.compile("使用指南")).click()
    a.top.get_by_role("button", name=re.compile("体验疑问复盘")).tap()
    expect(a.l(".rw-heading")).to_contain_text("没选过课")
    a.close()
    a.top.get_by_role("button", name=re.compile("找回课件和笔记")).tap()
    expect(a.top.locator("input[type=search]")).to_have_value("COUNT")
    a.close()
    a.close()
    expect(a.top).to_contain_text("学习空间")
    a.close()
    a.l(".cover-title").click()
    a.tap("记一笔")
    a.tap("我的疑问", a.top)
    question = "请比较 " + "COUNT(course_id) 与 COUNT(*) 的结果，" * 16 + "为什么结果是零？"
    a.top.locator("textarea").first.fill(question)
    a.tap("保存笔记", a.top)
    a.l(".back-lesson").click()
    a.l(".cover-rewind").click()
    review = a.l(".rewind")
    review.get_by_role("button", name="查看完整疑问").click()
    expect(a.top.locator(".rw-full")).to_have_text(question)
    a.close()
    a.tap("我来讲讲", review)
    review.locator("textarea").fill("这里有一处空值。")
    fit(a, "long-question-320")
    review.get_by_role("button", name="查看完整疑问").click()
    expect(a.top.locator(".rw-full")).to_have_text(question)
    a.close()
    expect(review.locator("textarea")).to_have_value("这里有一处空值。")
    a.tap("保存并稍后看", review)
    expect(review.locator(".rw-summary")).to_contain_text("另有 1 处")
    print("PASS guide, full prompt and draft preserved on narrow screens")


def silent(a):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "没有音轨的课堂.md"
        path.write_text("# 跨页说明\n没有声音也能阅读和复述。\n\n---\n\n# 观察\n检查时间。", encoding="utf8")
        a.enter(path)
        a.tap("没跟上")
        a.l(".page-notes .rw-entry").click()
        r = a.l(".rewind")
        expect(r.locator("audio")).to_have_count(0)
        expect(r.locator(".rw-source")).to_contain_text("没有声音也能阅读和复述")
        a.tap("我来讲讲", r)
        r.locator("textarea").fill("我没有打开音频。")
        a.close()
        a.tap("保存并继续", a.top)
        expect(a.l(".page-notes")).to_contain_text("我没有打开音频。")
        assert not a.failures, a.failures
    print("PASS no audio, original page and linked reflection")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for w, h, run in [
            (1366, 820, listen),
            (390, 844, listen),
            (1366, 820, queue),
            (360, 740, compact),
            (1100, 800, silent),
            (320, 640, long_question),
        ]:
            a = App(browser, opts.port, opts.output, w, h)
            try:
                if run == listen:
                    run(a, w)
                else:
                    run(a)
                assert not a.failures, a.failures
            except Exception:
                if opts.output:
                    a.page.screenshot(path=opts.output / f"failed-{run.__name__}-{w}.png")
                print(a.l("body").inner_text()[-600:], a.failures)
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
