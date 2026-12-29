"""Multi-window capture tests against one packaged build. Chrome/Edge fake input only."""
import argparse
from contextlib import contextmanager
from pathlib import Path
from time import monotonic

from playwright.sync_api import sync_playwright, expect
from pwa_upgrade import Build, local_site, button, dialog, snap, wait_for_control
from window_support import await_check


# Compare actual MediaRecorder events to the one persisted file, including
# its header and final piece. Observe committed IDB state from every window.
HOOK = """(() => {
  if (location.protocol !== 'http:') return;
  window.calls = window.saved = 0;
  window.parts = [];
  window.mutations = [];
  for (const op of ['put', 'add', 'delete', 'clear']) {
    const original = IDBObjectStore.prototype[op];
    IDBObjectStore.prototype[op] = function(value, ...rest) {
      if (this.transaction.db.name === 'MindGap.Studio')
        mutations.push([this.name, op, value?.revision, value?.workspace?.pending?.elapsed]);
      return original.apply(this, arguments);
    };
  }
  addEventListener('mg-saved', () => saved++);
  const devices = navigator.mediaDevices;
  const get = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async opts => {
    calls++;
    if (window.deny) throw new DOMException('Denied in test', 'NotAllowedError');
    if (window.hold) await new Promise(ok => { window.allow = ok; });
    window.stream = await get(opts);
    return stream;
  };
  const start = MediaRecorder.prototype.start;
  MediaRecorder.prototype.start = function(...args) {
    this.addEventListener('dataavailable', e => { if (e.data.size) parts.push(e.data); });
    return start.apply(this, args);
  };
  const read = req => new Promise((ok,fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  window.check = async () => {
    const db = await read(indexedDB.open('MindGap.Studio'));
    const tx = db.transaction(['meta','take','files']);
    const {workspace:w,revision} = await read(tx.objectStore('meta').get('active'));
    const lesson = w.lessons.find(l => l.title === '声音实验');
    const count = await read(tx.objectStore('take').count());
    const audio = lesson.files.filter(f => f.kind === 'audio');
    const file = lesson.audio && await read(tx.objectStore('files').get(lesson.audio));
    db.close();
    const expected = new Uint8Array(await new Blob(parts).arrayBuffer());
    const recorded = file && new Uint8Array(await file.arrayBuffer());
    return {revision, count, pending: !!w.pending, guarded: !!w.pending?.guarded, saved, calls,
      files: audio.length, restored: audio.some(f => f.name.includes('恢复片段')),
      notes: lesson.notes.length, duration: lesson.duration, pieces: parts.length,
      bytes: recorded?.length || 0, match: !!recorded && expected.length === recorded.length &&
        recorded.every((v,i) => expected[i] === v)};
  };
})();"""


def open_tab(context, url, intent=""):
    page = context.new_page()
    response = page.goto(url + intent, wait_until="domcontentloaded")
    assert response and response.ok
    return page


@contextmanager
def workspace(browser, site, no_locks=False):
    errors = []
    with browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 860}) as context:
        context.set_default_timeout(22000)
        context.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
        context.on("request", lambda r: errors.append(r.url) if
                   r.url.startswith(("http:", "https:")) and not r.url.startswith(site.url) else None)
        context.add_init_script(HOOK)
        if no_locks:
            context.add_init_script("Object.defineProperty(navigator,'locks',{value:undefined});")
        p = open_tab(context, site.url)
        p.locator(".cover-title").wait_for()
        wait_for_control(p)
        yield p, context
        assert not errors, errors


@contextmanager
def lesson(browser, site, no_locks=False):
    with workspace(browser, site, no_locks) as (p, context):
        with p.expect_file_chooser() as chooser:
            button(p.locator(".home-tools"), "导入课件").click()
        chooser.value.set_files({"name": "声音实验.md", "mimeType": "text/markdown",
                                 "buffer": "# 波形\n\n测试教材。\n\n---\n# 振动\n\n音叉的频率。".encode()})
        button(dialog(p), "进入课堂").click()
        p.locator(".lesson-head").wait_for()
        yield p, context


def start(page, live=True):
    button(page, "课堂录音").click()
    button(dialog(page), "我已获同意，开始录音").click()
    if live:
        expect(page.locator(".record-clock")).to_contain_text("录音中")
        expect(page).to_have_title("录音中 · 知隙")


