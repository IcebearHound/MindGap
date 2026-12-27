"""Local Vite only. One isolated Chrome page at a time, real local ranking, synthetic clipboard."""
import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

LEFT = "初测记录：计时至少 5 min，允许使用秒表。报告保留两位小数。"
RIGHT = "复测说明：计时至多 5 s，不允许使用秒表。报告保留三位小数。"
NOTE = "个人练习：下次换用光电门计时。"


def setup(page):
    page.evaluate("""async ([left, right, note]) => {
        const vault = await import('/src/core/vault.ts');
        const {newLesson} = await import('/src/core/model.ts');
        const media = await import('/src/core/media.ts');
        const first = newLesson('实验设计', '初测与误差', [
            {title:'测量前',text:'课前说明：检查设备。'},
            {title:'记录要求',text:left}], 'iris', '2026-12-12');
        first.id = 'test-left';
        first.anchors = {0:0,1:12.5};
        first.cues = [{start:16, end:20, text:'这一句不应写入剪贴板。'}];
        first.notes.push({id:'my-note',type:'note',text:note,star:false,
            time:6,pinnedPage:0,updated:Date.now(),created:first.date});
        const second = newLesson('大学物理', '复测与修正', [
            {title:'再次测量',text:'本页课件不含具体要求。'}], 'jade', '2026-12-14');
        second.id = 'test-right';
        second.cues = [
            {start:11,end:19,text:'补充一句，请听修正后的说法。'},
            {start:21.25,end:30,text:right,origin:'asr'},
        ];
        const reset = async () => {
            vault.update(w => {w.lessons = [first,second]; w.active = first.id; w.events = [];});
            await vault.flush();
        };
        await reset();
        window.test = {vault, media, reset, copied:[], deny:false,
            original:JSON.stringify(vault.data().lessons)};
        Object.defineProperty(navigator,'clipboard',{value:{async writeText(value) {
            if(test.deny) throw new Error('denied');
            test.copied.push(value);
        }}});
    }""", [LEFT, RIGHT, NOTE])


