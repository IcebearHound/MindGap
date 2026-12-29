"""Record a synthetic class in real time, pause, open another tab and replay offline.

Use an isolated browser with the built-in fake microphone. No permission is
requested on the user's machine. The default run takes about 46 minutes.
"""

import argparse
import json
from pathlib import Path
from time import monotonic

from playwright.sync_api import expect, sync_playwright

from capture_window_smoke import lesson, start, waiting
from pwa_upgrade import Build, button, dialog, local_site, snap
from window_support import await_check


# Only sample counts and metadata during capture. Assemble the complete
# byte sequences for comparison once, after the take has been persisted.
STATUS = """async () => {
  const read = req => new Promise((ok,fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  const db = await read(indexedDB.open('MindGap.Studio'));
  try {
    const tx = db.transaction(['meta','take']);
    const {workspace:w,revision} = await read(tx.objectStore('meta').get('active'));
    const l = w.lessons.find(l => l.title === '声音实验');
    return {revision, count:await read(tx.objectStore('take').count()),
      size:parts.reduce((s,p)=>s+p.size,0), parts:parts.length, active:!!window.stream?.active,
      guarded:!!w.pending?.guarded, elapsed:w.pending?.elapsed, duration:l.duration,
      peaks:l.peaks?.length, visits:l.projection, notes:l.notes.map(n=>n.time),
      savedAudio:!!l.audio, errors:!!document.querySelector('.save-warning,.error-line')};
  } finally { db.close(); }
}"""


def record(browser, site, folder, length, pause):
    samples = []
    with lesson(browser, site) as (p, context):
        def audit(label):
            line = p.evaluate(STATUS)
            line.update(label=label, wall=round(monotonic() - t0, 2))
            samples.append(line)
            print(label, json.dumps(line), flush=True)
            (folder / "checkpoints.json").write_text(json.dumps(samples, indent=2), encoding="utf-8")
            assert not line["errors"], line
            return line

        def run_until(deadline):
            while monotonic() < deadline:
                # Let the application clock and MediaRecorder run unmodified.
                p.wait_for_timeout(min(60000, max(1, int((deadline - monotonic()) * 1000))))
                row = audit("recording")
                assert row["active"] and row["guarded"] and not row["savedAudio"], row
                assert abs(row["wall"] - paused - row["elapsed"]) < 12, row

        start(p)
        t0 = monotonic()
        paused = 0
        run_until(t0 + length * 0.22)
        button(p, "没跟上").click()
        first = monotonic() - t0
        run_until(t0 + length * 0.49)
        button(p, "下一页").click()
        page_turn = monotonic() - t0
        button(p, "暂停录音").click()
        t1 = monotonic()
        expect(p).to_have_title("已暂停 · 知隙")
        other = waiting(context, site)
        context.set_offline(True)
        before = audit("pause")
        snap(other, folder, "other")
        p.wait_for_timeout(max(0, int((t1 + pause - monotonic()) * 1000)))
        still = audit("resume")
        assert still["elapsed"] - before["elapsed"] < 6
        assert other.evaluate("!calls && !saved && !mutations.length")
        p.bring_to_front()
        button(p, "继续录音").click()
        expect(p).to_have_title("录音中 · 知隙")
        paused = monotonic() - t1
        run_until(t0 + length * 0.84 + paused)
        button(p, "没跟上").click()
        last = monotonic() - t0 - paused
        run_until(t0 + length + paused)
        assert other.evaluate("!calls && !saved && !mutations.length")
        snap(p, folder, "ending")
        active = monotonic() - t0 - paused
        button(p, "结束录音").click()
        expect(p.locator(".play-clock, .take-copy")).to_be_visible(timeout=120000)
        await_check(p, "saved === 1 || !!document.querySelector('.take-copy')")
        row = audit("saved")
        assert row["savedAudio"] and not row["active"] and row["peaks"] > 0, row
        expect(other.locator(".cover-title")).to_contain_text("声音实验", timeout=15000)
        assert other.evaluate("!calls && !saved && !mutations.length")
        other.close()
        result = p.evaluate("check()")
        print("Byte check", result, flush=True)
        assert result["files"] == result["saved"] == 1 and result["match"], result
        assert not (result["restored"] or result["pending"] or result["count"]), result
        assert 0 < result["pieces"] and len(row["notes"]) == 2
        assert abs(row["duration"] - active) < max(1.8, length * 0.002), (active, row)
        # “没跟上” starts the replay four seconds before the click.
        for observed, expected in zip(sorted(row["notes"]), [first - 4, last - 4], strict=True):
            assert abs(observed - expected) < 2, (observed, expected)
        assert [v["page"] for v in row["visits"]] == [0, 1], row
        assert abs(row["visits"][1]["start"] - page_turn) < 2, row
        p.reload(wait_until="domcontentloaded")
        expect(p.locator(".cover-title")).to_contain_text("声音实验")
        p.locator(".cover-title").click()
        ready = audit("offline")
        assert ready["savedAudio"] and ready["notes"] == row["notes"] and ready["duration"] == row["duration"]
        for target in sorted(row["notes"]):
            p.locator(".play-clock").click()
            dialog(p).locator('[name="to"]').fill(str(int(target)))
            button(dialog(p), "定位").click()
            button(p, "播放").click()
            expect(button(p, "暂停")).to_be_visible()
            await_check(p, """document.querySelector('.play-clock b').textContent
                .split(':').map(Number).reduce((a, b)=>a*60+b, 0) >= """ + str(int(target) + 1))
            button(p, "暂停").click()
        snap(p, folder, "offline-replay")
        print("PASS recorded", round(active, 2), "s, pause", round(paused, 2),
              "s, two timed notes, page turn, one owner, byte equality and offline replay")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--seconds", type=int, default=2700)
    cli.add_argument("--pause", type=int, default=40)
    cli.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    cli.add_argument("--build", type=Path, default=Path("dist"))
    cli.add_argument("--output", type=Path, required=True)
    options = cli.parse_args()
    if options.seconds < 30 or options.pause < 3:
        cli.error("use --seconds >= 30 and --pause >= 3")
    options.output.mkdir(exist_ok=False, parents=True)
    build = Build(options.build, "current")
    print("Build", build.release, flush=True)
    with sync_playwright() as api, local_site(build) as site:
        browser = api.chromium.launch(channel=options.channel, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            "--disable-background-networking", "--no-proxy-server"])
        try:
            record(browser, site, options.output, options.seconds, options.pause)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
