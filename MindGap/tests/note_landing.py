"""Exercise '回到笔记' against deterministic saved citations in a fresh Vite profile."""
import argparse
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


QUESTION = "两组测量记录里，应该用路程还是位移？"
FIRST = "平均速度是位移与时间的比值。"
SECOND = "先确认方向。\n平均速率是路程与时间的比值。"
OCR = "记录表中第三列的单位是米每秒。"
CAPTION = "黑板右侧的换算表"
TALL = "".join(f"实验第{i}次读数记入表格。\n" for i in range(1, 45)).strip()


def seed(a):
    a.enter(dict(name="运动的记录.md", mimeType="text/markdown",
                 buffer="# 实验准备\n按顺序测量。\n\n---\n\n# 数据处理\n对照笔记检查数据。".encode()))
    # Only supply saved inputs. Navigation, reopening the branch, edits and
    # highlight checks below use the rendered application, not a focus helper.
    a.page.evaluate("""async ([question, first, second, ocr, caption, tall]) => {
        const {data, getLesson, change} = await import('/src/core/vault.ts');
        const {citation} = await import('/src/intelligence/search/passages.ts');
        const l = getLesson(data().active);
        const note = (id,text) => ({id,text,time:62,pinnedPage:1,type:'note',created:l.date,
                                    updated:Date.now(),star:false});
        const same = note('same', first);
        const body = note('body', first + '不同方向分开记录。'.repeat(80) + second + '换算后检查单位。'.repeat(18));
        const photo = {...note('photo', caption),type:'photo',ocr:'本组实验数据。'.repeat(80) + ocr};
        const rows = note('rows',tall);
        const ambiguous = note('twice',first + first);
        const source = (n,q) => citation({lesson:l,note:n}, q);
        const filler = (id) => Array.from({length:12},(_,i) => note(id+i,'第'+(i+1)+'组：测量起点和终点。'));
        change(l.id, x => {
            x.terms.push({term:'平均速率',definition:'路程与时间的比值。'});
            x.notes.push(same,...filler('a'),body,photo,rows,ambiguous,...filler('b'));
            x.history.push({id:'motion',parentId:null,page:0,time:0,day:l.date,
                createdAt:new Date().toISOString(),question,answer:'对照两组数据和单位。',mode:'原文导学',
                refs:[source(body,second),source(body,first),source(photo,ocr),source(photo,caption),
                      source(rows,tall),source(same,''),source(ambiguous,first)]});
        });
    }""", [QUESTION, FIRST, SECOND, OCR, CAPTION, TALL])


def branch(a):
    if a.l(".question-return").count():
        a.tap("回到提问")
    else:
        a.tab("AI 讲解")
        a.l(".recent-questions .item-row").filter(has_text=QUESTION).click()
    expect(a.top.locator(".prompt-box")).to_have_text(QUESTION)


def follow(a, index, phone):
    branch(a)
    if index >= 2:
        a.top.locator(".citations summary").click()
    button = a.top.locator(".cite-passage").nth(index)
    button.tap() if phone else button.click()
    expect(a.top).to_contain_text("核对原文")


