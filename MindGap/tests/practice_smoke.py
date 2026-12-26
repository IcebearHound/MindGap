"""Local Vite + fresh Chrome contexts. Synthetic classroom, no account or cloud."""
import argparse
from datetime import date, timedelta
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from gap_smoke import snapshot


DECK = """# 概率论：条件概率
用 100 天的上课记录学习概率，其中 20 天下雨，80 天晴。
设 A 表示下雨，B 表示小林带伞。用 P(B|A) 表示下雨天小林带伞的概率。

# 条件换方向：下雨与带伞
20 个雨天，小林有 18 天带伞；80 个晴天，他也有 12 天带伞。
下雨时带伞的概率 P(B|A) = 18/20 = 90%。
看到小林带伞，推断下雨的概率 P(A|B) = 18/(18+12) = 60%。

# 贝叶斯公式
P(A|B) = P(B|A)P(A)/P(B)。
先确认已知条件，列出所有符合条件的记录，再看其中符合目标的比例。
练习：小林没带伞时，下雨的概率是多少？
"""
QUESTION = "看到小林带伞，推断下雨的概率为什么是 18/(18+12) 而不是 18/20？"
CORRECT = "已知带伞，分母要数出所有带伞的日子。18/(18+12) = 60%。"


def events(a):
    return a.page.evaluate("""async () => {
        const { data, flush } = await import('/src/core/vault.ts');
        await flush();
        return data().events.filter(e=>e.lesson===data().active);
    }""")


