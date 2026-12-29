"""Real packaged PWA shortcuts on the project subdirectory. No user media or accounts."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from pwa_upgrade import Build, local_site, button, dialog, wait_for_control
from window_support import await_check, check as check_window


INSPECT = """(() => {
  if (location.protocol !== 'http:') return;
  window.plays = window.mic = 0;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function(...args) {
    plays++;
    return play.apply(this,args);
  };
  navigator.mediaDevices.getUserMedia = async () => { mic++; throw Error('Unexpected permission request'); };
  window.home = false;
  new MutationObserver(rows => {
    for (const row of rows) for (const node of row.addedNodes)
      if (node.nodeType === 1 && (node.matches('.cover-title') || node.querySelector('.cover-title'))) home = true;
  }).observe(document,{childList:true,subtree:true});
})();"""


def check(page, args, name):
    assert not page.evaluate("mic || plays"), name
    assert not page.locator(".save-warning").count(), name
    check_window(page, args, name)


def screen(p, key):
    if key == "resume":
        p.locator(".lesson-head").wait_for()
        expect(p.locator(".play-clock b").first).to_have_text("00:26")
        assert not p.evaluate("home")
    elif key == "record":
        expect(dialog(p)).to_contain_text("我已获得本次录音所需的同意")
        expect(dialog(p).get_by_role("checkbox")).not_to_be_checked()
        assert dialog(p).get_by_role("checkbox").evaluate("e => e.required")
    elif key == "review":
        p.locator(".review-page").wait_for()
        assert not p.evaluate("home")
    else:
        p.locator(".cover-title").wait_for()
        assert not p.locator("dialog[open]").count()
    assert not p.evaluate("plays || mic || location.hash")


def cold(context, url, key, args, offline=False):
    p = context.new_page()
    res = p.goto(url + "#open/" + key, wait_until="domcontentloaded")
    assert res and res.ok and (not offline or res.from_service_worker)
    screen(p, key)
    if key == "resume":
        button(p, "播放").wait_for()
        assert not p.locator(".playback .error-line").count()
    case = ("offline-" if offline else "start-") + key
    check(p, args, case)
    if key == "record":
        button(dialog(p), "建课并录音").click()
        assert not p.evaluate("mic")
        expect(dialog(p)).to_be_visible()
    assert p.url == url
    p.reload()
    screen(p, "today")
    p.close()


def exercise(browser, build, args):
    errors = []
    with browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 840}) as context:
        context.set_default_timeout(20000)
        context.add_init_script(INSPECT)
        context.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
        with local_site(build) as site:
            url = site.url
            context.on("request", lambda r: errors.append("Unexpected request " + r.url)
                       if r.url.startswith(("http:", "https:")) and not r.url.startswith(url) else None)
            p = context.new_page()
            p.goto(url)
            screen(p, "today")
            wait_for_control(p)
            names = json.loads(build.files["manifest.webmanifest"].read_text("utf8"))["shortcuts"]
            keys = [s["url"].split("#open/")[-1] for s in names]
            assert keys == ["resume", "record", "review"]
            for key in keys:
                cold(context, url, key, args)
                print("PASS cold, one-shot, quiet", key, flush=True)
            warm(p, args)
            p.close()
        context.set_offline(True)
        for key in keys:
            cold(context, url, key, args, offline=True)
            print("PASS offline, no server, no replay", key, flush=True)
        assert not errors, errors
        assert "reading-android.png" not in build.requests

def warm(p, args):
    def trigger(key):
        p.evaluate("key => { location.hash = 'open/' + key; }", key)
        await_check(p, "!location.hash")
        assert not p.evaluate("mic || plays")

    # A loose text fragment never starts recording or navigation.
    p.evaluate("location.hash = 'open/record?now=1'")
    p.wait_for_timeout(150)
    assert not p.locator("dialog[open]").count()
    p.keyboard.press("Control+k")
    choices = p.locator(".lookup-launch button")
    query = dialog(p).get_by_role("searchbox")
    expect(query).to_be_focused()
    expect(choices).to_have_count(3)
    expect(choices.first).to_contain_text("P3 · 00:26")
    for w, h in [(1366, 840), (760, 290), (390, 844), (320, 568)]:
        p.set_viewport_size({"width":w, "height":h})
        p.wait_for_timeout(220)
        expect(choices).to_have_count(3)
        fits = choices.evaluate_all("""els => els.every(el => el.clientHeight >= 42 &&
           el.scrollWidth <= el.clientWidth + 1 &&
           el.scrollHeight <= el.clientHeight + 1 &&
           el.getBoundingClientRect().right <= innerWidth)""")
        assert fits, (w, h)
        check(p, args, f"quick-{w}")
    p.set_viewport_size({"width":1366, "height":840})
    query.fill("COUNT")
    expect(choices).to_have_count(0)
    p.locator(".lookup-types button").first.wait_for()
    query.fill("")
    expect(choices).to_have_count(3)
    for key, index in [("ArrowDown", 0), ("ArrowRight", 1), ("ArrowRight", 2),
                       ("ArrowLeft", 1), ("ArrowUp", 0)]:
        p.keyboard.press(key)
        expect(choices.nth(index)).to_be_focused()
    p.keyboard.press("Enter")
    expect(p.locator(".play-clock b")).to_have_text("00:26")
    button(p, "记一笔").click()
    draft = dialog(p).locator("textarea").first
    draft.fill("尚未保存的笔记")
    trigger("review")
    expect(draft).to_have_value("尚未保存的笔记")
    expect(dialog(p).locator(".toast")).to_contain_text("已保留")
    check(p, args, "kept-edit")
    button(dialog(p), "保存笔记").click()
    expect(p.locator(".page-notes")).to_contain_text("尚未保存的笔记")
    trigger("review")
    expect(p.locator(".lesson-head")).to_be_visible()
    button(p.locator(".toast"), "复习").click()
    expect(p.locator(".review-page")).to_be_visible()
    p.keyboard.press("Control+k")
    choices.nth(1).click()
    screen(p, "record")
    dialog(p).locator("input[name=title]").fill("尚未提交")
    trigger("resume")
    expect(dialog(p).locator("input[name=title]")).to_have_value("尚未提交")
    check(p, args, "kept-class")
    print("PASS shortcuts, search, arrows, keyboard, unsaved form and note, guarded navigation", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=Path("dist"))
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--axe", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as w:
        browser = w.chromium.launch(channel=args.channel, args=[
            "--use-fake-device-for-media-stream", "--no-proxy-server", "--disable-background-networking",
        ])
        try:
            exercise(browser, Build(args.dist, "qa"), args)
        finally:
            browser.close()
