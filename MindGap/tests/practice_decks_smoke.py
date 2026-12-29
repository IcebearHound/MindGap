"""Fresh Chrome profiles on local Vite. Personal and built-in cards must not share a queue."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from gap_smoke import snapshot


SLIDES = Path(__file__).resolve().parents[2] / "release" / "演示材料" / "数据库系统·聚合与分组.md"


def imported(a):
    home = a.l(".today-review")
    hero = a.l(".review-hero")
    decks = a.l('[aria-label="复习卡来源"]')
    tabs = a.l('[aria-label="复习队列"]')
    def show_review():
        a.l(".day-tabs button").filter(has_text="待复习").click()
        expect(home).to_be_visible()

    # First run has a working sample queue, not just an empty landing page.
    show_review()
    expect(home.locator(".review-row")).to_have_count(2)
    a.tap("复习")
    expect(hero).to_contain_text("2 张示例卡")
    a.tap("开始练习", hero)
    expect(a.top).to_contain_text("示例卡 · 客观题练习")
    a.close()
    a.tap("今日")
    a.pick("导入课件", SLIDES, a.l(".home-tools"))
    a.tap("数据库系统", a.top)
    a.tap("进入课堂", a.top)
    a.l(".lesson-head").wait_for()
    a.tap("返回")
    show_review()
    expect(home.locator(".review-row")).to_have_count(0)
    expect(home).to_contain_text("还没有自己的复习卡")
    a.tap("从课件出题", home)
    expect(a.top).to_contain_text(SLIDES.stem)
    a.close()
    a.tap("复习")
    expect(hero).to_contain_text("0 张复习卡")
    expect(a.b("我的卡", decks)).to_have_attribute("aria-pressed", "true")
    a.tap("全部", a.l(".question-panel"))
    expect(a.top).to_contain_text("没有待解决的疑问")
    a.close()
    a.tap("从课件出题")
    a.top.locator(".item-row").filter(has_text=SLIDES.stem).click()
    a.top.locator(".suggested").filter(has_text="P3").filter(has_text="客观题").first.locator("input").check()
    a.tap("加入复习 · 1", a.top)
    card, = snapshot(a)["cards"]
    assert not card.get("sample") and card["page"] == 2
    expect(hero).to_contain_text("1 张复习卡")
    expect(a.l(".review-row")).to_have_count(1)
    a.tap("今日")
    show_review()
    expect(home.locator(".review-row")).to_have_count(1)
    expect(home).not_to_contain_text("示例卡")
    a.tap("复习")
    a.shot("phone-mine")
    a.tap("开始练习", hero)
    expect(a.top).not_to_contain_text("示例卡")
    a.top.locator(".answers button").nth(card["derived"]["key"]).click()
    a.tap("提交答案", a.top)
    expect(a.top).to_contain_text("已独立答对")
    expect(a.top).not_to_contain_text("练下一张")
    a.shot("phone-finish")
    a.tap("完成", a.top)
    expect(hero).to_contain_text("0 张复习卡")
    expect(hero.locator(".stat-block b")).to_have_text(["1", "0", "0"])
    personal = snapshot(a)

    # The same course name and page number must not blur card provenance.
    a.tap("示例卡", decks)
    expect(hero).to_contain_text("2 张示例卡")
    expect(hero.locator(".stat-block b")).to_have_text(["0", "0", "0"])
    a.tap("开始练习", hero)
    expect(a.top).to_contain_text("示例卡 · 客观题练习")
    a.top.locator(".answers button").filter(has_text="COUNT(DISTINCT book_id)").click()
    a.tap("提交答案", a.top)
    expect(a.top).to_contain_text("回到示例课")
    a.tap("练下一张", a.top)
    expect(a.top).to_contain_text("示例卡 · 客观题练习")
    expect(a.top).to_contain_text("高等数学")
    a.close()
    a.tap("全部", tabs)
    expect(a.l(".review-row")).to_have_count(4)
    expect(a.l(".review-row").filter(has_text="计数之前")).to_contain_text("示例卡")
    a.tap("记录", tabs)
    expect(a.l(".attempts")).to_contain_text("示例卡")
    a.shot("phone-example-record")
    a.tap("我的卡", decks)
    expect(a.l(".attempts")).not_to_contain_text("示例卡")
    expect(a.l(".attempts .item-row")).to_have_count(1)
    assert snapshot(a) == personal
    a.tap("今日")
    show_review()
    expect(home.locator(".review-row")).to_have_count(0)
    expect(a.l(".cover-body")).not_to_contain_text("示例")
    summary = "练习 2 次，含示例卡 1 次（独立答对 1 次）"
    a.tap("日报", a.l(".day-tabs"))
    expect(a.l(".story-main")).to_contain_text(summary)
    a.tap("查看今日记录")
    expect(a.l(".story")).to_contain_text(summary)
    expect(a.l(".story")).to_contain_text(card["question"][:15])
    expect(a.l(".digest-week")).to_contain_text(summary)
    expect(a.l(".digest-sources .item-row").first).to_contain_text("示例卡")
    a.tap("归档日报")
    expect(a.l(".story-tag")).to_contain_text("已归档")
    expect(a.l(".story")).to_contain_text(summary)
    a.l(".toast").wait_for(state="hidden")
    a.shot("phone-digest")


def own_card_in_example(a):
    badge = a.l('.rail button[aria-label="复习"] b')
    name = "为什么同一课程重修后课程数不变？"
    expect(badge).to_have_text("2")
    a.tap("复习")
    a.tap("复习卡", a.l(".page-heading"))
    a.top.locator(".item-row").filter(has_text="聚合与分组").click()
    a.top.locator(".item-row").filter(has_text="重修一门课").click()
    a.top.locator('textarea[name="question"]').fill(name)
    a.tap("加入复习", a.top)
    expect(badge).to_have_text("1")
    expect(a.l(".review-row")).to_have_count(1)
    expect(a.l(".review-row")).to_contain_text(name)
    expect(a.l(".review-row")).not_to_contain_text("示例卡")
    expect(a.l(".review-row")).to_contain_text("示例课")
    a.l(".toast").wait_for(state="hidden")
    a.shot("desktop-mine")
    a.tap("今日学习")
    a.tap("闭卷复习")
    a.tap("直接自测")
    expect(a.top).to_contain_text(name)
    a.top.locator("textarea").fill("同一个课程号只算一次。")
    a.tap("翻开卡背", a.top)
    a.tap("能独立解释", a.top)
    expect(a.top).not_to_contain_text("练下一张")
    a.tap("完成", a.top)
    assert len(snapshot(a)["attempts"]) == 1
    a.page.reload()
    expect(a.l(".today-review .review-row")).to_have_count(0)
    expect(badge).to_have_count(0)
    a.tap("复习")
    expect(a.l(".stat-block b")).to_have_text(["0", "0", "1"])
    a.tap("全部", a.l('[aria-label="复习队列"]'))
    expect(a.l(".review-row")).to_have_count(1)
    a.l(".review-source").click()
    a.tap("移出队列", a.top)
    a.tap("移出", a.top)
    a.tap("已移出", a.l('[aria-label="复习队列"]'))
    expect(a.l(".review-row")).to_contain_text(name)
    expect(badge).to_have_count(0)
    a.tap("示例卡", a.l('[aria-label="复习卡来源"]'))
    expect(a.l(".review-row")).to_have_count(0)
    expect(a.l(".stat-block b")).to_have_text(["0", "0", "0"])
    a.tap("待复习", a.l('[aria-label="复习队列"]'))
    expect(a.l(".review-row")).to_have_count(2)
    a.shot("desktop-examples")
    a.tap("学习日报")
    expect(a.l(".digest-sources")).to_contain_text("示例课")
    expect(a.l(".story")).not_to_contain_text("示例卡")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4194)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for case, width, height in [(imported, 360, 800), (own_card_in_example, 1366, 768)]:
            app = App(browser, args.port, args.output, width, height)
            try:
                case(app)
                assert not app.failures, app.failures
                print("PASS", case.__name__, flush=True)
            except Exception:
                print(app.l("body").inner_text()[-1400:], app.failures[:4], flush=True)
                if args.output:
                    app.page.screenshot(path=args.output / (case.__name__ + "-failure.png"))
                raise
            finally:
                app.exit()
        browser.close()
