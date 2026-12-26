"""Open the local prototype in a temporary Chrome profile, without a model or a real microphone."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1300, "height": 905})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto((ROOT / "index.html").as_uri())
    dialog = page.locator("dialog")
    rail = page.locator(".rail")

    def click(action, key=None, scope=None):
        if scope is None:
            scope = dialog if dialog.is_visible() else page
        attr = "" if key is None else f'[data-k="{key}"]'
        scope.locator(f'[data-a="{action}"]{attr}:visible').first.click()

    def submit():
        dialog.locator('button[type="submit"]').click()

    def nav(section):
        click("nav", section, page.locator("nav"))

    click("note", "n3", page.locator(".marks"))
    click("term", "去重")
    click("returnContext")
    expect(dialog).to_contain_text("课堂照片")
    click("seek", 36)
    page.wait_for_function("document.querySelector('audio').currentTime > 36.05")
    click("play")
    click("ask")
    question = "为什么重修要去重？"
    dialog.locator('[name="q"]').fill(question)
    click("questionProfile")
    dialog.locator('[name="style"]').select_option("推导")
    dialog.locator('[name="depth"]').select_option("详细")
    submit()
    expect(dialog.locator('[name="q"]')).to_have_value(question)
    submit()
    expect(dialog).to_contain_text("推导 · 详细")
    click("follow")
    submit()
    click("nav", "map")
    expect(page.locator(".node")).to_have_count(5)

    nav("review")
    click("page", 3)
    click("reveal")
    expect(rail).to_have_count(0)
    page.locator("#draft").fill("没选课的同学仍有一行。")
    click("checkRecall")
    expect(rail).to_contain_text("仍有一行")
    click("quiz")
    dialog.locator("input").first.check()
    submit()
    click("planRetry")
    expect(dialog.locator('[name="title"]')).to_have_value("复习 · 重修一门课，该怎么数？")
    submit()
    nav("daily")
    click("retry")
    expect(page.locator(".slide h2")).to_contain_text("重修一门课")
    page.reload()
    nav("daily")
    click("archive")
    expect(dialog).to_contain_text("自测：答对 0/1")
    click("close")
    page.set_viewport_size({"width": 390, "height": 844})
    nav("class")
    expect(page.locator(".marks")).to_be_visible()
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
    print("PASS: timeline, profile, branches, recall, retry page, daily archive and mobile layout")
