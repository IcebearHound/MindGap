"""Make a cloze directly from the transcript without creating a question note."""
from pathlib import Path
import re
import argparse

from playwright.sync_api import sync_playwright, expect
from client_smoke import App
from voice_files_smoke import home


def from_text(a,w):
    a.l(".cover-title").click()
    a.tab("转写")
    expect(a.b("原声制卡")).to_be_visible()
    a.shot(f"cues-{w}")
    a.tap("原声制卡")
    expect(a.b("退出制卡")).to_have_attribute("aria-pressed","true")
    row=a.l(".cue-choose").filter(has_text="按行计数是两次")
    expect(row).to_contain_text("选这句")
    a.shot(f"pick-{w}")
    row.click()
    top=a.top
    expect(a.b("播放卡片原声",top)).to_be_enabled()
    expect(a.b("加入复习",top)).to_be_disabled()
    if w!=844:
        expect(a.b("加入复习",top)).to_be_in_viewport(ratio=.97)
    expect(top).to_contain_text("00:33.0 – 00:39.4")
    a.shot(f"sentence-{w}")
    # Moving the playhead is not a draft. Dismiss without an edit warning.
    top.get_by_role("slider",name="卡片原声进度").press("ArrowRight")
    a.close()
    expect(a.l("dialog[open]")).to_have_count(0)
    row.click()
    expect(a.b("播放卡片原声",top)).to_be_enabled()
    field=top.locator("[name=question]")
    answer=top.locator("[name=answer]")
    sentence=top.locator(".vc-said p")
    def select(text):
        sentence.evaluate("""(p,text)=>{
            const at = p.textContent.indexOf(text);
            const r = new Range();
            r.setStart(p.firstChild,at);
            r.setEnd(p.firstChild,at+text.length);
            getSelection().removeAllRanges();
            getSelection().addRange(r);
        }""", text)
    select("课程号去重")
    picked=a.b("遮住所选",top)
    expect(picked).to_be_visible()
    a.shot(f"highlight-{w}")
    if w<740:
        picked.tap()
    else:
        picked.click()
    expect(answer).to_have_value("课程号去重")
    expect(sentence).not_to_contain_text("课程号去重")
    a.tap("撤销挖空",top)
    expect(field).to_have_value("")
    expect(answer).to_have_value("")
    token=top.locator(".vc-tokens button").first
    token.press("Enter")
    expect(field).to_have_value(re.compile("【　】"))
    word=answer.input_value()
    assert word and word not in field.input_value()
    expect(top.locator(".vc-said")).not_to_contain_text(word)
    expect(top.locator(".vc-said mark").first).to_be_visible()
    expect(top.locator(".vc-said mark").first).to_contain_text("此处填空")
    a.shot(f"pick-word-{w}")
    field.fill("已经写了一半的题目")
    top.locator(".vc-words summary").click()
    custom=top.get_by_label("要遮住的词",exact=True)
    custom.fill("这句里没有")
    expect(a.b("挖空",top)).to_be_disabled()
    custom.fill("课程号去重")
    custom.press("Enter")
    expect(top).to_contain_text("替换当前题目")
    a.close()
    expect(field).to_have_value("已经写了一半的题目")
    a.tap("挖空",top)
    a.tap("改用填空",top)
    expect(field).to_have_value("补全原句 · 按行计数是两次。先对【　】，才知道是同一门课。")
    expect(answer).to_have_value("课程号去重")
    token.click()
    a.tap("撤销挖空",top)
    expect(field).to_have_value("已经写了一半的题目")
    expect(answer).to_have_value(word)
    a.tap("挖空",top)
    a.tap("改用填空",top)
    a.shot(f"cloze-{w}")
    a.tap("加入复习",top)
    expect(row).to_contain_text("查看原声卡")
    row.click()
    expect(top).to_contain_text("原声卡详情")
    expect(top).not_to_contain_text("课程号去重")
    a.close()
    a.tap("退出制卡")
    expect(a.l(".cue-choose")).to_have_count(0)
    home(a)
    a.page.reload()
    a.l(".cover-title").wait_for()
    a.l(".review-row").filter(has=a.l(".vc-kind")).locator(".review-source").click()
    a.tap("开始练习",top)
    expect(top).not_to_contain_text("课程号去重")
    expect(top.locator("audio")).to_have_count(0)
    expect(top.get_by_role("heading", name=re.compile("对（此处填空）"))).to_be_visible()
    expect(top.get_by_role("textbox", name="填入的词")).to_be_visible()
    a.shot(f"front-{w}")
    top.locator("textarea").fill("课程号去重")
    a.tap("翻开听原声",top)
    expect(top.locator(".cite-passage")).to_contain_text("转写")
    expect(top.locator(".cite-passage")).to_contain_text("课程号去重")
    expect(a.b("播放卡片原声",top)).to_be_enabled()
    assert top.locator("audio").evaluate("a=>Math.abs(a.duration-6.4)<.0001")
    a.shot(f"check-{w}")
    top.locator(".cite-passage").click()
    expect(top).to_contain_text("先对课程号去重")
    a.close()
    a.tap("能独立解释",top)
    expect(top).to_contain_text("已记录你的自评")
    a.close()
    a.close()
    if a.b("更多功能").is_visible():
        a.tap("更多功能")
    a.tap("学习画像")
    a.page.get_by_role("button",name=re.compile("移除示例资料")).click()
    expect(top).to_contain_text("1 张复习卡（其中 1 张原声卡）")
    expect(top).to_contain_text("0 条笔记")
    expect(a.b("先备份全部资料",top)).to_be_visible()
    a.shot(f"remove-{w}")
    a.close()


def main():
    p=argparse.ArgumentParser()
    p.add_argument("--port",type=int,default=4177)
    p.add_argument("--output",type=Path)
    p.add_argument("--channel",choices=["chrome","msedge"],default="chrome")
    p.add_argument("--width",type=int)
    opts=p.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel=opts.channel)
        for w,h in [(390,844),(1366,820),(320,568),(844,390)]:
            if opts.width and opts.width!=w:continue
            a=App(b,opts.port,opts.output,w,h)
            try:
                from_text(a,w)
                assert not a.failures,a.failures
                print("PASS",w,"from transcript, cloze, protect edits, store, source, replay and removal notice")
            except Exception:
                if opts.output:a.page.screenshot(path=opts.output/f"failed-{w}.png")
                print(a.l("body").inner_text()[-420:],a.failures)
                raise
            finally:a.exit()
        b.close()


if __name__=="__main__":
    main()
