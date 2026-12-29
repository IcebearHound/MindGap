"""Exercise literal transcript selection in a fresh local profile."""
import argparse
from pathlib import Path
import re

from client_smoke import App, expect, sync_playwright
from lesson_swipe_smoke import swipe
from voice_files_smoke import WAV, attach


def open_with_key(a, key):
    # Deliver a key as soon as showModal() puts the grid in the document.
    # ResizeObserver has not yet reported how many glyphs fit on one row.
    a.b("点字挖空", a.top).evaluate("""(trigger,key)=>{
        const observer = new MutationObserver(()=>{
            const first = document.querySelector('dialog[open] .vc-letters button');
            if (!first) return;
            observer.disconnect();
            first.focus();
            first.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
        });
        observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
        trigger.focus();
        trigger.click();
    }""", key)


def imported(a, width):
    # A user-supplied deck without a glossary, a local recording and an SRT.
    # Reproduce a dictionary that only delivers individual Han characters.
    deck = "# 每学期的记录\n只按课程号去重后计数。"
    lines = [
        "这时选课表一侧的课程号为空。",
        "按行计数是两次。先对课程号去重，才知道是同一门课。",
        "应该按哪一列去重？",
        "波峰靠近湖岸。",
    ]
    srt = "\n\n".join(f"{i+1}\n00:00:{i*6:02},000 --> 00:00:{i*6+5:02},000\n{line}" for i,line in enumerate(lines))
    a.enter({"name":"小测.md", "mimeType":"text/markdown", "buffer":deck.encode()})
    attach(a,WAV)
    a.tab("转写")
    a.pick("导入字幕", {"name":"课堂.srt","mimeType":"text/plain","buffer":srt.encode()})
    a.tap("采用这版对齐",a.top)
    a.tap("原声制卡")
    a.page.evaluate("""() => {
      const native = Intl.Segmenter;
      Intl.Segmenter = class extends native {
        constructor(locale,options) {
          super(locale, options?.granularity==='word'? {granularity:'grapheme'}:options)
        }
      }
    }""")
    a.l('.cue-choose').filter(has_text=lines[1]).click()
    expect(a.b("课程号",a.top)).to_be_visible()
    expect(a.b("去重",a.top)).to_be_visible()
    a.shot(f"from-slide-{width}")
    a.tap("去重",a.top)
    expect(a.top.locator("[name=answer]")).to_have_value("去重")
    a.tap("撤销挖空",a.top)
    a.close()
    a.l('.cue-choose').filter(has_text=lines[3]).click()
    expect(a.top.locator(".vc-tokens")).to_have_count(0)
    a.tap("点字挖空",a.top)
    letters=a.top.locator(".vc-letters button")
    letters.nth(4).click()
    letters.nth(5).click()
    a.tap("遮住所选",a.top)
    expect(a.top.locator("[name=answer]")).to_have_value("湖岸")
    expect(a.top.locator("[name=question]")).to_have_value("补全原句 · 波峰靠近【　】。")
    a.tap("加入复习",a.top)
    expect(a.l('.cue-choose').filter(has_text=lines[3])).to_contain_text("查看原声卡")
    assert not a.failures, a.failures


