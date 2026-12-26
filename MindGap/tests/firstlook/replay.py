"""只通过浏览器界面重放两份讲义。输出到新目录，不覆盖首测结果。"""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


HERE = Path(__file__).resolve().parent
ROOT = "http://127.0.0.1:4197/"
DECKS = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def only_local(route):
    uri = urlsplit(route.request.url)
    if uri.scheme in ("https", "http") and uri.netloc != urlsplit(ROOT).netloc:
        route.abort()
    else:
        route.continue_()


class Walk:
    def __init__(self, page, out, records):
        self.page = page
        self.out = out
        self.records = records

    def panel(self, case):
        if case["open"] is None:
            return self.page.locator("dialog[open]").first
        return self.page.get_by_role("tabpanel")

    def button(self, label):
        return self.page.get_by_role("button", name=label, exact=True).first

    def shot(self, label):
        self.page.wait_for_timeout(450)
        self.page.screenshot(path=self.out / f"{label}.png", animations="disabled")

    def enter(self, deck):
        self.page.set_default_timeout(120000)
        self.page.context.route("**/*", only_local)
        self.page.goto(ROOT, timeout=150000)
        with self.page.expect_file_chooser() as chooser:
            self.page.locator(".home-tools").get_by_role("button", name="导入课件").click()
        chooser.value.set_files(HERE / deck["file"])
        self.button("进入课堂").click()
        self.page.locator(".lesson-head").wait_for()
        self.page.get_by_role("tab", name="AI 讲解").click()

    def current(self):
        return int(self.page.locator(".page-rocker").inner_text().split("/")[0])

    def move_to(self, number):
        delta = number - self.current()
        for _ in range(abs(delta)):
            self.button("下一页" if delta > 0 else "上一页").click()
        assert self.current() == number

    def open_history(self, case, record):
        self.page.get_by_role("tab", name="AI 讲解").click()
        if self.button("新提问").is_visible():
            self.button("新提问").click()
        self.move_to(record["page"])
        self.page.get_by_role("button", name=case["ask"]).first.click()
        panel = self.page.locator("dialog[open]").last
        panel.locator(".prompt-box").wait_for()
        return panel

    @staticmethod
    def expand(panel):
        summary = panel.locator(".citations details:not([open]) summary")
        if summary.is_visible():
            summary.click()

    def save(self):
        text = json.dumps(self.records, ensure_ascii=False, indent=2)
        (self.out / "observed.json").write_text(text + "\n", encoding="utf-8")

    def capture(self, case):
        code = case["id"]
        panel = self.panel(case)
        panel.locator(".prompt-box").wait_for(timeout=300000)
        panel.get_by_role("button", name="追问", exact=True).wait_for(timeout=300000)
        assert panel.locator(".prompt-box").inner_text() == case["ask"]
        self.expand(panel)
        self.shot(code)
        cites = panel.locator(".citations button")
        record = dict(id=code, page=self.current(),
                      mode=panel.locator(".answer-head").inner_text(),
                      answer="\n".join(panel.locator(".rich.live").all_inner_texts()),
                      citations=[{"display": item} for item in cites.all_inner_texts()])
        self.records["cases"].append(record)
        self.save()
        print(code, record["answer"], flush=True)
        return record

    def ask(self, case):
        if case["open"] is None:
            self.button("追问").click()
        else:
            if self.button("新提问").is_visible():
                self.button("新提问").click()
            self.move_to(case["open"])
        self.page.get_by_role("textbox", name="你的问题").fill(case["ask"])
        self.button("发送问题").click()
        return self.capture(case)

    def check(self, case, record, from_history=False):
        """先读核对弹窗，再点回课件；整页高亮最后看截图判读。"""
        for i, citation in enumerate(record["citations"]):
            panel = (self.open_history(case, record) if i or from_history
                     else self.panel(case))
            self.expand(panel)
            cite = panel.locator(".citations button").nth(i)
            assert cite.inner_text() == citation["display"]
            cite.click()
            dialog = self.page.get_by_role("dialog", name="核对原文")
            dialog.wait_for()
            label = f"{case['id']}-{i + 1}"
            self.shot(label)
            citation["preview"] = int(re.search(r"P(\d+)", dialog.inner_text())[1])
            citation["mark"] = "".join(dialog.locator("mark").all_inner_texts())
            dialog.get_by_role("button", name="回到课件").click()
            self.shot(label + "-lecture")
            citation["landed"] = self.current()
            self.save()
        if not record["citations"] and case["open"] is None:
            self.page.locator("dialog[open]").last.get_by_role("button", name="关闭").click()
        self.page.get_by_role("tab", name="AI 讲解").click()

    def run(self, cases):
        parent, follow, *rest = cases
        first = self.ask(parent)
        second = self.ask(follow)
        self.check(follow, second)
        self.check(parent, first, from_history=True)
        for case in rest:
            record = self.ask(case)
            self.check(case, record)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="新建临时目录，存放截图和原答")
    out = parser.parse_args().out
    out.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(
            channel="chrome", headless=True, timeout=150000,
            args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
        )
        records = {"started": now(), "browser": browser.version, "cases": []}
        for deck in DECKS:
            page = browser.new_page(locale="zh-CN", viewport={"width": 1400, "height": 940})
            walk = Walk(page, out, records)
            walk.enter(deck)
            walk.run(deck["cases"])
            page.context.close()
        browser.close()


if __name__ == "__main__":
    main()
