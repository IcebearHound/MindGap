"""Upgrade the shipped pre-lock client with a paused, unfinalized lesson.

The old worker must keep control until its last client goes away. The new
client may recover a legacy take only after an explicit interruption check.
Both builds run on one temporary origin with a fake microphone.
"""
import argparse
from pathlib import Path
from time import monotonic

from playwright.sync_api import sync_playwright, expect
from pwa_upgrade import Build, button, dialog, local_site, snap
from capture_window_smoke import lesson, waiting, wait_for


def exercise(browser, old, new, output):
    with local_site(old) as site, lesson(browser, site) as (p, context):
        release = 'meta[name="mindgap-release"]'
        expect(p.locator(release)).to_have_attribute("content", old.release)
        button(p, "课堂录音").click()
        button(dialog(p), "我已获同意，开始录音").click()
        expect(p.locator(".record-clock")).to_contain_text("录音中")
        button(p, "没跟上").click()
        wait_for(p, lambda row: row["count"] >= 1 and row["notes"] == 1)
        button(p, "暂停录音").click()
        expect(p.locator(".record-clock")).to_contain_text("已暂停")

        site.build = new
        p.evaluate("""async () => {
            const reg = await navigator.serviceWorker.getRegistration();
            await reg.update();
        }""")
        limit = monotonic() + 90
        while not p.evaluate("""async () => {
            const reg = await navigator.serviceWorker.getRegistration();
            return reg.waiting?.state === 'installed' && reg.active === navigator.serviceWorker.controller;
        }"""):
            if monotonic() > limit:
                raise AssertionError("New worker did not wait behind the previous release")
            p.wait_for_timeout(125)
        expect(p.locator(release)).to_have_attribute("content", old.release)
        expect(p.locator(".record-clock")).to_contain_text("已暂停")
        before = p.evaluate("check()")
        assert before["pending"] and not before["guarded"] and not before["files"], before
        snap(p, output, "earlier")
        p.close()

        q = waiting(context, site, "#open/record", "有一段录音尚未保存")
        expect(q.locator(release)).to_have_attribute("content", new.release)
        button(q, "重新检查").click()
        expect(q.locator(".capture-wait h1")).to_have_text("有一段录音尚未保存")
        state = q.evaluate("check()")
        assert state["pending"] and state["count"] >= before["count"] and state["notes"] == 1, state
        assert q.evaluate("!mutations.length && !saved && !calls && !location.hash")
        snap(q, output, "manual")
        button(q, "已确认中断，恢复片段").click()
        expect(q.locator(".playback .error-line")).to_contain_text("可能缺失", timeout=18000)
        expect(q.locator(".page-notes")).to_contain_text("没跟上")
        row = wait_for(q, lambda value: not value["count"])
        assert row["restored"] and row["files"] == 1 and row["bytes"] > 0 and row["notes"] == 1, row
        assert not (row["calls"] or row["saved"] or row["pending"]), row
        snap(q, output, "recovered")
        print("PASS paused previous version, real worker update, recheck, one recovery, note retained",
              old.release, new.release, row["bytes"], "bytes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--old", type=Path, required=True, help="Extracted 0.13.1 Pages client")
    parser.add_argument("--new", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    old, new = Build(args.old, "0.13.1"), Build(args.new, "new")
    assert old.release == "1753b1d2fb7e65d3c4d0399d" and new.release != old.release
    with sync_playwright() as w:
        browser = w.chromium.launch(channel=args.channel, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            "--disable-background-networking", "--no-proxy-server",
        ])
        try:
            exercise(browser, old, new, args.output)
        finally:
            browser.close()
