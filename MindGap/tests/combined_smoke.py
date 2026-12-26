"""Check the combined import with Chrome, a local server and disposable profiles only.

Use the files from tools/demo/build.py, then from MindGap:
py -B -X utf8 tests/combined_smoke.py --port 4177
"""
from pathlib import Path
import argparse
import re

from playwright.sync_api import sync_playwright, expect

from client_smoke import App

BASE = Path(__file__).resolve().parents[2] / "release" / "演示材料" / "数据库系统·聚合与分组"
DECK, WAV, SRT = [BASE.with_suffix(ext) for ext in (".md", ".wav", ".srt")]


def stored(a):
    return a.page.evaluate("""async () => {
      const get = r => new Promise((ok,no) => {
        r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      });
      const db = await get(indexedDB.open('MindGap.Studio'));
      const tx = db.transaction(['meta','files']);
      const [meta, files, blobs] = await Promise.all([
        get(tx.objectStore('meta').get('active')), get(tx.objectStore('files').getAllKeys()),
        get(tx.objectStore('files').getAll())
      ]);
      db.close();
      const {lessons, active} = meta.workspace;
      const l = lessons.find(x=>x.id===active);
      return {count:lessons.length, active, files, refs:l.files.map(f=>f.id).sort(),
              sizes:l.files.map(f=>blobs[files.indexOf(f.id)]?.size),
              kinds:l.files.map(f=>f.kind), page:l.page, cues:l.cues.length};
    }""")


def begin(a):
    a.pick("导入课件", DECK, a.l(".home-tools"))
    expect(a.top).to_contain_text("已识别 5 页")
    expect(a.b("进入课堂", a.top)).to_be_enabled()
    expect(a.b("带上录音和字幕", a.top)).to_have_attribute("aria-expanded", "false")


def abort_import(a):
    # Abort one real IDB transaction after the three file writes were queued.
    # A retry must see neither a new class nor files from the failed attempt.
    a.page.evaluate("""() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, ...args) {
        const request = put.call(this, value, ...args);
        if (this.name === 'meta' && value.workspace?.lessons[0].files.length === 3) {
          IDBObjectStore.prototype.put = put;
          this.transaction.abort();
        }
        return request;
      };
    }""")
    a.tap("确认建课", a.top)
    expect(a.top).to_contain_text("原资料已保留")
    expect(a.b("确认建课", a.top)).to_be_enabled()


def trio(a, phone):
    def press(label):
        button = a.b(label, a.top)
        button.tap() if phone else button.click()

    key = "phone" if phone else "desktop"
    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).tap()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    before = stored(a)
    begin(a)
    a.shot(key + "-start")
    press("带上录音和字幕")
    a.shot(key + "-pick")
    order = [("录音", WAV), ("字幕", SRT)]
    for label, path in (reversed(order) if phone else order):
        a.pick("添加" + label, path, a.top)
        expect(a.b("更换" + label, a.top)).to_be_visible(timeout=30000)
    expect(a.top).to_contain_text("11 段字幕")
    expect(a.top.locator(".bundle-entry")).to_have_count(5)
    expect(a.b("试听第 3 页", a.top)).to_have_text("00:26")
    a.shot(key + "-aligned")
    press("查看第 3 页原稿")
    expect(a.top.locator(".mg-reader")).to_contain_text("COUNT(DISTINCT course_id)")
    expect(a.top.locator(".bundle-paper")).to_contain_text("00:26.346")
    press("试听第 3 页")
    a.page.wait_for_function("""()=> {
      const el = document.querySelector('dialog[open] audio');
      return el && !el.paused && el.currentTime >= 26.42 && el.currentTime < 29;
    }""")
    press("暂停第 3 页")
    a.shot(key + "-original")
    assert stored(a) == before
    if not phone:
        abort_import(a)
        assert stored(a) == before
    press("确认建课")
    a.l(".lesson-head").wait_for(timeout=30000)
    added = stored(a)
    assert added["count"] == before["count"] + 1 and added["active"] != before["active"], added
    assert added["files"] == added["refs"] and added["kinds"] == ["deck", "audio", "caption"], added
    assert added["sizes"] == [f.stat().st_size for f in (DECK, WAV, SRT)]
    assert added["cues"] == 11
    a.tap("下一页")
    a.tap("下一页")
    expect(a.l(".page-rocker b")).to_have_text("3")
    expect(a.l(".play-clock b")).to_have_text("00:26")
    a.tap("播放")
    expect(a.l(".play-clock b")).to_have_text("00:27")
    a.tap("暂停")
    expect(a.l(".cue.speaking")).to_contain_text("小林重修了数据库")
    a.shot(key + "-lesson")
    a.tap("返回")
    a.page.reload()
    a.l(".cover-title").click()
    expect(a.l(".page-rocker b")).to_have_text("3")
    expect(a.l(".play-clock b")).to_have_text(re.compile("00:2[78]"))
    a.tap("播放")
    expect(a.l(".play-clock b")).to_have_text("00:29")
    a.tap("暂停")
    assert stored(a) == {**added, "page": 2}
    a.shot(key + "-reopened")
    print("PASS", key, "5 pages / 11 cues / 3 originals / one new lesson / P3 00:26 / reopen", flush=True)