def run(browser, url, width, out):
    phone = width < 700
    p = browser.new_page(locale="zh-CN", viewport={"width": width, "height": 800 if phone else 840},
                         has_touch=phone, is_mobile=phone, service_workers="block")
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
    p.set_default_timeout(18000)
    p.goto(url, wait_until="domcontentloaded", timeout=90000)
    p.locator(".cover-title").wait_for(timeout=90000)
    setup(p)
    dlg = p.locator("dialog[open]").last
    search = dlg.locator("input[type=search]")
    chosen = dlg.locator(".compare-held")
    cards = dlg.locator(".compare-columns article")

    def click(label, parent=dlg):
        parent.get_by_role("button", name=label, exact=True).click()

    def shot(name):
        p.wait_for_timeout(260)
        assert p.evaluate("""() => [document.body,...document.querySelectorAll(
            '.sheet-content,.compare-pair,.compare-columns,.compare-held,.compare-hit,blockquote')]
            .every(n => n.scrollWidth <= n.clientWidth+1)""")
        if out:
            p.screenshot(path=out/f"{width}-{name}.png", animations="disabled")

    def open_search():
        click("搜索全部资料", p)
        expect(search).to_be_visible()
        expect(chosen).to_have_count(0)

    def select(word):
        search.fill(word)
        click("对照", dlg.locator(".compare-hit").filter(has_text=word).first)

    open_search()
    select("初测记录")
    expect(chosen).to_contain_text("初测与误差")
    expect(dlg.get_by_role("button",name="已选")).to_be_disabled()
    search.fill("复测说明")
    click("语义搜索")
    expect(dlg).to_contain_text("意思相近的课堂片段", timeout=90000)
    expect(dlg).not_to_contain_text("语义模型暂不可用")
    expect(chosen).to_contain_text("初测记录")
    shot("held")
    click("按原文查找")
    expect(chosen).to_contain_text("初测记录")
    click("语义搜索")
    expect(dlg).to_contain_text("意思相近的课堂片段", timeout=90000)
    semantic = dlg.locator(".lookup > div").filter(has_text="意思相近的课堂片段")
    click("对照", semantic.locator(".compare-hit").filter(has_text="复测说明").first)
    expect(cards).to_have_count(2)
    shot("pair")
    pos = [cards.nth(i).bounding_box() for i in range(2)]
    if phone:
        assert pos[1]["y"] >= pos[0]["y"] + pos[0]["height"]
    else:
        assert pos[1]["x"] >= pos[0]["x"] + pos[0]["width"]
    assert cards.locator("blockquote").all_text_contents() == [LEFT, RIGHT]
    for i, values in enumerate([["至少", "5 min", "允许", "两位"], ["至多", "5 s", "不允许", "三位"]]):
        assert cards.nth(i).locator("mark.key").all_text_contents() == values
    expect(cards.first).to_contain_text("课件 · P2 · 页首 00:12.5")
    expect(cards.last).to_contain_text("转写 · P1 · 00:21.25")
    assert not p.evaluate("test.copied.length")
    click("复制两处原文与出处")
    copied, = p.evaluate("test.copied")
    assert LEFT in copied and RIGHT in copied and "初测与误差" in copied and "复测与修正" in copied
    assert "不应写入" not in copied and "补充一句" not in copied and NOTE not in copied
    p.evaluate("test.deny=true")
    click("复制两处原文与出处")
    expect(dlg.locator("textarea[readonly]")).to_have_value(copied)
    for i, quote in enumerate([LEFT, RIGHT]):
        click("核对原文", cards.nth(i))
        expect(dlg.locator(".citation-context mark")).to_have_text(quote)
        if i:
            expect(dlg).to_contain_text("补充一句")
            shot("review")
        click("关闭")
        expect(cards).to_have_count(2)
    print("PASS",width,"two courses, semantic switch, pair layout, exact highlights, copy and context",flush=True)

    click("更换摘录 A")
    expect(chosen).to_contain_text("复测说明")
    select("个人练习")
    assert cards.locator("blockquote").all_text_contents() == [NOTE, RIGHT]
    click("更换摘录 B")
    expect(chosen).to_contain_text("个人练习")
    select("课前说明")
    assert cards.locator("blockquote").all_text_contents() == [NOTE, "课前说明：检查设备。"]
    click("清空对照")
    expect(chosen).to_have_count(0)
    select("个人练习")
    click("清空对照")
    expect(chosen).to_have_count(0)
    select("初测记录")
    click("关闭")
    assert p.evaluate("JSON.stringify(test.vault.data().lessons)===test.original")
    long_course = "实验设计与数据采集方法专题研讨课（周四下午）"
    p.evaluate("name => test.vault.change('test-left',l=> {l.course=name;})",long_course)
    open_search()
    select("初测记录")
    select("复测说明")
    name = cards.first.locator(".compare-label + small")
    expect(name).to_contain_text(long_course)
    assert name.evaluate("node => node.scrollWidth <= node.clientWidth+1 && node.scrollHeight <= node.clientHeight+1")
    shot("long-course")
    p.evaluate("""() => {
        test.vault.change('test-left',l=> {l.slides[1].text += l.slides[1].text;});
        test.vault.update(w=>{w.lessons.pop();});
    }""")
    expect(cards.first).to_contain_text("多处相同文字")
    expect(cards.last).to_contain_text("来源课堂已移除")
    expect(cards.get_by_role("button",name="核对原文")).to_have_count(0)
    expect(dlg.get_by_role("button",name="复制两处原文与出处")).to_be_disabled()
    shot("stale")
    click("关闭")
    print("PASS",width,"replace A/B, clear and close, no lesson writes, repeated or removed source",flush=True)

    p.evaluate("test.reset()")
    open_search()
    select("初测记录")
    select("复测说明")
    click("核对原文", cards.last if phone else cards.first)
    click("回到转写" if phone else "回到课件")
    expect(p.locator("dialog[open]")).to_have_count(0)
    if phone:
        p.wait_for_function("test.media.player().id === 'test-right' && test.media.player().time === 21.25")
        expect(p.locator(".lesson-room .cue.speaking")).to_contain_text(RIGHT)
    else:
        p.wait_for_function("test.media.player().id === 'test-left' && test.media.player().page === 1")
        p.wait_for_function("CSS.highlights?.get('citation')?.size")
        assert p.evaluate("[...CSS.highlights.get('citation')].join('')") == LEFT
    shot("return")
    assert not errors, errors
    p.close()
    print("PASS",width,"return to exact original",flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--width", type=int, nargs="+", default=[1366,360])
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        client = pw.chromium.launch(channel="chrome")
        try:
            for width in options.width:
                run(client, f"http://127.0.0.1:{options.port}/", width, options.output)
        finally:
            client.close()
