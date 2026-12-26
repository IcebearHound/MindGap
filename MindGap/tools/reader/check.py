"""Reader end-to-end checks: py tools/reader/check.py (Python Playwright + Chrome).
No customer data or network. Generates its own courseware and a standalone
Vite build in <workspace>/.work/reader; never reads or changes the app dist.
"""

from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from zipfile import ZipFile, ZIP_DEFLATED
from functools import partial
import json
import subprocess
from time import monotonic

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT.parent / ".work" / "reader"
SITE = WORK / "app"
OUT = WORK / "check-build"

CONFIG = """
import {readerAssets} from '../../MindGap/tools/reader/assets.ts';
import {fileURLToPath} from 'node:url';
const local=path=>fileURLToPath(new URL(path,import.meta.url));
export default {
  root:local('./app'),base:'./',plugins:[readerAssets()],worker:{format:'es'},
  resolve:{alias:{react:local('../../MindGap/node_modules/react'),
    'react-dom':local('../../MindGap/node_modules/react-dom')}},
  build:{outDir:local('./check-build'),target:'chrome110',emptyOutDir:true,chunkSizeWarningLimit:1800},
};
"""
HTML = """
<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="icon" href="data:,">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob: data:; font-src 'self' data: blob:; connect-src 'self' blob: data:; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:18px auto;padding:0 12px;background:#f6f6fb;font:16px system-ui}
main{max-width:920px;margin:auto}*{box-sizing:border-box}</style></head>
<body><main><input type="file"><output></output><section></section></main><script type="module" src="./main.tsx"></script></body></html>
"""
HARNESS = """
import React from 'react';
import {createRoot} from 'react-dom/client';
import {PageView,readCourse} from '../../../MindGap/studio/src/reader/index';
const root=createRoot(document.querySelector('section')!);
const output=document.querySelector('output')!;
let file:File;
Object.assign(window,{go,readCourse});
function go(page:number){
  root.render(<React.StrictMode><PageView {...{file,page}}
    onError={e=>{window.lastError=e.message;console.error('render',e,e.cause)}}
    onText={snippet=>{output.textContent=snippet;window.clicks.push(snippet)}}/>
    </React.StrictMode>);
}
const input=document.querySelector('input')!;
input.onchange=async()=>{
  Object.assign(window,{book:null,lastError:null,clicks:[],progress:[]});
  file=input.files![0];
  window.file=file;
  try {
    window.book=await readCourse(file,{onProgress:f=>window.progress.push(f)});
    go(0);
  }catch(e){window.lastError=e.message}
};
"""


def build():
    SITE.mkdir(parents=True, exist_ok=True)
    assert OUT.resolve() == WORK.resolve() / "check-build"
    for path, content in [
        (WORK / "config.mts", CONFIG),
        (SITE / "index.html", HTML),
        (SITE / "main.tsx", HARNESS),
    ]:
        path.write_text(content.replace("/MindGap/", "/" + ROOT.name + "/"), encoding="utf-8")
    subprocess.run(
        [
            "node",
            "node_modules/vite/bin/vite.js",
            "build",
            "--logLevel",
            "warn",
            "--config",
            str(WORK / "config.mts"),
        ],
        cwd=ROOT,
        check=True,
    )
    for asset in (
        "pdf/worker.js",
        "pdf/cmaps/UniGB-UCS2-H.bcmap",
        "pdf/standard_fonts/LiberationSans-Regular.ttf",
        "pdf/wasm/openjpeg.wasm",
        "pptx/licenses/mtx-decompressor-MPL-2.0.txt",
    ):
        assert (OUT / "reader" / asset).is_file(), asset


NS = (
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"'
)


def rels(items):
    values = ['<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">']
    for key, target, kind in items:
        mode = ' TargetMode="External"' if ":" in target else ""
        values.append(
            f'<Relationship Id="{key}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target="{target}"{mode}/>'
        )
    return "".join(values) + "</Relationships>"


