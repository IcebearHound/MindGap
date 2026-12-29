"""Use a text-only demo, fetch just the optional recording and reopen it offline."""
import argparse
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from pwa_upgrade import Build, SCOPE, cache_keys, local_site, wait_for_control
from window_support import check


def run(a, site, args, width):
    p = a.page
    p.on("requestfailed", lambda r: a.failures.append((r.url, r.failure)) if r.url.startswith("http:") else None)
    wavs = []
    p.on("request", lambda req: wavs.append(req.url) if req.url.endswith(".wav") else None)
    (sample,) = [key for key in site.build.keys if key.endswith(".wav")]
    wav = sample.split("/", 1)[1]

    def inspect(name):
        check(p, args, str(width) + "-" + name)
        assert not a.failures, a.failures

    wait_for_control(p)
    p.context.set_offline(True)
    start = len(site.build.requests)
    home = a.l(".voice-trial-open")
    expect(home).to_contain_text("试做一题")
    expect(a.b("继续学习")).to_be_visible()
    expect(a.l(".cover-meter")).to_contain_text("页")
    assert sample not in cache_keys(p)
    inspect("home")
    home.click()
    a.tap("行数 1，非空课程号 0", a.top)
    expect(a.top.locator(".tc-words p")).to_have_count(2)
    expect(a.top.locator(".vc-save, .vc-wave")).to_have_count(0)
    expect(a.top.locator(".tc-counts b")).to_have_text(["1", "0", "0"])
    a.tap("重修同一门", a.top)
    expect(a.top.locator(".tc-counts b")).to_have_text(["2", "2", "1"])
    inspect("text")
    a.close()
    a.l(".cover-rewind").click()
    expect(a.top.locator(".rw-text-only")).to_contain_text("示例录音未缓存")
    expect(a.top.locator(".rw-lines")).to_be_visible()
    expect(a.top.locator("audio")).to_have_count(0)
    inspect("captions")
    a.close()
    home.click()
    a.tap("行数 0，非空课程号 0", a.top)
    a.tap("查看课件原文", a.top)
    a.tab("转写")
    expect(a.l(".captions .cue").first).to_be_visible()
    expect(a.b("原声制卡")).to_have_count(0)
    expect(a.b("对照课件校对")).to_be_visible()
    expect(a.l(".captions .stamp svg")).to_have_count(0)
    inspect("transcript")
    a.tap("示例录音未缓存")
    download = a.top.get_by_role("button", name=re.compile("下载示例录音"))
    expect(download).to_be_disabled()
    expect(a.top).to_contain_text("当前离线")
    download.focus()
    p.keyboard.press("Enter")
    expect(download).to_be_focused()
    expect(a.top).to_contain_text("当前离线")
    inspect("pending")
    assert wavs == [] and wav not in site.build.requests, wavs
    p.context.set_offline(False)
    expect(download).to_be_enabled()
    expect(download).to_be_focused()
    p.keyboard.press("Enter")
    expect(a.top.locator(".offline-audio")).to_be_focused(timeout=30000)
    expect(a.top.locator(".offline-read")).to_have_count(0)
    expect(a.top.get_by_role("button", name=re.compile("下载阅读包"))).to_be_enabled()
    expect(a.top.get_by_role("button", name=re.compile("下载离线包"))).to_be_enabled()
    assert sample in cache_keys(p)
    inspect("ready")
    a.close()
    p.context.set_offline(True)
    a.tap("载入示例录音")
    expect(a.b("播放")).to_be_enabled()
    expect(a.b("原声制卡")).to_be_visible()
    expect(a.b("对照课件听校")).to_be_visible()
    a.tap("播放")
    a.tap("暂停")
    response = p.goto(site.url, wait_until="domcontentloaded")
    assert response.ok and response.from_service_worker
    expect(home).to_contain_text("试原声卡")
    expect(a.b("继续回放")).to_be_visible()
    home.click()
    a.tap("行数 1，非空课程号 1", a.top)
    expect(a.top.locator(".vc-wave")).to_have_attribute("data-resolution", "selection")
    a.tap("播放卡片原声", a.top)
    a.tap("暂停卡片原声", a.top)
    expect(a.top.locator(".vc-save")).to_be_visible()
    inspect("heard")
    actual = site.build.requests[start:]
    assert actual.count(wav) == 1, actual
    assert not any(t.startswith(("reader/", "models/")) or t in site.build.readers for t in actual), actual
    print("PASS", width, "text demo, rewind, transcript, one recording", site.build.keys[sample],
          "bytes, offline replay and card", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=Path("dist"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--channel", choices=("chrome", "msedge"), default="chrome")
    parser.add_argument("--axe", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as pw, local_site(Build(args.build, "current")) as site:
        browser = pw.chromium.launch(channel=args.channel)
        for width, height in ((390, 844), (1366, 820), (320, 640)):
            site.build.requests.clear()
            a = App(browser, site.server_port, args.output, width, height, scope=SCOPE)
            try:
                run(a, site, args, width)
            except Exception:
                a.page.screenshot(path=args.output / f"{width}-failed.png")
                print(a.failures[:4], flush=True)
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
