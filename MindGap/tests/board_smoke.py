"""Unattended camera analysis, reversible views and opt-in cropped-only storage."""
import argparse
from base64 import b64decode, b64encode
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from auto_frame_smoke import fixture
from client_smoke import App, expect, sync_playwright
from find_page_smoke import oblique, slides


def dimensions(img):
    return img.evaluate("async e=>{await e.decode();return [e.naturalWidth,e.naturalHeight]}")


def expect_view(img, size):
    # The preview keeps the last decoded frame while loading its replacement.
    # Calling decode() immediately after a tap can still return that old frame.
    expect(img).to_have_js_property("naturalWidth", size[0])
    expect(img).to_have_js_property("naturalHeight", size[1])
    assert dimensions(img) == size


def send(a, photo):
    if a.page.viewport_size["width"] < 720:
        a.tab("笔记")
        a.pick("补照片", photo)
    else:
        a.pick("照片", photo)
    return a.l(".photo-editor")


def save(a, form, text):
    form.locator("textarea").last.fill(text)
    a.tap("保存笔记", form)
    expect(form).to_have_count(0)
    assert not a.failures, a.failures


def detail(a, title):
    a.l(".note-copy").filter(has_text=title).click()
    expect(a.top).to_contain_text(title)
    return a.top.locator(".enlarge img")


def export_original(a, out):
    with a.page.expect_download() as evt:
        a.tap("导出原图", a.top)
    evt.value.save_as(out)
    return out.read_bytes()


def compare(a, size, *, saved=False):
    a.tap("放大板面" if saved else "核对取景", a.top)
    panel = a.top.locator(".board-compare")
    photo = panel.locator("img")
    expect(photo).to_be_visible()
    assert dimensions(photo) == size
    window = panel.locator(".board-compare-window")
    initial = window.bounding_box()["height"]
    a.tap("原图选区", panel)
    expect(photo).to_have_js_property("naturalWidth", 1440)
    expect(window).to_have_attribute("aria-busy","false")
    assert window.bounding_box()["height"] >= initial - 1
    assert dimensions(photo) == [1440, 960]
    # The polygon must cover the image itself, not any letterbox around it.
    for zoom in [False, True]:
        if zoom:
            before = photo.bounding_box()["width"]
            a.tap("放大", panel)
            expect(panel.locator(".zoomed")).to_be_visible()
            assert abs(photo.bounding_box()["width"] - 2 * before) < 2
            viewport = panel.locator(".board-compare-window")
            at = viewport.bounding_box()
            x,y = at["x"]+at["width"]/2,at["y"]+at["height"]/2
            offset = viewport.evaluate("e=>e.scrollLeft")
            assert offset > 30, offset
            a.page.mouse.move(x,y)
            a.page.mouse.down()
            a.page.mouse.move(x+26,y,steps=4)
            a.page.mouse.up()
            assert viewport.evaluate("e=>e.scrollLeft") <= offset - 18
        mask = panel.locator(".board-mask")
        frame, box = mask.bounding_box(), photo.bounding_box()
        assert all(abs(frame[k]-box[k]) < 1 for k in box), (frame, box)
        assert abs(box["width"]/box["height"] - 1.5) < 0.01
        assert mask.locator("polygon").first.evaluate("e=>e.points.length") == 4
        assert panel.evaluate("e=>e.scrollWidth <= e.clientWidth + 1")
        if not saved and not zoom:
            a.shot("board-compare")
    a.tap("适应",panel)
    a.tap("校正后",panel)
    expect(photo).to_have_js_property("naturalWidth",size[0])
    expect(panel.locator(".board-mask")).to_have_count(0)
    a.close()


