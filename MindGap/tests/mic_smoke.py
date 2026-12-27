"""Local Vite only: Chrome fake microphone, disposable lessons, no model or device."""
import argparse
from array import array
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import wave

from playwright.sync_api import expect, sync_playwright


def fixture(path):
    # Digital zero, calibration tone, digital zero. No microphone recording.
    rate = 48000
    with wave.open(str(path), "wb") as out:
        out.setparams((1, 2, rate, 0, "NONE", "NONE"))
        out.writeframes(bytes(2 * rate * 24))
        tone = array("h", (round(12000 * math.sin(2 * math.pi * 733 * i / rate)) for i in range(rate)))
        out.writeframes(tone.tobytes() * 4)
        out.writeframes(bytes(2 * rate * 40))


def exercise(browser, args):
    url = f"http://127.0.0.1:{args.port}/"
    p = browser.new_page(locale="zh-CN", viewport={"width": 1366, "height": 872}, service_workers="block")
    p.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url)
            and "/models/" not in r.request.url else r.abort())
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(16000)
    p.goto(url, wait_until="domcontentloaded", timeout=60000)
    p.locator(".cover-title").wait_for(timeout=45000)
    p.evaluate("""async () => {
        const load = name => import(performance.getEntriesByType('resource')
            .find(r => new URL(r.name).pathname === '/src/core/' + name + '.ts')?.name
            ?? '/src/core/' + name + '.ts');
        const [vault, media, {newLesson}, {openLesson}] =
            await Promise.all(['vault','media','model','open'].map(load));
        window.t = {vault, media, events: [], open(id) {
            const lesson = newLesson('大学物理', '声音与振动', [
              {title:'为什么能听到声音？', text:'音叉振动，使周围的空气产生疏密变化。'},
              {title:'声音能在真空中传播吗？', text:'声音的传播需要介质。'}
            ], 'iris', '2026-09-01');
            lesson.id = id;
            vault.update(w => {w.lessons.unshift(lesson)});
            openLesson(id);
        }};
        window.addEventListener('mg-saved', e => t.events.push(e.detail));
    }""")

    def tap(name):
        p.get_by_role("button", name=name, exact=True).first.click()

    def start(key):
        p.evaluate("id => t.open(id)", key)
        tap("课堂录音")
        tap("我已获同意，开始录音")
        expect(p.locator(".record-clock")).to_contain_text("录音中")

    def shot(label):
        p.evaluate("document.fonts.ready")
        if args.output:
            p.screenshot(path=args.output / f"mic-{label}.png", animations="disabled")
        assert not errors, errors
        assert p.evaluate("""document.body.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('.on-air, .mic-hint, .on-air button')]
              .every(e => e.scrollWidth <= e.clientWidth + 1)"""), label

    hint = p.locator(".mic-hint")
    start("clear")
    expect(hint).to_contain_text("麦克风输入很弱", timeout=20000)
    assert p.evaluate("t.media.player().time >= 12 && t.media.player().recording === 'live'")
    shot("desktop")
    tap("怎么检查")
    expect(hint.locator("p")).to_contain_text("保存后回听")
    expect(hint.locator("p")).to_be_visible()
    expect(p.locator("dialog[open]")).to_have_count(0)
    p.set_viewport_size({"width": 360, "height": 800})
    shot("phone")
    tap("收起")
    p.set_viewport_size({"width": 320, "height": 740})
    p.evaluate("document.documentElement.dataset.scale='large'")
    shot("small")
    p.evaluate("document.documentElement.dataset.scale='normal'")
    p.set_viewport_size({"width": 1280, "height": 800})
    tap("下一页")
    tap("没跟上")
    expect(p.locator(".page-notes")).to_contain_text("没跟上")
    p.wait_for_function("t.media.player().level > 0.005", timeout=19000)
    expect(hint).to_have_count(0)
    p.wait_for_function("t.media.player().time > 34")
    tap("暂停录音")
    expect(p.locator(".record-clock")).to_contain_text("已暂停")
    p.wait_for_timeout(900)
    tap("继续录音")
    resumed = p.evaluate("t.media.player().time")
    expect(hint).to_be_visible(timeout=17000)
    assert p.evaluate("t.media.player().time") >= resumed + 12
    tap("忽略 5 分钟")
    expect(hint).to_have_count(0)
    p.wait_for_timeout(1000)
    expect(hint).to_have_count(0)
    tap("结束录音")
    expect(p.locator(".toast")).to_contain_text("本机转写", timeout=15000)
    assert p.evaluate("""t.events.join() === 'clear' && !t.vault.data().pending &&
        t.vault.getLesson('clear').notes[0].pinnedPage === 1 &&
        t.vault.getLesson('clear').projection.at(-1).page === 1 &&
        !!t.vault.getLesson('clear').audio""")
    print("PASS fake input: silence, guide, note, page, signal, pause, ignore, saved once", flush=True)

    # Fail only the second recorded chunk. Keep the real first chunk, metadata
    # and final save path; a successful replay must not mask the write failure.
    p.evaluate("""() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(value, key) {
            if (this.name === 'take' && key[1] === 1) {
                IDBObjectStore.prototype.put = put;
                throw new DOMException('Synthetic chunk failure', 'QuotaExceededError');
            }
            return put.call(this, value, key);
        };
    }""")
    start("partial")
    tap("没跟上")
    expect(p.locator(".toast")).to_contain_text("录音暂存失败", timeout=9500)
    expect(p.locator(".record-clock")).to_contain_text("已暂停")
    tap("结束录音")
    expect(p.locator(".toast-error")).to_contain_text("部分片段写入失败", timeout=15000)
    expect(p.locator(".toast")).not_to_contain_text("本机转写")
    assert p.evaluate("""t.events.join() === 'clear' && !!t.vault.getLesson('partial').audio &&
        t.vault.getLesson('partial').notes.length === 1 && !t.vault.data().pending""")
    shot("partial")
    print("PASS failed second chunk: retained note, partial audio, no success event", flush=True)

    # Monitoring is optional. The fake microphone and real MediaRecorder must
    # still work, without a missing-level warning or a previous take's error.
    p.evaluate("""() => {
        AudioContext.prototype.createAnalyser = () => { throw Error('Synthetic missing meter'); };
    }""")
    start("unmetered")
    p.wait_for_function("t.media.player().time > 13", timeout=18000)
    expect(hint).to_have_count(0)
    expect(p.locator(".record-clock")).to_contain_text("录音中")
    tap("结束录音")
    expect(p.locator(".toast")).to_contain_text("本机转写", timeout=15000)
    assert p.evaluate("t.events.join() === 'clear,unmetered' && !!t.vault.getLesson('unmetered').audio")
    print("PASS missing analyser: no alert, recording saved, error state reset", flush=True)
    p.context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        source = Path(tmp) / "synthetic.wav"
        fixture(source)
        browser = pw.chromium.launch(channel="chrome", headless=True, args=[
            "--no-proxy-server", "--disable-gpu", "--disable-background-networking",
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-audio-capture={source}",
        ])
        try:
            exercise(browser, args)
        finally:
            browser.close()
