"""Crash after a failed microphone write between two durable WebM events."""
import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

from capture_window_smoke import start, lesson, wait_for, waiting, fail_once
from pwa_upgrade import Build, button, dialog, local_site
from window_support import await_check, check


def files(p):
    return p.evaluate("""async () => {
        const read = r => new Promise((ok,fail) => {
            r.onsuccess=()=>ok(r.result);
            r.onerror=()=>fail(r.error);
        });
        const db=await read(indexedDB.open('MindGap.Studio'));
        try {
            const tx=db.transaction(['meta','files']);
            const {workspace:w}=await read(tx.objectStore('meta').get('active'));
            const l=w.lessons.find(l=>l.title==='声音实验');
            const selected=l.files.filter(f => ['file','audio'].includes(f.kind));
            const blobs=await Promise.all(selected.map(f=>read(tx.objectStore('files').get(f.id))));
            return Promise.all(blobs.map(async (b,i)=>({
                bytes:Array.from(new Uint8Array(await b.arrayBuffer())),kind:selected[i].kind
            })));
        } finally { db.close(); }
    }""")


def verify_zip(content, survived, gap, external):
    with ZipFile(BytesIO(content)) as z:
        names = ["说明.txt"]
        if gap and external:
            names.append("start.webm")
            assert z.read("start.webm") == survived[0]
        note = z.read("说明.txt").decode("utf-8-sig")
        assert f"第 {gap + 1} 段缺失" in note and "未加密" in note and "声音实验" not in note
        for i, data in survived.items():
            if i > gap:
                name = f"{i + 1:08d}.part"
                names.append(name)
                assert z.read(name) == data
        assert z.namelist() == names


def interrupt(browser, site, args, gap):
    with lesson(browser, site) as (p, context):
        p.evaluate("""index => {
            const put = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function(blob,key) {
                if (this.name === 'take' && key[1] === index)
                    throw new DOMException('Simulated full disk','QuotaExceededError');
                return put.apply(this, arguments);
            };
        }""", gap)
        start(p)
        button(p, "没跟上").click()
        expect(p.locator(".on-air .error-line")).to_contain_text("录音暂存失败", timeout=15000)
        button(p, "结束录音").click()
        expect(dialog(p)).to_contain_text("还有录音片段未写入")
        q = waiting(context, site)
        q.set_viewport_size({"width": 360 if gap else 320, "height": 704})
        context.set_offline(True)
        blocks = p.evaluate("""async () => Promise.all(parts.map(async blob =>
            Array.from(new Uint8Array(await blob.arrayBuffer()))))""")
        assert len(blocks) > gap + 1, "Expected a final event after the failed write"
        survived = {i: bytes(n) for i, n in enumerate(blocks) if i != gap}
        p.close()
        panel = dialog(q)
        expect(panel).to_contain_text("第 2 段缺失" if gap else "首段缺失")
        before = q.evaluate("check()")
        assert before["pending"] and before["count"] == len(survived)
        assert not before["files"] and not before["saved"] and before["notes"] == 1
        preview = panel.locator("audio")
        expect(preview).to_have_count(1 if gap else 0)
        if gap:
            assert preview.evaluate("a => a.paused")
            preview.evaluate("a => a.play()")
            await_check(q, "document.querySelector('dialog[open] audio').currentTime > 0.2")
            preview.evaluate("a => a.pause()")
        check(q, args, "preview-" + str(gap))
        with q.expect_download() as event:
            button(panel, "另存全部片段 ZIP").click()
        assert event.value.suggested_filename.endswith(".zip")
        verify_zip(event.value.path().read_bytes(), survived, gap, True)
        expect(panel.locator(".take-copy [role=status]")).to_contain_text("已请求下载")
        assert q.evaluate("check()") == before
        r = waiting(context, site)
        fail_once(q, "files")
        button(panel, "保存到课堂").click()
        expect(button(panel, "重试保存")).to_be_enabled()
        expect(panel).to_contain_text("剩余存储不足")
        assert q.evaluate("check()") == before
        expect(r.locator(".capture-wait")).to_be_visible()
        check(q, args, "quota-" + str(gap))
        button(panel, "重试保存").click()
        expect(r.locator(".cover-title")).to_contain_text("声音实验")
        expect(q.locator(".page-notes")).to_contain_text("没跟上")
        row = wait_for(q, lambda row: not row["pending"] and not row["count"])
        assert not row["saved"] and row["notes"] == 1 and row["files"] == int(bool(gap)), row
        if gap:
            expect(q.locator(".playback .error-line")).to_contain_text("部分声音缺失")
        else:
            expect(q.locator(".playback")).to_have_count(0)
        for page in [q, r]:
            rows = files(page)
            assert len(rows) == 1 + int(bool(gap))
            for f in rows:
                if f["kind"] == "file":
                    verify_zip(bytes(f["bytes"]), survived, gap, False)
                else:
                    assert gap and bytes(f["bytes"]) == survived[0]
        r.close()
        assert q.reload(wait_until="domcontentloaded").from_service_worker
        expect(q.locator(".cover-title")).to_contain_text("声音实验")
        q.locator(".cover-title").click()
        expect(q.locator(".page-notes")).to_contain_text("没跟上")
        assert files(q) == rows
        if gap:
            button(q, "播放").click()
            expect(button(q, "暂停")).to_be_visible()
            button(q, "暂停").click()
        else:
            assert not q.locator(".playback").count()
        print("PASS skipped", gap + 1, "surviving bytes", [len(s) for s in survived.values()],
              "archive, retry, one note, offline reload", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--axe", type=Path)
    opts = parser.parse_args()
    opts.output.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as api, local_site(Build(opts.build, "current")) as current:
        b = api.chromium.launch(channel=opts.channel, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            "--disable-background-networking", "--no-proxy-server",
        ])
        try:
            for missing in (0, 1):
                interrupt(b, current, opts, missing)
        finally:
            b.close()