def waiting(context, site, intent="#open/record", title="另一窗口正在记课"):
    q = open_tab(context, site.url, intent)
    expect(q.locator(".capture-wait h1")).to_have_text(title)
    assert q.url == site.url and q.evaluate("calls === 0 && saved === 0 && !mutations.length")
    assert not q.locator(".frame,dialog").count()
    return q


def wait_for(page, predicate):
    end = monotonic() + 12
    while monotonic() < end:
        row = page.evaluate("check()")
        if predicate(row):
            return row
        page.wait_for_timeout(75)
    raise AssertionError(row)


def complete(p, other):
    button(p, "结束录音").click()
    expect(p.locator(".toast")).to_contain_text("录音已保存", timeout=18000)
    for q in other:
        expect(q.locator(".cover-title")).to_contain_text("声音实验", timeout=18000)
        assert not q.locator("dialog[open], .save-warning").count()
        assert q.evaluate("calls === 0 && saved === 0")
    result = wait_for(p, lambda row: row["count"] == 0)
    assert result["files"] == result["saved"] == 1 and result["match"], result
    assert not (result["restored"] or result["pending"] or result["count"]), result
    assert p.evaluate("!stream.active && !document.title.startsWith('录音中') && !document.querySelector('.save-warning')")
    return result


def paused(browser, site, output):
    with lesson(browser, site) as (p, context):
        # The stale tab was opened before the microphone was requested.
        stale = open_tab(context, site.url, "#open/resume")
        stale.locator(".lesson-head").wait_for()
        start(p)
        start(stale, False)
        expect(stale.locator(".toast")).to_contain_text("另一窗口")
        assert not stale.evaluate("calls")
        wait_for(p, lambda row: row["count"] > 0)
        button(p, "下一页").click()
        button(p, "没跟上").click()
        button(p, "暂停录音").click()
        expect(p).to_have_title("已暂停 · 知隙")
        before = wait_for(p, lambda row: row["notes"] == 1)
        snap(p, output, "before")
        assert before["guarded"] and before["count"] > 0, before
        q = waiting(context, site)
        q.set_viewport_size({"width": 320, "height": 568})
        snap(q, output, "paused")
        r = waiting(context, site, "#open/review")
        r.reload()
        expect(r.locator(".capture-wait")).to_be_visible()
        snap(r, output, "waiting")
        # The owner periodically saves its elapsed time. Measure every
        # attempted write by the waiting windows, even aborted transactions.
        for tab in (q, r):
            assert tab.evaluate("mutations") == []
            state = tab.evaluate("check()")
            assert state["pending"] and not state["files"] and state["notes"] == 1, state
        assert p.evaluate("check()")["count"] >= before["count"]
        p.keyboard.press("Control+k")
        expect(p.locator(".lookup-launch button")).to_have_count(1)
        expect(p.locator(".lookup-launch button")).to_contain_text("回到录音")
        p.locator(".lookup-launch button").click()
        button(p, "继续录音").click()
        await_check(p, "parts.length >= 2")
        result = complete(p, [q, r])
        assert result["duration"] >= 4.5 and result["pieces"] >= 3 and result["notes"] == 1, result
        snap(p, output, "saved")
        print("PASS live, paused, stale window, reload, two waiters, exact bytes", result, flush=True)

def interrupted(browser, site, output):
    with lesson(browser, site) as (p, context):
        start(p)
        button(p, "没跟上").click()
        wait_for(p, lambda row: row["count"] and row["notes"] == 1)
        q = waiting(context, site)
        r = waiting(context, site, "#open/resume")
        p.close()  # Simulate a tab being terminated without a normal stop.
        expect(q.locator(".playback .error-line")).to_contain_text("可能缺失", timeout=18000)
        expect(q.locator(".page-notes")).to_contain_text("没跟上")
        expect(r.locator(".cover-title")).to_contain_text("声音实验")
        row = q.evaluate("check()")
        assert row["restored"] and row["files"] == 1 and row["bytes"] > 0, row
        assert not any(row[k] for k in ["count", "calls", "saved", "pending"])
        assert r.evaluate("check()") == row
        snap(q, output, "interruption")
        print("PASS closed tab, one recovery only, incomplete tail disclosed", row, flush=True)


