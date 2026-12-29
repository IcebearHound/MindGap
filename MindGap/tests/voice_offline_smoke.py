"""Offline study with a personal attachment, then a v5 local-copy recovery.

Runs entirely on loopback. The Android storage bridge is a test double.
The library belongs to a fresh throwaway Chromium context.
"""
import argparse
import base64
import io
from pathlib import Path
import re
import tempfile
import wave

from playwright.sync_api import expect, sync_playwright

import pwa_upgrade as web
from android_recovery_smoke import BRIDGE, DB, NOTE, Phone, validate
from client_smoke import App
from reading_position_smoke import at
from voice_files_smoke import WAV, attach, home, row


def exercise(a, tmp):
    p = a.page
    failed = []
    p.on("requestfailed", lambda req: failed.append(req.resource_type) if req.url.startswith("http:") else None)
    p.wait_for_function("() => !!navigator.serviceWorker.controller", timeout=60000)
    a.enter(dict(name="联结练习.md", mimeType="text/markdown",
                 buffer="# 观测\n如果没有选课，要统计到哪一行？".encode()))
    # Import the test recording as an actual local attachment. No default
    # sample audio or model download is needed to make the page playable.
    attach(a, dict(name="观测课堂.wav", mimeType="audio/wav", buffer=WAV.read_bytes()))
    at(a, 48)
    # Include the recovery fixture's sentinel note. Its guard refuses any
    # other profile, even in a temporary browser.
    a.tap("记一笔")
    a.top.locator("textarea").first.fill(NOTE)
    a.tap("保存笔记", a.top)
    a.tap("没跟上")
    home(a)
    loaded = p.evaluate("()=>performance.getEntriesByType('resource').map(e=>e.name)")
    assert not any("/models/" in f or "/Export-" in f or "/audio.worker-" in f for f in loaded)
    p.context.set_offline(True)
    p.reload()
    expect(a.l("html")).to_have_attribute("data-device-fonts", "")
    a.l(".cover-title").wait_for()
    a.shot("offline-own-audio")
    a.l(".cover-rewind").click()
    a.l(".rewind .vc-save").click()
    expect(a.top.locator(".vc-wave")).to_have_attribute("data-resolution", "selection", timeout=15000)
    a.top.locator("[name=question]").fill("左连接为什么保留这个学生？")
    a.top.locator("[name=answer]").fill("不随单张卡片分享的要点")
    a.tap("加入复习", a.top)
    a.l(".rewind .vc-saved").click()
    a.top.locator(".vc-export-link").click()
    expect(a.b("保存 HTML", a.top)).to_be_enabled(timeout=15000)
    duration = a.top.locator("audio").evaluate("a=>a.duration")
    assert 0.4 <= duration <= 26
    with p.expect_download() as download:
        a.tap("保存 HTML", a.top)
    dest = tmp / "offline.html"
    download.value.save_as(dest)
    text = dest.read_text("utf-8")
    assert "左连接为什么保留这个学生？" in text and "不随单张卡片分享的要点" not in text
    assert "联结练习" not in text and "观测课堂.wav" not in text
    source, = re.findall(r"data:audio/wav;base64,([a-zA-Z0-9+/=]+)", text)
    with wave.open(io.BytesIO(base64.b64decode(source, validate=True))) as selected:
        assert selected.getnframes() == round(16000 * duration)
        assert selected.getnchannels() == 1 and selected.getframerate() == 16000
    p.reload()
    a.l(".cover-title").wait_for()
    before = p.evaluate(DB, "read")
    assert before["row"]["workspace"]["version"] == 5 and len(before["digests"]) == 2
    assert not failed, failed
    print("PASS unvisited offline recorder tools, local audio, private HTML export", duration, "s", flush=True)

    p.context.set_offline(False)
    expect(a.l("html")).not_to_have_attribute("data-device-fonts", "")
    store = Phone()
    p.expose_function("phoneStore", store.dispatch)
    p.add_init_script(BRIDGE)
    p.reload()
    p.wait_for_function("() => !!window.saved", timeout=30000)
    a.l(".cover-title").wait_for()
    assert store.copy["count"] == 2 and not store.errors
    after = validate(a, before)
    p.evaluate(DB, "lose")
    p.reload()
    a.l(".recovery-screen").wait_for()
    assert p.evaluate(DB, "read") == {"row": None, "digests": []}
    a.tap("恢复本机副本")
    a.l(".cover-title").wait_for()
    validate(a, after)
    row(a).click()
    a.tap("开始练习", a.top)
    expect(a.top).not_to_contain_text("不随单张卡片分享的要点")
    a.top.locator("textarea").fill("原来的行还在")
    a.tap("翻开听原声", a.top)
    expect(a.top).to_contain_text("不随单张卡片分享的要点")
    a.tap("播放卡片原声", a.top)
    audio = a.top.locator("audio").element_handle()
    p.wait_for_function("a=>a.currentTime>.25 && !a.paused", arg=audio)
    assert abs(audio.evaluate("a=>a.duration") - duration) < .001
    a.shot("recovered-voice")
    assert not store.errors and not a.failures, (store.errors, a.failures)
    print("PASS v5 simulated Android copy, recovery, exact attachment hashes and card playback", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", default="chrome", choices=("chrome", "msedge"))
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    build = web.Build(args.build, "local")
    print("Testing", build.release, flush=True)
    with web.local_site(build) as site, tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, headless=True)
        a = App(browser, site.server_port, args.output, 390, 844, scope=web.SCOPE)
        try:
            exercise(a, Path(tmp))
        except Exception:
            print(a.l("body").inner_text()[-480:], a.failures[:2], flush=True)
            if args.output:
                a.page.screenshot(path=args.output/"offline-error.png")
            raise
        finally:
            a.exit()
            browser.close()


if __name__ == "__main__":
    main()
