"""Share selected notes after writing a correction in a fresh local Chrome profile."""
import argparse
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from client_smoke import App, expect, sync_playwright
from corrections.smoke import HERE, NEW, OLD, OTHER, inspect, record

QUESTION = "采访结束时，保留环境声有什么用？"
ANSWER = "剪辑时补足两句话之间的空白。"


def write_notes(a):
    a.enter(HERE / "采访收音.md")
    a.tab("笔记")
    record(a, OLD)
    record(a, OTHER)
    a.l(".note-item").filter(has_text=OLD).locator(".note-copy").click()
    a.tap("核对笔记", a.top)
    a.tap("对照课堂原文", a.top)
    a.b("写订正", a.top).click(timeout=95000)
    a.top.locator("textarea[name=answer]").fill(NEW)
    a.tap("保存订正", a.top)
    expect(a.top).to_contain_text("我的订正")
    a.page.reload(wait_until="domcontentloaded")
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill(QUESTION)
    a.tap("发送问题")
    a.b("我来答", a.l(".thread")).click(timeout=95000)
    a.top.locator("textarea[name=answer]").fill(ANSWER)
    a.tap("保存作答", a.top)
    expect(a.top).to_contain_text("我的作答")
    a.page.reload(wait_until="domcontentloaded")
    a.l(".cover-title").click()
    a.tap("课堂工具")
    return inspect(a)


def run(a, tag):
    before = write_notes(a)
    private = [OTHER, "受访者说完最后一句话，不要马上按停止键"]
    for turn in before["history"]:
        private.extend([turn["question"], turn["id"], turn["answer"]])
    private.extend(n["id"] for n in before["notes"])
    for case, texts, kinds in [
        ("revision", [NEW], ["本人订正"]),
        ("old", [OLD], ["旧记（已订正）"]),
        ("both", [OLD, NEW], ["旧记（已订正）", "本人订正"]),
        ("answer", [ANSWER], ["本人作答"]),
    ]:
        name = tag + "-" + case
        a.top.get_by_role("button", name=re.compile("^随课讲义")).click()
        expect(a.l(".handout input:checked")).to_have_count(0)
        rows = a.l(".ho-rows label")
        expect(rows.filter(has_text=OLD)).to_contain_text("旧记（已订正）")
        expect(rows.filter(has_text=NEW)).to_contain_text("本人订正")
        expect(rows.filter(has_text=ANSWER)).to_contain_text("本人作答")
        if case == "revision":
            rows.filter(has_text=OLD).click()
            a.l(".ho-filter select").select_option(label="仅本人订正")
            a.tap("全选 · 1")
            a.tap("取消勾选旧记")
            expect(a.l(".ho-rows input:checked")).to_have_count(1)
        else:
            for text in texts:
                rows.filter(has_text=text).click()
        if case == "both":
            a.shot(tag + "-selection")
        a.tap("预览讲义")
        expect(a.l(".ho-preview .kind")).to_have_text(kinds)
        expect(a.l(".ho-preview .record p")).to_have_text(texts)
        save = a.b("保存 HTML")
        if OLD in texts:
            expect(save).to_be_disabled()
            confirm = a.l(".ho-confirm")
            if case == "old":
                expect(confirm).to_contain_text("未附对应订正")
                confirm.click()
                expect(save).to_be_enabled()
                a.tap("调整内容")
                a.tap("预览讲义")
                expect(save).to_be_disabled()
            a.shot(name + "-preview")
            expect(a.l(".ho-preview .kind").first).to_be_in_viewport()
            expect(save).to_be_in_viewport(ratio=0.97)
            if case == "both":
                a.l(".ho-preview .record").last.scroll_into_view_if_needed()
                a.shot(name + "-comparison")
            confirm.click()
        else:
            expect(a.l(".ho-confirm")).to_have_count(0)
        expect(save).to_be_enabled()
        with a.page.expect_download() as event:
            save.click()
        dest = a.output / (name + ".html")
        event.value.save_as(dest)
        raw = dest.read_text("utf-8")
        for secret in private + [s for s in [OLD, NEW, ANSWER] if s not in texts]:
            assert secret not in raw, (case, secret)
        assert "default-src 'none'" in raw and "connect-src 'none'" in raw
        p = a.browser.new_page(offline=True, java_script_enabled=False, viewport=a.page.viewport_size)
        try:
            p.goto(dest.as_uri())
            expect(p.locator(".kind")).to_have_text(kinds)
            expect(p.locator(".record p")).to_have_text(texts)
            expect(p.get_by_text("对照 1", exact=True)).to_have_count(2 if case == "both" else 0)
            expect(p.get_by_text("未附对应订正", exact=True)).to_have_count(int(case == "old"))
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            if case == "both":
                p.screenshot(path=dest.with_suffix(".png"), full_page=True)
                p.pdf(path=dest.with_suffix(".pdf"), format="A4")
        finally:
            p.context.close()
        expect(a.l(".handout")).to_have_count(0)
    assert inspect(a) == before
    assert not a.failures, a.failures


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--only", choices=["desktop", "phone"])
    args = parser.parse_args()
    expect.set_options(timeout=18000)
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        out = (args.output or Path(temp)).resolve()
        out.mkdir(exist_ok=True, parents=True)
        b = pw.chromium.launch(channel="chrome", headless=True)
        for tag, w, h in [("desktop", 1366, 845), ("phone", 340, 660)]:
            if args.only and tag != args.only:
                continue
            a = App(b, args.port, out, w, h)
            if tag == "phone":
                a.page.emulate_media(color_scheme="dark")
            try:
                run(a, tag)
                print("PASS", tag, "handout: revision, old, pair, answer", flush=True)
            except Exception:
                a.page.screenshot(path=out / (tag + "-failure.png"))
                print(a.l("body").inner_text()[-800:], a.failures, flush=True)
                raise
            finally:
                a.exit()
        b.close()