def text_shape(text, x=650000, y=900000):
    return f"""<p:sp><p:nvSpPr><p:cNvPr id="3" name="Heading"/><p:cNvSpPr txBox="1"/>
    <p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="11000000" cy="1200000"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
    <p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="4600" b="1"><a:solidFill><a:srgbClr val="393059"/></a:solidFill>
    <a:hlinkClick r:id="link"/></a:rPr><a:t>{text}</a:t></a:r></a:p></p:txBody></p:sp>"""


def make_pptx(p, image_only=False):
    p.set_content(
        "<style>body{background:linear-gradient(128deg,#3b2978,#7569ef 60%,#ffa85b)}"
        "div{height:25vh;margin:30vh 15vw;border:3vw solid white;border-radius:50%}</style><div></div>"
    )
    image = p.screenshot()
    picture = """<p:pic><p:nvPicPr><p:cNvPr id="4" name="Painting"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
    <p:blipFill><a:blip r:embed="img"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
    <p:spPr><a:xfrm><a:off x="7100000" y="1950000"/><a:ext cx="4250000" cy="3450000"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>"""
    chart = """<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
    <p:xfrm><a:off x="700000" y="2150000"/><a:ext cx="5800000" cy="3590000"/></p:xfrm><a:graphic>
    <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="graph"/>
    </a:graphicData></a:graphic></p:graphicFrame>"""
    graph = f"""<c:chartSpace {NS}><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>
    <c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>正确率</c:v></c:tx>
    <c:spPr><a:solidFill><a:srgbClr val="6752CE"/></a:solidFill></c:spPr>
    <c:cat><c:strLit><c:ptCount val="2"/><c:pt idx="0"><c:v>初测</c:v></c:pt><c:pt idx="1"><c:v>复测</c:v></c:pt></c:strLit></c:cat>
    <c:val><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>46</c:v></c:pt><c:pt idx="1"><c:v>85</c:v></c:pt></c:numLit></c:val>
    </c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart>
    <c:catAx><c:axId val="1"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx>
    <c:valAx><c:axId val="2"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>"""
    rows = (
        [("2", picture)]
        if image_only
        else [("2", text_shape("梯度下降") + picture + chart), ("1", text_shape("最小二乘法"))]
    )
    with ZipFile(WORK / ("scan.pptx" if image_only else "slides.pptx"), "w", ZIP_DEFLATED) as z:
        z.writestr("_rels/.rels", rels([("rId1", "ppt/presentation.xml", "officeDocument")]))
        z.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
            + "".join(
                f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
                for i, _ in rows
            )
            + "</Types>",
        )
        z.writestr("ppt/media/image1.png", image)
        z.writestr(
            "ppt/presentation.xml",
            f"<p:presentation {NS}><p:sldIdLst>"
            + "".join(f'<p:sldId id="25{i}" r:id="rId{i}"/>' for i, _ in rows)
            + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
        )
        z.writestr(
            "ppt/_rels/presentation.xml.rels",
            rels([(f"rId{i}", f"slides/slide{i}.xml", "slide") for i, _ in rows]),
        )
        z.writestr(
            "ppt/slideLayouts/layout.xml",
            f"<p:sldLayout {NS}><p:cSld><p:spTree/></p:cSld></p:sldLayout>",
        )
        z.writestr(
            "ppt/slideMasters/master.xml",
            f"<p:sldMaster {NS}><p:cSld><p:spTree/></p:cSld></p:sldMaster>",
        )
        z.writestr(
            "ppt/slideLayouts/_rels/layout.xml.rels",
            rels([("m", "../slideMasters/master.xml", "slideMaster")]),
        )
        for i, body in rows:
            z.writestr(
                f"ppt/slides/slide{i}.xml",
                f"<p:sld {NS}><p:cSld><p:spTree>{body}</p:spTree></p:cSld></p:sld>",
            )
            links = [
                ("lay", "../slideLayouts/layout.xml", "slideLayout"),
                ("img", "../media/image1.png", "image"),
                ("link", "https://external.invalid/teacher", "hyperlink"),
            ]
            if not image_only and i == "2":
                links.extend(
                    [
                        ("note", "../notesSlides/notes.xml", "notesSlide"),
                        ("graph", "../charts/chart.xml", "chart"),
                    ]
                )
                z.writestr(
                    "ppt/notesSlides/notes.xml",
                    f"<p:notes {NS}>{text_shape('先找切线').replace('title', 'body')}</p:notes>",
                )
                z.writestr("ppt/charts/chart.xml", graph)
            z.writestr(f"ppt/slides/_rels/slide{i}.xml.rels", rels(links))


