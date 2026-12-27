"""Local Chrome pair. Follow an Android share through the real nested question sheets."""
import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from partner_smoke import Participant, QUESTION, NOTE
from position_smoke import pair

SECOND = "平均速率为什么用路程？"
THIRD = "往返运动的平均速度能为零吗？"


def share(side, text):
    side.p.evaluate("""text => dispatchEvent(new CustomEvent('mindgap-native',
        {detail:{event:'incoming', data:{text}}}))""", text)
    side.dlg.get_by_role("button").filter(has_text="向课堂提问").click()
    title = side.p.evaluate("test.vault.data().lessons[0].title")
    side.dlg.get_by_role("button").filter(has_text=title).first.click()
    expect(side.dlg.locator(".chat-input textarea")).to_have_value(text)


def shot(side, name):
    side.picture(name, True)
    assert side.p.evaluate("""[...document.querySelectorAll('.partner-track,.partner-arrival,.partner-topic')]
        .every(n => n.scrollWidth<=n.clientWidth+1)""")


def send(side):
    side.click("请对方看题")
    expect(side.button("发送问题和选段")).to_be_enabled(timeout=90000)
    side.click("发送问题和选段")
    expect(side.dlg.locator(".partner-track")).to_contain_text("邀请已发出")
    expect(side.button("请对方看题")).to_have_count(0)


def answer(side, question, text):
    expect(side.dlg.locator(".partner-topic")).to_contain_text(question)
    side.dlg.locator("textarea").fill(text)
    side.click("预览答复")
    expect(side.dlg).to_contain_text(text)
    side.click("确认回传")


