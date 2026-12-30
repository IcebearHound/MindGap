"""Upgrade a shipped client with a paused, unfinalized lesson.

A pre-lock recording requires explicit confirmation. A locked recording
must be recovered once without a prompt once its owner has disappeared.
Both builds run on one temporary origin with a fake microphone.
"""
import argparse
from pathlib import Path
from time import monotonic

from playwright.sync_api import sync_playwright, expect
from pwa_upgrade import Build, button, dialog, local_site, snap
from capture_window_smoke import lesson, open_tab, waiting, wait_for


# Only the documented, unmodified historical releases. Check the bytes on
# disk, not just the UI label or in-memory media events from the closed tab.
PRIOR_BUILDS = {"1753b1d2fb7e65d3c4d0399d": "0.13.1", "90218dac7132d788351c648f": "0.14.0"}
AUDIO_DIGEST = """async pending => {
    const read = req => new Promise((ok, fail) => {
        req.onsuccess=()=>ok(req.result); req.onerror=()=>fail(req.error);
    });
    const db = await read(indexedDB.open("MindGap.Studio"));
    try {
        const tx = db.transaction(["meta","take","files"]);
        const {workspace}=await read(tx.objectStore("meta").get("active"));
        const lesson=workspace.lessons.find(l=>l.title==="声音实验");
        const blobs=pending ? await read(tx.objectStore("take").getAll())
              : [await read(tx.objectStore("files").get(lesson.audio))];
        if (!blobs.length || blobs.some(b=>!(b instanceof Blob) || !b.size))
            throw Error("Missing durable recording");
        const buf=await new Blob(blobs).arrayBuffer();
        return [buf.byteLength,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)))];
    } finally { db.close(); }
}"""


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
        guarded = PRIOR_BUILDS[old.release] == "0.14.0"
        assert before["pending"] and before["guarded"] == guarded and not before["files"], before
        committed = p.evaluate(AUDIO_DIGEST, True)
        snap(p, output, "earlier")
        p.close()

        if guarded:
            q = open_tab(context, site.url)
            expect(q.locator(release)).to_have_attribute("content", new.release)
        else:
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
        assert q.evaluate(AUDIO_DIGEST, False) == committed
        snap(q, output, "recovered")
        q.reload(wait_until="domcontentloaded")
        q.locator(".cover-title").wait_for()
        again = q.evaluate("check()")
        assert again["files"] == again["notes"] == 1 and not again["pending"]
        assert not (again["calls"] or again["saved"] or again["count"])
        assert q.evaluate(AUDIO_DIGEST, False) == committed
        print("PASS paused previous version, real worker update, one recovery, exact bytes after reload,",
              "guarded" if guarded else "manual",
              old.release, new.release, row["bytes"], "bytes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--old", type=Path, required=True, help="Extracted 0.13.1 or 0.14.0 Pages client")
    parser.add_argument("--new", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    old, new = Build(args.old, "prior"), Build(args.new, "new")
    assert old.release in PRIOR_BUILDS and new.release != old.release
    with sync_playwright() as w:
        browser = w.chromium.launch(channel=args.channel, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            "--disable-background-networking", "--no-proxy-server",
        ])
        try:
            exercise(browser, old, new, args.output)
        finally:
            browser.close()
