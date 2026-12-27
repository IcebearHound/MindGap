"""Check live brief components against isolated local example data."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from client_smoke import App
from phone_digest_smoke import seed


def enter(a):
    a.tap("AI 日报")
    expect(a.l(".brief")).to_be_visible()
    expect(a.l(".brief-panel")).not_to_have_count(0)


def query(a, prompt):
    field = a.page.get_by_label("问知隙 AI", exact=True)
    field.fill(prompt)
    field.press("Enter")
    turn = a.l(".msg-turn").last
    expect(turn.locator(".msg-sent p")).to_have_text(prompt)
    expect(turn.locator(".msg-group")).to_be_visible(timeout=95000)
    return turn


def capture(a, label):
    a.shot(label)
    overflow = a.l(
        ".brief, .brief-panel, .msg-bubble, .msg-sent, .msg-compose, .msg-stream, .msg-top"
    ).evaluate_all(
        """els=>els.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth])"""
    )
    assert not overflow, overflow
    assert a.l(".msg-compose").evaluate("""el=>{
        const r=el.getBoundingClientRect();
        const log=document.querySelector('.msg-log').getBoundingClientRect();
        return r.bottom<=innerHeight+0.5 && log.bottom<=r.top+0.5;
    }""")


def desktop(a):
    enter(a)
    capture(a, "daily")
    a.tap("查看完整日报")
    for name in ["agenda", "homework", "classes", "review", "mastery", "quiz"]:
        expect(a.l(".panel-" + name)).to_have_count(1)
    a.l(".brief-options button").first.click()
    a.tap("提交答案")
    expect(a.l(".brief-rationale")).to_be_visible()
    expect(a.l(".brief-legend")).to_contain_text("练习 1")
    a.shot("graded")
    a.l(".brief-bars button").last.click()
    expect(a.top).to_contain_text("当天记录")
    a.close()
    query(a, "明天的日程和作业")
    tomorrow = a.l(".msg-turn").first
    expect(tomorrow.locator(".panel-agenda")).to_contain_text("选课表查询实验")
    expect(tomorrow.locator(".panel-homework")).to_be_visible()
    expect(tomorrow.locator(".panel-quiz")).to_have_count(0)
    date = tomorrow.locator(".msg-date").inner_text()
    later = query(a, "后天呢")
    expect(later.locator(".msg-date")).not_to_have_text(date)
    expect(later.locator(".panel-agenda")).to_contain_text("高等数学")
    expect(later.locator(".panel-homework")).to_be_visible()
    expect(a.l(".msg-turn")).to_have_count(2)
    expect(tomorrow.locator(".panel-agenda")).to_contain_text("选课表查询实验")
    a.tap("添加作业", tomorrow)
    expect(a.top).to_contain_text("添加日程")
    expect(a.top.locator(".event-kinds [aria-pressed=true]")).to_have_text("作业")
    a.top.locator(".event-title input").fill("提交实验报告")
    a.tap("添加到日程", a.top)
    task = tomorrow.locator(".brief-task [role=checkbox]").first
    expect(task).to_have_attribute("aria-checked", "false")
    task.click()
    expect(task).to_have_attribute("aria-checked", "true")
    a.tap("撤销")
    expect(task).to_have_attribute("aria-checked", "false")
    tomorrow.locator(".brief-task button").last.click()
    expect(a.top).to_contain_text("提交实验报告")
    a.close()
    capture(a, "tomorrow")
    quiz = query(a, "让我试试身手")
    expect(quiz.locator(".panel-quiz")).to_be_visible()
    a.tap("回日报")
    a.tap("定制日报")
    a.tap("置顶作业")
    a.tap("完成")
    expect(a.l(".msg-daily .brief-panel").first).to_have_class(
        "brief-panel panel-homework"
    )
    expect(a.l(".msg-turn")).to_have_count(3)
    a.page.reload()
    enter(a)
    expect(a.l(".msg-turn")).to_have_count(0)
    expect(a.l(".msg-daily .brief-panel").first).to_have_class(
        "brief-panel panel-homework"
    )
    a.tap("定制日报")
    a.tap("恢复默认")
    a.tap("完成")
    quiz = query(a, "帮我出一道高等数学题")
    expect(quiz.locator(".panel-quiz")).to_contain_text("高等数学")
    a.tap("回日报")
    capture(a, "after")
    a.tap("查看完整日报")
    a.l(".brief-quote").wait_for(timeout=65000)
    a.l(".brief-quote").scroll_into_view_if_needed()
    capture(a, "insight")
    a.tap("请 AI 讲解")
    expect(a.l(".panel-explanation")).to_be_visible(timeout=95000)
    a.shot("coach")
    a.tap("继续追问", a.l(".panel-explanation"))
    expect(a.l(".msg-quote")).to_be_visible()
    again = query(a, "再举个例子")
    expect(again.locator(".panel-explanation")).to_be_visible()
    expect(again.locator(".msg-sent small")).to_be_visible()
    a.tap("回到原页", again.locator(".panel-explanation"))
    expect(a.l(".lesson-head")).to_be_visible()
    a.tap("返回")
    expect(a.l(".msg-turn")).to_have_count(3)
    expect(a.l(".msg-sent p").last).to_have_text("再举个例子")
    a.tap("定制日报")
    a.tap("清空对话", a.top)
    a.tap("清空对话", a.top)
    expect(a.l(".msg-turn")).to_have_count(0)
    expect(a.l("dialog[open]")).to_have_count(0)
    a.tap("查看完整日报")
    expect(a.l(".brief-legend")).to_contain_text("练习 1")


def phone(a):
    a.shot("home-phone")
    enter(a)
    capture(a, "phone")
    a.tap("明天的安排")
    first = a.l(".msg-turn").first
    expect(first.locator(".panel-agenda")).to_contain_text("选课表查询实验")
    a.tap("后天呢？")
    expect(a.l(".msg-turn").last.locator(".panel-agenda")).to_contain_text("高等数学")
    expect(first.locator(".panel-agenda")).to_contain_text("选课表查询实验")
    capture(a, "messages")
    a.tap("学习工具")
    expect(a.l(".msg-tools button")).to_have_count(6)
    a.shot("tools")
    a.tap("掌握情况", a.top)
    expect(a.l(".panel-mastery")).to_contain_text("近七天还没有作答")
    a.tap("试做示例题")
    expect(a.top).to_contain_text("客观题练习")
    a.close()
    a.tap("回日报")
    a.tap("查看完整日报")
    a.l(".panel-classes .brief-course button").first.click()
    expect(a.l(".lesson-head")).to_be_visible()


def small(a):
    seed(a, "busy")
    enter(a)
    capture(a, "small")
    a.tap("查看完整日报")
    a.l(".panel-mastery").scroll_into_view_if_needed()
    expect(a.l(".brief-score b")).to_contain_text("0 / 2")
    capture(a, "small-stats")
    turn = query(a, "掌握情况和复习")
    expect(turn.locator(".panel-mastery")).to_contain_text("用过辅助 1 次")
    expect(turn.locator(".panel-review")).to_be_visible()
    capture(a, "small-query")


def personal(a):
    content = "# 队列\n队列是一种遵循先进先出原则的线性结构。\n\n---\n# 栈\n栈（Stack）遵循后进先出（LIFO）原则。"
    a.enter(
        {"name": "线性结构.md", "mimeType": "text/markdown", "buffer": content.encode()}
    )
    a.tap("返回")
    enter(a)
    a.tap("查看完整日报")
    expect(a.l(".brief-origin")).not_to_contain_text("示例")
    expect(a.l(".panel-mastery")).to_contain_text("近七天还没有作答")
    initial = a.l(".brief-question").inner_text()
    a.tap("换一题")
    expect(a.l(".brief-question")).not_to_have_text(initial)
    a.l(".brief-options button").first.click()
    a.tap("提交并加入复习")
    expect(a.l(".brief-rationale")).to_be_visible()
    expect(a.l(".brief-legend")).to_contain_text("练习 1")
    capture(a, "personal")
    a.page.reload()
    enter(a)
    a.tap("查看完整日报")
    expect(a.l(".brief-legend")).to_contain_text("练习 1")
    expect(a.l(".panel-mastery")).not_to_contain_text("示例卡")
    a.tap("全部复习")
    expect(a.l(".review-hero")).to_contain_text("复习卡")


def keyboard(a):
    enter(a)
    field = a.page.get_by_label("问知隙 AI", exact=True)
    field.fill("明天")
    field.press("Shift+Enter")
    field.press_sequentially("有什么课")
    expect(a.l(".msg-turn")).to_have_count(0)
    assert "\n" in field.input_value()
    a.page.set_viewport_size({"width": 390, "height": 433})
    capture(a, "keyboard")
    field.press("Enter")
    expect(a.l(".msg-turn .panel-agenda")).to_contain_text("选课表查询实验")
    capture(a, "keyboard-reply")
    field.fill("未发送的草稿")
    a.tap("返回", a.l(".msg-top"))
    enter(a)
    expect(a.l(".msg-turn")).to_have_count(1)
    expect(field).to_have_value("未发送的草稿")


def blank(a):
    seed(a, "blank")
    enter(a)
    a.tap("查看完整日报")
    expect(a.l(".panel-quiz")).to_contain_text("导入课件")
    capture(a, "blank")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=4177)
    p.add_argument("--output", type=Path)
    p.add_argument("--case", action="append")
    args = p.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome", args=["--disable-gpu", "--mute-audio"])
        for fn, width, height in [
            (desktop, 1400, 940),
            (phone, 390, 844),
            (small, 320, 568),
            (blank, 1280, 800),
            (keyboard, 390, 844),
            (personal, 1366, 900),
        ]:
            if args.case and fn.__name__ not in args.case:
                continue
            a = App(b, args.port, args.output, width, height)
            try:
                fn(a)
                assert not a.failures, a.failures
                print("PASS", fn.__name__, flush=True)
            except Exception:
                if a.output:
                    a.page.screenshot(path=a.output / ("issue-" + fn.__name__ + ".png"))
                print(a.l("body").inner_text()[-490:], a.failures[:4])
                raise
            finally:
                a.exit()
        b.close()
