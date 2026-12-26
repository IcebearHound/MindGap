"""Check hand-written notes in a fresh profile, with a synthetic two-page PDF.
Use the same Python/Chrome setup as client_smoke.py. No device or real content.
"""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

from client_smoke import App, expect, sync_playwright


def pdf():
    # The red first page must never appear in the second page's note.
    items = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>",
    ]
    for ref, draw in [(4, "1 0 0 rg 0 0 600 400 re f"),
                      (6, "0.2 0.4 0.8 rg 400 280 200 120 re f")]:
        items += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << >> /Contents {ref} 0 R >>",
                  f"<< /Length {len(draw)} >>\nstream\n{draw}\nendstream"]
    raw, index = "%PDF-1.6\n", "0000000000 65535 f \n"
    for i, obj in enumerate(items):
        index += f"{len(raw):010} 00000 n \n"
        raw += f"{i + 1} 0 obj\n{obj}\nendobj\n"
    end = len(raw)
    raw += f"xref\n0 7\n{index}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{end}\n%%EOF"
    return raw.encode("ascii")


def draw(a, coords):
    box = a.l(".ink-canvas").bounding_box()
    mouse = a.page.mouse
    for i, (x, y) in enumerate(coords):
        mouse.move(box["x"] + x * box["width"], box["y"] + y * box["height"], steps=20 if i else 1)
        if not i:
            mouse.down()
    mouse.up()


def point(a, x, y):
    return a.l(".ink-canvas").evaluate("""(canvas,[x,y])=>Array.from(canvas.getContext('2d')
        .getImageData(Math.round(canvas.width*x),Math.round(canvas.height*y),1,1).data)""", [x, y])


def check_png(img):
    values = img.evaluate("""async image=>{
        await image.decode()
        const c=document.createElement('canvas')
        c.width=image.naturalWidth;c.height=image.naturalHeight
        const ctx=c.getContext('2d',{willReadFrequently:true})
        ctx.drawImage(image,0,0)
        const at=(x,y)=>Array.from(ctx.getImageData(Math.round(c.width*x),Math.round(c.height*y),1,1).data)
        const data=ctx.getImageData(0,0,c.width,c.height).data
        for(let i=0;i<data.length;i+=4){
          if(data[i]>244&&data[i+1]<5&&data[i+2]<5)throw Error('Wrong page included')
        }
        const blob=await (await fetch(image.src)).blob()
        return [blob.type,at(.8,.1),at(.5,.4),at(.5,.2)]
    }""")
    assert values[0] == 'image/png' and values[1] == [51, 102, 204, 255], values
    assert values[2] == [36, 35, 71, 255] and 140 < values[3][2] < 160, values


def desktop(a, file):
    a.enter(file)
    a.tap('下一页')
    a.tap('手写')
    expect(a.top.locator("canvas")).to_have_count(1)
    a.shot('ink-paper')
    draw(a, [(.2, .3), (.7, .3)])
    a.page.keyboard.press('Escape')
    expect(a.top).to_contain_text('放弃手写笔记')
    a.close()
    a.tap('批注本页')
    a.tap('更换并清空')
    expect(a.l(".mgink-paper img")).to_have_count(1)
    expect(a.b('保存笔迹')).to_be_disabled()
    expect(a.l('.mgink-header')).to_contain_text('P2')
    a.tap('放大画布')
    expect(a.l('.mgink-zoom')).to_have_text('140%')
    draw(a, [(.3, .4), (.7, .4)])
    assert point(a, .5, .4) == [36, 35, 71, 255]
    a.tap('橡皮')
    draw(a, [(.5, .35), (.5, .45)])
    assert point(a, .5, .4)[3] == 0 and point(a, .4, .4)[3] == 255
    a.page.keyboard.press('Control+z')
    assert point(a, .5, .4)[3] == 255
    a.tap('重做')
    assert point(a, .5, .4)[3] == 0
    a.tap('撤销上一笔')
    a.tap('还原缩放')
    expect(a.l('.mgink-zoom')).to_have_text("100%")
    a.tap('荧光笔')
    draw(a, [(.2, .2), (.6, .2), (.3, .2)])
    assert 105 <= point(a, .5, .2)[3] <= 108
    a.tap('清空画布')
    a.tap('清空', a.top)
    expect(a.b('保存笔迹')).to_be_disabled()
    a.tap('撤销上一笔')
    a.shot('ink-pdf')
    a.tap('保存笔迹')
    check_png(a.top.locator('.note-form-img img'))
    expect(a.top.locator('input').first).to_have_value('60')
    expect(a.top.locator('select')).to_have_value('1')
    a.tap('保存笔记', a.top)
    a.tab("笔记")
    note = a.l(".note-item.type-ink")
    expect(note).to_contain_text('手写批注 · P2')
    check_png(note.locator("img"))
    a.shot('ink-note')
    a.page.reload()
    a.l('.cover-title').first.click()
    a.tab("笔记")
    expect(note).to_have_count(1)
    note.locator('img').click()
    expect(a.top).to_contain_text('P2')
    check_png(a.top.locator('img'))


def mobile(a, file):
    a.enter(file)
    a.tap('手写')
    a.shot('ink-mobile')
    a.tap('防误触')
    paper = a.l('.ink-canvas')
    paper.evaluate("""el=>{
      const r=el.getBoundingClientRect()
      window.events=(pointerType,pointerId,points)=>{
       for(const [event,x,y] of points)el.dispatchEvent(new PointerEvent('pointer'+event,
        {pointerType,pointerId,clientX:r.x+x*r.width,clientY:r.y+y*r.height,pressure:.5,bubbles:true}))
      }
      events('touch',6,[['down',.3,.2],['up',.7,.2]])
    }""")
    expect(a.b('保存笔迹')).to_be_disabled()
    a.page.evaluate("""()=>{
      events('pen',2,[['down',.2,.6]])
      events('touch',4,[['down',.3,.3],['move',.5,.3],['up',.6,.3]])
      events('pen',2,[['move',.5,.6],['up',.7,.6]])
    }""")
    assert point(a, .5, .6)[3] == 255 and point(a, .5, .3)[3] == 0
    a.tap('保存笔迹')
    image = a.top.locator('.note-form-img img')
    dimensions = image.evaluate("async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight]}")
    assert dimensions == [1440, 920]
    a.tap('保存笔记', a.top)
    a.tab('笔记')
    expect(a.l('.note-item.type-ink img')).to_have_count(1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4177)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='mindgap-ink-') as tmp, sync_playwright() as pw:
        file = Path(tmp) / '两页.pdf'
        file.write_bytes(pdf())
        browser = pw.chromium.launch(channel='chrome', headless=True)
        for width, height, case in [(1320, 842, desktop), (360, 700, mobile)]:
            a = App(browser, args.port, args.output, width, height)
            try:
                case(a, file)
                assert not a.failures, a.failures
                assert file.read_bytes() == pdf()
                print('PASS', case.__name__, flush=True)
            except Exception:
                if args.output:
                    a.page.screenshot(path=args.output / 'ink-error.png')
                raise
            finally:
                a.exit()
        browser.close()


if __name__ == '__main__':
    main()
