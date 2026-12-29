"""One local Chrome, synthetic slides, real on-device OCR. See docs/SCANS.md."""
import argparse
import base64
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent / ".work" / "slide-ocr"
sys.path.insert(0, str(ROOT))
from tools.reader.check import NS, rels, text_shape


def lesson_image(heading, body, crop=False, alpha=False):
    pad = 320 if crop else 0
    img = Image.new("RGB", (1280 + pad, 720), "white")
    pen = ImageDraw.Draw(img)
    pen.rectangle((pad, 0, pad + 18, 720), "#5542c4")
    font = ImageFont.truetype("msyh.ttc", 44)
    pen.text((pad + 85, 125), heading, "#242050", font=ImageFont.truetype("msyhbd.ttc", 72))
    pen.text((pad + 85, 315), body, "#242050", font=font)
    if crop:
        pen.rectangle((0, 0, pad - 1, 720), "#e71919")
        pen.text((22, 240), "已裁掉的内容", "white", font=font)
    if alpha:
        img.putalpha(128)
    raw = BytesIO()
    img.save(raw, "JPEG" if crop else "PNG")
    return raw.getvalue()


def fixture():
    deck = OUT / "样本与总体.pptx"
    pic = """<p:pic>
      <p:nvPicPr><p:cNvPr id="4" name="图" descr="替代文字不应读入"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="img"><a:extLst><a:ext uri="local">
        <a14:useLocalDpi xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" val="0"/>
      </a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
    </p:pic>"""
    tree = """<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>
        <a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>"""
    cover = """<p:sp><p:spPr><a:prstGeom prst="rect"/>
      <a:solidFill><a:srgbClr val="ffffff"/></a:solidFill></p:spPr></p:sp>"""
    bodies = [
        pic,
        text_shape("已有正文"),
        pic.replace("<a:stretch>", '<a:srcRect l="20000"/><a:stretch>'),
        pic,  # Hidden slide
        pic + cover,
        pic.replace('id="4"', 'id="4" hidden="true"'),
        pic,  # External relationship
        pic,  # Partially transparent image
        pic.replace('prst="rect"', 'prst="ellipse"'),
        pic,  # Skip
        pic,  # Leave blank
        pic.replace("<a:extLst>", '<a:alphaModFix amt="0"/><a:extLst>'),
        pic.replace('x="0"', 'x="1000"'),  # Extends outside slide
        pic,  # Next batch
    ]
    # Deliberately reverse physical part numbers relative to presentation order.
    parts = list(range(len(bodies), 0, -1))
    with ZipFile(deck, "w", ZIP_DEFLATED) as z:
        put = z.writestr
        put("_rels/.rels", rels([("root", "ppt/presentation.xml", "officeDocument")]))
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
        put("ppt/slideLayouts/layout.xml", f"<p:sldLayout {NS}><p:cSld><p:spTree/></p:cSld></p:sldLayout>")
        put("ppt/slideMasters/master.xml", f"<p:sldMaster {NS}><p:cSld><p:spTree/></p:cSld></p:sldMaster>")
        put("ppt/slideLayouts/_rels/layout.xml.rels", rels([("m", "../slideMasters/master.xml", "slideMaster")]))
        put("ppt/media/one.png", lesson_image("样本均值", "样本均值是所有观测值的算术平均数。"))
        put("ppt/media/two.jpg", lesson_image("样本方差", "样本方差反映数据的离散程度。", crop=True))
        put("ppt/media/alpha.png", lesson_image("半透明文字", "不能推断背景", alpha=True))
        note = text_shape("讲者私有提示").replace('type="title"', 'type="body"')
        put("ppt/notesSlides/n.xml", f"<p:notes {NS}>{note}</p:notes>")
        for page, (i, body) in enumerate(zip(parts, bodies), 1):
            attr = 'show="0"' if page == 4 else ''
            put(f"ppt/slides/slide{i}.xml",
                f'<p:sld {NS} {attr}><p:cSld><p:spTree>{tree}{body}</p:spTree></p:cSld></p:sld>')
            target = {3: "../media/two.jpg", 7: "https://external.invalid/no.png", 8: "../media/alpha.png"}
            links = [("lay", "../slideLayouts/layout.xml", "slideLayout"),
                     ("img", target.get(page, "../media/one.png"), "image")]
            if page == 3:
                links.append(("n", "../notesSlides/n.xml", "notesSlide"))
            put(f"ppt/slides/_rels/slide{i}.xml.rels", rels(links))
    return deck