def uncertain(browser, site, output):
    with lesson(browser, site, no_locks=True) as (p, context):
        start(p)
        before = wait_for(p, lambda row: row["count"])
        assert not before["guarded"]
        button(p, "暂停录音").click()
        expect(p).to_have_title("已暂停 · 知隙")
        q = waiting(context, site, "", "有一段录音尚未保存")
        q.set_viewport_size({"width": 320, "height": 288})
        snap(q, output, "manual")
        row = q.evaluate("check()")
        assert q.evaluate("mutations") == []
        assert row["pending"] and row["count"] >= before["count"] and not row["files"], row
        assert row["revision"] - before["revision"] == sum(
            1 for store, op, rev, elapsed in p.evaluate("mutations")
            if store == "meta" and op == "put" and before["revision"] < rev <= row["revision"] and elapsed > 0
        ), row
        p.close()
        button(q, "已确认中断，恢复片段").click()
        expect(q.locator(".playback .error-line")).to_contain_text("可能缺失", timeout=18000)
        row = q.evaluate("check()")
        assert row["restored"] and row["files"] == 1 and row["calls"] == row["saved"] == 0
        print("PASS no Web Locks, waits for explicit check before recovery", flush=True)


def permission(browser, site):
    with lesson(browser, site) as (p, context):
        p.evaluate("window.deny = true")
        start(p, False)
        expect(p.locator(".toast")).to_contain_text("没有麦克风权限")
        assert not p.evaluate("check()")["pending"]
        p.evaluate("window.deny = false; window.hold = true")
        start(p, False)
        await_check(p, "typeof window.allow === 'function'")
        q = open_tab(context, site.url, "#open/resume")
        q.locator(".lesson-head").wait_for()
        start(q, False)
        expect(q.locator(".toast")).to_contain_text("另一窗口")
        assert q.evaluate("calls") == 0
        button(q, "下一页").click()
        button(q, "没跟上").click()
        wait_for(q, lambda row: row["notes"] == 1)
        p.evaluate("allow()")
        expect(p.locator(".toast")).to_contain_text("另一个窗口")
        assert p.evaluate("!stream.active && !parts.length")
        row = p.evaluate("check()")
        assert not row["pending"] and row["notes"] == 1
        assert p.evaluate("""async () => (await navigator.locks.query()).held.every(
           x => x.name !== 'MindGap.Studio.recording')""")
        print("PASS permission cancelled, retried, stale permission response, stream stopped", flush=True)

def from_playback(browser, site, denied):
    with workspace(browser, site) as (p, _):
        p.evaluate("""() => {
            window.plays = 0;
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function(...args) {
                plays++;
                this.muted = true;
                window.prior = this;
                return play.apply(this, args);
            };
        }""")
        p.locator(".cover-title").click()
        button(p, "播放").click()
        expect(button(p, "暂停")).to_be_visible()
        assert p.evaluate("plays === 1 && prior.src && !prior.paused")
        p.keyboard.press("Control+k")
        p.locator(".lookup-launch button").filter(has_text="开始记课").click()
        d = dialog(p)
        d.locator("input[data-focus]").fill("大学物理")
        d.locator("input[name=title]").fill("声音实验")
        d.get_by_role("checkbox").check()
        p.evaluate("window.deny = true" if denied else "window.hold = true")
        button(d, "建课并录音").click()
        if denied:
            expect(p.locator(".toast")).to_contain_text("没有麦克风权限")
        else:
            await_check(p, "typeof window.allow === 'function'")
            button(p, "取消等待").click()
            p.evaluate("window.hold = false; allow()")
            await_check(p, "window.stream && !stream.active")
        expect(button(p, "课堂录音")).to_be_visible()
        expect(p.locator(".lesson-head")).to_contain_text("声音实验")
        p.evaluate("document.activeElement.blur()")
        p.keyboard.press("Space")
        assert p.evaluate("plays === 1 && prior.paused && !prior.src")
        row = p.evaluate("check()")
        assert not row["pending"] and not row["files"] and not row["saved"], row
        if not denied:
            start(p)
            wait_for(p, lambda row: row["count"] > 0)
            complete(p, [])
        print("PASS switching lessons releases previous audio after", "denial" if denied else "cancellation",
              flush=True)


