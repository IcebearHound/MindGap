"""Fresh local Chrome context per question. See inputs/protocol.md for the fixed rubric.

Run against an existing local preview:
  py -B tests/fieldcheck/run.py --port 4223 --release 018fddfb1b9b60806b3a1e5e --output ../.work/fieldcheck/replay-old
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
import time

from playwright.sync_api import sync_playwright, expect, TimeoutError as PlaywrightTimeout

HERE = Path(__file__).resolve().parent
INPUT = HERE / "inputs"
sys.path.insert(0, str(HERE.parent))
from client_smoke import App


def expanded_citations(a):
    summary = a.l(".thread .citations details:not([open]) summary")
    if summary.count():
        summary.click()
    return a.l(".thread .citations .cite")


def reopen(a, question):
    for _ in range(int(a.l(".page-rocker b").inner_text()) - 1):
        a.tap("上一页")
    expect(a.b("第 1 页，共 3 页")).to_be_visible()
    a.tab("AI 讲解")
    if not a.l(".thread .answer-head").count():
        a.l(".recent-questions .item-row").filter(has_text=question).click()
    expect(a.l(".thread .prompt-box")).to_have_text(question)


def check_source(a, button, ref):
    button.click()
    a.top.locator(".citation-heading").wait_for()
    ref["dialog"] = a.top.inner_text()
    ref["marked"] = a.top.locator(".citation-context mark").all_inner_texts()
    if not a.b("回到课件", a.top).count():
        a.close()
        return
    a.tap("回到课件", a.top)
    a.l(".paper-slide").wait_for()
    # A previous click can leave a disconnected range registered for a few seconds.
    ranges = """() => Array.from(CSS.highlights.get('citation') || [])
        .filter(r => document.querySelector('.paper-slide')?.contains(r.startContainer))
        .map(r => r.toString()).filter(Boolean)"""
    try:
        a.page.wait_for_function(f"()=>({ranges})().length>0", timeout=2000)
    except PlaywrightTimeout:
        pass
    ref["page"] = int(a.l(".page-rocker b").inner_text())
    ref["title"] = a.l(".paper-slide h2").inner_text()
    ref["highlight"] = a.page.evaluate(ranges)


def ask(a, q, result, opts):
    slide = INPUT / (q["course"] + ".md")
    pages = slide.read_text("utf-8").split("---")
    for page, quote in q["evidence"]:
        assert quote in pages[page - 1], (page, quote)
    meta = a.l('meta[name="mindgap-release"]')
    result["release"] = meta.get_attribute("content") if meta.count() else None
    if opts.release:
        assert result["release"] == opts.release, result["release"]
    a.enter(slide)
    expect(a.b("第 1 页，共 3 页")).to_be_visible()
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(q["question"])
    result["engine"] = a.l(".ai-meta").inner_text()
    start = time.monotonic()
    a.tap("发送问题")
    a.l(".answer-head").wait_for(timeout=95000)
    result["seconds"] = round(time.monotonic() - start, 2)
    result["mode"] = a.l(".answer-head").inner_text()
    result["thread"] = a.l(".thread").inner_text()
    body = a.l(".thread > .rich")
    result["answer"] = "\n".join(body.all_inner_texts()) if body.count() else result["thread"]
    a.l(".thread").screenshot(path=opts.output / (q["id"] + ".png"), animations="disabled")
    buttons = expanded_citations(a)
    result["citations"] = [dict(label=b.locator(".cite-meta").inner_text(),
                                preview=b.locator(".cite-quote").inner_text()) for b in buttons.all()]
    for i, ref in enumerate(result["citations"]):
        if i:
            reopen(a, q["question"])
        check_source(a, expanded_citations(a).nth(i), ref)


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--release", help="Expected mindgap-release meta value")
    parser.add_argument("--output", type=Path, required=True)
    opts = parser.parse_args(argv)
    opts.output.mkdir(parents=True, exist_ok=False)
    cases = json.loads((INPUT / "cases.json").read_text("utf-8"))
    failures = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for q in cases:
            a = App(browser, opts.port, None)
            a.page.context.route("**/*", lambda r: r.fallback() if r.request.url.startswith(f"http://127.0.0.1:{opts.port}/") else r.abort())
            row = dict(id=q["id"], question=q["question"], chrome=browser.version)
            try:
                ask(a, q, row, opts)
                assert not a.failures, a.failures
            except Exception as exc:
                row["error"] = str(exc)
                row["screen"] = a.l("body").inner_text()
                failures.append(q["id"])
            finally:
                a.exit()
                path = opts.output / (q["id"] + ".json")
                path.write_text(json.dumps(row, ensure_ascii=False, indent=2), encoding="utf-8")
            print("Completed", q["id"], "UI exception" if "error" in row else "OK", flush=True)
        browser.close()
    if failures:
        raise SystemExit("UI checks incomplete: " + ", ".join(failures))


if __name__ == "__main__":
    main()
