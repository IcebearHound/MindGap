"""Open the actual offline guide in isolated Chrome and verify its lesson kit."""
from pathlib import Path
import argparse
import base64
import io
import json
import tempfile
import wave

from playwright.sync_api import sync_playwright, expect


def check(browser, width, height, args):
    phone = width < 500
    p = browser.new_page(viewport={"width": width, "height": height}, is_mobile=phone,
                         has_touch=phone, locale="zh-CN", accept_downloads=True)
    errors = []
    p.on("pageerror", lambda err: errors.append(str(err)))
    p.on("request", lambda r: errors.append(r.url[:64]) if r.url.startswith(("http:", "https:")) else None)
    p.on("console", lambda m: errors.append(m.text[:144]) if m.type == "error" else None)
    p.goto((args.release / "使用指南.html").resolve().as_uri())
    p.evaluate("""async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map(i => { i.loading="eager"; return i.decode() }));
    }""")
    assert not errors, errors
    assert p.evaluate("""[...document.querySelectorAll('a[href^="#"]')].every(a=>document.getElementById(a.hash.slice(1)))""")
    assert p.evaluate("document.body.scrollWidth<=innerWidth"), width

    def pic(name):
        if args.output:
            p.screenshot(path=args.output / f"manual-{width}-{name}.png")

    pic("top")
    expect(p.locator(".setup h2")).to_have_count(3)
    for link in p.locator(".setup p a").all():
        expect(link).to_have_css("text-decoration-line", "underline")
    p.get_by_role("link", name="离线试听第 48 秒").click()
    listen = p.locator("#listen")
    audio = listen.locator("audio")
    expect(p.locator("script")).to_have_count(0)
    expect(audio).to_have_accessible_name("第 48 秒前后的两句讲解")
    expect(listen.locator(".voice-label b")).to_have_css("color", "rgb(255, 255, 255)")
    expect(listen.locator("output:visible")).to_have_count(0)
    for value, hint in [("zero", "保留一行"), ("both", "NULL"), ("right", "答对了")]:
        listen.locator(f'label[for="listen-{value}"]').click()
        expect(listen.locator("output:visible")).to_have_count(1)
        expect(listen.locator("output:visible")).to_contain_text(hint)
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
    listen.locator("#listen-right").focus()
    p.keyboard.press("ArrowLeft")
    expect(listen.locator("#listen-zero")).to_be_checked()
    p.keyboard.press("ArrowRight")
    expect(listen.locator("#listen-right")).to_be_checked()
    listen.locator("summary").click()
    root = Path(__file__).resolve().parents[1]
    sample = json.loads((root / "sample.js").read_text("utf-8").split("=", 1)[1].strip().removesuffix(";"))
    cues = sample["cues"][7:9]
    expect(listen.locator("details p")).to_have_text([c["text"] for c in cues])
    if width == 1366:
        data = audio.get_attribute("src")
        assert data.startswith("data:audio/wav;base64,")
        with wave.open(io.BytesIO(base64.b64decode(data.split(",",1)[1], validate=True))) as clip, \
                wave.open(str(root / "assets/lecture.wav")) as source:
            rate = source.getframerate()
            assert clip.getparams()[:3] == source.getparams()[:3]
            start, end = round(cues[0]["start"] * rate), round(cues[1]["end"] * rate)
            source.setpos(start)
            assert clip.getnframes() == end - start
            assert clip.readframes(end - start) == source.readframes(end - start)
    assert audio.evaluate("a => a.paused && !a.autoplay")
    audio.evaluate("async a => { a.muted = true; await a.play() }")
    p.wait_for_function("() => document.querySelector('#listen audio').currentTime > .12")
    duration = audio.evaluate("a => { a.pause(); a.currentTime=0; return a.duration }")
    assert abs(duration - (cues[1]['end'] - cues[0]['start'])) < .002
    if width < 768:
        listen.locator("summary").click()
    listen.evaluate("e=>e.scrollIntoView({block:'center'})")
    pic("listen")
    p.get_by_role("link", name="试试声音书签").click()
    ear = p.locator("#ear")
    heard = []
    for which in ["normal", "hiss"]:
        expect(ear.locator("audio:visible")).to_have_count(2)
        source = ear.locator(f"audio.ear-{which}")
        expect(source).to_have_count(1)
        assert source.evaluate("a=>a.paused && !a.autoplay")
        data = base64.b64decode(source.get_attribute("src").split(",")[1], validate=True)
        with wave.open(io.BytesIO(data)) as clip:
            assert (clip.getframerate(), clip.getsampwidth(), clip.getnchannels()) == (16000, 2, 1)
            assert clip.getnframes() == 102400
            heard.append(clip.readframes(102400))
        source.evaluate("async a=>{a.muted=true; await a.play()}")
        p.wait_for_function("()=>[...document.querySelectorAll('#ear audio')].some(a=>a.currentTime>.09)")
        source.evaluate("a=>{a.pause(); a.currentTime=0}")
        for key, times, boxes in [
            ("full", "00:33.0", 1), ("skip", "00:25.5", 1),
            ("gone", "没有可靠的匹配", 0), ("twice", "00:25.5 和 01:25.5", 2),
        ]:
            ear.locator(f'label[for="ear-{key}"]').click()
            panel = ear.locator("output:visible")
            expect(panel).to_have_count(1)
            expect(panel.locator("b")).to_have_text(times)
            expect(panel.locator("rect")).to_have_count(boxes)
            assert p.evaluate("document.body.scrollWidth<=innerWidth")
    assert heard[0] != heard[1] and all(any(buf) for buf in heard)
    ear.evaluate("e=>e.scrollIntoView()")
    pic("ear")
    if args.output:
        ear.locator("img").screenshot(path=args.output / f"ear-scan-{width}.png")
    ear.locator("summary").click()
    token = ear.locator("textarea").input_value()
    assert token.startswith("MG-EAR1.") and len(token) == 350
    assert p.evaluate("document.body.scrollWidth<=innerWidth")
    ear.locator("summary").click()
    ear.locator("#ear-twice").focus()
    p.keyboard.press("ArrowRight")
    expect(ear.locator("#ear-gone")).to_be_checked()
    p.get_by_role("link", name="90 秒体验").click()
    p.locator(".math summary").click()
    expect(p.locator(".math details p")).to_be_visible()
    cards=p.locator(".voice-demo")
    for step in ("pick","range","word","flip"):
        cards.locator(f'label[for="voice-{step}"]').click()
        expect(cards.locator("img:visible")).to_have_count(1)
        expect(cards.locator(f".voice-{step}:visible")).to_have_js_property("naturalWidth",390)
        if step in ("range","word") and width in (1366,390):
            cards.evaluate("e=>e.scrollIntoView({block:'center'})")
            pic("voice-range" if step=="range" else "voice")
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
    p.locator("#voice summary").click()
    expect(p.locator("#voice details")).to_contain_text("未加密")
    expect(p.locator("#voice details")).to_contain_text("0.13.0")
    demo = p.locator(".review-demo")
    expect(p.locator("#review")).to_contain_text("循环选段")
    expect(p.locator("#migrate")).to_contain_text("合并新内容")
    expect(p.locator("#migrate")).to_contain_text("请保留旧版")
    for step in ("listen", "cut", "check", "find"):
        demo.locator(f'label[for="demo-{step}"]').click()
        expect(demo.locator("img:visible")).to_have_count(1)
        expect(demo.locator(f".demo-{step}:visible")).to_have_js_property("naturalWidth", 390)
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
        if step == "cut" and width in (1366, 390):
            demo.evaluate("e=>e.scrollIntoView({block:'center'})")
            pic("rewind")
    expect(p.locator("#moment")).to_contain_text("回看这一刻")
    replay = p.locator('#try img[alt*="00:48"]')
    expect(replay).to_have_js_property("naturalWidth", 1366)
    replay.evaluate("e => e.scrollIntoView({block:'center'})")
    if width in (1366,390):
        pic("moment")
    expect(p.locator("#materials")).to_contain_text("带上录音和字幕")
    expect(p.locator("#materials")).to_contain_text("回到提问")
    expect(p.locator("#mic")).to_contain_text("试音 5 秒")
    expect(p.locator("#mic")).to_contain_text("另存录音副本")
    mic = p.locator(".mic-demo")
    for step in ("quick", "hear", "quiet"):
        mic.locator(f'label[for="mic-{step}"]').click()
        expect(mic.locator("img:visible")).to_have_count(1)
        expect(mic.locator(f".mic-{step}:visible")).to_have_js_property("naturalWidth", 390)
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
        if width in (390, 1366) and step == "hear":
            mic.evaluate("e=>e.scrollIntoView({block:'center'})")
            pic("mic")
    for item in p.locator("#mic details").all():
        item.locator("summary").click()
        expect(item.locator("p")).to_be_visible()
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
        item.locator("summary").click()
    case = p.locator("#projection")
    expect(case).to_contain_text("对齐讲解")
    expect(case.locator("img")).to_have_js_property("naturalWidth", 390)
    case.evaluate("e=>e.scrollIntoView({block:'center'})")
    if width in (1366, 390):
        pic("projection")
    experiment = p.locator(".chance")
    expect(experiment.locator("strong:visible")).to_have_text("18 ÷ (18 + 12) = 60%")
    experiment.get_by_text("已知下雨", exact=True).click()
    expect(experiment.locator("strong:visible")).to_have_text("18 ÷ (18 + 2) = 90%")
    expect(experiment.locator("td.rain")).to_have_css("color", "rgb(86, 65, 217)")
    experiment.evaluate("e => e.scrollIntoView({block:'center'})")
    if width in (1366, 390):
        pic("rain")
    p.keyboard.press("ArrowLeft")
    expect(experiment.locator("strong:visible")).to_contain_text("60%")
    expect(experiment.locator("td.umbrella")).to_have_css("color", "rgb(86, 65, 217)")
    expect(p.locator("header nav a:visible")).to_have_count(4)
    p.get_by_role("link", name="导入材料").click()
    p.get_by_role("link", name="查本课原文", exact=True).click()
    limits = p.locator("#limits")
    expect(limits.locator("a[download]")).to_have_attribute("download", "图书角借阅统计.md")
    expect(limits.locator("output:visible")).to_have_count(0)
    limits.locator('label[for="bound-two"]').click()
    expect(limits.locator("output:visible")).to_contain_text("这次借走")
    p.keyboard.press("ArrowRight")
    expect(limits.locator("output:visible")).to_contain_text("没有写上限")
    p.keyboard.press("ArrowRight")
    expect(limits.locator("output:visible")).to_contain_text("还需要查借阅规则")
    expect(limits.locator(".bound-reply:visible")).to_have_js_property("naturalWidth", 390)
    limits.locator('label[for="bound-find"]').click()
    expect(limits.locator("img:visible")).to_have_count(1)
    expect(limits.locator(".bound-find:visible")).to_have_js_property("naturalWidth", 390)
    assert p.evaluate("document.body.scrollWidth<=innerWidth")
    if width in (1366, 390, 320):
        limits.evaluate("e=>e.scrollIntoView()")
        pic("limits")
    p.get_by_role("link", name="核对笔记", exact=True).click()
    assert p.evaluate("""() => {
        const top = document.querySelector('#check').getBoundingClientRect().top;
        return top >= document.querySelector('header').clientHeight && top < innerHeight / 3;
    }""")
    dial = p.locator(".dial")
    feedback = dial.locator("output:visible")
    expect(dial.locator(".instruction")).to_be_visible()
    expect(feedback).to_have_count(0)
    dial.locator('label[for="rear-1"]').click()
    expect(feedback).to_contain_text("队空")
    expect(dial.locator(".instruction")).to_be_hidden()
    p.keyboard.press("ArrowRight")
    expect(feedback).to_contain_text("还能放 6 个")
    dial.locator('label[for="rear-4"]').click()
    expect(feedback).to_contain_text("还能放 4 个")
    dial.locator('label[for="rear-0"]').click()
    expect(feedback).to_contain_text("已经队满")
    p.locator(".notice-demo summary").click()
    expect(p.locator(".notice-demo mark")).to_have_text("不要")
    for source in ["课件 P1", "00:05", "00:10"]:
        expect(p.locator(".notice-demo details")).to_contain_text(source)
    assert p.evaluate("document.body.scrollWidth<=innerWidth")
    dial.evaluate("e=>e.scrollIntoView({block:'center'})")
    if width in (1366, 390):
        pic("check")
    chalk = p.locator(".crop-check")
    expect(chalk.locator(".chalk-frame")).to_be_visible()
    expect(chalk.locator(".chalk-result")).not_to_be_visible()
    for name, image in (("chalk-text","result"), ("chalk-daily","message"), ("chalk-raw","frame")):
        chalk.locator(f'label[for="{name}"]').click()
        expect(chalk.locator("img:visible")).to_have_count(1)
        expect(chalk.locator(f".chalk-{image}:visible")).to_have_js_property("naturalWidth", 390)
        if name == "chalk-daily" and width in (1366, 390):
            chalk.evaluate("e=>e.scrollIntoView({block:'center'})")
            pic("chalk-daily")
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
    if width in (1366,390):
        chalk.evaluate("e=>e.scrollIntoView({block:'center'})")
        pic("chalk")
    for title, term in [
        ("已经用错笔记做过复习卡怎么办？", "暂停自评"),
        ("课件后来改过，哪里能核实？", "点回答中的 00:29"),
        ("把卡背写成了 90%，怎么办？", "翻开卡背"),
        ("我能自己答，自己选依据吗？", "回到作答"),
        ("声音和字幕越到后面越不齐，怎么办？", "错开"),
        ("课件里只有图片，能用来提问吗？", "识别本页文字"),
        ("需要另装大模型吗？", "本次改用关键词"),
        ("拍完照片，回来发现断线了怎么办？", "回复当前邀请"),
        ("发板书前，怎么去掉旁边的同学？", "对照原图"),
        ("手机没装模型，能请电脑一起看题吗？", "请对方看题"),
        ("只想练自己的题，怎么选？", "我的卡"),
        ("Windows 上怎么让模型对照不同页？", "这次跨页研读"),
        ("手机能帮电脑记疑问吗？", "随堂按键"),
        ("怎么让手机直接回到老师讲这题的地方？", "附上课堂位置"),
        ("录音太大，能先同步其他课吗？", "选择课堂"),
    ]:
        section = p.locator("details").filter(has=p.get_by_text(title, exact=True))
        section.locator("summary").click()
        expect(section.locator("p").first).to_contain_text(term)
        if term == "回复当前邀请":
            expect(section).to_contain_text("另存板面")
            expect(section).to_contain_text("另存原图")
        elif term == "对照原图":
            expect(section).to_contain_text("确认回传板面")
            expect(section).to_contain_text("不会改发原图")
        elif term == "请对方看题":
            expect(section).to_contain_text("允许对方用 Codex 起草")
            expect(section).to_contain_text("确认发给 Codex 起草")
        if term in ("请对方看题", "这次跨页研读") and width in (390, 1366):
            section.evaluate("e=>e.scrollIntoView({block:'center'})")
            pic("partner" if term == "请对方看题" else "study")
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
        section.locator("summary").click()
    p.locator(".clock summary").click()
    expect(p.locator(".clock ol")).to_contain_text("01:00.840")
    p.locator("#cases > summary").click()
    expect(p.locator("#cases code")).to_have_count(4)
    for title, term in [("核对「走对」和「独立」", "二十秒"), ("核对两种用法和缺项", "没规定正文字数")]:
        section = p.locator("#cases details").filter(has=p.get_by_text(title, exact=True))
        section.locator("summary").click()
        expect(section.locator("p")).to_contain_text(term)
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
    p.locator("#cases").evaluate("e => e.scrollIntoView()")
    if width in (1366, 390):
        pic("cases")
    p.locator(".math").evaluate("e => e.scrollIntoView({block:'center'})")
    if width == 1366:
        pic("count")
        for target in ["materials", "link", "account"]:
            p.locator("#" + target).evaluate("e => e.scrollIntoView()")
            pic(target)
        p.locator(".shell > .more").last.evaluate("e => e.scrollIntoView({block:'center'})")
        pic("sources")
        with tempfile.TemporaryDirectory() as folder:
            expect(p.locator("a[download]")).to_have_count(20)
            files = set()
            for i in range(20):
                with p.expect_download(timeout=12000) as d:
                    p.locator("a[download]").nth(i).click()
                file = d.value
                assert Path(file.suggested_filename).name == file.suggested_filename
                dest = Path(folder) / str(i)
                file.save_as(dest)
                files.add(file.suggested_filename)
                assert dest.read_bytes() == (args.release / "演示材料" / file.suggested_filename).read_bytes()
                # Give Chrome a normal interval between individual download clicks.
                p.wait_for_timeout(350)
            assert len(files) == 20 and {"概率论课堂.md","缓冲区·图解.pdf","投影局部.png","斜拍黑板.jpg","图书角借阅统计.md"} <= files
            assert {"缓冲区.md", "缓冲区.srt", "采访收音.md", "采访收音.srt"} <= files
            assert {"剪辑入门.md", "看展须知.md", "行前说明.srt", "导视走查.md", "口述展签.md", "校时练习·越往后越慢.srt"} <= files
        # Decode the pixels of the static public QR, not its neighbouring link.
        jsqr = Path(__file__).resolve().parents[1] / "node_modules/jsqr/dist/jsQR.js"
        decoder = jsqr.read_text(encoding="utf8")
        decode = """i => {
            const c = document.createElement('canvas');
            c.width = i.naturalWidth; c.height = i.naturalHeight;
            const ctx = c.getContext('2d'); ctx.drawImage(i,0,0);
            const module = { exports: {} }; const exports = module.exports;
            """ + decoder + """
            return module.exports(ctx.getImageData(0,0,c.width,c.height).data, c.width, c.height).data;
        }"""
        assert p.locator("#scan img").evaluate(decode) == "https://icebearhound.github.io/MindGap/"
        assert ear.locator("img").evaluate(decode) == token
        if args.output:
            data = ear.locator("img").get_attribute("src")
            (args.output / "ear-code.png").write_bytes(base64.b64decode(data.split(",")[1], validate=True))
        print("PASS all 20 downloads byte-for-byte, URL and bookmark QR, 2 sounds × 4 edits")
    p.locator('footer a[href="#top"]').click()
    assert p.evaluate("scrollY") < 1
    assert not errors, errors
    print("PASS offline guide", width, height, flush=True)
    p.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--release", type=Path, default=Path(__file__).resolve().parents[2] / "release")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, headless=True)
        for viewport in [(1366, 865), (390, 844), (320, 710), (768, 950), (1024, 800)]:
            check(browser, *viewport, args)
        browser.close()
