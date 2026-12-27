"""Locate the page shown in a photo, and verify precisely what gets saved."""

import argparse
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


def slides(browser, folder):
    doc = browser.new_page(locale="zh-CN", viewport={"width": 960, "height": 540})
    coords = [(100, 214), (279, 70), (279, 342), (501, 74), (507, 260), (701, 145)]
    groups = [[0, 1, 2, 4], [2, 3, 4, 5], [0, 1, 3, 5], [0, 1, 2, 4, 5]]

    def graph(indices):
        nodes = [coords[i] for i in indices]
        edges = "".join(f'<path d="M {x} {y} L {a} {b}"/>' for (x, y), (a, b) in zip(nodes, nodes[1:]))
        points = "".join(
            f'<circle cx="{x}" cy="{y}" r="{18 + 5 * i}" fill="{color}"/>'
            for i, ((x, y), color) in enumerate(
                zip(nodes, ["#00a37e", "#5141ce", "#ed8432", "#335b81", "#63569f"])
            )
        )
        return (
            '<section><h1>从节点到路径</h1><svg viewBox="0 0 800 400">'
            f'<g fill="none" stroke="#63569f" stroke-width="9">{edges}</g>{points}</svg></section>'
        )

    style = """<style>
      @page{size:960px 540px;margin:0}
      *{box-sizing:border-box}
      body{margin:0;color:#20213a;background:#fff;font-family:"Microsoft YaHei",sans-serif}
      section{width:960px;height:540px;break-after:page;padding:46px 80px 0;border-left:14px solid #63569f}
      h1{font-size:44px;line-height:1;margin:0}
      svg{width:800px;height:400px}
    </style>"""

    def make(title, order):
        doc.set_content(style + "".join(graph(groups[i]) for i in order))
        doc.evaluate("document.fonts.ready")
        path = folder / (title + ".pdf")
        doc.pdf(path=path, prefer_css_page_size=True, print_background=True)
        return path

    pdf = make("路径示意", [0, 1, 2, 3])
    photos = []
    for i in range(4):
        f = folder / f"投影{i}.png"
        doc.locator("section").nth(i).screenshot(path=f, animations="disabled")
        photos.append(f)
    # A phone frame cutting off both side margins, not an entire slide.
    piece = folder / "投影局部.png"
    doc.screenshot(
        path=piece,
        clip={"x": 288, "y": 540, "width": 576, "height": 540},
        full_page=True,
        animations="disabled",
    )
    duplicate = make("两个相同页面", [0, 1, 2, 1])
    long = make("跨范围", [0] * 80 + [2, 1, 3])
    doc.set_content("<style>body{margin:0;background:#fafafa}</style>")
    blank = folder / "没有投影.png"
    doc.screenshot(path=blank)
    doc.context.close()
    return pdf, photos, duplicate, blank, piece, long


def oblique(browser, folder, image):
    # Independently project a clean page into a synthetic phone frame with
    # CSS 3D. Do not use the client's rectifier to create its own test image.
    doc = browser.new_page(viewport={"width": 1440, "height": 960})
    doc.goto(image.resolve().as_uri())
    doc.evaluate("""async () => {
        const sheet = document.querySelector('img');
        await sheet.decode();
        document.body.style.cssText = 'margin:0; background:linear-gradient(#777d84 0%, #434952 78%, #343946 78%)';
        sheet.style.cssText = 'display:block;position:absolute;left:220px;top:175px;width:960px;'
            + 'height:540px;transform:perspective(1450px) rotateY(-27deg) rotateX(11deg);'
            + 'filter:brightness(.94) contrast(.96);box-shadow:0 0 0 12px #242933';
    }""")
    picture = folder / "教室斜拍.jpg"
    doc.screenshot(path=picture, type="jpeg", quality=82)
    doc.context.close()
    return picture


def pptx(folder, photos):
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from tools.reader.check import NS, rels, text_shape

    # The first slide contains a graphic frame the static reader cannot
    # reproduce reliably. The other four are full-bleed images.
    pic = """<p:pic>
      <p:nvPicPr><p:cNvPr id="4" name="示意图"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="img"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
    </p:pic>"""
    out = folder / "图与文字.pptx"
    parts = range(1, len(photos) + 2)
    with ZipFile(out, "w") as z:
        put = z.writestr
        put("_rels/.rels", rels([("root", "ppt/presentation.xml", "officeDocument")]))
        put(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="png" ContentType="image/png"/>'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
            + "".join(
                f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
                for i in parts
            )
            + "</Types>",
        )
        put(
            "ppt/presentation.xml",
            f"<p:presentation {NS}><p:sldIdLst>"
            + "".join(f'<p:sldId id="{256 + i}" r:id="r{i}"/>' for i in parts)
            + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
        )
        put(
            "ppt/_rels/presentation.xml.rels",
            rels([(f"r{i}", f"slides/slide{i}.xml", "slide") for i in parts]),
        )
        for i in parts:
            body = pic if i > 1 else text_shape("课堂导入") + "<p:graphicFrame/>"
            put(
                f"ppt/slides/slide{i}.xml",
                f"<p:sld {NS}><p:cSld><p:spTree>{body}</p:spTree></p:cSld></p:sld>",
            )
            if i > 1:
                z.write(photos[i - 2], f"ppt/media/g{i}.png")
                put(f"ppt/slides/_rels/slide{i}.xml.rels", rels([("img", f"../media/g{i}.png", "image")]))
    return out


