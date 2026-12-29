"""No sign-in or microphone needed. Play the synthetic SQL example end to end."""
from __future__ import annotations

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


def trial(a, w):
    p = a.page
    open_button = a.l(".voice-trial-open")
    expect(a.l(".cover-by")).to_contain_text("示例课堂")
    expect(open_button).to_be_visible()
    a.shot(f"today-{w}")
    open_button.click()
    expect(a.top).to_contain_text("小林一门课也没选")
    a.shot(f"trial-{w}")
    a.tap("行数 0，非空课程号 0", a.top)
    expect(a.top).to_contain_text("别漏掉")
    expect(a.top.locator(".tc-answer h2")).to_be_in_viewport(ratio=0.97)
    expect(a.b("播放卡片原声", a.top)).to_be_enabled()
    expect(a.top.locator(".vc-wave")).to_have_attribute("data-resolution", "selection", timeout=10000)
    a.shot(f"answer-{w}")
    a.tap("播放卡片原声", a.top)
    audio = a.top.locator("audio").element_handle()
    p.wait_for_function("a=>!a.paused && a.currentTime>.4 && Math.abs(a.duration-15)<.0001",arg=audio)
    a.tap("读两句原话", a.top)
    expect(a.top.locator(".tc-words p")).to_have_count(2)
    a.shot(f"read-{w}")
    a.tap("收起原话", a.top)
    for label, counts in [("没选课",[1,0,0]), ("选了 1 门",[1,1,1]), ("重修同一门",[2,2,1])]:
        a.tap(label, a.top)
        expect(a.top.locator(".tc-counts b")).to_have_text(list(map(str,counts)))
        expect(a.top.locator(".tc-line")).to_have_count(counts[0])
    a.top.locator(".tc-lab").scroll_into_view_if_needed()
    a.shot(f"lab-{w}")
    a.tap("再猜一次",a.top)
    expect(a.top.locator(".tc-first h2")).to_be_in_viewport(ratio=0.97)
    assert audio.evaluate("a=>a.paused && !a.hasAttribute('src')")
    a.tap("行数 1，非空课程号 1", a.top)
    expect(a.top).to_contain_text("空值不算")
    a.close()
    p.reload()
    expect(open_button).to_be_visible()
    expect(a.l(".cover-meter")).to_contain_text("00:26")
    open_button.press("Enter")
    a.b("行数 1，非空课程号 0", a.top).press("Enter")
    expect(a.top).to_contain_text("答对了")
    a.top.locator(".vc-save").click()
    expect(a.b("加入复习", a.top)).to_be_enabled()
    a.shot(f"store-{w}")
    a.tap("加入复习",a.top)
    expect(a.top.locator(".vc-save")).to_contain_text("查看原声卡")
    a.close()
    expect(open_button).to_have_count(0)
    expect(a.l(".review-list .vc-kind")).to_have_count(1)
    a.shot(f"saved-{w}")
    p.reload()
    expect(a.l(".cover-title")).to_be_visible()
    expect(open_button).to_have_count(0)
    if a.l(".day-tabs").is_visible():
        expect(a.l(".day-tabs button").filter(has_text="待复习")).to_have_attribute("aria-pressed","true")
    expect(a.l(".review-list .vc-kind")).to_have_count(1)
    expect(a.l(".cover-meter")).to_contain_text("00:26")
    a.shot(f"review-{w}")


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
        for w,h in [(390,844),(1366,820),(320,640),(768,1024),(844,390)]:
            if opts.width and opts.width != w:
                continue
            a = App(browser,opts.port,opts.output,w,h)
            try:
                trial(a,w)
                assert not a.failures,a.failures
                print("PASS",w,"onboarding, audio, captions, live counters, reset, save and reload")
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
