"""Run a frozen question set through the packaged client in Chrome."""

from pathlib import Path
from datetime import datetime
import argparse
import json
import re
import sys
import time
from playwright.sync_api import expect, sync_playwright

base = Path(__file__).resolve().parent
sys.path.insert(0, str(base.parent))
from client_smoke import App  # noqa: E402


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def seconds(s):
    t = 0.0
    for n in str(s).replace(",", ".").split(":"):
        t = 60 * t + float(n)
    return t


def page(a):
    return int(a.l(".page-rocker b").inner_text())


def move(a, number):
    delta = number - page(a)
    for _ in range(abs(delta)):
        a.tap("下一页" if delta > 0 else "上一页")
    assert page(a) == number


def shot(a, label):
    a.page.wait_for_timeout(270)
    a.page.screenshot(path=a.output / (label + ".png"), animations="disabled")


def no_dialog(a):
    for i in range(9):
        if a.l("dialog[open]").count() == 0:
            return
        a.close()
    raise AssertionError("old dialog not closed")


def safe_path(root, p):
    path = (root / p).resolve()
    assert (
        path.is_relative_to(root.resolve())
        and path.is_file()
        and path.suffix.lower() in (".md", ".srt")
    )
    return path


def enter(a, root, m):
    a.enter(safe_path(root, m["markdown"]))
    a.tab("转写")
    a.pick("导入字幕", safe_path(root, m["srt"]))
    a.b("采用这版对齐", a.top).wait_for()
    observed = {"id": m["id"], "preview": a.top.inner_text()}
    shot(a, m["id"] + "-align")
    a.tap("采用这版对齐", a.top)
    a.l(".cue-list .cue").first.wait_for()
    # Use the automatically proposed alignment exactly as offered.
    a.tab("笔记")
    for n in m.get("notes", []):
        move(a, n["page"])
        a.tap("记一笔")
        a.top.locator("textarea").first.fill(n["text"])
        a.top.locator("input[inputmode=decimal]").fill(
            str(round(seconds(n["time"]), 3))
        )
        a.top.locator("select").select_option(str(n["page"] - 1))
        a.tap("保存笔记", a.top)
        expect(a.l(".page-notes")).to_contain_text(n["text"][:22])
        shot(a, m["id"] + "-" + n["id"])
    return observed


def open_parent(a, old):
    if (
        a.l("dialog[open]").count()
        and a.top.locator(".prompt-box").count()
        and a.top.locator(".prompt-box").inner_text() == old["question"]
    ):
        return a.top
    no_dialog(a)
    back = a.b("回到提问")
    if back.count() and old["question"][:17] in back.inner_text():
        back.click()
    else:
        move(a, old["page"])
        a.tab("AI 讲解")
        if (
            a.l(".thread .prompt-box").count()
            and a.l(".thread .prompt-box").inner_text() == old["question"]
        ):
            return a.l(".thread")
        if a.b("新提问").is_visible():
            a.tap("新提问")
        a.l(".recent-questions .item-row").filter(
            has_text=old["question"]
        ).first.click()
    expect(a.top.locator(".prompt-box")).to_have_text(old["question"])
    return a.top


def expand(panel):
    s = panel.locator(".citations details:not([open]) summary")
    if s.count():
        s.first.click()