def check(a, width):
    p, box = a.page, a.top
    a.l(".cover-title").click()
    a.tab("转写")
    a.tap("原声制卡")
    a.l(".cue-choose").filter(has_text="按行计数是两次").click()
    expect(a.b("播放卡片原声", box)).to_be_enabled()
    q, answer = box.locator('[name="question"]'), box.locator('[name="answer"]')
    a.tap("播放卡片原声", box)
    audio = box.locator("audio").element_handle()
    p.wait_for_function("a=>!a.paused && a.currentTime>0", arg=audio)
    a.tap("点字挖空", box)
    p.wait_for_function("a=>a.paused", arg=audio)
    chars = box.locator(".vc-letters button")
    confirm = a.b("遮住所选", box)
    value = box.locator(".vc-outcome")
    expect(confirm).to_be_disabled()
    expect(box.locator(".vc-letters [tabindex='0']")).to_have_count(1)
    a.shot(f"start-{width}")
    labels = chars.all_text_contents()
    first, last = labels.index("课"), labels.index("重")

    def press(i):
        if width < 720:
            chars.nth(i).tap()
        else:
            chars.nth(i).click()

    press(last)
    expect(value).to_contain_text("重")
    press(first)
    expect(value).to_contain_text("课程号去重")
    expect(box.locator('.vc-letters [aria-pressed="true"]')).to_have_count(5)
    a.shot(f"reverse-{width}")
    expect(confirm).to_be_enabled()
    confirm.click()
    expect(answer).to_have_value("课程号去重")
    expect(a.b("撤销挖空", box)).to_be_focused()
    expect(box.locator(".vc-said mark")).to_have_count(1)
    a.shot(f"preview-{width}")
    a.tap("撤销挖空", box)
    expect(q).to_have_value("")
    expect(answer).to_have_value("")
    a.tap("点字挖空", box)
    press(first)
    a.tap("重选", box)
    expect(confirm).to_be_disabled()
    press(labels.index("。"))
    expect(value).to_contain_text("文字或数字")
    expect(confirm).to_be_disabled()
    a.close()
    expect(a.b("点字挖空", box)).to_be_focused()
    expect(q).to_have_value("")
    expect(answer).to_have_value("")

    q.fill("原来的题目")
    answer.fill("保留核对要点")
    open_with_key(a, "ArrowDown")
    cols = box.locator(".vc-matrix").evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length")
    assert cols > 1
    expect(chars.nth(cols)).to_be_focused()
    p.keyboard.press("End")
    expect(chars.last).to_be_focused()
    p.keyboard.press("Home")
    expect(chars.first).to_be_focused()
    p.keyboard.press("ArrowDown")
    pos = chars.evaluate_all("els=>els.indexOf(document.activeElement)")
    assert pos == cols
    p.keyboard.press("ArrowUp")
    expect(chars.first).to_be_focused()
    for _ in range(first):
        p.keyboard.press("ArrowRight")
    p.keyboard.press("Space")
    for _ in range(last-first):
        p.keyboard.press("Shift+ArrowRight")
    expect(value).to_contain_text("课程号去重")
    confirm.click()
    expect(box).to_contain_text("用填空替换")
    a.close()
    expect(value).to_contain_text("课程号去重")
    expect(confirm).to_be_focused()
    confirm.click()
    a.tap("改用填空", box)
    expect(answer).to_have_value("课程号去重")
    expect(q).to_have_value("补全原句 · 按行计数是两次。先对【　】，才知道是同一门课。")
    a.tap("撤销挖空", box)
    expect(q).to_have_value("原来的题目")
    expect(answer).to_have_value("保留核对要点")
    q.fill("")
    answer.fill("")
    a.tap("点字挖空", box)
    press(labels.index("课"))
    expect(value).to_contain_text("2 处")
    expect(box.locator('.vc-letters [data-repeat]')).to_have_count(1)
    a.shot(f"repeat-{width}")
    confirm.click()
    expect(q).to_have_value(re.compile("【　】.*【　】"))
    expect(answer).to_have_value("课")
    expect(box.locator(".vc-said mark")).to_have_count(2)
    a.tap("撤销挖空", box)
    a.close()
    if a.b("放弃更改", box).count():
        a.tap("放弃更改", box)
    a.tap("退出制卡")

    # Use a local edit with no dictionary hits. Keep spaces and non-BMP text,
    # scroll without changing the selection and work across multiple lines.
    text = "记下单位。"*27 + "速率是 3.5 m/s，在这里🧑🏽‍🏫示范了两次。"
    a.tap("校对这句转写")
    box.locator("textarea").first.fill(text)
    a.tap("保存校对", box)
    a.tap("原声制卡")
    a.l(".cue-choose").filter(has_text="速率是").click()
    a.tap("点字挖空", box)
    expect(chars.filter(has_text="🧑🏽‍🏫")).to_have_count(1)
    press(0)
    press(90)
    expect(value).to_contain_text("缩短")
    expect(confirm).to_be_disabled()
    a.tap("重选", box)
    if width < 720:
        grid = box.locator(".vc-letters")
        grid.evaluate("el=>{el.scrollTop=0;el.scrollIntoView({block:'center'})}")
        position = grid.bounding_box()
        x = position["x"] + position["width"] / 2
        y = position["y"] + position["height"] - 30
        # A tap during inertial scrolling stops the fling instead of picking
        # a glyph. Wait for the actual end, including any momentum.
        grid.evaluate("""el=>el.addEventListener('scrollend',function done(){
            if(el.scrollTop>1){
                el.removeEventListener('scrollend',done);
                el.dataset.swiped='true';
            }
        })""")
        session = p.context.new_cdp_session(p)
        swipe(session,(x,y),0,-92)
        session.detach()
        expect(grid).to_have_attribute("data-swiped", "true")
        assert grid.evaluate("el=>el.scrollTop>1")
        expect(box.locator('.vc-letters [aria-pressed="true"]')).to_have_count(0)
        expect(confirm).to_be_disabled()
    labels = chars.all_text_contents()
    press(labels.index("3"))
    expect(value.locator("b")).to_have_text("3")
    press(labels.index("s"))
    expect(value).to_contain_text("3.5 m/s")
    a.shot(f"long-{width}")
    confirm.click()
    expect(answer).to_have_value("3.5 m/s")
    a.tap("加入复习", box)
    row = a.l(".cue-choose").filter(has_text="速率是")
    expect(row).to_contain_text("查看原声卡")
    row.click()
    expect(box).not_to_contain_text("3.5 m/s")
    assert not a.failures, a.failures


