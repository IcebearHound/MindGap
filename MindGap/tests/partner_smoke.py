"""Two isolated Chrome contexts, real offline WebRTC, no remote services.
Run with a local Vite dev server; the desktop WebView2 bridge is a test double.
"""

import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from position_smoke import Side, pair

QUESTION = "平均速度和平均速率为什么不同？"
ANSWER = "平均速率看路程。"
NOTE = "往返的位移可以为零。"
WIN = """
window.pendingChats = [];
window.codexCalls = [];
window.cancelledChats = [];
window.chrome.webview = {
  addEventListener(_,fn) { this.reply = fn; },
  postMessage({id,op,data}) {
    const reply = data => this.reply({data:{id,ok:true,data}});
    if (op === 'codex.status') reply(['demo-model']);
    else if (op === 'codex.ask') { codexCalls.push(data);reply('模型答复 [E2]'); }
    else if (op === 'chat') pendingChats.push({id, data, reply});
    else {
      if (op === 'chat.cancel') cancelledChats.push(data.request);
      queueMicrotask(() => reply(op==='models' ? ['fixture:tiny'] : {}));
    }
  }
};
"""
ANDROID = """
window.MindGapNative = {postMessage(message) {
    const {id} = JSON.parse(message);
    queueMicrotask(() => window.dispatchEvent(new CustomEvent('mindgap-native', {
        detail: {id, ok: true, data: {}}
    })));
}};
"""


class Participant(Side):
    def __init__(self, browser, url, width, output, android=False):
        self.errors, self.width, self.out = [], width, output
        phone = width < 760
        self.p = p = browser.new_page(
            locale="zh-CN",
            has_touch=phone,
            is_mobile=phone,
            viewport={"width": width, "height": 844 if phone else 940},
            service_workers="block",
        )
        p.set_default_timeout(18000)
        p.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
        p.on("pageerror", lambda e: self.errors.append(str(e)))
        p.add_init_script("performance.setResourceTimingBufferSize(2500);")
        if not phone:
            p.add_init_script(WIN)
        elif android:
            p.add_init_script(ANDROID)
        p.goto(url, wait_until="domcontentloaded", timeout=90000)
        assert not self.errors, self.errors
        p.locator(".cover-title").wait_for(timeout=90000)
        self.dlg = p.locator("dialog[open]").last
        p.evaluate(
            """async ([phone,note]) => {
            const get = name => import(performance.getEntriesByType('resource')
                .find(r => new URL(r.name).pathname === '/src/' + name + '.ts').name);
            const vault = await get('core/vault'), media = await get('core/media'),
                  session = await get('link/session'), model = await get('core/model');
            window.test = {vault, media, session, model, state:session.useLink.getState};
            if (!phone) return;
            const lesson = model.newLesson('大学物理', '路程和位移', [
                {title:'运动',text:'平均速度是位移与时间的比值。'},
                {title:'标量与矢量',text:'平均速率是路程与时间的比值。'}], 'jade', '2026-07-02');
            lesson.page = 1; lesson.pos = 80;
            lesson.notes.push({id:model.uid(), type:'note', text:note, created:lesson.date,
                updated:Date.now(), star:false, time:80});
            vault.update(w=>{
                w.lessons.unshift(lesson);
                w.active=lesson.id;
                w.prefs.name='私人姓名';
                w.prefs.goal='绝不发出的目标';
            });
            await vault.flush();
            test.lesson = () => vault.getLesson(lesson.id);
            test.turns = () => test.lesson().history;
        }""",
            [phone, NOTE],
        )

    def button(self, label):
        return self.dlg.get_by_role("button", name=label, exact=True)

    def ask(self, question=QUESTION):
        self.p.get_by_role("textbox", name="你的问题").fill(question)
        self.p.get_by_role("button", name="请对方看题", exact=True).click()
        expect(self.button("发送问题和选段")).to_be_enabled(timeout=90000)

    def receive(self, title):
        self.click("接收" + title)
        self.click("查看")
        expect(self.dlg).to_contain_text(QUESTION)

    def shot(self, name):
        self.picture(name)
        assert self.p.evaluate("""[...document.querySelectorAll('.partner-topic,.partner-foot,.partner-extracts,.partner-text')]
            .every(n => n.scrollWidth <= n.clientWidth+1)""")

    def edit_model(self, value):
        self.p.evaluate("v=>test.vault.update(w=>{w.prefs.model=v})", value)

    def received_bytes(self):
        return self.p.evaluate("""async()=>{
            const {file}=test.state().inbox[0];
            return {name:file.name,type:file.type,text:await file.text()};
        }""")

    def offer(self, copy):
        self.p.evaluate(
            """({name,type,text})=>
            test.session.link().offer(new File([text],name,{type}), 'file')""",
            copy,
        )

    def remove(self):
        self.click("移出收件箱")
        self.click("移出")


