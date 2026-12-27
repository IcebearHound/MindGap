"""py -B tests/slide_projection_smoke.py --port 4176 (local Vite, Chrome, Playwright and Pillow)."""
import argparse
import base64
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

from PIL import Image, ImageChops, ImageDraw, ImageStat
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.reader.check import HTML, NS, rels, text_shape


def box(x, y, w, h):
    return (f'<a:xfrm><a:off x="{9525*x}" y="{9525*y}"/>'
            f'<a:ext cx="{9525*w}" cy="{9525*h}"/></a:xfrm>')


def rect(i, color, *bounds):
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{i}" name="Panel"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
            f'<p:spPr>{box(*bounds)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
            f'<a:solidFill><a:srgbClr val="{color}"/></a:solidFill></p:spPr></p:sp>')


def picture(i, x=700):
    return f"""<p:pic><p:nvPicPr><p:cNvPr id="{i}" name="Plot" descr="替代文字"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="plot"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr>{box(x,220,480,360)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>"""


def fixture(*, valid_notes=False):
    img = Image.new("RGB", (960, 720), "#ddf3ec")
    pen = ImageDraw.Draw(img)
    pen.rectangle((0, 0, 179, 719), "#ee1515")  # Must remain behind a foreground shape on page 1.
    for i, height in enumerate([95, 320, 480, 575, 355, 120]):
        pen.rectangle((250 + i * 110, 630 - height, 325 + i * 110, 630), "#098760")
    png, jpg = BytesIO(), BytesIO()
    img.save(png, "PNG")
    img.save(jpg, "JPEG")
    wide, animated = BytesIO(), BytesIO()
    Image.new("RGB", (8193, 12)).save(wide, "PNG")
    Image.new("RGB", (32, 32)).save(animated, "PNG", save_all=True, append_images=[Image.new("RGB", (32, 32), "red")])
    title = text_shape("样本均值与总体均值")
    line = text_shape("E(X) = μ", 850000, 2670000).replace('id="3"', 'id="5"').replace('sz="4600"', 'sz="3800"')
    pic = picture(7)
    embedded = pic.replace('r:embed="plot"/>', '''r:embed="plot"><a:extLst><a:ext uri="local">
       <a14:useLocalDpi xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" val="0"/>
       </a:ext></a:extLst></a:blip><a:srcRect/>''')
    crop = pic.replace("<a:stretch>", '<a:srcRect l="20000"/><a:stretch>')
    rows = [
        title + rect(4, "EFEEFF", 70, 225, 510, 350) + line + embedded + rect(6, "5943BA", 690, 210, 116, 380),
        text_shape("二分查找的终止条件") + rect(4, "D6E3F0", 60, 245, 1040, 160) + line.replace("E(X) = μ", "lo &lt; hi"),
        title + pic,  # second copy inherited from the slide layout
        title + crop,
        title + pic,  # hidden slide
        title.replace('id="3"', 'id="3" hidden="true"') + pic,
        title + pic.replace('prst="rect"', 'prst="ellipse"'),
        title + pic.replace('r:embed="plot"/>', 'r:embed="plot"><a:alphaModFix amt="0"/></a:blip>'),
        title + pic.replace("r:embed", "r:link"),
        title + pic,  # external relationship
        title + pic,  # animation
        title + pic,  # broken image bytes
        title + picture(7, 940),  # off-page
        title,  # inherited crop
        title + pic.replace('r:embed="plot"', 'r:embed="absent"'),
        title + "<p:graphicFrame/>",
        title + pic,  # excessive side length
        title + pic,  # APNG
        title + embedded.replace("useLocalDpi", "svgBlip"),
        title + pic.replace("<a:fillRect/>", '<a:fillRect l="-20000"/>'),
    ]
    parts = list(range(len(rows), 0, -1))  # ZIP order is not presentation order.
    result = BytesIO()
    with ZipFile(result, "w", ZIP_DEFLATED) as archive:
        put = archive.writestr
        put("_rels/.rels", rels([("book", "ppt/presentation.xml", "officeDocument")]))
        put("[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
            + ''.join(f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' for i in parts)
            + '</Types>')
        put("ppt/presentation.xml", f"<p:presentation {NS}><p:sldIdLst>"
            + ''.join(f'<p:sldId id="{256+i}" r:id="r{i}"/>' for i in parts)
            + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>')
        put("ppt/_rels/presentation.xml.rels", rels([(f"r{i}", f"slides/slide{i}.xml", "slide") for i in parts]))
        put("ppt/media/plot.png", png.getvalue())
        put("ppt/media/plot.jpg", jpg.getvalue())
        put("ppt/media/broken.png", b"invalid image")
        put("ppt/media/wide.png", wide.getvalue())
        put("ppt/media/animated.png", animated.getvalue())
        # The reader-only check traps any attempt to render speaker notes.
        # Full course import also parses those notes for the separate text
        # view, which correctly rejects a DOCTYPE before the UI can open.
        note = (f'<p:notes {NS}><p:cSld><p:spTree>{text_shape("仅讲者可见")}</p:spTree></p:cSld></p:notes>'
                if valid_notes else '<!DOCTYPE notes><notes>仅讲者可见</notes>')
        put("ppt/notesSlides/private.xml", note)
        tree = '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
        for key, extra in [("base", ""), ("masked", crop), ("double", picture(6, 100))]:
            put(f"ppt/slideLayouts/{key}.xml",
                f"<p:sldLayout {NS}><p:cSld><p:spTree>{tree}{extra}</p:spTree></p:cSld></p:sldLayout>")
            media = "../media/plot.jpg" if key == "double" else "../media/plot.png"
            put(f"ppt/slideLayouts/_rels/{key}.xml.rels",
                rels([("m", "../slideMasters/master.xml", "slideMaster"), ("plot", media, "image")]))
        master = tree + rect(30, "7053C3", 0, 0, 24, 720)
        put("ppt/slideMasters/master.xml",
            f"<p:sldMaster {NS}><p:cSld><p:spTree>{master}</p:spTree></p:cSld></p:sldMaster>")
        for page, (i, body) in enumerate(zip(parts, rows), 1):
            show = 'show="0"' if page == 5 else ""
            action = '<p:childTnLst><p:set><p:cBhvr><p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst>'
            timing = ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" nodeType="tmRoot">'
                      + (action if page == 11 else '') + '</p:cTn></p:par></p:tnLst></p:timing>')
            put(f"ppt/slides/slide{i}.xml",
                f"<p:sld {NS} {show}><p:cSld><p:spTree>{tree}{body}</p:spTree></p:cSld>{timing}</p:sld>")
            media = {3: "../media/plot.jpg", 10: "https://external.invalid/photo.png", 12: "../media/broken.png",
                     17: "../media/wide.png", 18: "../media/animated.png"}
            layout = {3: "double", 14: "masked"}.get(page, "base")
            put(f"ppt/slides/_rels/slide{i}.xml.rels", rels([
                ("layout", f"../slideLayouts/{layout}.xml", "slideLayout"),
                ("plot", media.get(page, "../media/plot.png"), "image"),
                ("note", "../notesSlides/private.xml", "notesSlide"),
                ("link", "https://external.invalid/teacher", "hyperlink"),
            ]))
    return result.getvalue(), len(rows)


def exercise(p, origin, preview):
    file, count = fixture()
    errors = []
    html = HTML.split('<body>')[0] + """<body style="margin:0; padding:0"><input type="file">
        <section class="mg-reader-window" style="width:min(640px, 100vw)"></section><button hidden></button></body>"""

    def local(route):
        request = route.request
        if request.url == origin + "projection":
            return route.fulfill(body=html, content_type="text/html")
        if request.method != "GET" or not request.url.startswith(origin):
            errors.append(request.url[:100])
            return route.abort()
        route.continue_()

    p.route("**/*", local)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(origin + "projection")
    p.add_style_tag(content=(ROOT / "studio/src/reader/reader.css").read_text(encoding="utf-8"))
    p.locator("input").set_input_files({"name": "课件.pptx", "mimeType": "application/zip", "buffer": file})
    p.evaluate("""async () => {
        const {pptxProjection} = await import('/src/reader/projection.ts');
        const {pptxPage} = await import('/src/reader/powerpoint.ts');
        const {mountPaper} = await import('/src/reader/interact.ts');
        const {ReaderError} = await import('/src/reader/common.ts');
        const file = document.querySelector("input").files[0], view = document.querySelector('section');
        const active = new Set(), create = URL.createObjectURL, revoke = URL.revokeObjectURL;
        let opened = 0;
        URL.createObjectURL = blob => { const url = create.call(URL, blob); active.add(url); ++opened; return url; };
        URL.revokeObjectURL = url => { active.delete(url); revoke.call(URL, url); };
        const check = () => {
            if (active.size || document.querySelector('.mg-reader-pptx')) throw Error('slide resources retained');
        };
        const scan = new AbortController();
        window.draw = async (index, signal = scan.signal) => {
            const canvas = await pptxProjection(file, index, signal);
            try {
                if (canvas.width !== 640 || canvas.height !== 360) throw Error('wrong slide size');
                canvas.getContext('2d').getImageData(0,0,640,360);
                return canvas.toDataURL().split(',')[1];
            } finally { canvas.width = 0; check(); }
        };
        window.show = async index => {
            const stop = new AbortController();
            const paper = await pptxPage(file, index, stop.signal, () => {});
            const dispose = mountPaper(view, document.querySelector('button'), paper);
            window.hide = () => { dispose(); stop.abort(); delete window.hide; check(); };
        };
        window.skip = async count => {
            const before = opened;
            for (let i = 3; i <= count; ++i) {
                try { await draw(i); throw Error('expected skip at ' + i); }
                catch (e) { if (!(e instanceof ReaderError)) throw e; }
                check();
            }
            if (before !== opened) throw Error('a rejected page loaded media');
            for (const at of ['before', 'layout', 'decode']) {
                const stop = new AbortController(), watch = new MutationObserver(() => {
                    if (document.querySelector('.mg-reader-pptx')) stop.abort();
                });
                const decode = HTMLImageElement.prototype.decode;
                if (at === 'before') stop.abort();
                if (at === 'layout') watch.observe(document.body, {childList: true});
                if (at === 'decode') HTMLImageElement.prototype.decode = function () {
                    const pending = decode.call(this);
                    if (this.src.startsWith('data:image/svg+xml')) stop.abort();
                    return pending;
                };
                try { await draw(0, stop.signal); throw Error('expected cancellation'); }
                catch (e) { if (e.name !== 'AbortError') throw e; }
                finally { watch.disconnect(); HTMLImageElement.prototype.decode = decode; }
                check();
            }
        };
        window.repeat = async () => {
            const start = performance.now();
            for (let i = 0; i < 18; ++i) {
                const c = await pptxProjection(file, i % 3, scan.signal);
                c.getContext('2d').getImageData(0, 0, 640, 360);
                c.width = 0;
                check();
            }
            const ms = Math.round(performance.now() - start);
            scan.abort();
            return ms;
        };
        window.annotate = async () => {
            const {snapshot, size, release} = await import('/src/ink/paper.ts');
            const ink = new AbortController(), paper = await snapshot(file, 0, ink.signal);
            if (paper.width !== size(1280, 720).width || paper.image.naturalWidth !== paper.width)
                throw Error('wrong annotation size');
            release(paper);
            ink.abort();
            check();
        };
    }""")
    for i in range(3):
        p.evaluate("i => show(i)", i)
        live = p.locator("section").screenshot()
        p.evaluate("hide()")
        shot = base64.b64decode(p.evaluate("i => draw(i)", i))
        actual, reference = (Image.open(BytesIO(buf)).convert("RGB") for buf in [shot, live])
        error = max(ImageStat.Stat(ImageChops.difference(actual.resize(reference.size), reference)).mean)
        print(f"Page {i+1} at {reference.size}: max channel MAE {error:.2f}")
        if preview:
            for buf in [live, shot]:
                print("PREVIEW", base64.b64encode(buf).decode())
        assert error < 6
        if i == 0:
            colors = actual.getcolors(actual.width * actual.height)
            assert not any(r > 180 and max(g, b) < 70 for _, (r, g, b) in colors)
            assert sum(n for n, (r, g, b) in colors if g > 100 and r < 30 and b < 105) > 3000
    p.evaluate("n => skip(n)", count)
    print("18 pages:", p.evaluate("repeat()"), "ms")
    # Detached image elements can pin a complete page even after its blob
    # URLs have been revoked. Check that repeated scans release these too.
    cdp = p.context.new_cdp_session(p)
    cdp.send("DOM.enable")
    cdp.send("HeapProfiler.collectGarbage")
    detached = cdp.send("DOM.getDetachedDomNodes")["detachedNodes"]
    retained = [tree["treeNode"]["nodeName"] for tree in detached if tree["treeNode"]["nodeName"] in ("DIV", "IMG")]
    assert not retained, retained
    cdp.detach()
    p.evaluate("annotate()")
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for width in (920, 390):
            page = browser.new_page(viewport={"width": width, "height": 844}, is_mobile=width < 500, has_touch=width < 500)
            exercise(page, f"http://127.0.0.1:{args.port}/", args.preview)
            page.context.close()
        browser.close()