def board(a, deck, photo, folder):
    a.enter(deck)
    form = send(a, photo)
    # No click, manual crop, page search, OCR request or change to the form.
    expect(form).to_contain_text("已校正", timeout=35000)
    expect(form.get_by_text("自动匹配到 P2")).to_be_visible(timeout=35000)
    pin = form.get_by_label("关联课件页")
    stamp = form.get_by_label(re.compile("课堂秒数"))
    expect(pin).to_have_value("1")
    expect(stamp).to_have_value("0")
    img = form.locator(".board-preview img")
    size = dimensions(img)
    assert 1.62 < size[0] / size[1] < 1.94 and size[0] < 1400, size
    a.shot("board-automatic")
    compare(a, size)
    expect(pin).to_have_value("1")
    expect(stamp).to_have_value("0")
    expect(a.b("用原图", form)).to_be_enabled()
    a.tap("改回 P1", form)
    expect(pin).to_have_value("0")
    a.tap("用原图", form)
    expect(form).not_to_contain_text("只存板面")
    expect_view(img, [1440, 960])
    a.tap("用板面", form)
    expect(a.b("按画面找页", form)).to_contain_text("核对 P2", timeout=30000)
    expect(pin).to_have_value("0")
    expect_view(img, size)
    save(a, form, "只保存一份原件")
    thumb = a.l(".note-copy").filter(has_text="只保存一份原件").locator("img")
    expect(thumb).to_be_visible()
    assert dimensions(thumb) == size
    opened = detail(a, "只保存一份原件")
    expect(a.b("看原图", a.top)).to_be_visible()
    assert dimensions(opened) == size
    a.shot("board-detail")
    a.tap("看原图", a.top)
    expect_view(opened, [1440, 960])
    assert export_original(a, folder / "full.jpg") == photo.read_bytes()
    a.tap("看板面", a.top)
    expect_view(opened, size)
    a.close()
    a.page.reload()
    a.l(".cover-title").click()
    a.l(".lesson-head").wait_for()
    if a.page.viewport_size["width"] < 720:
        a.tab("笔记")
    reopened = detail(a, "只保存一份原件")
    expect(a.b("看原图", a.top)).to_be_visible()
    assert dimensions(reopened) == size
    compare(a, size, saved=True)
    a.tap("整理照片与识字", a.top)
    expect(a.b("用原图", form)).to_be_enabled()
    expect(a.b("按画面找页", form)).to_contain_text("核对 P2", timeout=30000)
    expect(pin).to_have_value("0")
    a.tap("用原图", form)
    a.tap("保存更改", form)
    expect(form).to_have_count(0)
    expect(a.b("看板面", a.top)).to_have_count(0)
    expect_view(a.top.locator(".enlarge img"), [1440, 960])
    a.close()
    new = send(a, photo)
    expect(a.b("只存板面", new)).to_be_enabled(timeout=25000)
    new.locator("textarea").first.fill("我在板面上校对的术语")
    a.tap("只存板面", new)
    expect(new.locator("textarea").first).to_have_value("我在板面上校对的术语")
    expect(new).to_contain_text("只保存矫正后的照片")
    pin.select_option("0")
    save(a, new, "只存板面测试")
    shot = detail(a, "只存板面测试")
    assert dimensions(shot) == size
    expect(a.b("看原图", a.top)).to_have_count(0)
    out = folder / "crop.jpg"
    exported = export_original(a, out)
    assert exported != photo.read_bytes()
    assert shot.evaluate("""async (img, encoded) => {
        const bytes = new Uint8Array(await (await fetch(img.src)).arrayBuffer());
        const raw = atob(encoded);
        return bytes.length === raw.length && bytes.every((x,i) => x === raw.charCodeAt(i));
    }""", b64encode(exported).decode())
    print("PASS automatic perspective and full-page pin, undo, saved corners, raw export, reload, full-only and board-only", size)


