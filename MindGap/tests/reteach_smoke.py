"""Explicit same-question retries in temporary Chrome profiles. Synthetic inputs only."""
import argparse
from pathlib import Path
import tempfile
import re

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


def snapshot(a, prompt):
    # Read the saved lesson rather than guessing which branch is active from its title.
    return a.page.evaluate("""prompt => new Promise((resolve, reject) => {
      const open = indexedDB.open('MindGap.Studio');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const get = db.transaction('meta').objectStore('meta').get('active');
        get.onerror = () => reject(get.error);
        get.onsuccess = () => {
          const {prefs, lessons} = get.result.workspace;
          const turns = lessons.flatMap(l => l.history.filter(t => t.question === prompt));
          db.close();
          resolve({prefs, turns});
        };
      };
    })""", prompt)


def check_branch(a, prompt, before):
    current = snapshot(a, prompt)
    assert current["prefs"] == before["prefs"]
    assert current["turns"][:-1] == before["turns"]
    parent, branch = current["turns"][-2:]
    assert branch["parentId"] == parent["id"] and branch["id"] != parent["id"]
    assert branch["answer"] != parent["answer"]
    for field in ("time", "page", "question", "note"):
        assert branch.get(field) == parent.get(field), field
    return branch


def default(a, folder):
    path = folder / "速度讲义.md"
    path.write_text("# 速度\n平均速度是位移与时间的比值。平均速率是路程与时间的比值。", encoding="utf-8")
    prompt = "平均速率和平均速度怎么区分？"
    a.enter(path)
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(prompt)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("原文精讲 · 类比 · 标准", timeout=95000)
    a.tap("没看懂")
    expect(a.l(".reteach-entry")).to_be_in_viewport()
    a.tap("没看懂")
    expect(a.l(".reteach-entry")).to_have_count(0)
    expect(a.l("body")).not_to_contain_text("下次会换一种方式")
    withdrawn = snapshot(a, prompt)["turns"][0]
    assert not withdrawn.get("help") and "feedbackAt" not in withdrawn
    a.tap("没看懂")
    a.shot("desktop-feedback")
    before = snapshot(a, prompt)
    assert len(before["turns"]) == 1 and before["turns"][0]["feedbackAt"] > 0
    a.tap("换个讲法")
    expect(a.top.locator(".prompt-box")).to_have_text(prompt)
    expect(a.b("推导", a.top)).to_have_attribute("aria-pressed", "true")
    expect(a.b("详细", a.top)).to_have_attribute("aria-pressed", "true")
    a.shot("desktop-preview")
    a.tap("案例", a.top)
    a.tap("简短", a.top)
    assert snapshot(a, prompt) == before
    a.tap("取消", a.top)
    assert snapshot(a, prompt) == before
    a.tap("追问")
    expect(a.top.locator(".profile-link")).to_contain_text("没看懂")
    a.close()
    a.tap("换个讲法")
    a.tap("生成新讲解", a.top)
    expect(a.top.locator(".answer-head")).to_have_text("原文精讲 · 同题重讲 · 推导 · 详细", timeout=95000)
    expect(a.top.locator(".rich")).to_contain_text("先对照原句")
    expect(a.top.locator(".math .mfrac")).to_have_count(2)
    expect(a.top.locator(".math")).to_contain_text("路程")
    expect(a.top.locator(".math")).to_contain_text("位移")
    expect(a.top.locator(".cite")).to_have_count(2)
    check_branch(a, prompt, before)
    a.shot("desktop-answer")
    a.tap("对照原讲解", a.top)
    expect(a.top.locator(".pair-answer")).to_have_count(2)
    expect(a.top.locator(".pair-answer").first).not_to_contain_text("先对照原句")
    expect(a.top.locator(".pair-answer").last).to_contain_text("先对照原句")
    expect(a.top.locator(".pair-columns")).to_have_css("display", "grid")
    expect(a.top.get_by_text(prompt, exact=True)).to_have_count(1)
    expect(a.top.locator(".pair-side h3")).to_have_text(["原讲解", "新讲解"])
    left, right = a.top.locator(".pair-side").all()
    x = left.bounding_box()
    assert x["x"] + x["width"] < right.bounding_box()["x"]
    a.shot("desktop-comparison")
    a.close()
    a.top.locator(".cite").first.click()
    expect(a.top.locator(".citation-context mark")).to_contain_text("路程")
    a.close()
    a.close()
    a.tap("换个讲法")
    a.tap("生成新讲解", a.top)
    expect(a.top.get_by_role("alert")).to_contain_text("未新增分支", timeout=95000)
    assert len(snapshot(a, prompt)["turns"]) == 2
    a.close()
    a.tap("对话地图")
    expect(a.l(".tree-node")).to_have_count(2)


