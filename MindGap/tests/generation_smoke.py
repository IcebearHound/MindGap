"""Vite-only smoke tests: keep the app's actual loader; replace model files and Wllama."""
import argparse
from pathlib import Path
import re
from playwright.sync_api import expect, sync_playwright
from client_smoke import App
from reteach_smoke import snapshot

PROMPT = "请按步骤推导这页，说明每一步的条件。"
STORE = """
export const exists = async () => true, optionalModel = 'test';
export const readModel = async () => new Blob(['fixture']);
export const saveModel = () => {throw Error('Unexpected write')}, eraseModel = saveModel;
"""
LLM = """
globalThis.sim = { calls: [], stops: 0, holdLoad: false };
export class Wllama {
  setCompat() {}
  async loadModel() {
    if (sim.holdLoad) await new Promise((resolve,reject) => { this.cancel = reject });
  }
  async createChatCompletion({messages, onData, abortSignal}) {
    sim.calls.push(messages);
    sim.signal = abortSignal;
    sim.emit = content => onData({choices:[{delta:{content}}]});
    await new Promise((resolve,reject) => {
      sim.finish = resolve;
      this.cancel = reject;
    });
  }
  async exit() {
    if (this.closed) return;
    this.closed = true;
    sim.stops++;
    this.cancel?.(new Error('worker stopped'));
  }
}
"""


def setup(a, case):
    def module(text):
        return lambda route: route.fulfill(content_type="application/javascript", body=text)
    a.page.route("**/src/intelligence/modelStore.ts*", module(STORE))
    a.page.route("**/@wllama_wllama.js*", module(LLM))
    phone = case is mobile
    if case is bridge:
        # A fake WebView2 channel, never a native host or network model.
        a.page.add_init_script("""
        globalThis.pendingChats = [];
        globalThis.cancelledChats = [];
        window.chrome.webview = {
          addEventListener(_,fn) { this.reply = fn; },
          postMessage({id,op,data}) {
            const reply = data => this.reply({data:{id,ok:true,data}});
            if (op === 'chat') pendingChats.push(Object.assign(reply,{id}));
            else {
              if (op === 'chat.cancel') cancelledChats.push(data.request);
              queueMicrotask(() => reply(op==='models' ? ['fixture:tiny'] : {}));
            }
          }
        };
        """)
        a.page.reload()
        a.l(".cover-title").wait_for()
    if phone:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
    else:
        a.tap("学习画像")
    a.page.get_by_role("button", name=re.compile("^讲解引擎")).click()
    if case is bridge:
        a.tap("检测服务", a.top)
        a.tap("fixture:tiny", a.top)
    else:
        a.tap("启用生成模型", a.top)
    a.close()
    a.tap("今日" if phone else "今日学习")
    a.l(".cover-title").click()


def waiting(a, n):
    expect(a.l(".ai-wait")).to_contain_text("等待首字", timeout=95000)
    assert a.page.evaluate("sim.calls.length") == n


