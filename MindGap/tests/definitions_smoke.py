"""Read, check, save and undo a definition in real imports. No model or external files."""
import argparse
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


SPEED = "平均速率是路程与时间的比值。"
VELOCITY = "平均速度是位移与时间的比值。"
MODE = "把样本中出现次数最多的数叫做众数。"


def attrs(a):
    return a.page.evaluate("""() => new Promise((resolve,reject) => {
        const request = indexedDB.open('MindGap.Studio');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            const read = db.transaction('meta').objectStore('meta').get('active');
            read.onerror = () => reject(read.error);
            read.onsuccess = () => {
                const { lessons, active } = read.result.workspace;
                const { terms, cards } = lessons.find(l => l.id === active);
                db.close();
                resolve({terms,cards});
            };
        };
    })""")


def intro(a, folder):
    file = folder / "运动量与统计量.md"
    file.write_text("# 运动记录\n比较平均速率和平均速度。\n用**众数**描述最常见的读数。\n"
                    + r"$v=\frac{s}{t}$" + "\n# 两个比值\n" + VELOCITY + SPEED
                    + "\n# 哪个值最常见\n" + MODE, encoding="utf-8")
    a.enter(file)
    expect(a.l(".paper-slide .inline-term")).to_have_text(["平均速率", "平均速度", "众数"])
    expect(a.l(".paper-slide .math .mfrac")).to_have_count(1)
    return a.l(".paper-slide")


def desktop(a, folder):
    slide = intro(a, folder)
    before = attrs(a)
    a.shot("desktop-terms")
    a.b("平均速率", slide).press("Enter")
    expect(a.top.locator(".concept h2")).to_have_text("平均速率")
    expect(a.top.locator(".concept .rich")).to_have_text(SPEED)
    expect(a.top.locator(".term-source")).to_contain_text("课件原文 · P2")
    a.shot("desktop-concept")
    a.tap("加入词库", a.top)
    expect(a.top.locator("input[name=term]")).to_have_value("平均速率")
    expect(a.top.locator("textarea")).to_have_value(SPEED)
    a.shot("desktop-editor")
    a.close()
    assert attrs(a) == before
    a.tap("做成复习卡", a.top)
    expect(a.top.locator("textarea[name=answer]")).to_have_value(SPEED)
    expect(a.top.locator(".badge")).to_contain_text("P2")
    a.shot("desktop-card")
    a.tap("加入复习", a.top)
    expect(a.top.locator(".concept")).to_be_visible()
    cards = attrs(a)["cards"]
    assert len(cards) == len(before["cards"]) + 1
    assert cards[-1]["page"] == 1 and cards[-1]["answer"] == SPEED
    a.top.locator(".term-source").click()
    expect(slide.locator("h2")).to_have_text("两个比值")
    a.page.wait_for_function("()=>Array.from(CSS.highlights.get('citation')||[])[0]?.toString() === '" + SPEED + "'")
    a.shot("desktop-origin")
    a.tap("校订本页文字")
    a.top.locator("textarea[name=body]").fill("只讨论平均速率。" + VELOCITY)
    a.tap("保存校订", a.top)
    expect(slide.locator(".inline-term")).to_have_text(["平均速度"])
    a.tap("上一页")
    expect(slide.locator(".inline-term")).to_have_text(["平均速度", "众数"])
    slide.locator(".math").click()
    expect(a.top.locator(".concept h2")).to_have_text(r"$v=\frac{s}{t}$")
    a.close()
    a.tap("众数", slide)
    expect(a.top.locator(".concept .rich")).to_have_text(MODE)
    expect(a.top.locator(".term-source")).to_contain_text("P3")
    a.close()
    # Drag across text and links; the selection must take precedence.
    box = slide.locator(".rich").bounding_box()
    x, y = box["x"], box["y"]
    a.page.mouse.move(x + 2, y + 16)
    a.page.mouse.down()
    a.page.mouse.move(x + 180, y + 53, steps=20)
    a.page.mouse.up()
    expect(a.top.locator(".concept h2")).to_contain_text("比较平均速率和平均速度。")
    expect(a.top.locator(".concept h2")).to_contain_text("用众数描述")
    a.close()
    a.tap("记一笔")
    a.top.locator("textarea").first.fill("复习平均速度与位移")
    a.tap("保存笔记", a.top)
    a.l(".note-copy .rich").click()
    expect(a.b("删除这条记录", a.top)).to_be_visible()
    expect(a.top.locator(".concept")).to_have_count(0)
    a.top.locator(".rich").first.click(position={"x": 56, "y": 12})
    expect(a.top.locator(".concept h2")).to_have_text("平均速度")
    expect(a.top.locator(".concept .rich")).to_have_text(VELOCITY)


