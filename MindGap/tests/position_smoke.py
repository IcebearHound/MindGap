"""Two isolated Chrome profiles on local Vite, real offline WebRTC, synthetic classes."""
import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright


class Side:
    def __init__(self, browser, url, width, output, *, receiver=None):
        phone = width < 760
        self.out = output
        self.width = width
        self.errors = []
        self.p = p = browser.new_page(
            locale="zh-CN", viewport={"width": width, "height": 844 if phone else 940},
            is_mobile=phone, has_touch=phone, service_workers="block",
        )
        p.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
        p.on("pageerror", lambda e: self.errors.append(type(e).__name__))
        p.set_default_timeout(13000)
        p.goto(url, wait_until="domcontentloaded", timeout=60000)
        p.locator(".cover-title").wait_for(timeout=60000)
        self.dlg = p.locator("dialog[open]").last
        # Only the test origin is touched. Use the actual Vite modules loaded by the client.
        # The receiving profile starts on a different class, even when it
        # is a second desktop. Width controls the viewport, not the lesson.
        p.evaluate("""async receiver => {
            const module = name => import(performance.getEntriesByType('resource')
                .find(r => new URL(r.name).pathname === '/src/core/' + name + '.ts').name);
            const vault = await module('vault'), media = await module('media');
            window.test = {vault, media};
            vault.update(w => {
                const original = w.lessons.find(l => l.id === 'demo-sql');
                original.pos = 26;
                original.page = 2;
                if (!receiver) { w.active = original.id; return; }
                const [wrong, clone] = w.lessons.filter(l => l.id !== original.id);
                Object.assign(wrong, {title: '剪辑入门', course: '影视创作', page: 1, pos: 4});
                Object.assign(clone, {title: original.title, course: original.course, slides: original.slides});
                w.active = wrong.id;
            });
            await vault.flush();
        }""", phone if receiver is None else receiver)

    def click(self, label):
        self.dlg.get_by_role("button", name=label, exact=True).first.click()

    def open(self):
        quick = self.p.get_by_role("button", name="设备互联", exact=True)
        if quick.count():
            quick.first.click()
        else:
            self.p.get_by_role("button", name="课堂工具", exact=True).first.click()
            self.dlg.get_by_role("button").filter(has_text="设备互联").first.click()

    def picture(self, name, lesson=False):
        self.p.wait_for_timeout(320)
        assert self.p.evaluate("document.body.scrollWidth<=innerWidth+1")
        assert self.p.evaluate("""[...document.querySelectorAll('.sheet-content,.memo-target,.memo-actions,.memo-position')]
            .every(n => n.scrollWidth <= n.clientWidth+1)""")
        if self.out:
            if lesson:
                self.p.screenshot(path=self.out / f"{name}-{self.width}.png", animations="disabled")
            else:
                self.dlg.screenshot(path=self.out / f"{name}-{self.width}.png", animations="disabled")

    def recording(self, enabled):
        self.p.evaluate("v => test.media.usePlayer.setState({recording: v ? 'paused' : 'off'})", enabled)

    def notes(self, text):
        return self.p.evaluate("""async text => {
            await test.vault.flush();
            return test.vault.data().lessons.flatMap(l => l.notes.filter(n => n.text === text)
                .map(n => [l.title, n.pinnedPage, n.time]));
        }""", text)


def pair(a, b):
    a.open()
    b.open()
    a.dlg.get_by_role("button").filter(has_text="无外网，离线配对").first.click()
    b.click("扫码或输码加入")
    # Keep the two local signals in memory, never in the logs or screenshots.
    b.dlg.locator("[name=pair-code]").fill(a.dlg.locator(".code-data textarea").input_value())
    b.click("加入连接")
    a.dlg.locator("[name=pair-code]").fill(b.dlg.locator(".code-data textarea").input_value())
    a.click("核对回应")
    assert a.p.locator(".verify-pin").inner_text() == b.p.locator(".verify-pin").inner_text()
    a.click("数字一致，确认连接")
    b.click("数字一致，确认连接")
    for s in [a, b]:
        expect(s.dlg).to_contain_text("Wi-Fi 已直连")


