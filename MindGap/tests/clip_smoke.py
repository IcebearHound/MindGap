"""Playback and evidence in a browser without HTTP byte ranges (bundled Android assets)."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


class BundledServer(ThreadingHTTPServer):
    # Chromium opens multiple initial scripts and fonts before the player
    # starts. The default listen backlog of five can drop a local request.
    request_queue_size = 64


class Bundled(SimpleHTTPRequestHandler):
    # Assets like the APK's WAV are returned as whole, nonseekable streams.
    def send_header(self, keyword, value):
        if self.path.endswith(".wav") and keyword.lower() in ("accept-ranges", "content-length"):
            return
        super().send_header(keyword, value)

    def log_message(self, *_):
        pass


def confirm(a, width):
    if width == 360:
        # A partial offline pack can fail once. Keep the requested page on
        # retry and wait for the learner before resuming sound.
        a.page.route("**/*.wav", lambda r: r.fulfill(status=200, body=b"", content_type="audio/wav"), times=1)
    a.tap("继续回放")
    if width == 360:
        a.tap("重新载入录音")
        expect(a.l(".play-clock b")).to_have_text("00:26")
        a.tap("播放")
    expect(a.b("暂停")).to_be_visible(timeout=16000)
    # Check the *first* second. Waiting until 27 s can falsely pass if the
    # player started at zero and played through the wrong two slides.
    a.page.wait_for_function("""() => {
      const time = document.querySelector('.play-clock b')?.innerText
      return time && time !== '00:26'
    }""", timeout=6000)
    a.tap("暂停")
    first = a.l(".play-clock b").inner_text()
    assert "00:26" <= first <= "00:33", "unexpected playhead after P3: " + first
    expect(a.l(".example-slide .sample-index")).to_have_text("03")
    a.tap("下一页")
    a.tap("闭卷复习")
    a.l(".recall-mask textarea").fill("COUNT(course_id) 为 1，COUNT(*) 为 0。")
    a.tap("对照原文")
    a.l(".recall-pair").first.click()
    player = a.top.locator(".memory-audio")
    expect(player).to_contain_text("00:45")
    def btn(name):
        return a.b(name, player)

    slider = player.get_by_role("slider", name="原声片段进度")
    expect(btn("回听课堂原声")).to_be_enabled()
    clock = player.locator("audio").element_handle()
    start, end = slider.evaluate("s => [Number(s.min), Number(s.max)]")
    assert 45 <= start < 46 and start < end <= start + 24
    a.page.wait_for_function("([a,t])=>!a.seeking&&Math.abs(a.currentTime-t)<0.025", arg=[clock, start])
    assert clock.evaluate("a => a.paused")
    speed = player.get_by_role("combobox", name="片段播放速度")
    speed.select_option("0.75")
    assert clock.evaluate("a=>a.playbackRate") == 0.75
    a.shot(f"clip-{width}")
    btn("回听课堂原声").click()
    a.page.wait_for_function("([a,t])=> !a.paused && a.currentTime>t+0.35", arg=[clock, start], timeout=6000)
    btn("暂停课堂原声").click()
    assert start < clock.evaluate("a=>a.currentTime") < start + 6
    speed.select_option("1.5")
    slider.press("End")
    slider.press("ArrowLeft")
    a.page.wait_for_function("([a,t])=> !a.seeking && Math.abs(a.currentTime-t)<0.05", arg=[clock, end-1])
    btn("回听课堂原声").click()
    a.page.wait_for_function("([a,t])=>a.paused&&a.currentTime>=t-0.01", arg=[clock, end], timeout=5000)
    assert clock.evaluate("a=>a.currentTime") < end + 0.5
    btn("回听课堂原声").click()
    a.page.wait_for_function("([a,t])=> !a.paused && a.currentTime>t+0.2 && a.currentTime<t+2",
                             arg=[clock, start], timeout=5000)
    btn("暂停课堂原声").click()
    btn("回到片段开头").click()
    a.page.wait_for_function("([a,t])=> !a.seeking && Math.abs(a.currentTime-t)<0.025", arg=[clock, start])
    btn("回听课堂原声").click()
    a.close()
    a.page.wait_for_function("a=>a.paused&&!a.hasAttribute('src')", arg=clock)
    expect(a.l(".recall-after textarea")).to_have_value("COUNT(course_id) 为 1，COUNT(*) 为 0。")
    a.tap("回到课堂")
    expect(a.l(".transport .rate")).to_have_text("1×")
    expect(a.l(".play-clock b")).to_have_text("00:45")
    assert not a.failures, a.failures
    print(f"PASS {width} main {first}; clip {start:.3f}–{end:.3f}, seek, pause, stop, replay, close")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    assert (args.root / "index.html").is_file()
    with BundledServer(("127.0.0.1", 0), partial(Bundled, directory=str(args.root))) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as pw:
                b = pw.chromium.launch(channel="chrome", headless=True)
                for width, height in [(1366, 860), (360, 800)]:
                    a = App(b, server.server_port, args.output, width, height)
                    try:
                        confirm(a, width)
                    except Exception:
                        if args.output:
                            a.page.screenshot(path=args.output / f"issue-{width}.png")
                        raise
                    finally:
                        a.exit()
                b.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