def exercise(p, port):
    file = fixture()
    origin = f"http://127.0.0.1:{port}/"
    errors, models = [], set()

    def local(route):
        req = route.request
        if req.url.startswith(("http:", "https:")) and (not req.url.startswith(origin) or req.method != "GET"):
            errors.append("unexpected network request")
            return route.abort()
        if "/models/perception/" in req.url:
            models.add(req.url.rsplit("/", 1)[1])
        route.continue_()

    p.context.route("**/*", local)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(30000)
    p.goto(origin, timeout=120000)
    dialog = p.locator("dialog[open]").last

    def tap(label, root=p):
        root.get_by_role("button", name=label, exact=True).first.click()

    def shot(name):
        p.wait_for_timeout(300)
        p.screenshot(path=OUT / f"{name}.png", animations="disabled")
        assert p.evaluate("""() => document.body.scrollWidth <= innerWidth + 1 &&
          [...document.querySelectorAll('.sheet-content,.scan-review,.slide-document,.scan-foot')]
          .every(el => el.scrollWidth <= el.clientWidth + 1)""")

    def state():
        return p.evaluate("""async () => {
            const vault = await import(performance.getEntriesByType('resource')
                .find(r => new URL(r.name).pathname === '/src/core/vault.ts').name);
            await vault.flush();
            const l = vault.getLesson(vault.data().active);
            const src = await vault.originalFile(l, l.deck);
            const bytes = new Uint8Array(await src.arrayBuffer());
            return {slides:l.slides, notes:l.notes, page:l.page, deck:l.deck,
                original:btoa(Array.from(bytes, x => String.fromCharCode(x)).join(''))};
        }""")

    with p.expect_file_chooser() as chooser:
        tap("导入课件", p.locator(".home-tools"))
    chooser.value.set_files(file)
    tap("进入课堂", dialog)
    p.locator(".mg-reader-pptx img").first.wait_for(timeout=90000)
    tap("记一笔")
    dialog.locator("textarea").first.fill("样本均值与方差")
    tap("保存笔记", dialog)
    before = state()
    assert before["notes"] and before["original"] == base64.b64encode(file.read_bytes()).decode()
    p.locator(".toast").wait_for(state="hidden")
    shot("01-phone")

    tap("识别本页文字")
    tap("取消", dialog)
    expect(dialog).to_have_count(0)
    assert state() == before

    tap("识别本页文字")
    first = dialog.locator('[name="page0"]')
    first.wait_for(timeout=150000)
    assert "样本均值" in first.input_value(), first.input_value()
    assert {"tiny_det.onnx", "small_rec.onnx"} <= models, models
    print("P1:", first.input_value(), flush=True)
    shot("02-review")
    tap("放大图片", dialog)
    assert dialog.locator(".enlarged").evaluate("el => el.scrollWidth > el.clientWidth")
    tap("还原图片", dialog)
    first.fill("此处改动不提交")
    tap("关闭", dialog)
    tap("放弃更改", dialog)
    assert state() == before

    tap("批量识别 · 13 页")
    first.wait_for(timeout=180000)
    assert state() == before
    assert dialog.locator("textarea").count() == 4, dialog.inner_text()
    cropped = dialog.locator('[name="page2"]')
    print("P3:", cropped.input_value(), flush=True)
    assert "样本方差" in cropped.input_value()
    assert all(s not in cropped.input_value() for s in ["已裁掉", "私有提示", "替代文字"])
    # The hidden strip is bright red. Check the actual preview pixels, not
    # merely whether the recognizer happened to overlook the text on it.
    preview = dialog.locator("img").nth(1)
    preview.scroll_into_view_if_needed()
    assert preview.evaluate("""async img => {
        await img.decode();
        const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for(let i=0;i<pixels.length;i+=4) if (pixels[i]>190 && pixels[i+1]<80) return false;
        return true;
    }""")
    notice = dialog.locator(".scan-skipped summary")
    expect(notice).to_contain_text("已跳过 8 页")
    notice.click()
    warnings = dialog.locator(".scan-skipped p").all_inner_texts()
    print("Skipped:", warnings, flush=True)
    assert [w.split(" ")[0] for w in warnings] == ["P4", "P5", "P6", "P7", "P8", "P9", "P12", "P13"]
    assert "隐藏" in warnings[0] and "叠放" in warnings[1] and "透明" in warnings[4]
    shot("03-skipped")
    notice.click()
    preview.evaluate("el => el.scrollIntoView({block:'center'})")
    shot("03-crop")
    first.fill("样本均值\n核对过的均值")
    cropped.fill("样本方差\n核对过的方差")
    tap("跳过本页", dialog.locator(".scan-review").nth(2))
    dialog.locator('[name="page10"]').fill("  ")
    dialog.get_by_role("checkbox").check()
    tap("采纳 2 页", dialog)
    dialog.locator('[name="page13"]').wait_for(timeout=120000)
    tap("采纳 1 页", dialog)
    expect(p.locator(".paper-slide")).to_contain_text("核对过的均值")
    saved = state()
    assert all(saved[k] == before[k] for k in ["deck", "original", "notes", "page"])
    assert [i + 1 for i, row in enumerate(saved["slides"]) if row != before["slides"][i]] == [1, 3, 14]
    assert saved["slides"][2]["text"] == "样本方差\n核对过的方差\n演讲者备注：\n讲者私有提示"
    assert "样本均值" in saved["slides"][13]["text"]
    assert saved["slides"][1]["text"] == "已有正文"
    shot("04-saved")

    # Exercise the original scan path in the same client after a PPTX job.
    tap("返回")
    doc = OUT / "抽样.pdf"
    Image.open(BytesIO(lesson_image("抽样方法", "简单随机抽样"))).save(doc)
    with p.expect_file_chooser() as chooser:
        tap("导入课件", p.locator(".home-tools"))
    chooser.value.set_files(doc)
    tap("进入课堂", dialog)
    tap("识别本页文字")
    first.wait_for(timeout=120000)
    assert "抽样方法" in first.input_value()
    tap("采纳 1 页", dialog)
    expect(p.locator(".paper-slide")).to_contain_text("抽样方法")
    assert "抽样方法" in state()["slides"][0]["text"]
    tap("原页")
    expect(p.get_by_role("region", name="第 1 页，选中文字查看关联")).to_be_visible()
    tap("文字")
    expect(p.locator(".paper-slide")).to_contain_text("抽样方法")
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4195)
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            page = browser.new_page(locale="zh-CN", viewport={"width": 390, "height": 844},
                                    has_touch=True, is_mobile=True, service_workers="block")
            exercise(page, args.port)
        finally:
            browser.close()
    print("PASS: local PPTX OCR, two batches, review, cancel and no overwrite")