def cancelled(browser, site, output):
    with lesson(browser, site) as (p, context):
        p.set_viewport_size({"width": 320, "height": 600})
        p.evaluate("window.hold = true")
        start(p, False)
        await_check(p, "typeof window.allow === 'function'")
        expect(p.locator(".record-clock")).to_contain_text("等待授权")
        snap(p, output, "awaiting")
        button(p, "取消等待").click()
        expect(button(p, "课堂录音")).to_be_visible()
        assert not p.evaluate("check()")["pending"]
        p.evaluate("window.hold = false; allow()")
        await_check(p, "window.stream && !stream.active")
        assert not p.evaluate("parts.length")
        start(p)
        q = waiting(context, site)
        wait_for(p, lambda row: row["count"] > 0)
        result = complete(p, [q])
        assert result["calls"] == 2
        print("PASS cancelled microphone request, late stream stopped, restart and save", flush=True)

def discard(browser, site, output):
    with lesson(browser, site) as (p, context):
        # Lose the recorder before its first periodic data event.
        p.evaluate("""() => {
           const start = MediaRecorder.prototype.start;
           MediaRecorder.prototype.start = function() { return start.call(this, 60000); };
        }""")
        start(p)
        button(p, "没跟上").click()
        wait_for(p, lambda row: row["notes"] == 1)
        q = waiting(context, site)
        assert not p.evaluate("parts.length")
        p.close()
        expect(dialog(q)).to_contain_text("没有找到有效的录音片段")
        button(dialog(q), "尝试恢复").click()
        expect(q.locator("dialog[open]")).to_have_count(1)
        button(dialog(q), "关闭").click()
        expect(q.locator(".recording-banner")).to_contain_text("录音待恢复")
        q.locator(".recording-banner").click()
        snap(q, output, "reopen")
        button(dialog(q), "另存录音副本").click()
        expect(dialog(q).get_by_role("alert")).to_contain_text("没有找到可另存")
        r = waiting(context, site, "#open/review")
        button(dialog(q), "放弃这次录音").click()
        fail_once(q, "meta")
        button(dialog(q), "放弃录音").click()
        expect(dialog(q)).to_contain_text("写入失败")
        assert q.evaluate("check()")["pending"]
        expect(r.locator(".capture-wait")).to_be_visible()
        button(dialog(q), "放弃录音").click()
        expect(r.locator(".cover-title")).to_contain_text("声音实验")
        row = r.evaluate("check()")
        assert row["notes"] == 1 and not row["files"] and not row["pending"]
        print("PASS interrupted before first chunk, reopened dialog, failed discard retained notes, retry", flush=True)


def fail_once(page, store):
    page.evaluate("""store => {
       const put = IDBObjectStore.prototype.put;
       IDBObjectStore.prototype.put = function(...args) {
          if (this.name === store) {
             IDBObjectStore.prototype.put = put;
             throw new DOMException('Test failure','QuotaExceededError');
          }
          return put.apply(this, args);
       };
    }""", store)


def failed_save(browser, site, output):
    with lesson(browser, site) as (p, context):
        start(p)
        q = waiting(context, site)
        wait_for(p, lambda row: row["count"])
        fail_once(p, "files")
        button(p, "结束录音").click()
        expect(dialog(p)).to_contain_text("尚未保存")
        before = p.evaluate("check()")
        assert before["pending"] and before["count"] and not before["files"]
        snap(p, output, "failed-save")
        copy_audio(p, output, "copy-staged")
        r = waiting(context, site)
        button(dialog(p), "尝试恢复").click()
        for tab in (q, r):
            expect(tab.locator(".cover-title")).to_contain_text("声音实验")
        row = wait_for(p, lambda row: row["saved"])
        assert row["files"] == row["saved"] == 1 and row["match"] and not row["count"]
        print("PASS lock held through failed file commit, retry exact bytes", flush=True)

