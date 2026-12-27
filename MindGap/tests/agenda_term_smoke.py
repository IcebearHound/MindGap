"""Exercise the local Vite UI in an isolated Chrome profile using synthetic dates."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(browser, url, folder, width):
    phone = width < 740
    page = browser.new_page(
        locale="zh-CN", viewport={"width": width, "height": 844 if phone else 940},
        is_mobile=phone, has_touch=phone, service_workers="block",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
    page.goto(url)
    page.locator(".cover-title").wait_for(timeout=60000)
    dialog = page.locator("dialog[open]").last

    def click(name):
        dialog.get_by_role("button", name=name, exact=True).click()

    def field(label):
        if label in ("重复", "上课日"):
            return dialog.get_by_role("combobox", name=label, exact=True)
        return dialog.get_by_label(label, exact=True)

    def snapshot(name):
        page.wait_for_timeout(300)
        assert page.evaluate("document.body.scrollWidth <= innerWidth + 1")
        assert dialog.evaluate("""d => [...d.querySelectorAll('.sheet-content,.term-fields,.term-range,.term-list,.term-list label,.form-actions')].every(
            n => n.scrollWidth <= n.clientWidth + 1)""")
        if folder:
            page.screenshot(path=folder / f"{name}-{width}.png")

    def start():
        page.get_by_role("button", name="添加日程", exact=True).first.click()

    def notice():
        if phone:
            page.get_by_role("button", name="日程工具", exact=True).click()
            dialog.get_by_role("button", name="识别日程通知").click()
        else:
            page.get_by_role("button", name="识别日程通知", exact=True).click()
        dialog.locator("textarea").fill("课程：计算机网络\n第2–16周（双周） 周二第3、4节\n地点：明德楼 A203")
        click("识别并核对")
        expect(field("标题")).to_have_value("计算机网络")
        expect(field("日期")).to_have_value("")
        click("按教学周排课")
        for label, value in [("第 1 周的周一", ""), ("上课时间", ""), ("下课时间", ""),
                             ("起始周", "2"), ("结束周", "16"), ("上课日", "2")]:
            expect(field(label)).to_have_value(value)
        expect(dialog.get_by_role("button", name="双周")).to_have_attribute("aria-pressed", "true")
        field("第 1 周的周一").fill("2027-03-01")
        field("上课时间").fill("10:00")
        field("下课时间").fill("11:40")

    def verify_dates(expected):
        # Check the completed write in this isolated profile; importing a module
        # by a static URL can create a second empty store during Vite hot reload.
        page.wait_for_function("""expected => new Promise((resolve, reject) => {
            const open = indexedDB.open('MindGap.Studio');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
                const db = open.result;
                const read = db.transaction('meta').objectStore('meta').get('active');
                db.close();
                read.onerror = () => reject(read.error);
                read.onsuccess = () => {
                    const items = read.result.workspace.events.filter(e => !e.sample);
                    const days = items.filter(e => e.title === '计算机网络').map(e => e.date).sort();
                    resolve(items.length === expected.length + 1 &&
                        items.some(e => e.title === '英语口试' && e.date === '2027-03-23') &&
                        JSON.stringify(days) === JSON.stringify(expected));
                };
            };
        })""", arg=expected, timeout=5000, polling=100)

    page.get_by_role("button", name="日程" if phone else "学习日程", exact=True).click()
    if width == 320:
        page.evaluate("""() => Object.assign(document.documentElement.dataset, {theme:'dark',scale:'large'})""")
    start()
    expect(field("开始")).to_have_value("08:00")
    field("标题").fill("英语口试")
    field("日期").fill("2027-03-23")
    click("按教学周排课")
    expect(field("上课时间")).to_have_value("")
    field("第 1 周的周一").fill("2027-03-01")
    field("上课日").select_option("2")
    field("起始周").fill("2")
    field("结束周").fill("6")
    click("单周")
    field("上课时间").fill("09:50")
    field("下课时间").fill("10:45")
    dialog.locator(".sheet-content").evaluate("e => e.scrollTop = 0")
    snapshot("term-manual")
    click("核对上课日期")
    expect(dialog.locator(".term-list label")).to_have_count(2)
    expect(dialog.locator(".term-range")).to_contain_text("2027-03-16")
    expect(dialog.locator(".term-range")).to_contain_text("2027-03-30")
    click("返回调整")
    click("改用具体日期")
    expect(field("日期")).to_have_value("2027-03-23")
    expect(field("开始")).to_have_value("08:00")
    expect(field("重复")).to_have_value("1")
    field("开始").fill("09:50")
    field("结束").fill("10:45")
    click("添加到日程")
    expect(page.locator("dialog[open]")).to_have_count(0)
    notice()
    field("第 1 周的周一").fill("2027-03-02")
    click("核对上课日期")
    expect(dialog).to_contain_text("请选择校历第 1 周的周一")
    field("第 1 周的周一").fill("2027-03-01")
    field("下课时间").fill("09:40")
    click("核对上课日期")
    expect(dialog).to_contain_text("下课应晚于上课")
    field("下课时间").fill("11:40")
    click("核对上课日期")
    expect(dialog.locator(".term-list label")).to_have_count(8)
    expect(dialog.get_by_role("checkbox", name="第 4 周", exact=False)).to_be_disabled()
    expect(dialog).to_contain_text("冲突 · 英语口试")
    click("返回调整")
    verify_dates([])
    dialog.locator(".term-fields").scroll_into_view_if_needed()
    snapshot("term-fields")
    click("核对上课日期")
    click("全不选")
    expect(dialog.get_by_role("button", name="添加 0 次日程")).to_be_disabled()
    click("全选")
    dialog.get_by_role("checkbox", name="第 2 周", exact=False).uncheck()
    expect(dialog.locator(".term-range")).to_contain_text("2027-04-06")
    dialog.get_by_role("checkbox", name="第 2 周", exact=False).check()
    dialog.get_by_role("checkbox", name="第 10 周", exact=False).uncheck()
    click("返回调整")
    click("核对上课日期")
    expect(dialog.get_by_role("checkbox", name="第 10 周", exact=False)).not_to_be_checked()
    expect(dialog.locator(".term-range")).to_contain_text("2027-03-09")
    expect(dialog.locator(".term-range")).to_contain_text("2027-06-15")
    expect(dialog.locator(".term-action")).to_contain_text("已跳过 2 次")
    snapshot("term-review")
    click("添加 6 次日程")
    expect(page.locator("dialog[open]")).to_have_count(0)
    expect(page.locator(".planner .agenda").first).to_contain_text("计算机网络")
    expected = ["2027-03-09", "2027-04-06", "2027-04-20", "2027-05-18", "2027-06-01", "2027-06-15"]
    verify_dates(expected)
    page.reload()
    page.locator(".cover-title").wait_for()
    verify_dates(expected)
    page.get_by_role("button", name="日程" if phone else "学习日程", exact=True).click()
    notice()
    click("核对上课日期")
    expect(dialog.locator(".term-list :disabled")).to_have_count(7)
    expect(dialog.get_by_text("已安排", exact=True)).to_have_count(6)
    expect(dialog.get_by_role("button", name="添加 0 次日程")).to_be_disabled()
    expect(dialog.locator(".term-action")).to_contain_text("请勾选要补排的周次")
    verify_dates(expected)
    assert not errors, errors
    page.close()
    print("PASS", width, "notice, term, errors, conflict, skipped holiday, persistence, duplicates", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        try:
            for width in [390, 320, 1440]:
                exercise(browser, f"http://127.0.0.1:{args.port}/", args.output, width)
        finally:
            browser.close()
