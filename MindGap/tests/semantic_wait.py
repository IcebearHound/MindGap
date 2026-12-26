"""Vite-only local Chrome checks: intercept the real worker, then let it finish."""
import argparse
import json
from pathlib import Path
import time

from playwright.sync_api import expect, sync_playwright
from client_smoke import App
from generation_smoke import setup, mobile, PROMPT
from reteach_smoke import snapshot

INPUT = Path(__file__).resolve().parent / "fieldcheck" / "inputs"
SKIP = "本次改用关键词"
MISSING = "月球表面为什么有环形山？"


def ask(a, question):
    a.l(".chat-input textarea").fill(question)
    a.tap("发送问题")


def saved(a, question):
    a.page.evaluate("async () => (await import('/src/core/vault.ts')).flush()")
    return snapshot(a, question)


def compound(a):
    cases = json.loads((INPUT / "cases.json").read_text(encoding="utf-8"))
    case = next(c for c in cases if c["id"] == "C5")
    question = case["question"]
    a.enter(INPUT / (case["course"] + ".md"))
    a.tab("AI 讲解")
    requests, pending = [], []
    blocked = True

    def intercept(route):
        requests.append(route.request.url)
        if blocked:
            route.abort()
        else:
            pending.append(route)

    a.page.context.route("**/*semantic.worker*", intercept)
    ask(a, question)
    expect(a.l(".answer-head")).to_contain_text("关键词检索")
    expect(a.l(".thread")).to_contain_text("第二问")
    assert len(requests) == 1, requests
    original, = saved(a, question)["turns"]
    assert "关键词检索" in original["mode"]
    a.shot("worker-unavailable")
    expect(a.l(".toast")).not_to_be_visible()

    # The next turn must try again. Hold that worker until even the following
    # (queued) question has finished, to detect accidental global cancellation.
    blocked = False
    a.tap("新提问")
    with a.page.expect_request("**/*semantic.worker*"):
        ask(a, question)
    expect(a.b(SKIP)).to_be_in_viewport()
    a.shot("desktop-wait")
    a.tap("停止")
    expect(a.l(".composer textarea")).to_have_value(question)
    assert saved(a, question)["turns"] == [original]
    ask(a, MISSING)
    start = time.monotonic()
    a.tap(SKIP)
    expect(a.l(".answer-head")).to_have_text("资料不足 · 关键词检索")
    expect(a.b("补充依据")).to_be_visible()
    missing, = saved(a, MISSING)["turns"]
    assert not missing["refs"]
    print("Keyword response before worker release:", round(time.monotonic() - start, 2), "seconds", flush=True)
    a.shot("keywords-missing")
    assert len(pending) == 1 and len(requests) == 2, requests
    a.tap("新提问")
    ask(a, question)
    expect(a.b(SKIP)).to_be_visible()
    with a.page.context.expect_event("request", predicate=lambda r: r.url.endswith("/model_quantized.onnx")):
        pending.pop().continue_()
    expect(a.l(".answer-head")).to_be_visible(timeout=95000)
    expect(a.l(".answer-head")).not_to_contain_text("关键词检索")
    turns = saved(a, question)["turns"]
    assert len(turns) == 2 and turns[0] == original, turns
    assert "第二问" in turns[-1]["answer"] and turns[-1]["refs"]
    assert saved(a, MISSING)["turns"] == [missing]
    assert len(requests) == 2, requests
    a.shot("semantic-recovered")


def phone(a):
    setup(a, mobile)
    pending = []
    a.page.context.route("**/*semantic.worker*", lambda route: pending.append(route))
    a.tab("AI 讲解")
    before = saved(a, PROMPT)
    ask(a, PROMPT)
    for name in (SKIP, "改用课堂导学", "停止"):
        expect(a.b(name)).to_be_in_viewport()
    a.shot("phone-wait")
    a.tap(SKIP)
    expect(a.l(".answer-head")).to_contain_text("关键词检索")
    a.tap("新提问")
    ask(a, PROMPT)
    a.tap("改用课堂导学")
    expect(a.b("改用课堂导学")).to_have_count(0)
    a.tap(SKIP)
    expect(a.l(".answer-head")).to_contain_text("关键词检索 · 仅本次")
    after = saved(a, PROMPT)
    assert after["prefs"] == before["prefs"] and len(after["turns"]) == len(before["turns"]) + 2
    a.tap("新提问")
    a.tap("提示模式")
    ask(a, "重修一门课为什么会被多算？")
    expect(a.l(".count-check")).to_have_count(0)
    a.tap(SKIP)
    expect(a.l(".answer-head")).to_contain_text("关键词检索 · 启发")
    expect(a.l(".thread .rich")).not_to_contain_text("COUNT(")
    expect(a.l(".thread .cite-quote").first).to_have_text("查看来源位置")
    assert len(pending) == 1 and a.page.evaluate("!globalThis.sim?.calls.length")
    a.shot("phone-hint")

    # An engine failure is not a request to abandon the selected generator.
    a.tap("新提问")
    ask(a, PROMPT)
    expect(a.b(SKIP)).to_be_visible()
    pending.pop().abort()
    expect(a.l(".ai-wait")).to_contain_text("等待首字")
    expect(a.b(SKIP)).to_have_count(0)
    a.tap("改用课堂导学")
    expect(a.l(".answer-head")).to_contain_text("关键词检索 · 仅本次")
    assert a.page.evaluate("sim.calls.length === 1 && sim.signal.aborted")

    a.tab("笔记")
    a.tap("对照课堂补记")
    a.tap("生成补记建议", a.top)
    a.tap("改用课堂导学", a.top)
    a.tap(SKIP, a.top)
    expect(a.top.locator(".suggestion-mode")).to_contain_text("关键词检索")
    expect(a.top.locator("textarea[name=suggestion]")).not_to_have_value("")
    pending.pop().abort()
    a.shot("phone-supplement")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4195)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for case, size in ((phone, (340, 780)), (compound, (1280, 900))):
            a = App(browser, args.port, args.output, *size)
            try:
                case(a)
                print("PASS", case.__name__, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-850:], a.failures, flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("fail-" + case.__name__ + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
