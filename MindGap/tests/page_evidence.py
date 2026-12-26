"""Vite: exercise original-page evidence with synthetic local PDF/PPTX files."""
import argparse
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from return_smoke import ask, resume

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.reader import check

QUESTION = "平均速率和平均速度怎么区分？"
VELOCITY = "平均速度是位移与时间的比值。"
SPEED = "平均速率是路程与时间的比值。"
HEADING = "运动学"
NOTE = "测量前检查起点。"
RECORD = "实验记录"
WRAP = "每组测量三次，\n取三次读数的平均值。"
REPEAT = "排除坏点。"


def fixtures(browser, folder):
    page = browser.new_page(locale="zh-CN")
    page.set_content(f"""<!doctype html><html lang="zh-CN"><style>@page{{size:960px 960px;margin:0}}
      body{{margin:0;color:#2b2247;font:36px Arial,"Microsoft YaHei",sans-serif}}
      section{{break-before:page;padding:75px 80px}}h1{{font-size:56px;margin:0 0 420px}}
      p{{color:#463979}}b{{color:#5843ac}}</style>
      <section><h1>{HEADING}</h1><p>{VELOCITY}</p><p>平均速率是<b>路程</b>与时间的比值。</p></section>
      <section><h1>{RECORD}</h1><p>{WRAP.replace(chr(10), "<br>")}</p><p>{REPEAT * 2}</p></section>
      <section><div style="height:600px;border:3px solid #b9aaca"></div></section>""")
    pdf = folder / "运动学.pdf"
    page.pdf(path=pdf, prefer_css_page_size=True, print_background=True)
    check.WORK = folder
    check.make_pptx(page)
    page.close()

    def line(value, number, y):
        return (check.text_shape(value, y=y)
                .replace('id="3"', f'id="{number}"').replace('type="title"', 'type="body"')
                .replace('sz="4600"', 'sz="3100"').replace(' b="1"', '')
                .replace('<a:hlinkClick r:id="link"/>', ''))

    split = SPEED.replace('路程', '</a:t></a:r><a:r><a:rPr sz="3100" b="1"/><a:t>路程'
                         '</a:t></a:r><a:r><a:rPr sz="3100"/><a:t>')
    first = check.text_shape(HEADING) + line(VELOCITY, 4, 2900000) + line(split, 5, 4000000)
    wrap = WRAP.replace('\n', '</a:t></a:r><a:br/><a:r><a:rPr sz="3100"/><a:t>')
    second = check.text_shape(RECORD) + line(wrap, 4, 2600000) + line(REPEAT * 2, 5, 4600000)
    pptx = folder / "运动学.pptx"
    with ZipFile(folder / "slides.pptx") as template, ZipFile(pptx, "w", ZIP_DEFLATED) as out:
        for path in template.namelist():
            data = template.read(path)
            if path in ("ppt/slides/slide1.xml", "ppt/slides/slide2.xml"):
                shapes = first if path.endswith("2.xml") else second
                data = f"<p:sld {check.NS}><p:cSld><p:spTree>{shapes}</p:spTree></p:cSld></p:sld>"
            if path == "ppt/notesSlides/notes.xml":
                data = data.decode().replace("先找切线", NOTE)
            if path.endswith("slide2.xml.rels"):
                data = check.rels([("lay", "../slideLayouts/layout.xml", "slideLayout"),
                                   ("note", "../notesSlides/notes.xml", "notesSlide")])
            out.writestr(path, data)
    return pdf, pptx


