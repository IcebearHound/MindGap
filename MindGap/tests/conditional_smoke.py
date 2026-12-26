"""Synthetic course only. Run with the studio's Vite server and local Chrome."""
import argparse
from pathlib import Path
import re
from playwright.sync_api import expect, sync_playwright
from client_smoke import App

fixture = Path(__file__).with_name("conditional") / "概率论课堂.md"
question = "看到小林带伞，推断下雨的概率为什么是 18/(18+12) 而不是 18/20？"


def experiment(a, name):
    a.tap("换条件验证")
    lab = a.top.locator(".frequency-lab")
    expect(lab.locator(".frequency-task")).to_contain_text("已知下雨")
    a.shot(name + "-predict")
    for index in (0, 2):
        lab.locator("td button").nth(index).click()
    a.tap("核对分母", lab)
    expect(lab.get_by_role("status")).to_contain_text("再看已知条件")
    expect(lab.get_by_role("status")).to_contain_text("90%")
    a.shot(name + "-swapped")
    a.tap("反过来试试", lab)
    expect(lab.locator(".frequency-task")).to_contain_text("已知小林带伞")
    for index in (0, 2):
        lab.locator("td button").nth(index).click()
    a.tap("核对分母", lab)
    expect(lab.get_by_role("status")).to_contain_text("选对了")
    expect(lab.get_by_role("status")).to_contain_text("60%")
    a.shot(name + "-original")
    a.close()


def lecture(a, name):
    a.enter(fixture)
    a.tap("下一页")
    a.tab("AI 讲解")
    a.tap("分母为什么变")
    expect(a.l(".chat-input textarea")).to_have_value(re.compile("小林带伞"))
    a.l(".chat-input textarea").fill(question)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("条件推演 · 类比 · 标准", timeout=95000)
    expect(a.l(".thread")).to_contain_text("60%")
    a.shot(name + "-analogy")
    for i, quote in enumerate(["20 个雨天", "先确认已知条件"]):
        a.l(".thread .cite").nth(i).click()
        expect(a.top.locator(".citation-context mark")).to_contain_text(quote)
        a.shot(name + "-source-" + str(i))
        a.close()
    experiment(a, name)
    a.tap("追问")
    a.top.locator("textarea").fill(question)
    a.top.locator(".profile-link").click()
    a.tap("推导", a.top)
    a.tap("详细", a.top)
    a.tap("应用到本次", a.top)
    a.tap("生成讲解", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("条件推演 · 推导 · 详细", timeout=95000)
    expect(a.top.locator(".katex")).to_have_count(2)
    a.shot(name + "-derive")
    a.tap("没看懂", a.top)
    a.tap("换个讲法", a.top)
    a.tap("案例", a.top)
    a.tap("详细", a.top)
    a.tap("生成新讲解", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("同题重讲 · 案例 · 详细", timeout=95000)
    expect(a.top.locator(".rich")).to_contain_text("18/(18+12)")
    a.shot(name + "-retry")
    a.tap("没看懂", a.top)
    a.tap("只给提示", a.top)
    a.tap("生成提示", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("启发", timeout=95000)
    expect(a.top.locator(".rich")).not_to_contain_text(re.compile(r"\d|%"))
    expect(a.top.locator(".cite-quote").first).to_have_text("查看来源位置")
    expect(a.b("换条件验证", a.top)).to_have_count(0)
    a.shot(name + "-hint")


def practice(a, name):
    a.enter(fixture)
    if name=="desktop":
        a.tap("返回")
        a.tap("复习")
        a.tap("从课件出题")
        a.top.get_by_role("button", name=re.compile("概率论课堂")).first.click()
    else:
        a.tap("下一页")
        a.tap("没跟上")
        a.l(".note-copy").first.click()
        a.top.get_by_role("button", name=re.compile("关联验证题|关联检验题")).first.click()
        a.top.get_by_role("button", name=re.compile("根据本页出题")).click()
    item = a.top.locator(".suggested").filter(has_text="迁移练习").first
    item.locator("input").check()
    a.shot(name + "-proposal")
    a.tap("加入复习 · 1", a.top)
    a.tap("开始练习", a.l(".toast"))
    first = a.top.locator("h3").first.inner_text()
    group, x, _, y = map(int, re.findall(r"\d+",first))
    # The first answer deliberately reverses the conditional.
    a.top.locator(".answers button").filter(has_text=str(group)+" 人").click()
    a.tap("提交答案", a.top)
    expect(a.top).to_contain_text("正确答案："+str(x+y)+" 人")
    a.top.locator(".cite").first.click()
    expect(a.top.locator(".citation-context mark")).to_contain_text("20 个雨天")
    a.close()
    a.shot(name + "-result")
    a.tap("换道题试试", a.top)
    changed=a.top.locator("h3").first.inner_text()
    assert changed!=first and "已知此人在上午场" in changed
    a.shot(name + "-variant")
    other = re.findall(r"\d+",changed)[0]
    a.top.locator(".answers button").filter(has_text=other+" 人").click()
    a.tap("提交答案",a.top)
    expect(a.top).to_contain_text("变式独立答对")
    a.shot(name+"-verified")


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int, default=4192)
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,channel="chrome")
        for case, size in [(lecture,(1366,768)),(lecture,(390,844)),(practice,(1366,768)),(practice,(390,844))]:
            a=App(browser, args.port, args.output, *size)
            try:
                name="desktop" if size[0]>720 else "mobile"
                case(a,name)
                print("PASS", case.__name__, name, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-1800:], a.failures[:4],flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-"+case.__name__+".png"))
                raise
            finally:
                a.exit()
        browser.close()
