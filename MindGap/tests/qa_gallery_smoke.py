"""Open the release gallery offline, switch builds and recover every original lesson."""

import argparse
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SUITES = ("trial", "holdout", "fieldcheck", "scope", "transfer")


def sources():
    return {
        (suite, lesson.name): lesson
        for suite in SUITES
        for lesson in (ROOT / "tests" / ("scope/transfer" if suite == "transfer" else suite + "/inputs")).glob("*.md")
    }


def check(browser, args, width):
    page = browser.new_page(
        locale="zh-CN",
        viewport={"width": width, "height": 840},
        is_mobile=width < 500,
        has_touch=width < 500,
        accept_downloads=True,
        offline=True,
    )
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda r: errors.append(r.url[:80]) if r.url.startswith(("http:", "https:")) else None)
    page.set_default_timeout(6000)
    page.goto(args.file.resolve().as_uri() + "#trial-D1")
    loc = page.locator
    expect(loc("#badge")).to_have_text("D1")
    data = json.loads(loc("#records").text_content())
    release = re.search(
        r'name="mindgap-release" content="([0-9a-f]{24})"', (args.build / "index.html").read_text("utf-8")
    )
    assert release and data["builds"] == ["018fddfb1b9b60806b3a1e5e", release[1]]
    version = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
    assert data["current"] == version and version in page.title()
    expect(loc("#after-version")).to_have_text(version)
    expect(loc(".pair .version h2").last).to_contain_text(version)
    loc("#guide").focus()
    page.keyboard.press("Enter")
    expect(loc("#content")).to_be_focused()
    assert loc("#content").evaluate("el => el.scrollTop === 0")
    if loc("#content").evaluate("el => el.scrollHeight > el.clientHeight"):
        page.keyboard.press("PageDown")
        expect(loc("#content")).not_to_have_js_property("scrollTop", 0)
    page.keyboard.press("Escape")
    expect(loc("#guide")).to_be_focused()
    items = data["items"]
    answerable = [q for q in items if q["evidence"]]
    assert (len(items), len(answerable), len(data["courses"])) == (102, 86, 17)
    assert data["previous"] == {"version": "0.12.0", "build": "c507920cdbcbb101f33b3be4"}
    expect(loc("#before-version")).to_have_text("0.12.0")
    expect(loc(".pair code").first).to_have_text(data["previous"]["build"])
    prior = sum(all(q["prior"]["hits"]) for q in answerable)
    expect(loc("#before")).to_have_text(f"{prior}/{len(answerable)}")
    loc("#first").click()
    expect(loc("#before-version")).to_have_text("0.9.1")
    for index, field in enumerate(("#before", "#after")):
        hits = sum(all(q["pair"][index]["hits"]) for q in answerable)
        expect(loc(field)).to_have_text(f"{hits}/{len(answerable)}")
        expect(loc(".pair code").nth(index)).to_have_text(data["builds"][index])

    def no_overflow():
        assert page.evaluate("""() => [document.documentElement, document.body, ...document.querySelectorAll(
            'main, .workspace, article, dialog[open], dialog[open] #content')].every(
            el=>el.scrollWidth<=el.clientWidth+1)"""), width

    no_overflow()
    loc("#recent").click()
    expect(loc("#before-version")).to_have_text("0.12.0")
    expect(loc(".pair code").first).to_have_text(data["previous"]["build"])
    expect(loc("#before")).to_have_text(f"{prior}/{len(answerable)}")
    expect(loc("#badge")).to_have_text("D1")
    loc(".pair .foot").last.get_by_role("button", name="回查记录").click()
    expect(loc("#modal-title")).to_contain_text("新版")
    expect(loc("#modal-title")).to_contain_text(version)
    expect(loc("#content")).to_be_focused()
    row = loc("#modal .click").filter(has=loc("blockquote")).first
    quote = row.locator("blockquote").first.inner_text()
    row.get_by_role("button", name="读这页").click()
    expect(loc("#modal .actual mark").first).to_be_visible()
    assert quote in loc("#modal .actual").inner_text()
    no_overflow()
    loc("#modal .back").click()
    expect(loc("#modal-title")).to_contain_text("回到课件后的高亮")
    loc("#modal .close").click()

    if loc("#open-list").is_visible():
        loc("#open-list").click()
    loc('[data-scope="missing"]').click()
    expect(loc("#questions button")).to_have_count(16)
    loc('[data-scope="different"]').click()
    changes = sum(q["prior"]["hits"] != q["pair"][1]["hits"] or
                  ("资料不足" in q["prior"]["mode"]) != ("资料不足" in q["pair"][1]["mode"]) or
                  bool(q["prior"]["refs"]) != bool(q["pair"][1]["refs"]) for q in items)
    expect(loc("#questions button")).to_have_count(changes)
    loc("#item-scope-N18").click()
    expect(loc("#prompt")).to_have_text("每位读者最多可以同时借几本书？")
    expect(loc(".pair .text").first).to_contain_text("一天借两本")
    expect(loc(".pair .text").last).to_contain_text("上限")
    expect(loc(".pair .foot").last).to_contain_text("未列出处")
    no_overflow()
    if args.output:
        page.screenshot(path=args.output / f"limits-{width}.png", animations="disabled")
    loc(".pair .foot").first.get_by_role("button", name="回查记录").click()
    expect(loc("#modal-title")).to_contain_text("0.12.0")
    expect(loc("#modal .click").first).to_contain_text("一天借两本")
    loc("#modal .close").click()
    if loc("#open-list").is_visible():
        loc("#open-list").click()
    loc('[data-scope="all"]').click()
    loc("#search").fill("fieldcheck-D1")
    expect(loc("#questions button")).to_have_count(1)
    loc("#questions button").click()
    expect(loc("#catalog")).not_to_be_visible()
    assert page.url.endswith("#fieldcheck-D1")
    no_overflow()
    if args.output:
        page.screenshot(path=args.output / f"gallery-{width}.png", animations="disabled")

    if width > 1000:
        loc("#search").fill("")
        files = sources()
        done = set()
        with TemporaryDirectory() as tmp:
            for q in items:
                c = q["course"]
                if c in done:
                    continue
                loc("#subject").select_option(str(c))
                deck = data["courses"][c]
                original = files[(q["key"].split("-")[0], deck["file"])]
                print("Download", c + 1, original.name, flush=True)
                with page.expect_download() as save:
                    loc(".actions .download").click()
                download = save.value
                assert download.suggested_filename == original.name
                target = Path(tmp) / original.name
                download.save_as(target)
                assert target.read_bytes() == original.read_bytes()
                # Pace individual clicks like a reader, not a burst of downloads.
                page.wait_for_timeout(350)
                done.add(c)
        assert len(done) == 17
        print("PASS all 17 offline Markdown downloads match the test lessons")
    assert not errors, errors
    print("PASS", width, "three builds, totals, replay, missing-source and change filters, deep links")
    page.context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=ROOT.parent / ".work/gallery/问答实测.html")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--build", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel)
        try:
            for width in (1366, 390, 320):
                check(browser, args, width)
        finally:
            browser.close()