def highlighted(a, quote):
    a.page.wait_for_function("""quote => {
      const paper = document.querySelector('.mg-reader-pptx, .mg-reader-layer');
      const ranges = Array.from(CSS.highlights.get('citation') || []);
      if (!paper || !ranges.length || ranges.join('') !== quote) return false;
      const desk = document.querySelector('.desk').getBoundingClientRect();
      const body = document.querySelector('.lesson-body').getBoundingClientRect();
      const view = document.querySelector('.mg-reader-window').getBoundingClientRect();
      return ranges.every(r => {
        const b = r.getBoundingClientRect();
        return paper.contains(r.startContainer) && paper.contains(r.endContainer)
          && b.left >= view.left && b.right <= view.right
          && b.width > 0 && b.height > 0 && b.top >= Math.max(body.top, desk.top)
          && b.bottom <= Math.min(body.bottom, desk.bottom);
      });
    }""", arg=quote.replace("\n", ""), timeout=12000)


def cleared(a):
    a.page.wait_for_function("!CSS.highlights.has('citation')", timeout=2000)


def answer(a, phone, name):
    ask(a, QUESTION)
    for n, quote in enumerate([SPEED, VELOCITY]):
        if n:
            resume(a, QUESTION, touch=phone)
        trigger = (a.top if n else a.l(".thread")).locator(".cite").filter(has_text=quote)
        if phone:
            trigger.tap()
        else:
            trigger.press("Enter")
        expect(a.top.locator(".citation-context mark")).to_have_text(quote)
        if phone:
            a.b("回到课件", a.top).tap()
        else:
            a.tap("回到课件", a.top)
        highlighted(a, quote)
        a.shot(f"{name}-answer-{n + 1}")
        if n:
            break
        # Click right through the live highlight into the native text lookup.
        term = a.l(".mg-reader").get_by_text("路程", exact=True)
        term.tap() if phone else term.click()
        expect(a.top.locator(".concept h2")).to_have_text("路程")
        a.close()
    line = a.l(".mg-reader").get_by_text(VELOCITY, exact=True)
    # Anchor near the start of the line, so the zoom keeps both ends visible.
    b = line.bounding_box()
    x, y = b["x"] + b["width"] / 5, b["y"] + b["height"] / 2
    if phone:
        # Same two-finger interaction as the standalone reader check.
        client = a.page.context.new_cdp_session(a.page)
        for action, delta in [("touchStart", 30), ("touchMove", 37), ("touchMove", 42), ("touchEnd", 0)]:
            touches = [{"x": x + s * delta, "y": y, "id": s + 1} for s in (-1, 1)] if delta else []
            client.send("Input.dispatchTouchEvent", {"type": action, "touchPoints": touches})
        client.detach()
    else:
        a.page.mouse.move(x, y)
        a.page.keyboard.down("Control")
        a.page.mouse.wheel(0, -110)
        a.page.keyboard.up("Control")
        a.page.mouse.move(0, 0)
    expect(a.b("还原页面缩放")).to_be_visible()
    highlighted(a, VELOCITY)
    a.shot(name + "-zoom")
    if phone:
        a.b("还原页面缩放").tap()
    else:
        a.l(".mg-reader-window").press("0")
        # Drag a substring on the highlighted line into the reader's lookup.
        b = line.bounding_box()
        x, y = b["x"], b["y"] + b["height"] / 2
        a.page.mouse.move(x + 1, y)
        a.page.mouse.down()
        a.page.mouse.move(x + b["width"] * 4 / len(VELOCITY), y, steps=8)
        a.page.mouse.up()
        expect(a.top.locator(".concept h2")).to_have_text("平均速度")
        a.close()
    expect(a.b("还原页面缩放")).to_be_hidden()
    a.tap("下一页")
    expect(a.l(".page-rocker b")).to_have_text("2")
    cleared(a)
    expect(a.l(".question-return")).to_have_count(0)