def shared(a, folder, picture):
    """Pre-0.10.0 full photos, and imported notes sharing an attachment."""
    lecture = folder / "查找.md"
    lecture.write_text("# 二分查找\n缩小边界前先看目标值。", "utf-8")
    a.enter(lecture)
    raw = b64encode(picture.read_bytes()).decode()
    key = a.page.evaluate("""async raw => {
      const {change, data, flush} = await import('/src/core/vault.ts');
      const {newAttachment, uid} = await import('/src/core/model.ts');
      const img = new File([Uint8Array.from(atob(raw),v=>v.charCodeAt(0))],'原件.jpg',{type:'image/jpeg'});
      const file = newAttachment(img,img.name,'photo');
      change(data().active, l => {
        l.files.push(file);
        l.notes.push({id:uid(),time:0,pinnedPage:0,text:'升级前的照片',star:false,
                      file:file.id,type:'photo',created:l.date,updated:1});
      },new Map([[file.id,img]]));
      await flush();
      return file.id;
    }""", raw)
    def duplicate():
        a.page.evaluate("""async () => {
          const {change, data, flush}=await import('/src/core/vault.ts');
          const {uid}=await import('/src/core/model.ts');
          change(data().active,l=>{
            l.notes.push({...l.notes[0],id:uid(),text:'共用原件',board:false});
          });
          await flush();
        }""")

    def refresh():
        a.page.reload()
        a.l(".cover-title").click()
        a.l(".lesson-head").wait_for()

    def check(title, expected):
        expect(a.l(".type-photo")).to_have_count(1)
        thumb = a.l(".type-photo img")
        expect(thumb).to_be_visible()
        assert dimensions(thumb) == expected
        assert dimensions(detail(a,title)) == expected
        a.close()
        ratio = a.page.evaluate("""async () => {
          const {data,getLesson,readFile}=await import('/src/core/vault.ts');
          const {pack,unpack,snapshot}=await import('/src/core/handoff.ts');
          const {plan}=await import('/src/handout/plan.ts');
          const {prepare}=await import('/src/handout/prepare.ts');
          const l=getLesson(data().active), n=l.notes[0];
          const file=await pack(snapshot(data(),l.id),readFile,'',()=>{},undefined,'lesson');
          const {incoming}=await unpack(new File([file],'复查.mgpack'),'',()=>{});
          const copy=incoming.lessons[0];
          if(JSON.stringify(copy.notes[0].board)!==JSON.stringify(n.board)||
             copy.files.filter(f=>f.id===n.file).length!==1)throw Error('Missing image');
          const layout=plan(l,{title:'核对取景',audio:false,slides:false,photos:true,ids:new Set([n.id])});
          const paper=await prepare(l,layout,new AbortController().signal,()=>{});
          const image=paper.main.querySelector("img");
          if(!image?.src.startsWith('data:image/'))throw Error('No embedded illustration');
          const probe = new Image();
          probe.src=image.src;
          await probe.decode();
          return probe.naturalWidth / probe.naturalHeight;
        }""")
        assert abs(ratio - expected[0] / expected[1]) < .01, (ratio, expected)

    def remove(title, last=False):
        detail(a,title)
        a.tap("删除这条记录",a.top)
        expect(a.top).to_contain_text("关联图片也会从本机移除" if last else "原件会保留")
        a.tap("确认删除",a.top)
        expect(a.l("dialog[open]")).to_have_count(0)
        refresh()

    refresh()
    source = [1920,1200]
    check("升级前的照片",source)
    detail(a,"升级前的照片")
    a.tap("整理照片与识字",a.top)
    form=a.l(".photo-editor")
    expect(a.b("用板面",form)).to_be_visible(timeout=25000)
    form.locator("textarea").last.fill("只改标题")
    a.tap("保存更改",form)
    expect(form).to_have_count(0)
    expect(a.b("看原图",a.top)).to_have_count(0)
    assert dimensions(a.top.locator(".enlarge img")) == source
    a.tap("整理照片与识字",a.top)
    a.tap("用板面",form)
    expect(form).to_contain_text("AI 已校正")
    framed=dimensions(form.locator(".board-preview img"))
    assert framed!=source
    a.tap("保存更改",form)
    expect(form).to_have_count(0)
    expect(a.b("看原图",a.top)).to_be_visible()
    a.close()
    duplicate()
    remove("共用原件")
    check("只改标题",framed)
    duplicate()
    remove("只改标题")
    check("共用原件",source)
    remove("共用原件",last=True)
    assert a.page.evaluate("""async key => {
      const {data,getLesson,readFile}=await import('/src/core/vault.ts');
      const l=getLesson(data().active);
      if(l.notes.length||l.files.some(f=>f.id===key))return false;
      try {await readFile(key);return false}
      catch(e){return String(e).includes('未找到本机文件')}
    }""",key)
    print("PASS legacy full photo, shared raw/board scope in handouts and packages, last reference release")


def timing(a, folder, picture):
    lesson = folder / "时间核对.md"
    lesson.write_text("# 物态变化\n在平面镜上观察水汽。", "utf-8")
    a.enter(lesson)
    a.page.evaluate("""async () => {
      const {change, data} = await import('/src/core/vault.ts');
      change(data().active, l => {
        l.duration = 80;
        l.cues = Array.from({length:29},(_,i) => ({start:2*i+.125,end:2*i+1.5,
          text:i===24?'看，玻璃表面的水雾，逐渐消散。':'请大家看一下图表。'}));
      })
    }""")
    form = send(a, picture)
    ocr = form.locator("textarea").first
    stamp = form.get_by_label(re.compile("课堂秒数"))
    stamp.fill("8.625")
    ocr.fill("玻 璃表面的水雾\n逐渐消散")
    target = form.locator(".photo-speech")
    expect(target).to_contain_text("水雾", timeout=15000)
    expect(stamp).to_have_value("8.625")
    a.shot("board-quote")
    target.click()
    expect(a.top.locator('.photo-point[aria-pressed="true"]')).to_contain_text("水雾")
    expect(a.top.locator('.photo-point[aria-pressed="true"]')).to_be_in_viewport(ratio=0.98)
    assert a.top.locator('.photo-point[aria-pressed="true"]').evaluate("""e=>{
      const r=e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }""")
    a.shot("board-sentence")
    a.top.get_by_role("button", name=re.compile("^对齐到 00:48")).click()
    expect(stamp).to_have_value("48.125")
    a.tap("还原时间", form)
    expect(stamp).to_have_value("8.625")
    ocr.fill("请大家看一下图表")
    expect(target).to_have_count(0)
    print("PASS one real matching cue in a later group, no silent retime, restore, repeated text abstains")