def run(a, b):
    pair(a, b)
    a.click("关闭")
    share(a, QUESTION)
    track = a.dlg.locator(".partner-track")
    editor = a.dlg.locator(".chat-input textarea")
    send_button = a.button("发送问题和选段")
    # Hold the first search request, not the response. Release it to the real
    # local semantic worker after inspecting the disabled state and layout.
    a.p.evaluate("""() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(...args) {
            if (!args[0]?.texts) return post.apply(this,args);
            Worker.prototype.postMessage = post;
            test.release = () => post.apply(this,args);
        };
    }""")
    a.button("请对方看题").evaluate("b=>{b.click();b.click()}")
    a.p.wait_for_function("!!test.release")
    expect(a.p.locator("dialog[open]")).to_have_count(4)
    expect(send_button).to_be_disabled()
    expect(a.dlg.locator(".partner-topic")).to_contain_text(QUESTION)
    expect(a.dlg).to_contain_text("正在找原文")
    shot(a, "preview-loading")
    before = [el.bounding_box()["y"] for el in [*a.dlg.locator(".toggle").all(), send_button]]
    a.p.evaluate("test.release()")
    expect(send_button).to_be_enabled(timeout=90000)
    shot(a, "preview-ready")
    after = [el.bounding_box()["y"] for el in [*a.dlg.locator(".toggle").all(), send_button]]
    assert len(before) == len(after) == 3
    assert all(abs(x-y)<=1 for x,y in zip(before,after)), (before,after)
    assert b.p.evaluate("!test.state().from")
    a.click("关闭")
    expect(editor).to_have_value(QUESTION)
    a.click("请对方看题")
    a.dlg.get_by_role("switch").first.check()
    expect(a.dlg).to_contain_text(NOTE)
    expect(send_button).to_be_enabled()
    send_button.evaluate("b=>{b.form.requestSubmit();b.form.requestSubmit()}")
    expect(track).to_contain_text("邀请已发出")
    expect(a.button("请对方看题")).to_have_count(0)
    expect(b.button("接收看题邀请")).to_be_visible()
    expect(b.dlg).not_to_contain_text(QUESTION)
    assert b.p.evaluate("!test.state().inbox.length")
    shot(a, "waiting")
    b.click("拒绝接收")
    expect(track).to_contain_text("对方拒收")
    a.click("请对方看题")
    expect(a.dlg.get_by_role("switch").first).not_to_be_checked()
    expect(send_button).to_be_enabled()
    expect(a.dlg).not_to_contain_text(NOTE)
    a.click("发送问题和选段")
    editor.fill(SECOND)
    expect(a.button("另一题传送中")).to_be_visible()
    a.click("请对方看题")
    expect(a.dlg).to_contain_text("请等上一项传送完成")
    expect(send_button).to_be_disabled()
    a.click("关闭")
    editor.fill(QUESTION)
    a.click("查看进度")
    a.click("取消传送")
    a.click("关闭")
    expect(track).to_contain_text("邀请已取消")
    assert not a.p.evaluate("test.turns().length")
    print("PASS stable preview toggle & send y:", before, after, "double click, notes, decline, cancel", flush=True)

    send(a)
    b.click("接收看题邀请")
    expect(track).to_contain_text("本题已送达")
    shot(a, "delivered")
    editor.fill(SECOND)
    send(a)
    b.click("接收看题邀请")
    b.click("查看")
    expect(track).to_contain_text("本题已送达")
    editor.fill(QUESTION)
    expect(a.button("请对方看题")).to_have_count(0)
    answer(b, SECOND, "路程与时间的比值。[E2]")
    expect(track).to_contain_text("有看题答复待接收")
    expect(track).not_to_contain_text("本题有答复")
    assert not a.p.evaluate("test.state().inbox.length || test.turns().length")
    shot(a, "incoming")
    a.click("去接收")
    a.click("接收看题答复")
    expect(a.button("查看")).to_be_visible()
    a.click("关闭")
    expect(track).to_contain_text("收件箱有 1 份")
    expect(track).not_to_contain_text("本题有答复")
    a.click("查看答复")
    expect(a.dlg.locator(".partner-topic")).to_contain_text(SECOND)
    a.click("关闭")
    expect(editor).to_have_value(QUESTION)
    expect(track).not_to_contain_text("本题有答复")
    assert not a.p.evaluate("test.turns().length")
    editor.fill(SECOND)
    expect(track).to_contain_text("本题有答复")
    shot(a, "verified")
    a.click("核对答复")
    expect(a.dlg.locator(".partner-topic")).to_contain_text(SECOND)
    expect(a.dlg).to_contain_text("路程与时间的比值。[E2]")
    a.click("保存到问答")
    expect(a.dlg.locator(".answer-head")).to_contain_text("同伴答复")
    a.dlg.locator(".study-answer .claim-source").first.click()
    expect(a.dlg.locator(".citation-context mark")).to_have_text("平均速率是路程与时间的比值。")
    a.click("关闭")
    a.click("关闭")
    expect(track).to_contain_text("本题答复已保存到问答")
    turns = a.p.evaluate("test.turns()")
    assert len(turns)==1 and turns[0]["question"]==SECOND and turns[0]["page"]==1
    shot(a, "saved")
    print("PASS two concurrent questions; reversed reply remains unattributed until inspected, source and save", flush=True)

    editor.fill(QUESTION)
    expect(track).to_contain_text("本题已送达")
    for decline in [True, False]:
        b.dlg.get_by_role("button").filter(has_text="临时文字").last.click()
        answer(b, QUESTION, "速度要看位移。[E1]")
        a.click("去接收")
        if decline:
            a.click("拒绝接收")
            b.p.wait_for_function("test.state().to.state==='declined'")
            a.click("关闭")
            expect(track).to_contain_text("本题已送达")
            expect(track).not_to_contain_text("对方拒收")
    a.click("接收看题答复")
    a.click("查看")
    expect(a.dlg.locator(".partner-topic")).to_contain_text(QUESTION)
    a.remove()
    a.click("关闭")
    expect(track).to_contain_text("本题答复已移出")
    assert len(a.p.evaluate("test.turns()")) == 1
    editor.fill(THIRD)
    send(a)
    b.click("接收看题邀请")
    expect(track).to_contain_text("本题已送达")
    a.p.evaluate("test.now=Date.now; Date.now=()=>test.now()+16*60000")
    editor.fill(SECOND)
    editor.fill(THIRD)
    expect(track).to_contain_text("本次看题已过期")
    send(a)
    a.p.evaluate("Date.now=test.now")
    b.click("接收看题邀请")
    expect(track).to_contain_text("本题已送达")
    b.click("关闭")
    share(b, "同一门课重修两次，统计课程数时要去重吗？")
    send(b)
    shot(b, "waiting")
    a.click("查看进度")
    a.click("接收看题邀请")
    a.click("关闭")
    expect(b.dlg.locator(".partner-track")).to_contain_text("本题已送达")
    shot(b, "delivered")
    b.click("查看进度")
    b.click("断开")
    expect(track).to_contain_text("连接已断开", timeout=50000)
    expect(editor).to_have_value(THIRD)
    expect(a.button("请对方看题")).to_have_count(0)
    assert not a.p.evaluate("test.state().inbox.length")
    assert len(a.p.evaluate("test.turns()")) == 1
    shot(a, "disconnected")
    assert not (a.errors or b.errors), (a.errors,b.errors)
    print("PASS reply refusal, remove, timeout, desktop and phone progress, disconnect, preserved draft", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4193)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    url = f"http://127.0.0.1:{args.port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        try:
            mobile = Participant(browser, url, 360, args.output, True)
            desktop = Participant(browser, url, 1366, args.output)
            run(mobile, desktop)
        finally:
            browser.close()