def land(a, index, target, quote, phone):
    follow(a, index, phone)
    if quote:
        expect(a.top.locator("mark")).to_have_text(quote)
    go = a.b("回到笔记", a.top)
    go.tap() if phone else go.press("Enter")
    expect(a.l(".page-rocker b")).to_have_text("2")
    expect(a.l(".question-return")).to_contain_text("P1")
    selected = a.l(".page-notes .highlight-note")
    expect(selected).to_have_count(1)
    expect(selected).to_have_id("note-" + target)
    expect(selected).to_have_attribute("aria-current", "location")
    if not quote:
        expect(selected.locator("mark")).to_have_count(0)
        expect(selected).to_contain_text("来源位置")
        return
    expect(a.l(".page-notes mark")).to_have_text(quote)
    # Intersection with the viewport alone would miss a quote behind the
    # sticky controls. Also check the first line can actually be hit.
    a.page.wait_for_function("""() => {
        const mark = document.querySelector('.highlight-note mark');
        const first = mark.getClientRects()[0], rect = mark.getBoundingClientRect();
        const box = s => document.querySelector(s).getBoundingClientRect();
        const tools = box('.capture-bar'), body = box('.lesson-body');
        // Desktop tools sit above the notes. On a phone the capture dock is
        // below the reading surface; neither placement may cover a citation.
        const dock = document.querySelector('.class-dock');
        const top = Math.max(box('.note-tabs').bottom, dock ? body.top : tools.bottom);
        const bottom = Math.min(box('.notebook-content').bottom, body.bottom,
                                dock ? dock.getBoundingClientRect().top : Infinity);
        return first.top >= top && first.bottom <= bottom &&
          (rect.height > bottom - top || rect.bottom <= bottom) &&
          mark.contains(document.elementFromPoint(first.x+3, first.y+first.height/2)) &&
          getComputedStyle(mark).borderBottomStyle === 'solid' &&
          getComputedStyle(mark.closest('.highlight-note')).boxShadow !== 'none';
    }""", timeout=5000)


def check(a, phone):
    mode = "phone" if phone else "desktop"
    if phone:
        a.page.emulate_media(reduced_motion="reduce")
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    seed(a)
    land(a, 0, "body", SECOND, phone)
    a.shot(mode + "-long-note")
    a.l(".highlight-note mark .inline-term").click()
    expect(a.top.locator(".concept h2")).to_have_text("平均速率")
    a.close()
    land(a, 0, "body", SECOND, phone)
    land(a, 1, "body", FIRST, phone)
    a.shot(mode + "-same-text")
    a.l(".highlight-note mark").click()
    expect(a.top).to_contain_text("课堂记录")
    a.close()
    land(a, 2, "photo", OCR, phone)
    expect(a.l(".highlight-note .ocr-note mark")).to_have_text(OCR)
    a.shot(mode + "-ocr")
    land(a, 3, "photo", CAPTION, phone)
    expect(a.l(".ocr-note mark")).to_have_count(0)
    land(a, 4, "rows", TALL, phone)
    a.shot(mode + "-tall")
    land(a, 5, "same", "", phone)
    a.tab("关联")
    a.tab("笔记")
    expect(a.l(".highlight-note")).to_have_count(0)
    follow(a, 6, phone)
    expect(a.top).to_contain_text("有多处相同文字")
    expect(a.b("回到笔记", a.top)).to_have_count(0)
    a.close()
    a.close()
    land(a, 0, "body", SECOND, phone)
    a.tap("上一页")
    expect(a.l(".question-return, .highlight-note")).to_have_count(0)
    a.tap("下一页")
    expect(a.l(".highlight-note")).to_have_count(0)
    a.tap("上一页")
    land(a, 0, "body", SECOND, phone)
    a.tap("笔记详情", a.l(".highlight-note"))
    a.tap("编辑内容与时间", a.top)
    a.top.locator("textarea").first.fill("这条测量记录已校订。")
    a.tap("保存更改", a.top)
    expect(a.l(".question-return, .highlight-note")).to_have_count(0)
    if a.l("dialog[open]").count():
        a.close()
    a.tap("上一页")
    follow(a, 0, phone)
    expect(a.top).to_contain_text("已找不到这段引文")
    expect(a.b("回到笔记", a.top)).to_have_count(0)
    a.close()
    a.close()
    land(a, 3, "photo", CAPTION, phone)
    a.tap("返回")
    a.l(".cover-title").click()
    expect(a.l(".lesson-head")).to_be_visible()
    expect(a.l(".highlight-note, .question-return")).to_have_count(0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4193)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for phone, size in [(False, (1400, 940)), (True, (340, 740))]:
            a = App(browser, args.port, args.output, *size)
            try:
                check(a, phone)
                assert not a.failures, a.failures
                print("PASS note landing", size, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-600:], a.failures[:3], flush=True)
                if a.output:
                    a.page.screenshot(path=a.output / "failed-note.png")
                raise
            finally:
                a.exit()
        browser.close()