def phone(a, folder):
    a.tap("更多功能")
    a.top.get_by_role("button", name=re.compile("学习画像")).click()
    a.tap("大字")
    a.tap("深色")
    a.tap("今日")
    slide = intro(a, folder)
    before = attrs(a)
    a.b("平均速率", slide).tap()
    expect(a.top.locator(".concept .rich")).to_have_text(SPEED)
    a.shot("phone-concept")
    a.b("加入词库", a.top).tap()
    a.shot("phone-editor")
    a.b("保存释义", a.top).tap()
    expect(a.top.locator(".term-owner")).to_have_text("本课词库")
    assert len(attrs(a)["terms"]) == len(before["terms"]) + 1
    a.b("撤销").tap()
    expect(a.top.locator(".term-owner")).to_have_count(0)
    assert attrs(a) == before
    a.tap("加入词库", a.top)
    mine = "我的记法：看跑步总路程，不看起点和终点的位移。"
    a.top.locator("textarea").fill(mine)
    a.tap("保存释义", a.top)
    expect(a.top.locator(".concept .rich")).to_have_text(mine)
    a.tap("编辑释义", a.top)
    expect(a.top.locator("textarea")).to_have_value(mine)
    a.top.locator("textarea").fill(mine + "再想一想。")
    a.tap("保存释义", a.top)
    a.b("撤销").tap()
    expect(a.top.locator(".concept .rich")).to_have_text(mine)
    a.shot("phone-personal")
    a.tap("做成复习卡", a.top)
    expect(a.top.locator("textarea[name=answer]")).to_have_value(mine)
    a.close()
    a.close()
    a.b("平均速度", slide).tap()
    a.tap("加入词库", a.top)
    a.top.locator("input[name=term]").fill("平均速率")
    a.tap("保存释义", a.top)
    expect(a.top.get_by_role("alert")).to_contain_text("已有这个词")
    after = attrs(a)
    assert after["terms"] == [{"term": "平均速率", "definition": mine}]
    assert after["cards"] == before["cards"]


def conflicts(a, folder):
    file = folder / "待核对的两种表述.md"
    alt = "平均速率是位移与时间的比值。"
    file.write_text("# 运动术语\n" + SPEED + "\n# 第二种表述\n" + alt, encoding="utf-8")
    a.enter(file)
    a.tap("平均速率")
    expect(a.top.locator(".concept .item-row")).to_have_count(2)
    expect(a.top.locator(".concept .item-row b")).to_have_text([SPEED, alt])
    a.shot("desktop-conflict")
    a.tap("加入词库", a.top)
    expect(a.top.locator("textarea")).to_have_value("")
    a.close()
    a.tap("做成复习卡", a.top)
    expect(a.top.locator("textarea[name=answer]")).to_have_value("")
    a.close()
    a.top.locator(".concept .item-row").last.click()
    expect(a.l(".paper-slide h2")).to_have_text("第二种表述")


def paper(a, folder):
    # Produce an original synthetic PDF with a real selectable text layer.
    file = folder / "English reader.pdf"
    quote = "Mean speed is defined as total distance divided by elapsed time."
    sheet = a.browser.new_page()
    sheet.set_content("<h1>Motion</h1><p style='font: 17px Arial'>" + quote + "</p>")
    sheet.pdf(path=file)
    sheet.close()
    a.enter(file)
    first = a.l(".mg-reader-layer span").filter(has_text="Mean speed").first
    first.click(position={"x": 18, "y": 8})
    expect(a.top.locator(".concept h2")).to_have_text("Mean speed")
    expect(a.top.locator(".concept .rich")).to_have_text(quote)
    a.shot("desktop-paper")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4189)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--case")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="mindgap-terms-") as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for case in desktop, phone, conflicts, paper:
            if args.case and case.__name__ != args.case:
                continue
            a = App(browser, args.port, args.output, *((340, 780) if case is phone else (1400, 920)))
            try:
                case(a, Path(folder))
                assert not a.failures, a.failures
                print("PASS", case.__name__, flush=True)
            except Exception:
                print(a.l("body").inner_text()[-1100:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-" + case.__name__ + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
