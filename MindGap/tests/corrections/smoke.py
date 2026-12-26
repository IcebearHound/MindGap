"""Check a specific mistaken note, preserve the original, save a revision and practise it."""
from pathlib import Path
import sys
import argparse
import re
from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from client_smoke import App  # noqa: E402

OLD = "采访时，受访者说完最后一句，我就马上按停止键。"
OTHER = "我想试一试不同的话筒。"
NEW = "先别停。让话筒留在原位，再录十秒环境声，留给剪辑时填空。"


def record(a, text):
    a.tap("记一笔")
    a.top.locator("textarea").first.fill(text)
    a.tap("保存笔记", a.top)
    expect(a.l(".page-notes")).to_contain_text(text)


def inspect(a):
    return a.page.evaluate("""async () => {
      const get=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
      const db=await get(indexedDB.open("MindGap.Studio"));
      try {
        const {workspace:w}=await get(db.transaction("meta").objectStore("meta").get("active"));
        const {notes,cards,history}=w.lessons.find(l=>l.id===w.active);
        return {notes,cards,history};
      } finally { db.close() }
    }""")


def lesson(a, tag):
    a.enter(HERE / "采访收音.md")
    a.tab("转写")
    a.pick("导入字幕", HERE / "采访收音.srt")
    expect(a.top).to_contain_text("8 段文字")
    a.tap("采用这版对齐", a.top)
    a.l(".cue-list .cue").first.wait_for()
    a.tab("笔记")
    record(a, OLD)
    record(a, OTHER)
    a.l(".note-item").filter(has_text=OLD).locator(".note-copy").click()
    a.shot(tag+"-before")
    a.tap("核对笔记",a.top)
    expect(a.top.locator(".audit-excerpt")).to_contain_text(OLD)
    a.shot(tag+"-prompt")
    a.tap("对照课堂原文",a.top)
    expect(a.top.locator(".answer-head")).to_contain_text("笔记核对",timeout=110000)
    expect(a.top).not_to_contain_text(OTHER)
    expect(a.top).to_contain_text("不要马上按停止键")
    expect(a.top).to_contain_text("十秒环境声")
    expect(a.top.locator(".claim-source")).to_have_count(4)
    expect(a.b("写订正",a.top)).to_be_in_viewport()
    expect(a.top).not_to_contain_text("咱们练习采访")
    expect(a.top).not_to_contain_text("「按停」")
    a.shot(tag+"-check")
    a.top.locator(".claim-source").filter(has_text="转写").first.click()
    expect(a.top).to_contain_text("回到转写")
    a.tap("回到转写",a.top)
    expect(a.l(".cue.speaking")).to_contain_text(re.compile("停止键|环境声"))
    a.tap("回到提问")
    a.tap("写订正",a.top)
    box=a.top.locator('textarea[name=answer]')
    expect(a.top.locator(".audit-excerpt")).to_contain_text(OLD)
    assert a.top.locator(".draft-source").count()>=2
    expect(a.top.locator(".draft-source").first).to_contain_text("停止键")
    box.fill(OLD)
    a.tap("保存订正",a.top)
    expect(a.top).to_contain_text("订正和原笔记相同")
    box.fill(NEW)
    expect(a.top).not_to_contain_text("订正和原笔记相同")
    a.shot(tag+"-revise")
    a.tap("保存订正",a.top)
    expect(a.top).to_contain_text("我的订正")
    expect(a.top).to_contain_text(NEW)
    expect(a.top).to_contain_text(OLD)
    expect(a.top.locator(".cite").first).to_contain_text("停止键")
    a.shot(tag+"-saved")
    a.tap("复习卡",a.top)
    expect(a.top.locator("textarea[name=answer]")).to_have_value(NEW)
    a.tap("加入复习",a.top)
    a.page.wait_for_timeout(1100)
    saved = inspect(a)
    assert len(saved["notes"])==3
    original = next(n for n in saved["notes"] if n["text"]==OLD)
    updated = next(n for n in saved["notes"] if n["text"]==NEW)
    entry,=saved["history"]
    card,=saved["cards"]
    assert updated["response"]["turn"]==entry["id"]
    assert entry["refs"][0]["note"]==original["id"]==entry["note"]
    assert {r["kind"] for r in updated["refs"]}=={"课件","转写"}
    assert card["basis"]==dict(kind="response",refs=updated["refs"])
    assert card["note"]==updated["id"] and card["answer"]==NEW
    a.page.reload(wait_until="domcontentloaded")
    a.l(".cover-title").click()
    a.tab("笔记")
    expect(a.l(".page-notes")).to_contain_text("已订正")
    expect(a.l(".page-notes")).to_contain_text("我的订正")
    a.l(".note-item").filter(has_text=OLD).locator(".note-copy").click()
    expect(a.top).to_contain_text("查看订正")
    a.shot(tag+"-reopen")
    a.top.get_by_role("button",name=re.compile("查看订正")).click()
    expect(a.top).to_contain_text(NEW)
    expect(a.top).to_contain_text("查看核对过程")
    a.tap("查看核对过程",a.top)
    expect(a.top).to_contain_text("笔记核对")
    a.tap("我的订正",a.top)
    expect(a.top).to_contain_text(NEW)
    assert inspect(a)==saved
    a.top.locator('.item-row').filter(has_text=NEW).click()
    a.top.locator(".cite").filter(has_text="停止键").first.click()
    a.tap("回到课件",a.top)
    a.tap("回到订正")
    expect(a.top).to_contain_text(NEW)
    while a.page.locator('dialog[open]').count():
        a.close()
    a.tap("下一页")
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill("提交录音的办法原来是什么，后来改成什么了？为什么要改？")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("课堂对读",timeout=95000)
    expect(a.l(".linked-answer")).to_contain_text("共享盘")
    expect(a.l(".linked-answer")).to_contain_text("容量有限")
    expect(a.l(".claim-source")).to_have_count(3)
    a.l('.linked-answer').evaluate('e=>e.scrollIntoView({block:"center"})')
    a.shot(tag+"-updated")
    a.l(".claim-source").last.click()
    expect(a.top.locator(".citation-context mark")).to_contain_text("共享盘")
    a.tap("回到转写",a.top)
    expect(a.l(".cue.speaking .stamp")).to_have_text("00:34")
    a.tap("返回")
    expect(a.l(".story-main")).to_contain_text("把订正过的地方再讲一遍")
    expect(a.l(".story-main")).not_to_contain_text(OLD)
    a.tap("查看日报")
    expect(a.l(".digest-sources")).to_contain_text("原笔记 · 已订正")
    expect(a.l(".digest-sources")).to_contain_text("我的订正")
    a.shot(tag+"-digest")
    a.l(".digest-sources .item-row").filter(has_text="我的订正").click()
    expect(a.top).to_contain_text(NEW)
    print("PASS",tag,"specific note, source round trip, correction card, cold reload, spoken change and journal",flush=True)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--port",type=int,default=4177)
    cli.add_argument("--output",type=Path,required=True)
    cli.add_argument("--only",choices=["phone","desktop","compact"])
    opt=cli.parse_args()
    opt.output.mkdir(parents=True, exist_ok=True)
    expect.set_options(timeout=24000)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel="chrome",headless=True)
        for tag,w,h in (("desktop",1366,845),("phone",390,844),("compact",340,660)):
            if opt.only and tag!=opt.only:continue
            a=App(b,opt.port,opt.output,w,h)
            if tag=="compact":a.page.emulate_media(color_scheme="dark")
            try:lesson(a,tag)
            except BaseException:
                a.page.screenshot(path=opt.output/(tag+"-failure.png"))
                (opt.output/(tag+"-failure.txt")).write_text(a.l("body").inner_text(),encoding="utf8")
                raise
            finally:a.exit()
        b.close()