def lens(folder, pdf):
    docs = [
        {"id": "text", "title": "第一讲", "count": 1, "pages": [{"n": 1, "text": "从线段到路径"}]},
        {
            "id": "graph",
            "title": "第二讲",
            "count": 4,
            "pages": [{"n": i, "text": "从节点到路径"} for i in range(1, 5)],
        },
    ]
    manifest = {
        "format": "LectureLens",
        "version": 1,
        "course": {"id": "road", "name": "路径练习", "pages": 5, "decks": 2},
        "documents": [{"id": d["id"]} for d in docs],
    }
    out = folder / "两个章节.lens"
    with ZipFile(out, "w") as z:
        z.writestr("manifest.json", json.dumps(manifest))
        z.writestr("book.json", json.dumps({"id": "road", "decks": docs, "terms": []}))
        z.write(pdf, "docs/graph/document.pdf")
    return out


def check(a, width, deck, picture, kind, folder):
    if width == 360:
        a.tap("更多功能")
        a.top.get_by_role("button", name=re.compile("学习画像")).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    a.enter(deck)
    if kind == "scene":
        picture = folder / "图文页.png"
        # The user's view, including ordinary shapes, text and an embedded
        # chart behind an occluding shape. No access to the reference canvas.
        a.l(".slide-document .mg-reader-pptx").first.screenshot(path=picture, animations="disabled")
        a.tap("下一页")
    if width < 720 and kind in ("piece", "long", "oblique"):
        a.tab("笔记")
        a.shot(f"find-notes-{width}")
        a.pick("补照片", picture)
    else:
        a.pick("照片", picture)
    form = a.l(".photo-editor")
    pin = form.get_by_label("关联课件页")
    stamp = form.get_by_label(re.compile("课堂秒数"))
    expect(pin).to_have_value("1" if kind == "scene" else "0")
    stamp.fill("8.625")
    form.locator("textarea").first.fill("这一行识别文字没有被替换")
    form.locator("textarea").last.fill("找出路径对应的原页")
    if kind == "oblique":
        expect(form).to_contain_text("已校正", timeout=30000)
        expect(pin).to_have_value("0")  # editing before the match must win
    a.shot(f"find-{kind}-editor-{width}")
    a.tap("按画面找页", form)
    finder = a.l(".find-page")
    if kind == "oblique":
        # The editor already supplies a rectified input to the finder.
        expect(form).to_contain_text("已校正")
        expect(a.b("固定到 P2", finder)).to_be_enabled(timeout=20000)
        a.shot(f"find-edges-{width}")
        # Further local adjustments must not modify the saved photo.
        a.tap("框出投影", finder)
        a.tap("全图", a.top)
        a.tap("预览矫正", a.top)
        a.tap("使用这张", a.top)
        expect(finder.get_by_text("选区", exact=True)).to_be_visible()
        expect(form).not_to_contain_text("恢复原图")
    if kind == "long":
        area = finder.get_by_label("比对范围")
        expect(area).to_have_value("0")
        a.tap("停止比对", finder)
        expect(finder).to_contain_text("已停止比对")
        expect(pin).to_have_value("0")
        a.tap("重新比对", finder)
        expect(finder.get_by_role("progressbar")).to_be_visible()
        area.select_option("1")
        expect(area).to_have_value("1")
        expect(a.b("固定到 P82", finder)).to_be_enabled()
        a.shot(f"find-range-{width}")
        a.tap("固定到 P82", finder)
        expect(pin).to_have_value("81")
        a.tap("改回 P1", form)
        expect(pin).to_have_value("0")
        expect(stamp).to_have_value("8.625")
        expect(form.locator("textarea").last).to_have_value("找出路径对应的原页")
        pin.select_option("81")
        a.tap("按画面找页", form)
        expect(area).to_have_value("1")
        expect(a.b("固定到 P82", finder)).to_be_enabled()
        a.tap("返回编辑", finder)
        expect(pin).to_have_value("81")
        assert not a.failures, a.failures
        print("PASS 83-page range, stop, retry, change mid-search, undo and reopen")
        return
    if kind == "blank":
        expect(finder).to_contain_text("没找到足够相似的页面", timeout=20000)
        expect(finder.get_by_role("button", name=re.compile("固定到"))).to_have_count(0)
        a.shot(f"find-blank-{width}")
        a.tap("返回编辑", finder)
        expect(pin).to_have_value("0")
        expect(stamp).to_have_value("8.625")
        assert not a.failures, a.failures
        print("PASS unrelated blank photo, no selection")
        return
    target = {"scene": 1, "twin": 4, "pdf": 2, "piece": 2, "oblique": 2}.get(kind, 3)
    if kind == "twin":
        expect(a.b("P2", finder)).to_be_visible(timeout=15000)
        a.tap("P4", finder)
        expect(a.b("P4", finder)).to_have_attribute("aria-pressed", "true")
        expect(pin).to_have_value("0")
    accept = f"固定到 P{target}"
    expect(a.b(accept, finder)).to_be_enabled(timeout=18000)
    if kind in ("pptx", "lens"):
        expect(finder).to_contain_text("本次比对了 4 / 5 页")
    if kind == "scene":
        expect(finder).to_contain_text("本次比对了 3 / 20 页")
    if kind == "pdf" and width == 1366:
        a.tap("返回编辑", finder)
        expect(pin).to_have_value("0")
        a.tap("按画面找页", form)
        expect(a.b(accept, finder)).to_be_enabled()
        a.tap("框出投影", finder)
        a.tap("全图", a.top)
        a.tap("预览矫正", a.top)
        a.tap("使用这张", a.top)
        expect(finder.get_by_text("选区", exact=True)).to_be_visible()
        expect(a.b(accept, finder)).to_be_enabled()
        expect(form).not_to_contain_text("恢复原图")
    stage = finder.locator(".mg-reader-pptx" if kind in ("pptx", "scene") else ".mg-reader-pdf")
    expect(stage).to_be_visible(timeout=22000)
    if kind == "piece":
        expect(finder).to_contain_text("局部相似")
        # The box should follow the slide rather than the whole card, and
        # allow lookup and touch below the marker.
        overlay = finder.locator(".find-region .mg-reader-window")
        assert overlay.evaluate("""el => {
            const s=getComputedStyle(el,'::after')
            const left=parseFloat(s.left)/el.clientWidth
            const right=parseFloat(s.right)/el.clientWidth
            return s.pointerEvents==='none' && s.position==='absolute'
              && Math.abs(left-.3)<.04 && Math.abs(right-.1)<.04
        }""")
        assert finder.evaluate("el => el.scrollWidth <= el.clientWidth+1")
    if width < 720:
        expect(a.b(accept, finder)).to_be_in_viewport(ratio=0.99)
        assert a.b(accept, finder).evaluate("""el => {
            const b=el.getBoundingClientRect()
            return b.width>=44 && b.height>=44 && el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
        }""")
    a.shot(f"find-{kind}-{width}")
    a.tap(accept, finder)
    expect(finder).to_have_count(0)
    expect(pin).to_have_value(str(target - 1))
    expect(stamp).to_have_value("8.625")
    expect(form.locator("textarea").first).to_have_value("这一行识别文字没有被替换")
    expect(form.get_by_text("按画面选了 P" + str(target))).to_be_visible()
    a.tap("保存笔记", form)
    expect(form).to_have_count(0)
    if kind == "scene":
        a.tap("上一页")
    for _ in range(target - 1):
        a.tap("下一页")
    if width < 720:
        a.tab("笔记")
    a.l(".note-copy").filter(has_text="找出路径对应的原页").click()
    expect(a.top).to_contain_text(f"P{target}")
    with a.page.expect_download() as evt:
        a.tap("导出原图", a.top)
    out = folder / ("导出页面" + picture.suffix)
    evt.value.save_as(out)
    assert out.read_bytes() == picture.read_bytes()
    a.tap("整理照片与识字", a.top)
    expect(stamp).to_have_value("8.625")
    expect(pin).to_have_value(str(target - 1))
    assert not a.failures, a.failures
    print("PASS", width, kind, accept, "unchanged timestamp, existing OCR and byte-identical source photo")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port", type=int, default=4179)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--only", nargs="+")
    args = p.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp)
        b = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        pdf, photos, duplicate, blank, piece, long = slides(b, root)
        images = {"blank": blank, "piece": piece}
        if not args.only or "oblique" in args.only:
            images["oblique"] = oblique(b, root, photos[1])
        decks = {
            "pdf": pdf,
            "oblique": pdf,
            "long": long,
            "piece": pdf,
            "blank": pdf,
            "twin": duplicate,
            "lens": lens(root, pdf),
            "pptx": pptx(root, photos),
        }
        if not args.only or "scene" in args.only:
            from slide_projection_smoke import fixture
            decks["scene"] = root / "普通图文课件.pptx"
            decks["scene"].write_bytes(fixture(valid_notes=True)[0])
        for width, height, kind in [
            (1366, 838, "pdf"),
            (360, 763, "twin"),
            (320, 610, "pdf"),
            (390, 820, "piece"),
            (667, 375, "piece"),
            (360, 740, "oblique"),
            (1366, 838, "pptx"),
            (390, 810, "scene"),
            (390, 800, "lens"),
            (360, 734, "blank"),
            (360, 736, "long"),
        ]:
            if args.only and kind not in args.only:
                continue
            a = App(b, args.port, args.output, width, height)
            try:
                check(
                    a, width, decks[kind], images.get(kind, photos[1]), kind, root
                )
            except Exception:
                a.page.screenshot(path=args.output / f"issue-{kind}-{width}.png")
                raise
            finally:
                a.exit()
        b.close()


if __name__ == "__main__":
    main()