def sources(a, pdf, name):
    # Use a saved answer for the unusual boundaries independent of tutor ranking.
    clipped = WRAP[2:-3]
    rows = [[1, clipped], [1, REPEAT], [2 if pdf else 0, NOTE], [0, HEADING]]
    a.page.evaluate("""async ({pdf, rows}) => {
      const {data, change} = await import('/src/core/vault.ts');
      const {pageSource} = await import('/src/intelligence/search/passages.ts');
      const {mergeScans} = await import('/src/scans/index.ts');
      const l = data().lessons.find(x => x.id === data().active);
      change(l.id, item => {
        if (pdf) item.slides = mergeScans(item.slides, [{page: 2, text: rows[2][1]}]);
        item.history.push({
          id: 'page-test', parentId: null, page: 0, time: 0, day: l.date, createdAt: new Date().toISOString(),
          question: '记录时需要注意什么？', answer: '核对操作和次数。', mode: '原文导学',
          refs: rows.map(([page, quote]) => ({...pageSource(l, page), quote})),
        });
      });
    }""", {"rows": rows, "pdf": pdf})

    def show(index):
        a.page.evaluate("""async () => {
          const {data, getLesson} = await import('/src/core/vault.ts');
          const {showTurn} = await import('/src/ui/Chat.tsx');
          showTurn(getLesson(data().active), 'page-test');
        }""")
        if index > 1:
            a.top.locator(".citations summary").click()
        a.top.locator(".cite").nth(index).click()

    show(0)
    a.tap("回到课件", a.top)
    highlighted(a, clipped)
    a.shot(name + "-wrap")
    a.tap("文字")
    cleared(a)
    show(1)
    expect(a.top).to_contain_text("有多处相同文字")
    expect(a.b("回到课件", a.top)).to_have_count(0)
    a.close()
    a.close()
    # A correction may leave only one indexed match while two still exist
    # on the original page. Neither occurrence should be highlighted.
    a.page.evaluate("""async repeat => {
      const {data, change} = await import('/src/core/vault.ts');
      change(data().active, item => {
        const slide = item.slides[1];
        slide.text = slide.text.replace(repeat + repeat, repeat);
      });
    }""", REPEAT)
    for index, label in [(1, "ambiguous"), (2, "scan" if pdf else "notes")]:
        show(index)
        expect(a.top.locator(".citation-context mark")).to_have_text(rows[index][1])
        a.tap("回到课件", a.top)
        expect(a.l(".toast")).to_contain_text("可点「文字」核对")
        cleared(a)
        a.shot(name + "-" + label)
        a.tap("文字")
        expect(a.l(".paper-slide")).to_contain_text(rows[index][1])
    # Delay first fit until after the user has changed the page. Even if the
    # pending render eventually obtains a size it must not leave marks or a toast.
    delayed = a.page.add_style_tag(content=".mg-reader-window {display:none !important}")
    show(3)
    a.tap("回到课件", a.top)
    a.l(".mg-reader[aria-busy=false] .mg-reader-window > div").wait_for(state="attached")
    a.tap("下一页")
    delayed.evaluate("node => node.remove()")
    a.l(".mg-reader[aria-busy=false] .mg-reader-window > div").wait_for()
    expect(a.l(".page-rocker b")).to_have_text("2")
    cleared(a)
    expect(a.l(".toast")).to_have_count(0)
    show(3)
    a.tap("回到课件", a.top)
    highlighted(a, HEADING)
    a.tap("返回")
    cleared(a)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4196)
    parser.add_argument("--output", type=Path, default=ROOT.parent / ".work" / "page-evidence")
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome")
        for path in fixtures(browser, args.output):
            for phone, width, height in [(False, 1400, 840), (True, 375, 812)]:
                name = path.suffix[1:] + ("-phone" if phone else "-desktop")
                a = App(browser, args.port, args.output, width, height)
                try:
                    a.enter(path)
                    answer(a, phone, name)
                    if not phone:
                        sources(a, path.suffix == ".pdf", name)
                    assert not a.failures, a.failures
                    print("PASS", name, flush=True)
                except Exception:
                    print(a.l("body").inner_text()[-700:], a.failures[:4], flush=True)
                    a.page.screenshot(path=args.output / (name + "-failed.png"))
                    raise
                finally:
                    a.exit()
        browser.close()


if __name__ == "__main__":
    main()
