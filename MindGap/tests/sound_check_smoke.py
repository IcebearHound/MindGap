"""Optional five-second check. Fresh local build, Chrome's fake microphone and generated PCM only."""
import argparse
from array import array
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import wave

from playwright.sync_api import sync_playwright, expect
from pwa_upgrade import Build, button, dialog, local_site, wait_for_control
from window_support import await_check, check


HOOK = """(() => {
  if (location.protocol !== 'http:') return;
  window.calls = window.playback = window.writes = window.inputs = 0;
  window.clips = new Set();
  const open = URL.createObjectURL, close = URL.revokeObjectURL;
  URL.createObjectURL = blob => {
      const url = open.call(URL,blob);
      if (blob.type.startsWith('audio/')) clips.add(url);
      return url;
  };
  URL.revokeObjectURL = url => { clips.delete(url); close.call(URL,url); };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function(...args) {
     playback++;
     return play.apply(this,args);
  };
  const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async opts => {
    calls++;
    if (window.denied) throw new DOMException('no','NotAllowedError');
    if (window.deferPermission) await new Promise(ok => {window.grant = ok;});
    const stream = await get(opts);
    window.stream = stream;
    return stream;
  };
  const start = MediaRecorder.prototype.start;
  MediaRecorder.prototype.start = function(...args) {
    inputs++;
    return start.apply(this,args);
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function(...args) {
    if (this.transaction.db.name === 'MindGap.Studio' && window.observeWrites) writes++;
    return put.apply(this,args);
  };
})();"""


def launch(w, folder, args, quiet):
    rate = 48000
    path = folder / ("test-quiet.wav" if quiet else "test-tone.wav")
    with wave.open(str(path), "wb") as audio:
        audio.setparams((1, 2, rate, 0, "NONE", "NONE"))
        tone = array("h", (round(12000 * math.sin(2 * math.pi * 733 * i / rate)) for i in range(rate)))
        audio.writeframes(bytes(rate * 2 * 12) if quiet else tone.tobytes() * 12)
    return w.chromium.launch(channel=args.channel, args=[
        "--disable-background-networking", "--no-proxy-server",
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        f"--use-file-for-fake-audio-capture={path}",
    ])


def exercise(browser, site, args, quiet):
    errors = []
    with browser.new_context(locale="zh-CN", viewport={"width": 390, "height": 844},
                             has_touch=True, is_mobile=True) as context:
        context.add_init_script(HOOK)
        context.on("request", lambda r: errors.append(r.url) if
                   r.url.startswith(("http:", "https:")) and not r.url.startswith(site.url) else None)
        p = context.new_page()
        p.set_default_timeout(14000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.goto(site.url + "#open/record")
        expect(dialog(p)).to_contain_text("开始记课")
        wait_for_control(p)
        context.set_offline(True)
        p.evaluate("window.observeWrites = true")
        dialog(p).locator("input[name=title]").fill("课堂标题要保留")
        button(dialog(p), "试音 5 秒").click()
        expect(dialog(p)).to_contain_text("上课前")
        assert not p.evaluate("calls || clips.size || inputs || playback")
        check(p, args, "check-confirm")
        go = button(dialog(p), "已获同意，试录 5 秒")
        go.click()
        stage = p.locator(".sound-stage")
        expect(stage).to_contain_text("正在试录")
        expect(stage.locator("progress")).to_be_visible()
        p.wait_for_timeout(1300)
        check(p, args, "check-live")
        expect(stage.locator(".sample-wave i")).to_have_count(40, timeout=10000)
        assert p.evaluate("calls === 1 && !stream.active && clips.size === 1 && !playback && inputs === 1")
        expect(stage).to_contain_text("几乎没有录到声音" if quiet else "试录完成")
        check(p, args, "check-quiet" if quiet else "check-hear")
        button(dialog(p), "回听试音").click()
        p.locator(".sample-wave .heard").first.wait_for()
        button(dialog(p), "暂停试音").click()
        assert p.evaluate("playback === 1 && !stream.active")
        if not quiet:
            p.set_viewport_size({"width": 320, "height": 568})
            p.evaluate("document.documentElement.dataset.scale = 'large'; document.documentElement.dataset.theme='dark'")
            check(p, args, "check-dark")
            button(dialog(p), "重新试录").click()
            expect(stage).to_contain_text("正在试录")
            assert not p.evaluate("clips.size")
            button(dialog(p), "取消试音").click()
            assert p.evaluate("calls === 2 && !stream.active && !clips.size && inputs === 2")
            p.evaluate("window.denied = true")
            go.click()
            expect(dialog(p).get_by_role("alert")).to_contain_text("麦克风权限")
            check(p, args, "check-denied")
            p.evaluate("window.denied = false; window.deferPermission = true; window.stream = null")
            go.click()
            await_check(p, "typeof window.grant === 'function'")
            p.keyboard.press("Escape")
            expect(p.locator(".sound-check")).to_have_count(0)
            p.evaluate("grant()")
            await_check(p, "stream !== null && !stream.active")
            assert p.evaluate("inputs === 2 && !clips.size")
            p.evaluate("window.deferPermission = false")
            button(dialog(p), "试音 5 秒").click()
            go.click()
            expect(stage).to_contain_text("正在试录")
            p.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
            expect(stage).to_contain_text("上课前")
            assert p.evaluate("!stream.active && inputs === 3")
            p.keyboard.press("Escape")
        else:
            button(dialog(p), "清除并返回").click()
        expect(dialog(p).locator("input[name=title]")).to_have_value("课堂标题要保留")
        expect(dialog(p).get_by_role("checkbox")).not_to_be_checked()
        assert p.evaluate("!clips.size && !writes && !stream.active && playback === 1")
        if quiet:
            p.reload()
            button(p, "更多功能").click()
            dialog(p).get_by_text("使用指南", exact=True).click()
            dialog(p).get_by_text("检查麦克风", exact=True).click()
            expect(dialog(p)).to_contain_text("上课前")
            assert p.evaluate("!calls && !clips.size && !inputs")
            p.keyboard.press("Escape")
            expect(dialog(p)).to_contain_text("录下自己的第一节课")
        assert not errors, errors
        print("PASS offline, explicit start and playback, no lesson writes, permission reset,",
              "silence" if quiet else "tone, retry, denied, late grant, pagehide", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--axe", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as folder, sync_playwright() as w, local_site(Build(args.dist, "qa")) as site:
        for quiet in (False, True):
            b = launch(w, Path(folder), args, quiet)
            try:
                exercise(b, site, args, quiet)
            finally:
                b.close()
