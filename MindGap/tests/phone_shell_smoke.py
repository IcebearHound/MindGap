"""Touch shell, scroll ownership and both keyboard behaviours in isolated Chrome.

Run against vite preview: py -X utf8 tests/phone_shell_smoke.py --port 4177 --output test-results/phone-shell
"""
from __future__ import annotations

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


def fits(a, narrow=True):
    for selector in (".workspace", ".viewport", ".content", ".titlebar", ".sheet:not(.behind) .sheet-content"):
        el = a.l(selector)
        if el.is_visible():
            assert el.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), selector
    if not narrow:
        return
    # Both rows of navigation have to work even on a short phone in landscape.
    for selector in (".titlebar button:visible", ".bottom-nav button:visible"):
        boxes = a.l(selector).evaluate_all(
            """buttons => buttons.map(b => {
              const r = b.getBoundingClientRect();
              return [b.getAttribute('aria-label') || b.innerText, r.width, r.height, r.x, r.right, r.y, r.bottom]
            })""")
        assert len(boxes) == 5, (selector, boxes)
        for label, w, h, left, right, top, bottom in boxes:
            assert min(w, h) >= 43.9 and min(left, top) >= -.5 and (
                right <= a.page.viewport_size["width"] + .5 and bottom <= a.page.viewport_size["height"] + .5
            ), (label, boxes)
        vertical = selector.startswith(".bottom-nav") and a.page.viewport_size["width"] >= 568
        axis = 5 if vertical else 3
        ordered = sorted(boxes, key=lambda x: x[axis])
        assert all(left[axis+1] <= right[axis] + .5 for left, right in zip(ordered, ordered[1:])), boxes


def size(a, width, height):
    a.page.set_viewport_size({"width": width, "height": height})
    a.page.wait_for_timeout(160)


def home(a):
    p = a.page
    # Only fix the time of day; keep today's seeded sample on the current date.
    noon = p.evaluate("new Date(new Date().setHours(12, 15, 0, 0)).toISOString()")
    p.clock.set_fixed_time(noon)
    p.reload()
    expect(a.l(".today-agenda")).to_be_visible(timeout=35000)
    expect(a.l(".today-agenda .agenda-item").first).to_contain_text("查找算法实验")
    expect(a.l(".today-agenda .week-strip")).to_have_count(0)
    expect(a.l(".today-agenda .agenda-item").first).to_contain_text("下一项")
    ended = a.l(".today-agenda .agenda-item").last
    expect(ended).to_contain_text("时段已过")
    expect(ended).not_to_contain_text("已完成")
    a.shot("today-390")
    fits(a)
    a.b("查看本周").tap()
    days = a.l(".today-agenda .week-strip button")
    expect(days).to_have_count(7)
    today = a.l(".today-agenda button.now")
    days.nth(0 if not days.first.evaluate("b=>b.classList.contains('now')") else 1).tap()
    expect(a.b("本周日程")).to_be_visible()
    expect(a.b("返回今天")).to_be_visible()
    a.b("返回今天").tap()
    expect(a.l(".today-agenda .week-strip")).to_have_count(0)
    a.b("查看本周").tap()
    today.tap()
    a.b("收起本周").tap()
    a.l(".day-tabs").get_by_role("button", name=re.compile("待复习")).tap()
    expect(a.b("全部复习")).to_be_visible()
    a.shot("review-tab")
    a.b("日报", a.l(".day-tabs")).tap()
    expect(a.l(".story-main")).to_be_visible()
    a.l(".story-main").tap()
    expect(a.l(".digest-page")).to_be_visible()
    a.shot("digest-390")
    a.l(".back-phone").tap()
    a.b("新建或录音").tap()
    expect(a.l(".quick-start")).to_be_visible()
    a.shot("create-390")
    a.close()
    a.b("设备互联").tap()
    a.shot("link-390")
    a.close()
    a.b("更多功能").tap()
    a.shot("space-390")
    a.b("资料接力", a.top).tap()
    a.shot("transfer-390")
    fits(a)
    a.l(".back-phone").tap()
    a.b("对话地图", a.l(".home-tools")).tap()
    a.shot("map-390")
    fits(a)
    a.b("今日", a.l(".bottom-nav")).tap()
    a.b("更多功能").tap()
    a.b("学习画像", a.top).tap()
    a.shot("prefs-390")
    a.b("大字").tap()
    a.b("深色").tap()
    a.b("今日", a.l(".bottom-nav")).tap()
    for width, height in [(430, 932), (360, 740), (320, 568), (568, 320), (667, 375), (844, 390)]:
        size(a, width, height)
        a.shot(f"today-{width}")
        fits(a)
        tools = a.l(".home-tools button:visible")
        expect(tools).to_have_count(5)
        assert tools.evaluate_all("""buttons => buttons.every(b => {
            const r = b.getBoundingClientRect();
            return Math.min(r.width, r.height) >= 43.9 && r.left >= 0 &&
              r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5;
        })"""), width
    a.b("AI 日报", a.l(".home-tools")).tap()
    expect(a.l(".brief")).to_be_visible()
    fits(a, False)
    a.shot("daily-landscape")
    a.b("返回", a.l(".msg-top")).tap()
    expect(a.l(".today-agenda")).to_be_visible()
    size(a, 320, 568)
    assert a.l(".today-agenda .agenda-item").first.evaluate("""e =>
      e.getBoundingClientRect().bottom <= document.querySelector('.bottom-nav').getBoundingClientRect().top + 1""")
    a.b("更多功能").tap()
    for hint in ["拍照传电脑", "账号同步与备份"]:
        expect(a.top.get_by_text(hint, exact=True)).to_be_visible()
    a.shot("space-320")
    a.close()
    a.b("新建或录音").tap()
    a.shot("create-320")
    a.close()
    size(a, 1366, 820)
    expect(a.b("开始记课")).to_be_visible()
    expect(a.l(".day-tabs")).to_have_count(0)
    expect(a.l(".today-agenda .week-strip")).to_be_visible()
    a.shot("wide")
    fits(a, False)
    print("PASS home: quick start, schedule, practice, digest, files, map; 320–1366 and large dark", flush=True)