def text(name, body):
    return {"name": name, "mimeType": "text/plain", "buffer": body.encode()}


def recover(a):
    before = stored(a)
    begin(a)
    a.tap("带上录音和字幕", a.top)
    a.pick("添加字幕", text("时刻.txt", "[00:04] 课程号去重\n[00:17] 图书馆"), a.top)
    expect(a.top).to_contain_text("末段未标结束")
    expect(a.top.get_by_role("switch")).to_have_count(0)
    a.pick("更换字幕", text("损坏.srt", "没有时间戳"), a.top)
    expect(a.top).to_contain_text("未找到时间戳")
    a.tap("知道了", a.top)
    expect(a.top).to_contain_text("时刻.txt")
    a.pick("更换字幕", [], a.top)
    expect(a.top).to_contain_text("时刻.txt")
    a.pick("添加录音", WAV, a.top)
    expect(a.top).to_contain_text("延续到录音末尾", timeout=30000)
    long_end = text("太长.vtt", "WEBVTT\n\n00:10.000 --> 01:17.000\n图书馆")
    a.pick("更换字幕", long_end, a.top)
    expect(a.top).to_contain_text("超出录音时长")
    expect(a.b("确认建课", a.top)).to_be_disabled()
    a.shot("narrow-overrun")
    a.tap("移除录音", a.top)
    expect(a.top).to_contain_text("字幕时间轴 01:17")
    expect(a.b("确认建课", a.top)).to_be_enabled()
    a.page.keyboard.press("Escape")
    expect(a.top).to_contain_text("放弃这次编辑")
    a.close()
    expect(a.top).to_contain_text("太长.vtt")
    a.close()
    a.tap("放弃更改", a.top)
    expect(a.l("dialog[open]")).to_have_count(0)
    assert stored(a) == before

    begin(a)
    a.tap("带上录音和字幕", a.top)
    a.pick("添加录音", WAV, a.top)
    expect(a.top).to_contain_text("按录音时长均分", timeout=30000)
    a.tap("移除录音", a.top)
    expect(a.top.get_by_role("switch")).to_be_enabled()
    a.top.locator(".toggle").click()
    expect(a.top).to_contain_text("我已获得本次录音所需的同意")
    expect(a.b("带上录音和字幕", a.top)).to_have_count(0)
    a.top.locator(".toggle").click()
    a.tap("进入课堂", a.top)
    a.l(".lesson-head").wait_for()
    saved = stored(a)
    assert saved["count"] == before["count"] + 1 and saved["kinds"] == ["deck"]
    assert saved["files"] == saved["refs"] and saved["cues"] == 0
    a.tap("返回")
    a.enter(DECK)
    assert stored(a)["count"] == before["count"] + 2
    a.shot("narrow-single")
    print("PASS 320px / cancelled and invalid replacements / time mismatch / discard / deck-only", flush=True)


def independent(a):
    a.tap("返回")
    begin(a)
    a.tap("带上录音和字幕", a.top)
    a.pick("添加录音", WAV, a.top)
    expect(a.top).to_contain_text("按录音时长均分", timeout=30000)
    a.pick("更换录音", {"name": "损坏.wav", "mimeType": "audio/wav", "buffer": b"not audio"}, a.top)
    expect(a.top).to_contain_text("音频无法读取", timeout=30000)
    a.tap("知道了", a.top)
    expect(a.top).to_contain_text("录音 · 01:15")
    a.tap("确认建课", a.top)
    a.l(".lesson-head").wait_for()
    sound = stored(a)
    assert sound["kinds"] == ["deck", "audio"] and sound["cues"] == 0

    a.tap("返回")
    slides = text("六页.md", "\n\n".join(f"# 第{i}页\n\n原稿{i}" for i in range(1, 7)))
    a.pick("导入课件", slides, a.l(".home-tools"))
    a.tap("带上录音和字幕", a.top)
    a.pick("添加字幕", text("讲解.vtt", "WEBVTT\n\n00:01.500 --> 00:03.750\n课堂讲解"), a.top)
    a.tap("下一组", a.top)
    a.tap("查看第 6 页原稿", a.top)
    expect(a.top.locator(".mg-reader")).to_contain_text("原稿6")
    a.shot("narrow-last-page")
    a.tap("确认建课", a.top)
    a.l(".lesson-head").wait_for()
    silent = stored(a)
    assert silent["kinds"] == ["deck", "caption"] and silent["cues"] == 1
    assert silent["count"] == sound["count"] + 1
    assert sorted(silent["refs"] + sound["files"]) == silent["files"]
    print("PASS audio only / failed replacement / caption only / paged originals", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default=4177, type=int)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(1366, 768), (360, 740), (320, 640)]:
            a = App(browser, args.port, args.output, width, height)
            try:
                if width == 320:
                    recover(a)
                    independent(a)
                else:
                    trio(a, width < 720)
            except Exception:
                if args.output:
                    a.page.screenshot(path=args.output / "failure.png")
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
