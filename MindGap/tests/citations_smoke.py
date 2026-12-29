"""Regression for the shared client, using only local synthetic materials."""
import argparse
import re
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


def question(a, text):
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(text)
    a.tap("发送问题")
    a.l(".answer-head").wait_for(timeout=95000)


def speed(a, folder, mobile):
    name = "phone" if mobile else "desktop"
    if mobile:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    first = "平均速度是位移与时间的比值。"
    second = "平均速率是路程与时间的比值。"
    prompt = "平均速率和平均速度怎么区分？"
    path = folder / "速度讲义.md"
    path.write_text("# 速度\n" + first + second, encoding="utf-8")
    a.enter(path)
    question(a, prompt)
    buttons = a.l(".thread .cite")
    expect(buttons).to_have_count(2)
    expect(buttons.locator(".cite-quote")).to_have_text([second, first])
    expect(buttons.first).to_contain_text("速度讲义")
    assert buttons.first.bounding_box()["height"] >= 44
    buttons.first.scroll_into_view_if_needed()
    a.shot(name + "-answer")
    pick = buttons.filter(has_text=second)
    if mobile:
        pick.tap()
    else:
        pick.press("Enter")
    expect(a.top.locator(".citation-context mark")).to_have_text(second)
    expect(a.top.locator(".citation-context")).to_contain_text(first)
    expect(a.top.locator(".citation-context")).not_to_contain_text("# 速度")
    a.shot(name + "-match")
    a.top.locator(".citation-context mark").click()
    expect(a.top).to_contain_text("释义与关联")
    a.close()
    a.tap("追问这句", a.top)
    expect(a.top.locator(".branch-head")).to_contain_text(prompt)
    expect(a.top.locator("textarea")).to_have_value("这里的“" + second + "”怎么理解？")
    a.close()
    a.close()
    buttons.last.click()
    expect(a.top.locator(".citation-context mark")).to_have_text(first)
    a.tap("回到课件", a.top)
    expect(a.l(".paper-slide")).to_contain_text(first + second)
    a.page.wait_for_function("()=>CSS.highlights.has('citation')")
    assert a.page.evaluate("()=>Array.from(CSS.highlights.get('citation'))[0].toString()") == first
    if mobile:
        a.shot("phone-page")
        a.tab("AI 讲解")
        a.tap("提示模式")
        a.l(".chat-input textarea").fill("什么是平均速度？")
        a.tap("发送问题")
        a.l(".answer-head").wait_for(timeout=95000)
        expect(buttons).to_have_count(1)
        expect(buttons.locator(".cite-quote")).to_have_text("查看来源位置")
        expect(buttons).not_to_contain_text("位移")
        buttons.tap()
        expect(a.top).to_contain_text("只保留了来源位置")
        expect(a.top.locator("mark")).to_have_count(0)
        return
    a.tap("校订本页文字")
    a.top.locator("textarea").fill("今天只讨论向量。" + first)
    a.tap("保存校订", a.top)
    a.tab("AI 讲解")
    a.l(".recent-questions .item-row").filter(has_text=prompt).click()
    a.top.locator(".cite").filter(has_text=second).click()
    expect(a.top).to_contain_text("找不到这段引文")
    expect(a.top).to_contain_text(second)
    expect(a.top.locator("mark, audio, .btn")).to_have_count(0)
    a.shot("desktop-revised")
    a.close()
    a.close()
    a.tap("校订本页文字")
    body = "\n".join(f"{i}. 补充阅读。" for i in range(1, 80))
    a.top.locator("textarea").fill(body + "\n" + first + second)
    a.tap("保存校订", a.top)
    a.l(".recent-questions .item-row").filter(has_text=prompt).click()
    a.top.locator(".cite").filter(has_text=second).click()
    a.tap("回到课件", a.top)
    a.page.wait_for_function("()=>Array.from(CSS.highlights.get('citation') || [])[0]?.toString().includes('路程')")
    assert a.page.evaluate("""()=>{
        const rect = Array.from(CSS.highlights.get('citation'))[0].getBoundingClientRect();
        const desk = document.querySelector('.desk').getBoundingClientRect();
        return rect.top > desk.top && rect.bottom < desk.bottom;
    }""")
    a.shot("desktop-long-page")


def notes(a, folder):
    path = folder / "物理课堂.md"
    path.write_text("# 运动学\n讨论路程与位移。", encoding="utf-8")
    a.enter(path)
    quote = "平均速度是位移与时间的比值。"
    a.tap("记一笔")
    a.top.locator("textarea").first.fill(quote)
    a.tap("保存笔记", a.top)
    prompt = "什么是平均速度？"
    question(a, prompt)
    a.l(".thread .cite").filter(has_text=quote).click()
    expect(a.top.locator(".citation-context mark")).to_have_text(quote)
    a.tap("回到笔记", a.top)
    expect(a.l(".highlight-note")).to_contain_text(quote)
    a.tap("笔记详情")
    a.tap("删除这条记录", a.top)
    a.tap("确认删除", a.top)
    expect(a.l(".note-item")).to_have_count(0)
    a.tab("AI 讲解")
    a.l(".recent-questions .item-row").filter(has_text=prompt).click()
    a.top.locator(".cite").filter(has_text=quote).click()
    expect(a.top).to_contain_text("笔记已移除")
    expect(a.top.locator(".btn, audio, mark")).to_have_count(0)
    a.shot("desktop-deleted-note")


def listen(a):
    a.l(".cover-title").click()
    phrase = "按行计数是两次。先对课程号去重，才知道是同一门课。"
    question(a, phrase)
    more = a.l(".citations summary")
    if more.count():
        more.click()
    a.l(".thread .cite").filter(has_text=phrase).first.click()
    expect(a.top.locator(".citation-context mark")).to_have_text(phrase)
    expect(a.top).to_contain_text("00:32.934")
    audio = a.top.locator("audio")
    audio.wait_for(state="attached")
    expect(a.b("回听课堂原声", a.top)).to_be_enabled()
    a.page.wait_for_function("()=>document.querySelector('dialog[open] audio')?.currentTime >= 32.93")
    assert audio.evaluate("el => el.paused && el.currentTime < 32.94")
    a.shot("phone-voice")
    audio.evaluate("el => {el.muted = true}")
    a.tap("回听课堂原声", a.top)
    a.page.wait_for_function("()=>document.querySelector('dialog[open] audio')?.currentTime > 33.1")
    a.tap("暂停课堂原声", a.top)
    assert audio.evaluate("el => el.paused")
    a.tap("回到转写", a.top)
    expect(a.l(".cue.speaking")).to_contain_text(phrase)
    expect(a.l(".cue.speaking")).to_be_in_viewport(ratio=0.95)
    a.shot("phone-transcript")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4183)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="mindgap-citations-") as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for name, size in [("desktop", (1400, 940)), ("phone", (360, 800)), ("audio", (390, 844)), ("notes", (1240, 850))]:
            a = App(browser, args.port, args.output, *size)
            try:
                if name == "audio":
                    listen(a)
                elif name == "notes":
                    notes(a, Path(folder))
                else:
                    speed(a, Path(folder), name == "phone")
                assert not a.failures, a.failures
                print("PASS", name, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-1300:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-" + name + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