def automatic(a, folder):
    path = folder / "运动.md"
    path.write_text("# 运动\n平均速度是位移与时间的比值。平均速率是路程与时间的比值。", encoding="utf-8")
    a.enter(path)
    a.tab("AI 讲解")
    link = a.l(".profile-link").first
    prompt = a.l(".chat-input textarea")
    prompt.fill("平均速度是什么？")
    link.click()
    a.tap("推导", a.top)
    a.tap("应用到本次", a.top)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("推导 · 标准", timeout=95000)
    a.tap("有帮助")
    a.tap("新提问")
    prompt.fill("平均速率是什么？")
    expect(link).to_contain_text("类比 · 标准")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("类比 · 标准", timeout=95000)
    expect(a.l(".thread .rich")).to_contain_text("上下两格")
    a.tap("没看懂")
    a.tap("新提问")
    prompt.fill("什么是平均速率？")
    expect(link).to_contain_text("案例 · 详细")
    a.shot("auto-explain")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("案例 · 详细", timeout=95000)
    expect(a.l(".thread .rich")).to_contain_text("前一项是分子")
    expect(a.l(".thread .rich")).to_contain_text("自测")
    a.tap("新提问")
    prompt.fill("什么是平均速度？")
    expect(link).to_contain_text("推导 · 标准")
    expect(link).to_contain_text("有帮助")
    prompt.fill("")
    a.page.reload(timeout=65000)
    a.tap("学习画像")
    points = a.l(".learning-point")
    expect(points).to_have_count(2)
    expect(points.first).to_contain_text("平均速率")
    expect(points.first).to_contain_text("案例 · 详细")
    expect(points.last).to_contain_text("推导 · 标准")
    a.shot("auto-points")
    a.tap("深色")
    a.tap("大字")
    a.page.set_viewport_size({"width": 360, "height": 800})
    a.l(".learning-record").scroll_into_view_if_needed()
    a.shot("auto-points-mobile")


def personalized(a, folder):
    a.tap("学习画像")
    a.tap("固定讲法")
    a.tap("推导")
    a.tap("详细")
    a.tap("今日学习")
    path = folder / "数据库.md"
    path.write_text("# 记录\nCOUNT(*) 统计行数。", encoding="utf-8")
    prompt = "id=[A, A, B, NULL, 'NULL']，COUNT(*)、COUNT(id) 和 COUNT(DISTINCT id) 分别是多少？"
    a.enter(path)
    a.tap("记一笔")
    a.tap("我的疑问", a.top)
    a.top.locator("textarea").first.fill(prompt)
    a.tap("保存笔记", a.top)
    a.tap("笔记详情")
    a.tap("结合课件讲解", a.top)
    a.tap("生成讲解", a.top)
    expect(a.top.locator(".answer-head")).to_have_text("条件复算 · 推导 · 详细")
    a.tap("没看懂", a.top)
    before = snapshot(a, prompt)
    assert before["turns"][0]["note"]
    a.tap("换个讲法", a.top)
    expect(a.b("类比", a.top)).to_have_attribute("aria-pressed", "true")
    a.tap("案例", a.top)
    a.tap("标准", a.top)
    expect(a.top.locator(".ai-meta")).to_contain_text("条件复算")
    a.tap("生成新讲解", a.top)
    expect(a.top.locator(".answer-head")).to_have_text("条件复算 · 同题重讲 · 案例 · 标准")
    expect(a.top.locator(".rich")).to_contain_text("再加一行 NULL")
    a.shot("desktop-personalized")
    check_branch(a, prompt, before)
    a.tap("换条件验证", a.top)
    expect(a.top.locator(".check-values")).to_be_visible()


