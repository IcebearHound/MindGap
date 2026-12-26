"""Exercise the import clock editor with an actual local WAV and altered copies of its SRT."""
import argparse
from pathlib import Path
import re

from playwright.sync_api import sync_playwright, expect
from combined_smoke import App, WAV, SRT, stored, begin, text


def mistimed(drift):
    def rewrite(match):
        m, s, ms = map(int, match.groups())
        t = m * 60000 + s * 1000 + ms
        adjusted = 2000 + round(t * 1.1) if drift else t + 3000
        m, rem = divmod(adjusted, 60000)
        return f"00:{m:02}:{rem // 1000:02},{rem % 1000:03}"

    return re.sub(r"00:(\d\d):(\d\d),(\d{3})", rewrite, SRT.read_text(encoding="utf-8"))


def saved_times(a):
    return a.page.evaluate("""async () => {
      const get = req => new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
      });
      const db = await get(indexedDB.open('MindGap.Studio'));
      const {workspace:w} = await get(db.transaction('meta').objectStore('meta').get('active'));
      const l = w.lessons.find(x=>x.id===w.active);
      const id = l.files.find(f=>f.kind==='caption').id;
      const blob = await get(db.transaction('files').objectStore('files').get(id));
      db.close();
      return {starts:l.cues.map(c=>c.start), ends:l.cues.map(c=>c.end), file:await blob.text()};
    }""")


def listen(a, label, start):
    a.tap(label, a.top)
    a.page.wait_for_function("""t => {
      const el = document.querySelector('dialog[open] audio');
      return el && !el.paused && el.currentTime >= t + .08 && el.currentTime < t + 2;
    }""", arg=start)


def run(a, phone):
    name = "drift" if phone else "offset"
    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).tap()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    before = stored(a)
    begin(a)
    a.tap("带上录音和字幕", a.top)
    a.pick("添加录音", WAV, a.top)
    expect(a.top).to_contain_text("按录音时长均分", timeout=30000)
    expect(a.b("校正字幕时间", a.top)).to_have_count(0)
    raw = mistimed(phone)
    source = text(name + ".srt", raw)
    a.pick("添加字幕", source, a.top)
    expect(a.top).to_contain_text("超出录音时长")
    expect(a.b("确认建课", a.top)).to_be_disabled()
    a.shot(name + "-blocked")
    a.tap("校正字幕时间", a.top)
    first = a.top.get_by_label("第一句录音起点", exact=True)
    pick = a.top.get_by_label("第一句原字幕", exact=True)
    if phone:
        first.fill("0")
        a.tap("更新对齐预览", a.top)
        expect(a.top).to_contain_text("超出录音时长")
        a.b("越往后越偏？再对一句", a.top).tap()
        later = a.top.get_by_label("第二句原字幕", exact=True)
        second = a.top.get_by_label("第二句录音起点", exact=True)
        second.fill("00:00")
        a.tap("更新对齐预览", a.top)
        expect(a.top).to_contain_text("第二句的录音起点要晚于第一句")
        later.select_option("0")
        second.fill("00:15")
        a.tap("更新对齐预览", a.top)
        expect(a.top).to_contain_text("第二句要选更晚")
        a.shot(name + "-invalid")
        later.select_option("10")
        second.fill("01:07.599")
        listen(a, "试听第二句录音起点", 67.599)
    else:
        pick.select_option("4")
        listen(a, "试听第一句原时间", 29.346)
        a.tap("第一句用当前时刻", a.top)
        assert float(first.input_value().split(":")[-1]) > 29.346
        first.fill("25.346")
        a.tap("更新对齐预览", a.top)
        expect(a.top).to_contain_text("比录音开头早")
        a.shot(name + "-invalid")
        first.fill("00:26.346")
        listen(a, "试听第一句录音起点", 26.346)
    a.shot(name + "-editor")
    a.tap("暂停第二句录音起点" if phone else "暂停第一句录音起点", a.top)
    assert a.top.locator(".sync-editor audio").evaluate("el => el.paused")
    a.tap("更新对齐预览", a.top)
    expect(a.b("试听第 3 页", a.top)).to_have_text("00:26")
    a.shot(name + "-aligned")
    if not phone:
        a.tap("修改校正", a.top)
        first.fill("0")
        a.tap("取消校正", a.top)
        expect(a.top).to_contain_text("00:29.346 → 00:26.346")
        a.tap("恢复原时间", a.top)
        expect(a.b("确认建课", a.top)).to_be_disabled()
        many = "\n".join(f"[00:{i // 10:02}.{i % 10}] 讲解第{i + 1}个词" for i in range(260))
        a.pick("更换字幕", text("长课.txt", many), a.top)
        expect(a.top).to_contain_text("260 段字幕")
        a.tap("校正字幕时间", a.top)
        a.top.get_by_label("搜索第一句", exact=True).fill("252")
        pick.select_option("251")
        expect(a.top).to_contain_text("讲解第252个词")
        a.tap("取消校正", a.top)
        a.pick("更换字幕", source, a.top)
        expect(a.top).to_contain_text("超出录音时长")
        for change in ["字幕", "录音", None]:
            a.tap("校正字幕时间", a.top)
            first.fill("00:00")
            a.tap("更新对齐预览", a.top)
            expect(a.top).to_contain_text("00:03 → 00:00")
            if change:
                a.pick("更换" + change, WAV if change == "录音" else source, a.top)
                expect(a.top).to_contain_text("超出录音时长", timeout=30000)
                expect(a.b("恢复原时间", a.top)).to_have_count(0)
    assert stored(a) == before
    listen(a, "试听第 3 页", 26.346)
    a.tap("暂停第 3 页", a.top)
    a.tap("确认建课", a.top)
    a.l(".lesson-head").wait_for(timeout=30000)
    after = stored(a)
    assert after["count"] == before["count"] + 1 and after["files"] == after["refs"]
    saved = saved_times(a)
    assert saved["file"] == raw
    assert len(saved["starts"]) == 11 and saved["starts"][0] == 0
    assert abs(saved["starts"][4] - 26.346) < .001 and abs(saved["ends"][-1] - 74.857) < .001
    a.page.reload()
    a.l(".cover-title").click()
    a.tap("下一页")
    a.tap("下一页")
    expect(a.l(".play-clock b")).to_have_text("00:26")
    a.tap("播放")
    expect(a.l(".play-clock b")).to_have_text("00:27")
    a.tap("暂停")
    a.tab("转写")
    expect(a.l(".cue.speaking")).to_contain_text("小林重修了数据库")
    a.shot(name + "-reopened")
    print("PASS", name, "P3", saved["starts"][4], "last end", saved["ends"][-1], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default=4177, type=int)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(1366, 768), (320, 680)]:
            a = App(browser, args.port, args.output, width, height)
            try:
                run(a, width < 720)
            except Exception:
                if args.output:
                    a.page.screenshot(path=args.output / "failure.png")
                raise
            finally:
                a.exit()
        browser.close()