def cmap_pdf():
    """A CJK Type 0 font without glyphs or a ToUnicode map. Reading it
    requires fetching the packaged UniGB and Adobe-GB1 mapping files."""
    phrase = "矩阵求逆".encode("utf-16-be").hex()
    drawing = f"BT /F1 48 Tf 70 240 Td <{phrase}> Tj ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 405] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>",
        "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>",
        "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 >>",
        f"<< /Length {len(drawing)} >>\nstream\n{drawing}\nendstream",
    ]
    text = "%PDF-1.5\n"
    offsets = []
    for index, value in enumerate(objects, 1):
        offsets.append(len(text))
        text += f"{index} 0 obj\n{value}\nendobj\n"
    size = len(text)
    text += "xref\n0 7\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    text += f"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{size}\n%%EOF\n"
    (WORK / "cjk.pdf").write_bytes(text.encode("ascii"))


def fixtures(p):
    cmap_pdf()
    make_pptx(p)
    make_pptx(p, True)
    for filename, headings in [("linear.pdf", ["线性代数", "矩阵乘法"]), ("limit.pdf", ["微积分"])]:
        p.set_content(
            """<!doctype html><html lang="zh-CN"><style>@page{size:960px 540px;margin:0}
        body{margin:0;color:#2b2247;font:28px Arial,"Microsoft YaHei",sans-serif}
        section{break-before:page;padding:86px 80px}strong{font-weight:600;font-size:63px}
        i{display:block;background:#634cd9;width:56px;height:8px;margin-bottom:18px}
        p{margin-top:40px;color:#57489c}</style>"""
            + "".join(
                f"<section><i></i><strong>{t}</strong><p>从具体例子出发，验证每一步推导。</p></section>"
                for t in headings
            )
        )
        p.pdf(path=WORK / filename, prefer_css_page_size=True, print_background=True)
    for name, broken in [("course.lens", False), ("broken.lens", True), ("mismatch.lens", False)]:
        book = {
            "id": "calc",
            "decks": [
                {
                    "id": "b",
                    "title": "第一讲",
                    "count": 2,
                    "pages": [
                        {
                            "n": 1,
                            "text": "错误\n换行\n第三行",
                            "passages": [[0, 2, "人工校对", 1]],
                            "hits": [["线性代数", 825, 2130, 2690, 1600, 0]],
                        },
                        {"n": 2, "text": "", "ocr": "矩阵乘法"},
                    ],
                },
                {"id": "a", "title": "第二讲", "count": 1, "pages": [{"n": 1, "text": "微积分"}]},
                {
                    "id": "c",
                    "title": "第三讲",
                    "count": 1,
                    "pages": [{"n": 1, "text": "只有文字的课程包页面"}],
                },
            ],
            "terms": [{"name": "矩阵", "meaning": "按照行列排列的一组数"}],
        }
        manifest = {
            "format": "LectureLens",
            "version": 1,
            "course": {"id": "calc", "name": "数学", "pages": 4 if not broken else 7, "decks": 3},
            "documents": [{"id": d} for d in ["b", "a", "c"]],
        }
        with ZipFile(WORK / name, "w", ZIP_DEFLATED) as z:
            z.writestr("manifest.json", json.dumps(manifest))
            z.writestr("book.json", json.dumps(book, ensure_ascii=False))
            z.writestr("indexes.json", json.dumps({"edits": {"b": {"1": {"title": "校正版导言"}}}}))
            z.write(
                WORK / ("limit.pdf" if name == "mismatch.lens" else "linear.pdf"), "docs/b/document.pdf"
            )
            z.write(WORK / "limit.pdf", "docs/a/document.pdf")
    (WORK / "notes.md").write_text("# 导论\n举例\n## 练习\n---\n填空", encoding="utf8")
    (WORK / "broken.pdf").write_text("PDF broken", encoding="utf8")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(browser, host, mobile):
    errors = []
    p = browser.new_page(
        viewport={"width": 390 if mobile else 1120, "height": 810},
        is_mobile=mobile,
        has_touch=mobile,
        device_scale_factor=2.625 if mobile else 1,
    )
    p.set_default_timeout(10000)
    p.on("pageerror", lambda e: (print(str(e)), errors.append(str(e))))
    p.on(
        "console", lambda c: print("Browser:", c.text[:400]) if c.type in ["warning", "error"] else None
    )
    p.on(
        "request",
        lambda r: (
            errors.append(r.url) if r.url.startswith("http") and not r.url.startswith(host) else None
        ),
    )
    p.on("popup", lambda _: errors.append("popup"))
    p.goto(host)

    def wait(expr, arg=None):
        # Playwright wait_for_function uses eval, intentionally disabled by the app CSP.
        end = monotonic() + 10
        while not p.evaluate(expr, arg):
            assert monotonic() < end, expr
            p.wait_for_timeout(35)

    wait("window.readCourse!==undefined")
    reader = p.locator(".mg-reader")

    def ready():
        wait("window.lastError||!!document.querySelector('.mg-reader[aria-busy=false]')")
        assert not p.evaluate("window.lastError"), p.evaluate("window.lastError")
        wait(
            "!!document.querySelector('.mg-reader-prose') || document.querySelector('.mg-reader-window > *')?.getBoundingClientRect().width>0"
        )

    def load(name, bad=False):
        p.evaluate("window.book=null;window.lastError=null")
        p.locator("input").set_input_files(WORK / name)
        wait("!!(window.book||window.lastError)")
        if bad:
            wait("!!window.lastError")
            assert p.evaluate("Boolean(window.lastError)"), name
            return
        ready()
        fractions = p.evaluate("progress")
        assert fractions == sorted(fractions) and fractions[0] == 0 and fractions[-1] == 1
        return p.evaluate("book")

    def shot(name):
        suffix = "phone" if mobile else "desktop"
        p.mouse.move(0, 0)
        reader.screenshot(path=WORK / f"{name}-{suffix}.png")

    def go(n):
        p.evaluate("n=>go(n)", n)
        wait(
            "n=>document.querySelector('.mg-reader-window').ariaLabel.startsWith('第 '+(n+1)+' 页')",
            arg=n,
        )
        ready()

    def click(text):
        elem = reader.get_by_text(text, exact=True).first
        elem.tap() if mobile else elem.click()
        assert p.evaluate("clicks.at(-1)") == text, p.evaluate("clicks")

    def cancel():
        assert p.evaluate("""async()=>{
          const c=new AbortController();
          try {
            const fresh=new File([file],file.name);
            await readCourse(fresh,{signal:c.signal,onProgress:f=>{if(f>.05)c.abort()}});
          }catch(e){return e.name==='AbortError'}
          return false;
        }""")

    slides = load("slides.pptx")["slides"]
    print("PPTX", slides)
    assert slides[0]["title"] == "梯度下降" and slides[1]["title"] == "最小二乘法"
    assert all(s in slides[0]["text"] for s in ["先找切线", "正确率", "85"])
    assert not reader.locator("a[href]").count()
    assert reader.locator("img").evaluate("e=>e.naturalWidth>0")
    assert reader.locator("canvas").first.evaluate("e=>e.width>0")
    shot("ppt")
    click("梯度下降")
    bounds = reader.bounding_box()
    position = {"x": bounds["width"] * 0.412, "y": bounds["height"] * 0.52}
    if mobile:
        reader.tap(position=position)
    else:
        reader.click(position=position)
    assert all(word in p.evaluate("clicks.at(-1)") for word in ["复测", "85"]), p.evaluate("clicks")
    cancel()
    go(1)
    click("最小二乘法")
    go(0)
    assert reader.locator("img").count() == 1
    assert load("scan.pptx")["slides"][0]["text"] == ""
    assert reader.locator("img").evaluate("e=>e.naturalWidth>0")
    shot("scan")
    slides = load("linear.pdf")["slides"]
    print("PDF", slides)
    assert [s["title"] for s in slides] == ["线性代数", "矩阵乘法"]
    shot("pdf")
    click("线性代数")
    if not mobile:
        b = reader.get_by_text("线性代数", exact=True).first.bounding_box()
        y = b["y"] + b["height"] / 2
        p.mouse.move(b["x"] + 1, y)
        p.mouse.down()
        p.mouse.move(b["x"] + b["width"] * 0.5, y, steps=12)
        p.mouse.up()
        assert p.evaluate("clicks.at(-1)") == "线性", p.evaluate("clicks")
        p.evaluate("getSelection().removeAllRanges()")
        p.keyboard.down("Control")
        p.mouse.wheel(0, -250)
        p.keyboard.up("Control")
        reader.locator(".mg-reader-reset").click()
        assert reader.locator(".mg-reader-reset").is_hidden()
    else:
        client = p.context.new_cdp_session(p)
        x, y = bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2
        for action, delta in [("touchStart", 30), ("touchMove", 50), ("touchMove", 80), ("touchEnd", 0)]:
            touches = [{"x": x + s * delta, "y": y, "id": s + 1} for s in (-1, 1)] if delta else []
            client.send("Input.dispatchTouchEvent", {"type": action, "touchPoints": touches})
        reader.locator(".mg-reader-reset").wait_for(state="visible")
        shot("zoom")
        reader.locator(".mg-reader-reset").tap()
        assert reader.locator(".mg-reader-reset").is_hidden()
    cancel()
    go(1)
    click("矩阵乘法")
    p.evaluate("""async()=>{
      for(const i of [0,1,0,1,0]) {
        go(i);
        await new Promise(requestAnimationFrame);
      }
    }""")
    ready()
    click("线性代数")
    assert reader.locator("canvas").count() == 1
    assert load("cjk.pdf")["slides"][0]["text"] == "矩阵求逆"
    shot("cjk")
    click("矩阵求逆")
    lens = load("course.lens")
    cancel()
    assert lens["terms"] == [{"term": "矩阵", "definition": "按照行列排列的一组数"}]
    assert lens["slides"][0]["title"] == "校正版导言"
    assert lens["slides"][0]["text"] == "人工校对\n第三行" and lens["slides"][1]["text"] == "矩阵乘法"
    assert lens["slides"][2]["source"] == "第二讲 · 第 1 页"
    shot("lens")
    reader.locator(".mg-reader-hit").click()
    assert p.evaluate("clicks.at(-1)") == "线性代数"
    go(1)
    click("矩阵乘法")
    go(2)
    click("微积分")
    go(3)
    reader.locator(".mg-reader-prose").click(position={"x": 88, "y": 36 if mobile else 53})
    assert p.evaluate("clicks.at(-1)") == "只有文字的课程包页面", p.evaluate("clicks")
    assert len(load("notes.md")["slides"]) == 3
    load("mismatch.lens", bad=True)
    assert "页数不一致" in p.evaluate("lastError")
    load("broken.lens", bad=True)
    load("broken.pdf", bad=True)
    p.close()
    assert not errors, errors


def main():
    build()
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(OUT)))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page()
            fixtures(page)
            page.close()
            for mobile in (False, True):
                exercise(browser, f"http://127.0.0.1:{server.server_port}/", mobile)
            browser.close()
    finally:
        server.shutdown()
    print("Reader OK:", WORK)


if __name__ == "__main__":
    main()