def send(a, b, text, attach):
    a.click("发送便笺")
    a.dlg.locator("textarea").fill(text)
    switch = a.dlg.get_by_role("switch", name="附上课堂位置", exact=False)
    expect(switch).not_to_be_checked()
    if attach:
        switch.check()
        expect(a.dlg.locator(".memo-position")).to_contain_text("P3 · 00:26")
        expect(a.dlg.locator(".memo-position")).to_contain_text("聚合与分组")
        a.picture("send")
    a.click("发给对方")
    expect(b.dlg).not_to_contain_text(text)
    b.click("接收文字便笺")
    b.click("查看")
    expect(b.dlg.locator(".memo-body")).to_have_text(text)


def exercise(a, b):
    a.p.locator(".cover-title").click()
    a.p.locator(".lesson-head").wait_for()
    expect(b.p.locator(".cover-title")).to_contain_text("剪辑入门")
    b.p.locator(".cover-title").click()
    b.p.locator(".lesson-head").wait_for()
    b.p.wait_for_function("test.media.player().page===1")
    pair(a, b)
    msg = "请看第三页，这里的重修次数应该怎么算？"
    send(a, b, msg, True)
    expect(b.dlg).to_contain_text("本机原页")
    expect(b.dlg).not_to_contain_text("放入当前课堂")
    assert not b.notes(msg)
    assert b.p.evaluate("test.vault.data().active !== 'demo-sql'")
    b.picture("receive")
    b.recording(True)
    expect(b.dlg).to_contain_text("先结束并保存录音")
    expect(b.dlg.get_by_role("button", name="回到原页")).to_have_count(0)
    b.recording(False)
    b.click("存到这里")
    expect(b.dlg.get_by_role("button", name="已存到这里")).to_be_disabled()
    assert b.notes(msg) == [["聚合与分组", 2, 26]]
    assert b.p.evaluate("test.vault.data().active !== 'demo-sql'")
    b.click("回到原页")
    expect(b.p.locator(".page-notes")).to_contain_text(msg)
    b.p.wait_for_function("""() => {
        const p = test.media.player();
        return test.vault.data().active==='demo-sql' && p.id==='demo-sql' && p.page===2 && p.time===26;
    }""")
    b.picture("lesson", True)
    print("PASS consent, duplicate title, busy guard, save once and return to P3 00:26", flush=True)
    b.open()
    reply = "我看到了，分母要去重。"
    send(b, a, reply, True)
    expect(a.dlg).to_contain_text("本机原页")
    a.picture("receive")
    a.click("回到原页")
    expect(a.p.locator("dialog[open]")).to_have_count(0)
    assert not a.notes(reply)
    a.open()
    print("PASS recipient replies, sender follows without saving", flush=True)
    b.click("查看")
    expect(b.dlg.get_by_role("button", name="已存到这里")).to_be_disabled()
    b.p.evaluate("""() => test.vault.change('demo-sql', l => { l.slides[2].text = '已换页'; })""")
    expect(b.dlg).to_contain_text("课堂已变化")
    b.click("关闭")
    b.click("查看")
    expect(b.dlg).to_contain_text("版本不一致")
    expect(b.dlg.get_by_role("button", name="回到原页")).to_have_count(0)
    expect(b.dlg).not_to_contain_text("放入当前课堂")
    b.picture("version")
    b.click("选择课堂，仅存文字")
    b.dlg.get_by_role("button").filter(has_text="剪辑入门").first.click()
    expect(b.dlg.locator("textarea").first).to_have_value(msg)
    b.click("关闭")
    b.click("关闭")
    assert b.notes(msg) == [["聚合与分组", 2, 26]]
    print("PASS same ID replaced page, manual text fallback and cancel", flush=True)
    plain = "请记得明天带教材。"
    send(a, b, plain, False)
    expect(b.dlg).not_to_contain_text("回到原页")
    b.dlg.get_by_role("button").filter(has_text="放入当前课堂").first.click()
    b.click("保存笔记")
    assert len(b.notes(plain)) == 1
    assert not (a.errors or b.errors)
    print("PASS ordinary note default and existing save path", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4192)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--width", type=int, default=390)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    url = f"http://127.0.0.1:{args.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        try:
            exercise(Side(browser, url, 1400, args.output, receiver=False),
                     Side(browser, url, args.width, args.output, receiver=True))
        finally:
            browser.close()