def phone(a, _folder):
    a.tap("更多功能")
    a.top.get_by_role("button", name=re.compile("学习画像")).click()
    a.tap("大字")
    a.tap("深色")
    a.tap("今日")
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    a.tap("验算三种计数")
    prompt = a.l(".chat-input textarea").input_value()
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("条件复算")
    a.b("没看懂").tap()
    a.shot("phone-feedback")
    expect(a.l(".reteach-entry")).to_be_in_viewport(ratio=0.9)
    before = snapshot(a, prompt)
    a.b("换个讲法").tap()
    a.shot("phone-preview")
    a.tap("取消", a.top)
    a.b("只给提示").tap()
    a.shot("phone-hint-preview")
    a.b("生成提示", a.top).tap()
    expect(a.top.locator(".answer-head")).to_contain_text("条件提示 · 同题重讲 · 启发 · 详细")
    expect(a.top.locator(".rich")).not_to_contain_text(re.compile(r"COUNT\(|\d"))
    expect(a.top.locator(".cite-quote").first).to_have_text("查看来源位置")
    expect(a.b("换条件验证", a.top)).to_have_count(0)
    expect(a.b("对照原讲解", a.top)).to_have_count(0)
    a.shot("phone-hint-answer")
    child = check_branch(a, prompt, before)
    assert all(not r["quote"] and "COUNT" not in r["label"] for r in child["refs"])
    a.tap("没看懂", a.top)
    expect(a.b("换个讲法", a.top)).to_have_count(0)
    a.tap("只给提示", a.top)
    expect(a.b("生成新讲解", a.top)).to_have_count(0)
    a.tap("简短", a.top)
    a.tap("生成提示", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("启发 · 简短")
    expect(a.top.locator(".rich")).not_to_contain_text(re.compile(r"动手试试|COUNT\(|\d"))
    assert snapshot(a, prompt)["turns"][-1]["parentId"] == child["id"]


def engine(a, _folder):
    # Test the Vite module boundary. No model package is installed or run.
    a.page.route("**/src/intelligence/local.ts*", lambda r: r.fulfill(
        content_type="application/javascript", body="""
        export const exists = async () => true;
        globalThis.testCalls = [];
        export async function generate(system, question, cap, onText, signal) {
          testCalls.push({system, question});
          if (testCalls.length === 1) {
            await new Promise(res => signal.addEventListener('abort', res, {once: true}));
            signal.throwIfAborted();
          }
          return '先按课程号把记录分组，再看一共有几个不同的组。';
        }"""))
    a.tap("学习画像")
    a.page.get_by_role("button", name=re.compile("^讲解引擎")).click()
    a.tap("启用生成模型", a.top)
    a.close()
    a.tap("今日学习")
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    prompt = "重修为什么会多算？"
    a.l(".recent-questions .item-row").filter(has_text=prompt).first.click()
    a.tap("没看懂", a.top)
    before = snapshot(a, prompt)
    a.tap("换个讲法", a.top)
    expect(a.top.locator(".ai-meta")).to_contain_text("Qwen3 · 本机")
    a.tap("推导", a.top)
    a.tap("标准", a.top)
    assert a.page.evaluate("testCalls.length") == 0
    a.tap("生成新讲解", a.top)
    a.page.wait_for_function("testCalls.length===1", timeout=95000)
    a.tap("停止", a.top)
    expect(a.top.get_by_role("alert")).to_contain_text("已取消")
    assert before == snapshot(a, prompt)
    a.tap("生成新讲解", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("Qwen3 · 本机 · 同题重讲 · 推导 · 标准", timeout=95000)
    check_branch(a, prompt, before)
    calls = a.page.evaluate("testCalls")
    assert len(calls) == 2 and "逐步推导" in calls[-1]["system"] and prompt in calls[-1]["question"]
    assert "上一版讲解" in calls[-1]["question"]
    a.tap("没看懂", a.top)
    a.tap("只给提示", a.top)
    expect(a.top).to_contain_text("不调用生成模型")
    a.tap("生成提示", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("同题重讲 · 启发", timeout=95000)
    assert a.page.evaluate("testCalls.length") == 2
    assert snapshot(a, prompt)["prefs"]["model"] == "@qwen"


def temporary(a, folder):
    prompt = "用类比讲，course_id=[A,A,NULL]，三种 COUNT 各是多少？"
    before = snapshot(a, prompt)
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(prompt)
    link = a.l(".profile-link").first
    link.click()
    a.tap("进阶", a.top)
    a.tap("案例", a.top)
    a.tap("简短", a.top)
    a.shot("phone-voice-choice")
    a.tap("应用到本次", a.top)
    expect(link).to_contain_text("进阶 · 案例 · 简短")
    a.tab("笔记")
    a.tab("AI 讲解")
    expect(link).to_contain_text("仅本次")
    a.tap("提示模式")
    expect(link).to_contain_text("启发")
    link.click()
    expect(a.top).to_contain_text("不展示答案")
    a.close()
    a.tap("只给提示")
    expect(link).to_contain_text("进阶 · 案例 · 简短")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("案例 · 简短", timeout=95000)
    a.tap("追问")
    ask = a.top.locator(".profile-link")
    expect(ask).to_contain_text("入门 · 类比 · 标准")
    ask.click()
    a.tap("推导", a.top)
    a.tap("应用到本次", a.top)
    expect(ask).to_contain_text("推导")
    ask.click()
    a.tap("恢复自动", a.top)
    expect(ask).to_contain_text("类比")
    a.close()
    current = snapshot(a, prompt)
    assert before["prefs"] == current["prefs"] and len(current["turns"]) == 1
    a.tap("新提问")
    link.click()
    a.tap("默认画像", a.top)
    a.tap("固定讲法", a.top)
    a.tap("推导", a.top)
    a.tap("详细", a.top)
    a.tap("保存默认画像", a.top)
    expect(link).to_contain_text("入门 · 推导 · 详细")
    assert snapshot(a, prompt)["prefs"] == {**before["prefs"], "adaptive": False, "style": "推导", "depth": "详细"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4183)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--stub-model", action="store_true", help="also exercise Vite's model boundary with a test double")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="mindgap-reteach-") as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        cases = [(automatic, (1280, 910)), (temporary, (340, 760)), (default, (1400, 940)),
                 (personalized, (1280, 850)), (phone, (360, 800))]
        if args.stub_model:
            cases.append((engine, (1200, 840)))
        for case, size in cases:
            a = App(browser, args.port, args.output, *size)
            try:
                case(a, Path(folder))
                assert not a.failures, a.failures
                print("PASS", case.__name__, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-1300:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-" + case.__name__ + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