def desktop(a):
    before = snapshot(a, PROMPT)
    a.tap("讲解本页")
    a.tap("帮我推导这页", a.top)
    a.page.evaluate("sim.holdLoad=true")
    a.tap("生成讲解", a.top)
    expect(a.top.locator(".ai-wait")).to_contain_text("正在加载 Qwen3", timeout=95000)
    a.tap("停止", a.top)
    expect(a.top.get_by_role("alert")).to_contain_text("已取消")
    assert a.page.evaluate("sim.stops===1 && !sim.calls.length")
    assert snapshot(a, PROMPT) == before
    a.page.evaluate("sim.holdLoad=false")
    a.tap("生成讲解", a.top)
    waiting(a, 1)
    a.page.evaluate("sim.emit('临时草稿')")
    expect(a.top.locator(".model-draft")).to_contain_text("临时草稿")
    a.tap("停止", a.top)
    a.page.evaluate("sim.emit('已取消的旧内容')")
    expect(a.top.locator("textarea")).to_have_value(PROMPT)
    assert a.page.evaluate("sim.signal.aborted && sim.stops===2")
    assert snapshot(a, PROMPT) == before
    a.tap("生成讲解", a.top)
    waiting(a, 2)
    a.page.evaluate("sim.emit('未完成的讲解')")
    a.shot("desktop-stream")
    a.tap("改用课堂导学", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("仅本次 · 推导 · 详细")
    a.page.evaluate("sim.emit('迟来的输出')")
    expect(a.top).not_to_contain_text(re.compile("旧内容|迟来的输出|未完成"))
    assert a.page.evaluate("sim.signal.aborted && sim.stops===3")
    after = snapshot(a, PROMPT)
    assert after["prefs"] == before["prefs"] and after["prefs"]["model"] == "@qwen"
    assert len(after["turns"]) == 1 and "COUNT(*)" in after["turns"][0]["answer"]
    a.shot("desktop-guide")
    a.tap("没看懂", a.top)
    a.tap("换个讲法", a.top)
    a.tap("生成新讲解", a.top)
    waiting(a, 3)
    a.tap("改用课堂导学", a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("仅本次 · 同题重讲")
    turns = snapshot(a, PROMPT)["turns"]
    assert len(turns) == 2 and turns[-1]["parentId"] == turns[0]["id"]
    a.close()
    a.close()
    a.tap("对照课堂补记")
    a.tap("生成补记建议", a.top)
    waiting(a, 4)
    a.tap("改用课堂导学", a.top)
    expect(a.top.locator("textarea[name=suggestion]")).not_to_have_value("")
    assert snapshot(a, PROMPT)["turns"] == turns
    a.tap("采纳为新笔记", a.top)
    expect(a.l(".note-item.type-ai")).to_have_count(1)
    a.tap("讲解本页")
    a.tap("帮我推导这页", a.top)
    a.tap("生成讲解", a.top)
    waiting(a, 5)
    a.close()
    a.page.wait_for_function("sim.signal.aborted")
    assert snapshot(a, PROMPT)["turns"] == turns
    a.tap("讲解本页")
    a.tap("帮我推导这页", a.top)
    a.tap("生成讲解", a.top)
    waiting(a, 6)
    a.tap("收起等待", a.top)
    expect(a.l("dialog[open]")).to_have_count(0)
    a.tap("下一页")
    a.page.evaluate("sim.emit('从原课堂的浮窗继续。'); sim.finish()")
    a.tap("查看讲解", a.l(".held-bar"))
    expect(a.top).to_contain_text("从原课堂的浮窗继续")
    assert not a.page.evaluate("sim.signal.aborted")
    assert len(snapshot(a, PROMPT)["turns"]) == 3


def mobile(a):
    a.tab("AI 讲解")
    a.tap("帮我推导这页")
    a.tap("发送问题")
    waiting(a, 1)
    assert "不要求课程号非空" in a.page.evaluate("sim.calls[0][0].content")
    expect(a.l(".wait-time")).not_to_have_text("已用 00:00")
    expect(a.b("改用课堂导学")).to_be_in_viewport()
    expect(a.l(".count-check dd")).to_have_text(["3", "2", "1"])
    a.shot("phone-wait")
    a.b("去掉 NULL 行").tap()
    expect(a.l(".count-check dd")).to_have_text(["2", "2", "1"])
    a.b("加回 NULL 行").tap()
    expect(a.l(".count-check dd")).to_have_text(["3", "2", "1"])
    a.page.evaluate("sim.emit('先用重复课程号和空值各试一次。'); sim.finish()")
    expect(a.l(".answer-head")).to_contain_text("模型生成 · Qwen3 · 本机")
    expect(a.l(".model-caution")).to_contain_text("未经核验")
    expect(a.l(".count-check")).to_contain_text("不要求课程号非空")
    a.shot("phone-result")
    a.l(".thread .rich").scroll_into_view_if_needed()
    a.shot("phone-model")
    a.tap("新提问")
    a.tap("提示模式")
    a.l(".chat-input textarea").fill("重修为什么会多算？直接给我答案。")
    expect(a.l(".ai-meta")).to_contain_text("不调用生成模型")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("启发",timeout=95000)
    expect(a.l(".count-check,.model-draft,.model-caution")).to_have_count(0)
    expect(a.l(".thread .rich")).not_to_contain_text("COUNT(")
    expect(a.l(".thread .cite-quote").first).to_have_text("查看来源位置")
    a.shot("phone-hint")
    assert a.page.evaluate("sim.calls.length === 1")
    a.tap("新提问")
    a.l(".chat-input textarea").fill("给点提示，COUNT(*) 怎么计数？")
    expect(a.l(".ai-meta")).to_contain_text("本机提示")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("启发",timeout=95000)
    assert a.page.evaluate("sim.calls.length === 1")


def bridge(a):
    a.tab("AI 讲解")
    a.tap("帮我推导这页")
    a.tap("发送问题")
    expect(a.l(".ai-wait")).to_contain_text("Ollama", timeout=95000)
    assert a.page.evaluate("pendingChats.length===1")
    a.tap("改用课堂导学")
    expect(a.l(".answer-head")).to_contain_text("仅本次")
    assert a.page.evaluate("cancelledChats.length===1 && cancelledChats[0]===pendingChats[0].id")
    a.page.evaluate("pendingChats[0]('迟到的原生回复')")
    expect(a.l(".thread")).not_to_contain_text("迟到的原生回复")
    current = snapshot(a, PROMPT)
    assert current["prefs"]["model"] == "fixture:tiny" and len(current["turns"]) == 1
    a.tap("新提问")
    a.l(".chat-input textarea").fill("重修一门课为什么会被多算？先别告诉我这道题的答案。")
    expect(a.l(".ai-meta")).to_contain_text("本机提示")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("启发", timeout=95000)
    expect(a.l(".thread .count-check")).to_have_count(0)
    assert a.page.evaluate("pendingChats.length===1")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4189)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for case, size in [(mobile, (340, 780)), (desktop, (1440, 930)), (bridge, (1250, 830))]:
            a = App(browser, args.port, args.output, *size)
            try:
                setup(a, case)
                case(a)
                assert not a.failures, a.failures
                print("PASS", case.__name__, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-1000:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-" + case.__name__ + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
