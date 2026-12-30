"""Exercise a real 3.8-second selection with generated classroom data only."""
from __future__ import annotations

import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from client_smoke import App


def clip(a, width):
    a.l(".cover-rewind").click()
    r = a.l(".rewind")
    expect(r).to_contain_text("没选过课")
    expect(a.b("播放复盘片段", r)).to_be_enabled()
    a.tap("回到疑问标记 00:48", r)
    r.locator(".rw-wave input").press("ArrowLeft")
    a.tap("选段", r)
    r.get_by_role("slider", name="循环起点").press("ArrowRight")
    r.get_by_role("slider", name="循环终点").press("ArrowLeft")
    expect(r.locator(".vc-save")).to_contain_text("3.8 秒")
    a.shot(f"cut-{width}")
    a.tap("循环选段", r)
    a.page.wait_for_function("!document.querySelector('.rewind audio').paused")
    origin = r.locator("audio").element_handle()
    r.locator(".vc-save").click()
    expect(a.top).to_contain_text("00:47.1 – 00:50.9")
    expect(a.b("加入复习", a.top)).to_be_enabled(timeout=15000)
    assert origin.evaluate("a=>a.paused")
    a.shot(f"create-{width}")
    a.top.locator('[name=answer]').fill("左连接保留学生这一行。COUNT(*) 数行。")
    a.tap("加入复习", a.top)
    expect(r.locator(".vc-save")).to_contain_text("查看原声卡")
    r.locator(".vc-save").click()
    expect(a.top).to_contain_text("原声卡详情")
    expect(a.top.locator("audio")).to_have_count(0)
    a.close()
    a.close()
    a.page.reload()
    expect(a.l(".cover-title")).to_be_visible()
    if a.l(".day-tabs").is_visible():
        a.l(".day-tabs button").filter(has_text="待复习").click()
    expect(a.l(".review-list .vc-kind")).to_have_count(1)
    expect(a.l(".cover-meter")).to_contain_text("00:26")
    a.shot(f"home-{width}")


def challenge(a, width):
    p = a.page
    a.l(".review-row").filter(has=a.l(".vc-kind")).first.locator(".review-source").click()
    a.shot(f"detail-{width}")
    a.tap("开始练习", a.top)
    expect(a.top).to_contain_text("无提示")
    expect(a.top.locator("audio")).to_have_count(0)
    expect(a.top).not_to_contain_text("左连接保留学生这一行")
    expect(a.b("翻开听原声", a.top)).to_be_disabled()
    a.shot(f"front-{width}")
    a.top.locator("textarea").fill("学生还在，所以 COUNT(*) 仍然是 1。")
    a.tap("翻开听原声", a.top)
    expect(a.top).to_contain_text("左连接保留学生这一行")
    expect(a.b("播放卡片原声", a.top)).to_be_enabled()
    audio = a.top.locator("audio").element_handle()
    assert audio.evaluate("a=>a.paused && a.currentTime===0 && Math.abs(a.duration-3.8)<.0001")
    expect(a.top.locator(".vc-wave")).to_have_attribute("data-resolution", "selection", timeout=10000)
    a.shot(f"back-{width}")
    slider = a.top.locator(".vc-wave input")
    slider.press("ArrowRight")
    expect(slider).to_have_attribute("aria-valuetext", "00:47.2")
    slider.press("End")
    a.tap("播放卡片原声", a.top)
    p.wait_for_function("a=>!a.paused && a.currentTime<1.9", arg=audio)
    a.tap("循环", a.top)
    a.top.locator(".vc-speed").click(click_count=1)
    p.wait_for_function("a=>a.loop && a.playbackRate===1.25 && a.currentTime>2.8", arg=audio)
    p.wait_for_function("a=>!a.paused && a.currentTime<1.4", arg=audio, timeout=6500)
    a.shot(f"loop-{width}")
    a.tap("循环", a.top)
    slider.press("End")
    slider.press("ArrowLeft")
    a.tap("播放卡片原声", a.top)
    p.wait_for_function("a=>a.ended && !a.loop",arg=audio)
    assert audio.evaluate("a=>Math.abs(a.currentTime-3.8)<.0001")
    a.tap("能独立解释", a.top)
    expect(a.top).to_contain_text("已记录你的自评")
    assert audio.evaluate("a=>a.paused && !a.hasAttribute('src')")
    a.close()
    expect(a.top).to_contain_text("自评通过")
    a.tap("开始练习", a.top)
    a.tap("给我提示", a.top)
    a.top.locator("textarea").fill("有提示时的回答")
    a.tap("翻开听原声", a.top)
    a.tap("提示后能解释", a.top)
    a.close()
    expect(a.top).to_contain_text("借助提示")
    a.tap("开始练习", a.top)
    a.top.locator("textarea").fill("先翻开再退出")
    a.tap("翻开听原声", a.top)
    a.close()
    a.tap("开始练习", a.top)
    expect(a.top).to_contain_text("已查看答案")
    a.close()
    a.close()
    expect(a.l(".cover-meter")).to_contain_text("00:26")

def without_decoder(a, width):
    # Simulate a WebView that can play the original recording, but cannot
    # run a decoder worker. It must never fall back to exporting the file.
    p = a.page
    p.reload()
    a.l(".cover-title").wait_for()
    if a.l(".day-tabs").is_visible():
        a.l(".day-tabs button").filter(has_text="待复习").click()
    if not a.l(".review-list .vc-kind").count():
        a.tap("复习")
        a.l('[aria-label="复习队列"]').get_by_role("button",name="全部",exact=True).click()
    a.l(".review-row").filter(has=a.l(".vc-kind")).first.locator(".review-source").click()
    p.evaluate("window.Worker=undefined")
    a.tap("先听原声",a.top)
    expect(a.top).to_contain_text("起止可能略有偏差")
    expect(a.b("播放卡片原声",a.top)).to_be_enabled()
    original=a.top.locator("audio").element_handle()
    a.tap("播放卡片原声",a.top)
    p.wait_for_function("a=>!a.paused && a.currentTime>=47.1 && a.currentTime<51",arg=original)
    a.shot(f"local-only-{width}")
    a.top.get_by_role("button", name="导出单张原声卡 离线 HTML", exact=True).click()
    expect(a.top.locator(".vc-error")).to_be_visible()
    expect(a.b("保存 HTML",a.top)).to_be_disabled()
    expect(a.top.locator("audio")).to_have_count(0)
    assert original.evaluate("a=>a.paused")
    a.shot(f"safe-export-{width}")
    a.close()
    a.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--width", type=int)
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=opts.channel)
        for w,h in [(390,844),(1366,820),(320,640)]:
            if opts.width and opts.width!=w:
                continue
            a = App(browser,opts.port,opts.output,w,h)
            try:
                clip(a,w)
                challenge(a,w)
                without_decoder(a,w)
                assert not a.failures,a.failures
                print("PASS",w,"saved clip, reload, hidden back, correct boundaries, speed, wrap, grading, hints and abandoned flip")
            except Exception:
                if opts.output:
                    a.page.screenshot(path=opts.output/f"failed-{w}.png")
                print(a.l("body").inner_text()[-410:], a.failures)
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