def copy_audio(p, output, tag):
    before = p.evaluate("check()")
    panel = dialog(p)
    with p.expect_download() as event:
        button(panel, "另存录音副本").click()
    download = event.value
    assert download.suggested_filename.startswith("知隙-录音副本-") and download.suggested_filename.endswith(".webm")
    assert "声音实验" not in download.suggested_filename
    expected = p.evaluate("async () => Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()))")
    content = download.path().read_bytes()
    assert content and content == bytes(expected)
    p.evaluate("""async () => {
        const d = new OfflineAudioContext(1, 1, 16000);
        const sample = await d.decodeAudioData(await new Blob(parts).arrayBuffer());
        if (sample.duration < 1) throw Error('Not a playable classroom sample');
    }""")
    expect(panel.locator(".take-copy [role=status]")).to_contain_text("已请求下载")
    assert p.evaluate("check()") == before and before["saved"] == 0 and before["pending"]
    snap(p, output, tag)
    print("PASS readable WebM download, no lesson title, unchanged recording and pending state",
          len(content), "bytes", flush=True)


def ended_input(browser, site, output, pause):
    with lesson(browser, site) as (p, context):
        start(p)
        wait_for(p, lambda row: row["count"])
        button(p, "没跟上").click()
        if pause:
            button(p, "暂停录音").click()
            expect(p).to_have_title("已暂停 · 知隙")
        q = waiting(context, site)
        p.evaluate("stream.getTracks().forEach(track => track.stop())")
        expect(dialog(p)).to_contain_text("录音意外中断")
        expect(p).to_have_title("恢复录音 · 知隙")
        row = wait_for(p, lambda row: row["pieces"] == row["count"] and row["notes"] == 1)
        assert row["pending"] and not row["files"] and not row["saved"], row
        expect(q.locator(".capture-wait")).to_be_visible()
        if not pause:
            copy_audio(p, output, "input-ended")
        button(dialog(p), "尝试恢复").click()
        expect(p.locator(".playback .error-line")).to_contain_text("意外中断")
        expect(q.locator(".cover-title")).to_contain_text("声音实验")
        row = wait_for(p, lambda row: not row["count"])
        assert row["restored"] and row["match"] and row["files"] == 1, row
        assert row["notes"] == 1 and not row["pending"] and not row["saved"], row
        print("PASS input ended while", "paused" if pause else "live", "final chunk recovered", row, flush=True)


def failed_piece(browser, site, output):
    with lesson(browser, site) as (p, context):
        p.evaluate("""() => {
           window.full = true;
           const put = IDBObjectStore.prototype.put;
           IDBObjectStore.prototype.put = function(blob,key) {
              if (this.name === 'take' && key[1] === 1 && window.full)
                 throw new DOMException('Test failure','QuotaExceededError');
              return put.apply(this, arguments);
           };
        }""")
        start(p)
        button(p, "没跟上").click()
        expect(p.locator(".on-air .error-line")).to_contain_text("录音暂存失败", timeout=15000)
        button(p, "结束录音").click()
        expect(dialog(p)).to_contain_text("还有录音片段未写入")
        q = waiting(context, site)
        p.set_viewport_size({"width": 360, "height": 724})
        copy_audio(p, output, "copy-buffer")
        expect(q.locator(".capture-wait")).to_be_visible()
        assert p.evaluate("parts.length >= 2 && window.full")
        p.evaluate("window.full = false")
        button(dialog(p), "尝试恢复").click()
        expect(q.locator(".cover-title")).to_contain_text("声音实验")
        row = wait_for(p, lambda row: row["saved"])
        assert row["match"] and row["notes"] == 1 and row["files"] == 1
        print("PASS buffered piece between durable writes copied in order, classroom retry", row, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as w, local_site(Build(args.dist, "qa")) as site:
        browser = w.chromium.launch(channel=args.channel, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            "--disable-background-networking", "--no-proxy-server",
        ])
        try:
            for denied in (False, True):
                from_playback(browser, site, denied)
            for pause in (False, True):
                ended_input(browser, site, args.output, pause)
            cancelled(browser, site, args.output)
            failed_piece(browser, site, args.output)
            paused(browser, site, args.output)
            interrupted(browser, site, args.output)
            uncertain(browser, site, args.output)
            permission(browser, site)
            discard(browser, site, args.output)
            failed_save(browser, site, args.output)
        finally:
            browser.close()