def long_caption(a, width, height):
    p, box = a.page, a.top
    text = "海潮观测。" * 310 + "关注风向与流速"
    n = len(text)
    a.l(".cover-title").click()
    a.tab("转写")
    a.tap("校对这句转写")
    box.locator("textarea").first.fill(text)
    a.tap("保存校对", box)
    a.tap("原声制卡")
    a.l(".cue-choose").filter(has_text="关注风向与流速").click()
    preview = box.locator(".vc-said p")
    prior = preview.evaluate("el => {el.scrollTop = 140;return el.scrollTop}")
    assert prior > 0
    open_with_key(a, "End")
    grid = box.locator(".vc-letters")
    buttons = grid.locator("button")
    counter = box.locator(".vc-outcome")
    confirm = a.b("遮住所选", box)

    def glyph(pos):
        return grid.locator(f'button[aria-label*="第 {pos} 位"]')

    def rotate(w, h):
        p.set_viewport_size({"width": w, "height": h})
        p.wait_for_timeout(200)

    expect(glyph(n)).to_be_focused()
    p.keyboard.press("Home")
    expect(glyph(1)).to_be_focused()
    p.keyboard.press("Shift+End")
    expect(glyph(n)).to_be_focused()
    expect(counter).to_contain_text("缩短")
    expect(confirm).to_be_disabled()
    p.keyboard.press("Home")
    expect(glyph(1)).to_be_focused()
    assert 5 < buttons.count() < 300
    a.tap("重选", box)
    grid.evaluate("el => el.scrollTop = el.scrollHeight / 2")
    expect(glyph(798)).to_have_count(1)
    expect(glyph(1)).to_have_count(0)
    before = grid.evaluate("""g=>{
        const y = g.getBoundingClientRect().top;
        const first = [...g.querySelectorAll('button')].find(b=>b.getBoundingClientRect().top >= y);
        return Number(first.ariaLabel.match(/[0-9]+/)[0]);
    }""")
    glyph(before).click()
    wide = (844, 390) if width < 720 else (320, 568)
    rotate(*wide)
    expect(glyph(before)).to_be_in_viewport()
    expect(glyph(before)).to_have_attribute("aria-pressed", "true")
    rotate(width, height)
    expect(glyph(before)).to_be_in_viewport()
    # Move beyond the current row pool, keep the selection and navigate back.
    p.keyboard.press("End")
    expect(glyph(n)).to_be_focused()
    expect(glyph(before)).to_have_count(0)
    p.keyboard.press("Space")
    expect(confirm).to_be_disabled()
    expect(counter).to_contain_text("缩短")
    p.keyboard.press("Space")
    p.keyboard.press("Shift+ArrowLeft")
    expect(counter).to_contain_text("流速")
    expect(glyph(n-1)).to_be_focused()
    rotate(*wide)
    expect(glyph(n)).to_be_in_viewport()
    rotate(width, height)
    expect(glyph(n)).to_be_in_viewport()
    expect(grid.locator("button[tabindex='0']")).to_have_count(1)
    a.shot(f"rotated-{width}")
    confirm.click()
    expect(box.locator("[name=answer]")).to_have_value("流速")
    expect(box.locator("[name=question]")).to_have_value("补全原句 · " + text[:-2] + "【　】")
    assert preview.evaluate("""el => {
        const m=el.querySelector('mark').getBoundingClientRect(), r=el.getBoundingClientRect();
        return m.top>=r.top && m.bottom<=r.bottom;
    }""")
    a.tap("撤销挖空", box)
    assert preview.evaluate("el=>el.scrollTop") == prior
    assert not a.failures, a.failures


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--width", type=int)
    parser.add_argument("--only-imported",action="store_true")
    parser.add_argument("--only-long",action="store_true")
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as w:
        browser = w.chromium.launch(channel=opts.channel)
        for width, height in [(390,844),(1366,820),(320,568),(844,390)]:
            if opts.width and width != opts.width:
                continue
            a = App(browser, opts.port, opts.output, width, height)
            try:
                if not opts.only_imported and (width in (390, 1366) or opts.only_long):
                    long_caption(a, width, height)
                    print("PASS", width, "1557 glyphs, keyboard jumps and rotation",flush=True)
                    if opts.only_long:
                        continue
                    a.exit()
                    a = App(browser, opts.port, opts.output, width, height)
                if not opts.only_imported:
                    check(a, width)
                    print("PASS",width,"tap both ways, arrows, shift, cancel, undo, long caption and units", flush=True)
                    a.exit()
                    a = App(browser, opts.port, opts.output, width, height)
                imported(a,width)
                print("PASS",width,"import without a dictionary, repeated terms and uncued phrases", flush=True)
            except Exception:
                if opts.output:
                    a.page.screenshot(path=opts.output/f"failed-{width}.png")
                print(a.l("body").inner_text()[-260:],a.failures)
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