def run(a, folder, phone):
    prefix = "phone-" if phone else "desktop-"

    def press(target):
        target.tap() if phone else target.click()

    def act(text, area=None):
        press(a.b(text, area if area is not None else a.top))

    def reload():
        a.page.reload(wait_until="domcontentloaded", timeout=90000)
        a.l(".cover-title").wait_for(timeout=30000)
        act("复习", a.page)

    def reveal(label):
        act(label, panel)
        expect(a.top.locator(".card-back, .cite, .answers")).to_have_count(0)
        expect(a.b("翻开卡背", a.top)).to_be_disabled()
        a.top.locator("textarea").fill("60%")
        act("翻开卡背")
        expect(a.top.locator("textarea")).to_have_count(0)
        expect(a.top.locator(".card-reply")).to_contain_text("60%")
        expect(a.top).not_to_contain_text("核对依据 · P2")

    if phone:
        act("更多功能", a.page)
        press(a.top.locator("button").filter(has_text="学习画像").first)
        act("大字", a.page)
        act("深色", a.page)
        act("今日", a.page)
    path = folder / "概率论课堂.md"
    path.write_text(DECK, encoding="utf-8")
    a.enter(path)
    act("下一页", a.page)
    act("记一笔", a.page)
    act("我的疑问")
    a.top.locator("textarea").first.fill(QUESTION)
    act("保存笔记")
    act("现在解惑", a.page)
    act("生成讲解")
    expect(a.top.locator(".answer-head")).to_be_visible(timeout=95000)
    turn, = snapshot(a)["history"]
    assert turn["refs"] and turn["page"] == 1
    act("复习卡")
    expect(a.top).to_contain_text("卡背 · 助教回答")
    a.top.locator("textarea[name=answer]").fill("90%")
    expect(a.top).to_contain_text("我的卡背")
    expect(a.top).not_to_contain_text("卡背 · 助教回答")
    a.shot(prefix + "edit")
    act("加入复习")
    card, = snapshot(a)["cards"]
    assert card["answer"] == "90%" and card["basis"] == {"kind":"note", "refs":turn["refs"]}
    reload()
    panel = a.l(".question-panel")
    expect(a.b("验证一下", panel)).to_have_count(0)
    reveal("闭卷回忆")
    expect(a.top.locator(".card-back")).to_contain_text("我的卡背")
    expect(a.top.locator(".card-back .rich")).to_have_text("90%")
    expect(a.top.locator(".card-back")).not_to_contain_text("P2")
    a.shot(prefix + "check")
    act("查看 P2 课件")
    expect(a.top).to_contain_text("18/(18+12) = 60%")
    a.shot(prefix + "page")
    act("关闭")
    ref = a.top.locator(".cite-passage").filter(has_text="60%").first
    if not ref.is_visible() and a.top.locator(".citations summary").count():
        press(a.top.locator(".citations summary"))
    expect(ref).to_contain_text("课件原文 · P2")
    press(ref)
    expect(a.top.locator(".citation-context mark")).to_contain_text("60%")
    expect(a.top).not_to_contain_text("回到课件")
    expect(a.top).not_to_contain_text("追问这句")
    a.shot(prefix + "quote")
    act("关闭")
    expect(a.top.locator(".card-reply")).to_contain_text("60%")
    assert not snapshot(a)["attempts"]
    act("修改卡背")
    a.top.locator("textarea[name=answer]").fill(CORRECT)
    act("保存卡背")
    expect(a.top.locator(".card-back .rich")).to_have_text(CORRECT)
    assert not snapshot(a)["attempts"]
    act("能独立解释")
    expect(a.top).to_contain_text("下次复习 · 明天")
    expect(a.top).to_contain_text("关联客观题")
    first = snapshot(a)
    attempt, = first["attempts"]
    assert attempt["self"] and attempt["prompt"] == "60%" and attempt["answer"] == CORRECT
    assert first["history"] == [turn] and not first["notes"][0].get("solved")
    tomorrow = (date.fromisoformat(attempt["day"]) + timedelta(days=1)).isoformat()
    assert (first["cards"][0]["due"], first["cards"][0]["step"]) == (tomorrow, 1)
    act("明天复测")
    act("添加到日程")
    plan, = events(a)
    assert plan["card"] == card["id"] and plan["date"] == tomorrow and not plan.get("completed")
    reload()
    expect(panel).to_contain_text("仅有自评")
    expect(panel).to_contain_text("关联客观题")
    expect(a.b("验证一下", panel)).to_have_count(0)
    panel.scroll_into_view_if_needed()
    a.shot(prefix + "self")
    press(panel.locator(".next-gap"))
    expect(a.top.locator(".gap-trace")).to_contain_text("自评卡")
    expect(a.top.locator(".gap-trace")).to_contain_text("再回忆")
    a.shot(prefix + "trace")
    act("关闭")
    reveal("再回忆")
    act("能独立解释")
    expect(a.top).to_contain_text("本次加练不改期，仍在明天复习")
    a.shot(prefix + "early")
    second = snapshot(a)
    assert second["cards"] == first["cards"] and len(second["attempts"]) == 2
    assert all(t["self"] for t in second["attempts"])
    assert events(a) == [plan]
    act("关闭")
    act("关联客观题", panel)
    expect(a.top).not_to_contain_text("自己写一题")
    press(a.top.locator(".item-row").filter(has_text="根据本页出题"))
    item = a.top.locator(".suggested").first
    expect(item).to_contain_text("客观题")
    press(item.locator("input"))
    a.shot(prefix + "objective")
    act("加入复习 · 1")
    expect(panel).to_contain_text("仅有自评")
    expect(panel).to_contain_text("验证一下")
    act("验证一下", panel)
    expect(a.top.locator(".answers")).to_be_visible()
    expect(a.top.locator(".card-check")).to_have_count(0)
    objective = snapshot(a)["cards"][-1]
    assert objective["note"] == card["note"]
    press(a.top.locator(".answers button").nth(objective["derived"]["key"]))
    act("提交答案")
    expect(a.top).to_contain_text("已独立答对")
    a.shot(prefix + "verified")
    assert not snapshot(a)["attempts"][-1]["self"] and events(a) == [plan]
    print("PASS", prefix, len(turn["refs"]), "refs;", tomorrow, "unchanged; self → objective", flush=True)
    if phone:
        return
    # Correct the original slide, leaving the recorded answer unchanged.
    press(a.top.locator(".item-row").filter(has_text="回到课堂"))
    act("校订本页文字", a.page)
    a.top.locator("textarea[name=body]").fill("这页正在重新核对统计范围。")
    act("保存校订")
    # Also load one old card, with no provenance even though the classroom
    # text happens to be identical, and an unmodified answer from this turn.
    a.page.evaluate("""async () => {
        const {update, flush} = await import('/src/core/vault.ts');
        const {today} = await import('/src/core/time.ts');
        update(w => {
            const l = w.lessons.find(l=>l.id===w.active);
            const {basis, note, ...card} = l.cards[0];
            const old = {...card, id:crypto.randomUUID(), question:'旧卡示例',
              answer:l.slides[1].text, step:0, due:today()};
            l.cards.push(old,{...old,id:crypto.randomUUID(), question:'原答示例',
              answer:l.history[0].answer,basis:{kind:'turn',refs:l.history[0].refs}});
        });
        await flush();
    }""")
    reload()
    before = snapshot(a)
    for name in ["旧卡示例", "原答示例"]:
        area = a.l(".review-row").filter(has_text=name)
        act("练习", area)
        a.top.locator("textarea").fill("待核对")
        act("翻开卡背")
        if name == "旧卡示例":
            expect(a.top.locator(".card-back")).to_contain_text("未记录来源")
            expect(a.top.locator(".cite-passage")).to_have_count(0)
            a.shot("desktop-legacy")
            act("查看 P2 课件")
            expect(a.top).to_contain_text("重新核对统计范围")
        else:
            expect(a.top.locator(".card-back")).to_contain_text("卡背 · 助教回答")
            stale = a.top.locator(".cite-passage").filter(has_text="原位置已找不到这段引文").first
            expect(stale).not_to_contain_text("课件原文")
            a.shot("desktop-stale")
            press(stale)
            expect(a.top).to_contain_text("保存时的摘录")
            expect(a.top).to_contain_text("原位置已找不到这段引文")
            expect(a.top.locator("mark")).to_have_count(0)
            a.shot("desktop-stale-detail")
        act("关闭")
        act("关闭")
    assert snapshot(a) == before
    print("PASS legacy card, unavailable citation, read-only preview", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4191)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--case", choices=["desktop","phone"])
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mindgap-practice-") as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for name, width, height in (("desktop",1366,768), ("phone",390,844)):
            if args.case and args.case != name:
                continue
            a = App(browser, args.port, args.output, width, height)
            try:
                run(a, Path(folder), name == "phone")
                assert not a.failures, a.failures
            except Exception:
                print(a.l("body").inner_text()[-1450:], a.failures[:4], flush=True)
                if args.output:
                    a.page.screenshot(path=args.output / ("failure-" + name + ".png"))
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == "__main__":
    main()
