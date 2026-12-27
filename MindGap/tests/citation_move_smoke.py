"""Follow a saved reference through an actual page correction (Vite development server)."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App

QUESTION = "如何记录这次重修？"


def follow(a, index):
    row = a.top.locator(".cite-passage").nth(index)
    if not row.is_visible():
        a.top.locator(".citations summary").click()
    row.click()
    expect(a.top.locator(".citation-heading")).to_contain_text("P3")
    expect(a.top.locator("mark, audio")).to_have_count(0)
    expect(a.b("追问这句", a.top)).to_have_count(0)
    a.b("核对现在的 P2", a.top).press("Enter")
    expect(a.top.locator(".citation-heading")).to_contain_text("P2")
    expect(a.top).to_contain_text("当时摘录在 P3")


def recorded(a):
    a.l(".cover-title").click()
    a.l(".sql-demo").wait_for()
    cue, note, start = a.page.evaluate("""async question => {
        const { getLesson, change } = await import('/src/core/vault.ts');
        const { citation } = await import('/src/intelligence/search/passages.ts');
        const l = getLesson('demo-sql');
        const c = l.cues.find(x => x.start === l.anchors[2]);
        const n = l.notes.find(x => x.id === 'demo-n2');
        const refs = [citation({lesson:l, cue:c}, c.text), citation({lesson:l, note:n}, n.text)];
        const turn = {id:'saved', parentId:null, page:2, time:c.start, day:l.date,
            createdAt:new Date().toISOString(), question, answer:'先用选课表核对。', mode:'原文导学', refs};
        change(l.id, x => {
            x.history.push(turn);
            x.notes.push({id:'reply', type:'recall', text:'我会分两行记录。', time:27,
                pinnedPage:2, created:l.date, updated:Date.now(), star:false,
                response:{turn:turn.id,question}, refs:[{...refs[1]}]});
        });
        return [c.text,n.text,c.start];
    }""", QUESTION)
    a.tap("校正课件与录音")
    a.top.locator(".anchor-cues button").filter(has_text="按行计数").click()
    a.tap("固定本页起点", a.top)
    expect(a.l(".play-clock b")).to_have_text("00:32")
    a.tab("AI 讲解")
    a.l(".recent-questions .item-row").filter(has_text=QUESTION).click()
    follow(a, 0)
    expect(a.top.locator("mark")).to_have_text(cue)
    a.shot("moved-recording")
    a.tap("回听课堂原声", a.top)
    audio = a.top.locator("audio").element_handle()
    a.page.wait_for_function("([a,t])=> !a.paused && a.currentTime>t", arg=[audio, start])
    a.tap("追问这句", a.top)
    a.page.wait_for_function("a=> a.paused && !a.hasAttribute('src')", arg=audio)
    expect(a.top.locator(".source-title .badge")).to_have_text("P2")
    a.close()
    a.tap("查看当时摘录", a.top)
    expect(a.top.locator("mark, audio")).to_have_count(0)
    expect(a.l(".play-clock b")).to_have_text("00:32")
    a.shot("saved-excerpt")
    a.tap("核对现在的 P2", a.top)
    a.tap("回到转写", a.top)
    expect(a.l(".cue.speaking")).to_contain_text(cue)
    expect(a.l(".play-clock b")).to_have_text("00:26")
    a.tap("回到提问")
    expect(a.top.locator(".prompt-box")).to_have_text(QUESTION)
    a.tap("追问", a.top)
    expect(a.top.locator(".source-title .badge")).to_have_text("P3")
    a.close()
    follow(a, 1)
    a.tap("回到笔记", a.top)
    expect(a.l("#note-demo-n2.highlight-note mark")).to_have_text(note)
    expect(a.l(".question-return")).to_contain_text(QUESTION)
    a.tap("下一页")
    expect(a.l(".question-return")).to_have_count(0)
    a.l("#note-reply .note-copy").click()
    follow(a, 0)
    a.tap("回到笔记", a.top)
    a.tap("回到作答")
    expect(a.top).to_contain_text("我会分两行记录")
    expect(a.top.locator(".cite-passage")).to_contain_text("P3")


def weak(a):
    a.enter(dict(name="观察.md", mimeType="text/markdown", buffer="# 甲\n说明\n\n---\n# 乙\n练习".encode()))
    a.page.evaluate("""async question => {
        const { data, getLesson, change } = await import('/src/core/vault.ts');
        const l = getLesson(data().active);
        const quote = '从记录里找一个例子。';
        const saved = {kind:'转写', lesson:l.id, label:'讲解', quote, page:0, time:72.5};
        change(l.id, x => {
            x.cues = [{start:72.5, end:77, text:quote}];
            x.history.push({id:'old',parentId:null,page:0,time:0,day:l.date,
                createdAt:new Date().toISOString(),question,answer:'请查看原句。',mode:'原文导学',
                refs:[saved,{...saved,quote:''}]});
        });
    }""", QUESTION)
    a.tab("AI 讲解")
    a.l(".recent-questions .item-row").filter(has_text=QUESTION).click()
    a.top.locator(".cite-passage").last.click()
    expect(a.b("核对现在的 P2", a.top)).to_have_count(0)
    expect(a.top.locator("mark")).to_have_count(0)
    a.close()
    a.top.locator(".cite-passage").first.click()
    a.tap("核对现在的 P2", a.top)
    expect(a.top).to_contain_text("转写按句首定位，页码待核对")
    expect(a.top.locator("audio")).to_have_count(0)
    a.shot("estimated")
    a.tap("回到转写", a.top)
    expect(a.l(".cue.speaking")).to_contain_text("从记录里找一个例子")
    a.tap("回到提问")
    expect(a.top.locator(".prompt-box")).to_have_text(QUESTION)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for case, width, height in [(recorded, 1366, 860), (weak, 320, 720)]:
            app = App(browser, opts.port, opts.output, width, height)
            try:
                case(app)
                assert not app.failures, app.failures
                print(f"PASS {case.__name__} {width}")
            except Exception:
                if opts.output:
                    app.page.screenshot(path=opts.output / "error.png")
                raise
            finally:
                app.exit()
        browser.close()