def check_keyboard(a, overlay):
    p = a.page
    a.b("记一笔", a.l(".home-tools")).tap()
    area = a.top.locator("textarea[data-focus]")
    expect(area).to_be_visible()
    assert not area.evaluate("e=>e===document.activeElement")
    area.tap()
    area.fill("键盘弹出后仍然可见的笔记")
    expect(a.l("html[data-typing]")).to_have_count(1)
    if overlay:
        # WebKit-style offset + keyboard: the layout viewport stays unchanged.
        p.evaluate("""() => {
          Object.defineProperties(visualViewport,{
            height:{value:332, configurable:true},offsetTop:{value:38,configurable:true}
          });
          visualViewport.dispatchEvent(new Event('resize'));
        }""")
        top, end = 38, 370
    else:
        size(a, 360, 320)
        top, end = 0, 320
    expect(a.l("html[data-keyboard]")).to_have_count(1)
    p.wait_for_timeout(270)
    r = a.top.locator(".sheet-in").bounding_box()
    box = area.bounding_box()
    floor = a.top.locator("header").evaluate("h=>h.getBoundingClientRect().bottom")
    assert top - 1 <= r["y"] and r["y"] + r["height"] <= end + 1, (r, top, end)
    save = a.b("保存笔记", a.top).bounding_box()
    assert floor - 1 <= box["y"] and box["y"] + box["height"] <= save["y"] + 1, (box, floor, end, save)
    assert save["y"] + save["height"] <= end + 1 and save["height"] >= 44, save
    assert area.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)") >= 16
    assert a.l(".bottom-nav").is_hidden()
    a.shot("keyboard-pan" if overlay else "keyboard-resize")
    if overlay:
        p.evaluate("""() => {
          delete visualViewport.height;
          delete visualViewport.offsetTop;
          visualViewport.dispatchEvent(new Event('resize'));
        }""")
        expect(a.l("html[data-keyboard]")).to_have_count(0)
    expect(area).to_have_value("键盘弹出后仍然可见的笔记")
    # A single tap must also work before the user dismisses the keyboard.
    a.b("保存笔记", a.top).tap()
    if not overlay:
        size(a, 360, 740)
    expect(a.top).to_have_count(0)
    expect(a.l("html[data-typing]")).to_have_count(0)
    fits(a)
    a.b("搜索全部资料").tap()
    a.top.locator(".input-search input").fill("弹出后仍然")
    expect(a.top).to_contain_text("键盘弹出后仍然可见的笔记")
    a.close()
    print("PASS keyboard:", "visual pan" if overlay else "resize", "→ save → search", flush=True)


def insets(a):
    a.page.add_style_tag(content=":root{--safe-top:38px;--safe-left:7px;--safe-right:7px;--safe-bottom:25px}")
    a.shot("insets")
    fits(a)
    nav = a.l(".bottom-nav button").first.bounding_box()
    assert nav["y"] + nav["height"] <= 740 - 24
    assert a.l(".titlebar").bounding_box()["y"] >= 37
    a.b("更多功能").tap()
    a.shot("insets-menu")
    rect = a.top.locator(".sheet-in").bounding_box()
    assert rect["x"] >= 6 and rect["x"] + rect["width"] <= 354 and rect["y"] >= 37, rect
    a.close()
    print("PASS simulated safe edges", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--case", choices=["home", "pan", "resize", "insets"], action="append")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        for name in (args.case or ["home", "pan", "resize", "insets"]):
            app = App(browser, args.port, args.output, 390 if name=="home" else 360, 844 if name=="home" else 740)
            try:
                if name == "home":
                    home(app)
                elif name == "insets":
                    insets(app)
                else:
                    check_keyboard(app, name == "pan")
                assert not app.failures, app.failures
            except Exception:
                if args.output:
                    app.page.screenshot(path=args.output / f"issue-{name}.png", animations="disabled")
                raise
            finally:
                app.exit()
        browser.close()
