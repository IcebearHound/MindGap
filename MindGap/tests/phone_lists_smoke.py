"""Exercise the three list screens in disposable Chrome profiles on local Vite."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def seed(page, empty=False):
    # Replace only the synthetic examples in the test profile. Reload through
    # normal persistence so this works against both Vite and the built preview.
    page.evaluate("""empty => new Promise((ok, fail) => {
        const open = indexedDB.open('MindGap.Studio');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('meta', 'readwrite');
            tx.oncomplete = () => { db.close(); ok(); };
            tx.onabort = () => fail(tx.error);
            const store = tx.objectStore('meta');
            const request = store.get('active');
            request.onsuccess = () => {
                const record = request.result, w = record.workspace;
                if (innerWidth === 320) Object.assign(w.prefs, {font:'大字', theme:'dark'});
                if (empty) {
                    Object.assign(w, {active: '', events: [], lessons: []});
                } else {
                    const base = w.lessons[1];
                    const title = '模拟电子技术基础课程设计与综合实验报告' + 'LongTitle'.repeat(6);
                    for (let i = 0; i < 48; i++) {
                        const course = '工程电子 ' + i + ' · ' + title;
                        w.lessons.push({...base, course, title, id:'lab-' + i, sample: undefined,
                            cards:[{...base.cards[0], id:'card-' + i, sample:undefined,
                                topic:undefined, question:'解释这个现象：' + title}]});
                    }
                    Object.assign(w.events[0], {title, location:'综合教学实验楼北区 308 研讨室'});
                }
                record.revision++;
                store.put(record, 'active');
            };
        };
    })""", empty)
    page.reload()


def exercise(page, url, width, output):
    phone = width < 740
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
    page.goto(url, timeout=60000)
    page.locator(".cover-title").wait_for(timeout=35000)
    nav = page.locator(".bottom-nav" if phone else ".rail")
    header = page.locator(".page-heading")
    dialog = page.locator("dialog[open]").last
    tabs = page.locator(".list-tabs")

    def tap(name, area):
        area.get_by_role("button", name=name, exact=True).click()

    def check(name):
        page.evaluate("document.fonts.ready")
        if output:
            page.screenshot(path=output / f"{name}-{width}.png", animations="disabled")
        assert not errors, (name, errors)
        bad = page.locator(
            ".content,.list-page,.page-heading,.list-tabs,.calendar-controls,.sheet-content,"
            ".list-page button:not(.tt-grid button),dialog[open] button"
        ).evaluate_all("""nodes => nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
            .map(n => [n.className, n.innerText.slice(0,32), n.clientWidth, n.scrollWidth])""")
        assert not bad, (name, width, bad)
        if phone:
            assert header.evaluate("""h => {
                const title = h.querySelector('h1');
                const actions = h.querySelector('.heading-actions');
                return title.clientHeight <= parseFloat(getComputedStyle(title).lineHeight) + 1 &&
                    (!actions || actions.offsetTop <= title.offsetTop + 4);
            }"""), (name, width, "wrapped header")
            sizes = page.locator(".list-tabs button,.list-page .heading-actions button").evaluate_all(
                "nodes => nodes.filter(n=>n.offsetWidth).map(n=>[n.offsetWidth,n.offsetHeight])")
            assert all(min(size) >= 44 for size in sizes), (name, sizes)

    if width == 320:
        page.evaluate("Object.assign(document.documentElement.dataset, {scale:'large',theme:'dark'})")
    tap("课程" if phone else "课程资料", nav)
    check("library")
    tap("笔记", tabs)
    expect(page.locator(".lib-note")).to_have_count(4)
    tap("收藏", tabs)
    check("stars")
    tap("附件", tabs)
    check("files")

    tap("日程" if phone else "学习日程", nav)
    check("planner")
    if phone:
        for tool, target in [("日程互通", "导入 iCalendar"), ("提醒设置", "学习日程提醒")]:
            tap("日程工具", header)
            if tool == "日程互通":
                check("planner-tools")
            dialog.get_by_role("button", name=tool).click()
            expect(dialog).to_contain_text(target)
            tap("关闭", dialog)
            expect(page.locator("dialog[open]")).to_have_count(0)
    expect(page.locator(".agenda-item")).to_have_count(3)
    tap("下一周", page.locator(".calendar-controls"))
    expect(page.locator(".agenda-item")).to_have_count(0)
    tap("添加日程", header)
    check("new-event")
    dialog.get_by_label("标题", exact=True).fill("自习")
    tap("添加到日程", dialog)
    page.locator(".agenda-item").filter(has_text="自习").click()
    tap("标为完成", dialog)
    expect(page.locator(".agenda-item.finished")).to_have_count(1)
    tap("今天", page.locator(".calendar-controls"))
    tap("月", tabs)
    check("month")
    page.locator(".month button.now").click()
    tap("课表", tabs)
    check("table")
    page.locator(".tt-header[aria-current=date]").click()
    expect(dialog.locator(".agenda-item")).to_have_count(3)
    tap("关闭", dialog)
    page.locator(".tt-today .tt-slot").filter(has_text="10:00").click()
    expect(dialog.get_by_label("开始", exact=True)).to_have_value("10:00")
    tap("关闭", dialog)

    tap("复习", nav)
    check("review")
    tap("全部", tabs)
    expect(page.locator(".review-row")).to_have_count(4)
    check("all")
    tap("开始练习", page.locator(".review-hero"))
    dialog.locator(".answers button").filter(has_text="COUNT(DISTINCT book_id)").click()
    tap("提交答案", dialog)
    expect(dialog).to_contain_text("已独立答对")
    check("result")
    tap("关闭", dialog)
    tap("记录", tabs)
    expect(page.locator(".attempts .item-row")).to_have_count(1)
    check("history")

    if phone:
        seed(page)
        tap("课程", nav)
        expect(page.locator(".lecture-row")).to_have_count(42)
        check("many")
        tap("全部课程", page.locator(".lib-tools"))
        dialog.get_by_label("查找课程").fill("工程电子 47")
        check("picker")
        dialog.locator("button").filter(has_text="工程电子 47").click()
        expect(page.locator(".lecture-row")).to_have_count(1)
        check("selected")
        page.get_by_label("筛选列表").fill("不存在")
        expect(page.locator(".library-page .empty")).to_contain_text("未找到匹配内容")
        page.get_by_label("筛选列表").fill("")
        tap("置顶这节课", page.locator(".lecture-row"))
        tap("取消置顶", page.locator(".lecture-row"))
        tap("新建课堂", header)
        assert dialog.get_by_label("课程", exact=True).input_value().startswith("工程电子 47")
        tap("关闭", dialog)
        tap("日程", nav)
        check("long-event")
        tap("复习", nav)
        check("long-card")
        tap("复习卡", header)
        dialog.get_by_label("查找课程或课堂").fill("工程电子 47")
        expect(dialog.locator(".item-row")).to_have_count(1)
        dialog.locator(".item-row").click()
        dialog.locator(".item-row").first.click()
        expect(dialog).to_contain_text("工程电子 47")
        check("card-editor")
        tap("关闭", dialog)
        page.locator(".review-source").first.click()
        check("card-info")
        tap("开始练习", dialog)
        dialog.locator("textarea").fill("回忆要点")
        tap("翻开卡背", dialog)
        check("recall")
        tap("能独立解释", dialog)
        expect(dialog).to_contain_text("已记录你的自评")
        tap("关闭", dialog)
        seed(page, empty=True)
        for title in ["课程", "日程", "复习"]:
            tap(title, nav)
            check("empty-" + title)
        tap("前往课程", page.locator(".review-page"))
        expect(page.locator(".library-page")).to_contain_text("从第一节课开始")
    print("PASS", width, "library, week/month/timetable, practice", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        try:
            for width, height in [(390, 844), (320, 660), (360, 800), (1366, 900)]:
                page = browser.new_page(locale="zh-CN", viewport={"width": width, "height": height},
                                        has_touch=width < 740, is_mobile=width < 740, service_workers="block")
                try:
                    exercise(page, f"http://127.0.0.1:{args.port}/", width, args.output)
                finally:
                    page.close()
        finally:
            browser.close()