def local_ocr(a, folder, picture):
    # Dev-only bridge for the 'models already installed' signal. The JPG,
    # rectifier, OCR runtime, Chinese models, editor and save path are real.
    a.page.add_init_script("""Object.defineProperty(window.chrome,'webview',{value:{
        addEventListener(_,f){this.listener=f},postMessage({id}) {
          queueMicrotask(()=>this.listener({data:{id,ok:true,data:{}}}));
        }
    }});localStorage.setItem('mindgap.update.checked',String(Date.now()))""")
    a.page.reload()
    a.l(".cover-title").click()
    a.l(".lesson-head").wait_for()
    def take():
        import base64
        a.page.evaluate("""async raw => {
          const {photoNote} = await import('/src/ui/Notes.tsx');
          const {data,getLesson}=await import('/src/core/vault.ts');
          const file=new File([Uint8Array.from(atob(raw),x=>x.charCodeAt(0))],'黑板.jpg',{type:'image/jpeg'});
          photoNote(getLesson(data().active),file,false,{time:0,page:0});
        }""",base64.b64encode(picture.read_bytes()).decode())
        return a.l(".photo-editor")
    form = take()
    ocr = form.locator("textarea").first
    expect(ocr).to_have_value(re.compile("二分查找"),timeout=120000)
    assert "目标值" in ocr.input_value() and "通知" not in ocr.input_value(), ocr.input_value()
    a.shot("board-automatic-ocr")
    save(a, form, "无须点击识别")
    take()
    expect(a.b("取消识别", form)).to_be_visible(timeout=30000)
    ocr.fill("我校正的术语")
    expect(a.b("重新提取文字",form)).to_be_enabled()
    a.page.wait_for_timeout(650)
    expect(ocr).to_have_value("我校正的术语")
    # Adopt a separately rendered manual crop after correcting text on
    # the first view. It should run OCR again on those exact new bytes.
    a.tap("框选矫正",form)
    a.top.locator(".pc-image").wait_for()
    a.b("左上角",a.top).press("ArrowRight")
    a.tap("预览矫正",a.top)
    a.tap("使用这张",a.top)
    expect(ocr).to_have_value(re.compile("二分查找"),timeout=120000)
    assert "目标值" in ocr.input_value() and "通知" not in ocr.input_value()
    a.shot("board-adjusted-ocr")
    ocr.fill("我在新选区的校订")
    a.tap("恢复原图",form)
    a.tap("恢复原图",a.top)
    expect(ocr).to_have_value("我校正的术语")
    print("PASS automatic OCR on initial and adjusted boards; typed text wins on restore")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--only", nargs="+", choices=["desktop","phone","speech","ocr","shared"],default=["desktop","phone"])
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True,parents=True)
    with TemporaryDirectory() as d, sync_playwright() as pw:
        folder = Path(d)
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        if any(x in args.only for x in ["desktop","phone"]):
            pdf, images, *_ = slides(browser,folder)
            tilted = oblique(browser,folder,images[1])
        if any(x in args.only for x in ["speech","ocr","shared"]):
            setup = browser.new_page(locale="zh-CN")
            picture = folder/"教室.jpg"
            picture.write_bytes(b64decode(fixture(setup,"clutter")[0]))
            setup.context.close()
        for case in args.only:
            size = (360,760) if case in ("phone","speech") else (1280,832)
            output = args.output / case
            output.mkdir(exist_ok=True)
            a = App(browser,args.port,output,*size)
            try:
                if case == "speech":
                    timing(a,folder,picture)
                elif case == "shared":
                    shared(a,folder,picture)
                elif case == "ocr":
                    local_ocr(a,folder,picture)
                else:
                    board(a,pdf,tilted,folder)
                assert not a.failures, a.failures
            except Exception:
                print(a.failures, a.l('body').inner_text()[-545:])
                a.page.screenshot(path=output/"failure.png")
                raise
            finally:
                a.exit()
        browser.close()