def run(a, b):
    a.p.locator(".cover-title").click()
    a.p.get_by_role("tab", name="AI 讲解", exact=True).click()
    entry = a.p.get_by_role("button", name="请对方看题", exact=True)
    expect(entry).to_have_count(0)
    b.p.locator(".cover-title").click()
    b.p.locator(".lesson-head").wait_for()
    pair(a, b)
    a.click("关闭")
    a.picture("entry", True)
    entry.click()
    expect(a.p.locator(".toast")).to_contain_text("先写下")
    a.p.get_by_role("button", name="提示模式", exact=True).click()
    expect(entry).to_have_count(0)
    a.p.get_by_role("button", name="只给提示", exact=True).click()
    a.ask()
    assert b.p.evaluate("!test.state().from")
    a.dlg.locator("summary").click()
    expect(a.dlg).not_to_contain_text(NOTE)
    a.dlg.get_by_role("switch").first.check()
    expect(a.dlg).not_to_contain_text("允许对方用 Codex 起草")
    expect(a.dlg).to_contain_text(NOTE)
    a.shot("send-notes")
    a.click("发送问题和选段")
    expect(b.button("接收看题邀请")).to_be_visible()
    expect(b.dlg).not_to_contain_text(QUESTION)
    assert b.p.evaluate("test.state().inbox.length") == 0
    b.click("拒绝接收")
    a.p.wait_for_function("test.state().to.state==='declined'")
    a.ask()
    expect(a.dlg.get_by_role("switch").first).not_to_be_checked()
    expect(a.dlg.get_by_role("switch").last).not_to_be_checked()
    a.shot("preview")
    a.click("发送问题和选段")
    b.receive("看题邀请")
    invitation = b.received_bytes()
    b.shot("manual")
    expect(b.button("一键连接 Codex")).to_have_count(0)
    expect(b.button("用本机模型起草")).to_have_count(0)
    packet = b.p.evaluate("async()=>JSON.parse(await test.state().inbox[0].file.text())")
    assert set(packet) == {"v", "id", "kind", "brief"}
    assert set(packet["brief"]) == {"page", "title", "question", "level", "style", "depth", "text", "partial"}
    assert packet["brief"]["page"] == 1 and all(
        s not in str(packet) for s in [NOTE, "私人姓名", "绝不发出的目标"]
    )
    b.dlg.locator("textarea").fill(ANSWER)
    b.dlg.locator(".partner-extracts button").filter(has_text="平均速率").click()
    expect(b.dlg.locator("textarea")).to_have_value(ANSWER + "[E2]")
    b.click("预览答复")
    expect(b.dlg).to_contain_text(ANSWER)
    assert b.p.evaluate("!test.state().to")
    assert not a.p.evaluate("test.turns()")
    b.click("返回修改")
    b.click("预览答复")
    b.click("确认回传")
    a.open()
    a.receive("看题答复")
    answer = a.received_bytes()
    a.shot("confirm")
    assert not a.p.evaluate("test.turns()")
    a.recording(True)
    expect(a.button("保存到问答")).to_be_disabled()
    a.recording(False)
    a.click("保存到问答")
    expect(a.dlg.locator(".answer-head")).to_contain_text("同伴答复 · 对端")
    turns = a.p.evaluate("test.turns()")
    assert len(turns) == 1
    turn = turns[0]
    assert turn["question"] == QUESTION and turn["page"] == 1 and turn["time"] == 80
    assert turn["answer"] == ANSWER + "〔据1〕" and len(turn["refs"]) == 1
    assert turn["refs"][0]["quote"] == "平均速率是路程与时间的比值。"
    a.shot("saved")
    a.dlg.locator(".study-answer .claim-source").first.click()
    expect(a.dlg.locator(".citation-context mark")).to_have_text(turn["refs"][0]["quote"])
    a.shot("source")
    a.click("关闭")
    a.click("关闭")
    b.offer(answer)
    a.click("接收看题答复")
    a.click("查看")
    expect(a.dlg).to_contain_text("已保存或过期")
    expect(a.button("保存到问答")).to_have_count(0)
    assert len(a.p.evaluate("test.turns()")) == 1
    a.remove()
    a.offer(invitation)
    b.click("接收看题邀请")
    b.click("查看")
    expect(b.dlg).to_contain_text("本题已接收")
    b.remove()
    a.click("关闭")
    print(
        "PASS: opt-in, refusal, text scope, manual reply, citation, duplicate invitation/answer", flush=True
    )

    b.edit_model("fixture:tiny")
    a.ask()
    a.click("发送问题和选段")
    b.receive("看题邀请")
    assert b.p.evaluate("pendingChats.length") == 0
    b.click("用本机模型起草")
    b.click("停止")
    assert b.p.evaluate("cancelledChats[0]===pendingChats[0].id")
    b.p.evaluate("pendingChats[0].reply('迟到的模型结果')")
    expect(b.dlg.locator("textarea")).to_have_value("")
    assert b.p.evaluate("!pendingChats[0].data.quick")
    b.click("快读")
    b.click("用本机模型起草")
    assert b.p.evaluate("""() => {
      const {model,question,reading,quick}=pendingChats[1].data;
      return model==='fixture:tiny' && reading && quick && question.includes('[E2]') &&
        !question.includes('私人姓名') && !question.includes('绝不发出的目标');
    }""")
    b.p.evaluate("pendingChats[1].reply('草稿 [E1]')")
    expect(b.dlg.locator("textarea")).to_have_value("草稿 [E1]")
    b.click("关闭")
    b.click("放弃草稿")
    b.click("查看")
    expect(b.dlg).to_contain_text("标注模型参与")
    b.dlg.locator("textarea").fill("手动改写后仍标注模型。[E2]")
    b.shot("draft")
    b.click("预览答复")
    b.shot("approval")
    b.click("确认回传")
    a.open()
    a.receive("看题答复")
    expect(a.dlg).to_contain_text("对方使用了模型")
    a.click("保存到问答")
    expect(a.dlg.locator(".answer-head")).to_contain_text("模型生成 · 研读 · 对端")
    assert len(a.p.evaluate("test.turns()")) == 2
    a.click("关闭")
    a.click("关闭")
    print(
        "PASS: no implicit model, explicit draft, stop, edited reply retains model participation", flush=True
    )
    a.ask()
    a.p.evaluate("test.vault.change(test.lesson().id, l=>{l.slides[1].text+='更正。'})")
    expect(a.dlg).to_contain_text("课堂已变化")
    expect(a.button("发送问题和选段")).to_have_count(0)
    a.click("关闭")
    a.ask()
    a.click("发送问题和选段")
    b.receive("看题邀请")
    b.dlg.locator("textarea").fill("第三次 [E1]")
    b.click("预览答复")
    b.click("确认回传")
    a.open()
    a.receive("看题答复")
    old_answer = a.received_bytes()
    a.p.evaluate("test.vault.change(test.lesson().id,l=>{l.slides[0].text='已换版本。'})")
    expect(a.button("保存到问答")).to_be_disabled()
    assert len(a.p.evaluate("test.turns()")) == 2
    b.click("断开")
    expect(a.dlg).to_contain_text("本次看题已结束", timeout=50000)
    assert all(p.p.evaluate("test.state().inbox.length") == 0 for p in [a, b])
    print("PASS: source changes before send and save, disconnect purges invitations", flush=True)
    a.click("关闭")
    a.click("关闭")
    b.click("关闭")
    pair(a, b)
    b.offer(old_answer)
    a.click("接收看题答复")
    a.click("查看")
    expect(a.dlg).to_contain_text("已保存或过期")
    a.remove()
    a.offer({**invitation, "text": "{"})
    b.click("接收看题邀请")
    b.click("查看")
    expect(b.dlg).to_contain_text("格式不正确")
    expect(b.button("用本机模型起草")).to_have_count(0)
    b.remove()
    a.offer({**invitation, "text": "x" * 25000})
    a.p.wait_for_function("test.state().to.state==='failed'")
    assert b.p.evaluate("!test.state().inbox.length && pendingChats.length===2")
    a.offer({"name": "课堂.txt", "type": "text/plain", "text": "普通文件"})
    b.click("接收文件")
    expect(b.dlg).to_contain_text("课堂.txt")
    a.click("关闭")
    a.ask()
    a.click("发送问题和选段")
    b.receive("看题邀请")
    b.dlg.locator("textarea").fill("过期的回复 [E1]")
    b.click("预览答复")
    b.click("确认回传")
    a.open()
    a.p.evaluate("test.now=Date.now; Date.now=()=>test.now()+16*60000")
    a.click("接收看题答复")
    a.click("查看")
    expect(a.dlg).to_contain_text("已保存或过期")
    a.p.evaluate("Date.now=test.now")
    assert len(a.p.evaluate("test.turns()")) == 2
    a.remove()
    a.click("关闭")
    a.ask()
    a.dlg.locator(".toggle").filter(has_text="允许对方用 Codex 起草").click()
    a.click("发送问题和选段")
    b.receive("看题邀请")
    b.click("一键连接 Codex")
    b.dlg.locator("select").select_option("demo-model")
    assert b.p.evaluate('codexCalls.length') == 0
    b.shot("codex-review")
    b.click("确认发给 Codex 起草")
    expect(b.dlg.locator("textarea")).to_have_value("模型答复 [E2]")
    calls = b.p.evaluate("codexCalls")
    assert len(calls) == 1 and calls[0]["model"] == "demo-model"
    assert QUESTION in calls[0]["question"] and NOTE not in str(calls) and "私人姓名" not in str(calls)
    b.click("预览答复")
    expect(b.dlg).to_contain_text("会标注 Codex 参与")
    b.click("确认回传")
    a.open()
    a.receive("看题答复")
    expect(a.dlg).to_contain_text("对方使用了 Codex")
    a.click("保存到问答")
    expect(a.dlg.locator(".answer-head")).to_contain_text("对端 Codex")
    a.click("关闭")
    a.click("关闭")
    print("PASS: explicit Codex consent, no notes, reviewed model draft and receipt", flush=True)
    a.ask()
    a.click("发送问题和选段")
    b.receive("看题邀请")
    b.click("用本机模型起草")
    b.p.wait_for_function("pendingChats.length===3")
    a.open()
    a.click("断开")
    b.p.wait_for_function("!test.state().pairId", timeout=50000)
    b.p.wait_for_function("cancelledChats[1]===pendingChats[2].id")
    assert b.p.evaluate("test.state().inbox.map(i=>i.file.name)") == ["课堂.txt"]
    assert not (a.errors or b.errors), (a.errors, b.errors)
    print(
        "PASS: new-pair replay and timeouts rejected, corrupt and oversized inputs, ordinary file retained",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4195)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--width", type=int, default=390)
    parser.add_argument(
        "--android", action="store_true", help="simulate the Android bridge on the mobile page"
    )
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    url = f"http://127.0.0.1:{args.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        try:
            mobile = Participant(browser, url, args.width, args.output, args.android)
            desktop = Participant(browser, url, 1360, args.output)
            run(mobile, desktop)
        finally:
            browser.close()