def ask(a, case, answers, save, configure=None):
    id = case["id"]
    q = case["question"]
    parent = case.get("followUpTo")
    def failed(reason, elapsed=0):
        answers.append(dict(id=id, page=case["page"], question=q, mode="未生成",
                            answer="", visible=reason, seconds=elapsed, citations=[], failed=True))
        save()
        shot(a, id + "-none")
        print(id, "captured", "no answer", elapsed, flush=True)
        if a.l("dialog[open]").count() and a.top.locator(".chat-input textarea").count():
            a.top.locator(".chat-input textarea").first.fill("")
        no_dialog(a)

    if parent:
        prev = next(x for x in answers if x["id"] == parent)
        if prev.get("failed"):
            failed("上一问未生成，无法继续该分支")
            return
        panel = open_parent(a, prev)
        a.tap("追问" if a.b("追问", panel).count() else "再问原题", panel)
        a.top.locator("textarea").first.fill(q)
        if configure:
            configure(a, a.top)
        t = time.monotonic()
        a.tap("生成讲解", a.top)
        panel = a.top
    else:
        no_dialog(a)
        move(a, case["page"])
        a.tab("AI 讲解")
        if a.b("新提问").is_visible():
            a.tap("新提问")
        a.l(".chat-input textarea").fill(q)
        if configure:
            configure(a, a.page)
        t = time.monotonic()
        a.tap("发送问题")
        panel = a.l(".thread")
    if configure:
        failure = (a.top if parent else a.page).locator(".composer .error-line:visible")
        panel.locator(".answer-head").or_(failure).first.wait_for(timeout=490000)
        if failure.count() and not panel.locator(".answer-head").count():
            failed(failure.first.inner_text(), round(time.monotonic()-t, 2))
            # Discard only this synthetic draft if the screen retained it.
            if not parent and a.l(".chat-input textarea").count():
                a.l(".chat-input textarea").first.fill("")
            return
    expect(panel.locator(".answer-head")).to_be_visible(timeout=190000)
    took = round(time.monotonic() - t, 2)
    expect(panel.locator(".prompt-box")).to_have_text(q)
    expand(panel)
    label = panel.locator(".answer-head").inner_text()
    answer = "\n".join(panel.locator(".rich.live").all_inner_texts())
    if panel.locator(".study-answer").count():
        # Preserve the actual paragraph flow and all inline reference labels.
        answer = panel.locator(".study-answer").inner_text()
    cites = panel.locator(".citations .cite")
    rec = dict(
        id=id,
        page=case["page"],
        question=q,
        mode=label,
        answer=answer,
        visible=panel.inner_text(),
        seconds=took,
        citations=[{"display": s} for s in cites.all_inner_texts()],
    )
    answers.append(rec)
    save()
    shot(a, id)
    print(id, "captured", len(rec["citations"]), took, flush=True)
    for i, c in enumerate(rec["citations"]):
        if i:
            panel = open_parent(a, rec)
            expand(panel)
        button = panel.locator(".citations .cite").nth(i)
        assert button.inner_text() == c["display"]
        button.click()
        preview = a.top
        expect(preview).to_contain_text("核对原文")
        c["preview"] = preview.inner_text()
        c["mark"] = "".join(preview.locator("mark").all_inner_texts())
        go = preview.get_by_role("button", name=re.compile("^回到(课件|笔记|转写)$"))
        shot(a, id + "-" + str(i + 1))
        if go.count():
            dest = go.first.inner_text()
            go.first.click()
            expect(a.l("dialog[open]")).to_have_count(0)
            shot(a, id + "-" + str(i + 1) + "-land")
            c["destination"] = dest
            c["landed"] = page(a)
            if dest == "回到课件":
                c["highlight"] = a.page.evaluate(
                    "()=>[...(CSS.highlights.get('citation')||[])].map(r=>r.toString()).join('')"
                )
            else:
                c["highlight"] = "\n".join(
                    a.l(
                        ".cue.speaking" if dest == "回到转写" else ".highlight-note"
                    ).all_inner_texts()
                )
        else:
            c["unavailable"] = True
            a.close()
        save()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=4177)
    ap.add_argument("--build", required=True)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--source", type=Path, default=base / "studio-field")
    ap.add_argument("--only")
    args = ap.parse_args()
    report = args.out.resolve()
    report.mkdir(exist_ok=False, parents=True)
    info = json.loads((args.source / "cases.json").read_text("utf-8-sig"))
    expect.set_options(timeout=38000)
    result = {"build": args.build, "started": now(), "materials": [], "cases": []}

    def save():
        (report / "observed.json").write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
        )

    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, channel="chrome")
        result["browser"] = b.version
        for m in info["materials"]:
            if args.only and m["id"] != args.only:
                continue
            assert all(
                re.fullmatch("[A-Za-z0-9_-]+", n["id"])
                for n in [m, *m.get("notes", []), *info["cases"]]
            )
            a = App(b, args.port, report, 1400, 940)
            try:
                assert (
                    a.l('meta[name="mindgap-release"]').get_attribute("content")
                    == args.build
                )
                a.page.set_default_timeout(64000)
                result["materials"].append(enter(a, args.source, m))
                save()
                for item in info["cases"]:
                    if item["material"] != m["id"]:
                        continue
                    ask(a, item, result["cases"], save)
                    assert not a.failures, a.failures
            except Exception as err:
                shot(a, "failed")
                (report / "exception.txt").write_text(
                    str(err) + "\n" + a.l("body").inner_text(), encoding="utf8"
                )
                print(
                    "UI failure after",
                    len(result["cases"]),
                    "see local report",
                    flush=True,
                )
                raise
            finally:
                a.exit()
        b.close()
    result["completed"] = now()
    save()
