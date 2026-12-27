from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import sys
here=Path(__file__).resolve().parent
preview="--preview" in sys.argv
src=here/"sample.html" if preview else here.parents[1]/"release/知隙-第13秒-0.11.0.html"
out=here/("draft" if preview else "proof")
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True,args=['--disable-gpu','--mute-audio'])
 for w,h in [(1366,768),(390,844),(320,568),(1024,760)]:
    errors=[]
    p=b.new_page(viewport={'width':w,'height':h},has_touch=w<480,locale="zh-CN")
    p.on('request',lambda r:errors.append(r.url[:64]) if r.url.startswith(('http:','https:')) else None)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.context.set_offline(True)
    p.set_default_timeout(20000)
    p.goto(src.as_uri())
    def pic(name):
        p.screenshot(path=out/(str(w)+'-'+name+'.png'),full_page=True)
    alt=p.locator('#photo')
    lab=p.locator('#lab')
    p.locator('#try').click()
    expect(lab).to_be_visible()
    p.keyboard.press('ArrowRight')
    expect(p.locator('nav button[aria-current=step]')).to_contain_text('01')
    expect(lab.locator('a.online')).to_have_attribute('href','https://icebearhound.github.io/MindGap/')
    assert lab.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    if w>=1024:
        decoder=(here.parents[1]/'MindGap/node_modules/jsqr/dist/jsQR.js').read_text(encoding='utf8')
        assert lab.locator('img').evaluate("""async i=>{await i.decode();
        const c=document.createElement('canvas'); c.width=i.naturalWidth; c.height=i.naturalHeight;
        const ctx=c.getContext("2d");ctx.drawImage(i,0,0); const module={exports:{}};const exports=module.exports;
        """+decoder+"""
        return module.exports(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height).data;}""")=='https://icebearhound.github.io/MindGap/'
    if w in (1366,390,320):pic('try')
    with p.expect_download() as download:
        lab.locator('#board').click()
    assert download.value.suggested_filename=='斜拍黑板.jpg'
    assert Path(download.value.path()).read_bytes()==(here.parents[1]/'MindGap/assets/queue-chalk.jpg').read_bytes()
    lab.locator('.dismiss').click()
    expect(lab).not_to_be_visible()
    for k,views in enumerate([1,3,2,2,3]):
        expect(p.locator('nav button[aria-current=step]')).to_contain_text('0'+str(k+1))
        toggles=p.locator('#views button')
        expect(toggles).to_have_count(0 if views==1 else views)
        for j in range(views):
            if j:toggles.nth(j).click()
            p.evaluate('async()=>{await document.querySelector("#photo").decode();await document.fonts.ready}')
            diag=p.evaluate("""()=>{
             const c=document.querySelector('.canvas').getBoundingClientRect(),v=document.querySelector('#photo').getBoundingClientRect();
             return [document.documentElement.scrollWidth,innerWidth,[v.left>=c.left-1, v.right<=c.right+1,v.top>=c.top-1,v.bottom<=c.bottom+1],Math.round(v.height),Math.round(v.width)]
            }""")
            assert diag[0]<=diag[1] and all(diag[2]) and min(diag[-2:])>110,(k,j,diag)
            if w in (1366,390) and (not j or k in (1,3,4)):pic(str(k+1)+'-'+str(j))
            if k==1 and j==1:
                p.locator('#zoom').click()
                expect(p.locator('#full')).to_be_visible()
                p.locator('#size').click()
                expect(p.locator('#size')).to_have_text('适合窗口')
                assert p.locator('#full img').evaluate('i=>i.clientWidth===i.naturalWidth && i.clientHeight===i.naturalHeight')
                p.locator('#full').evaluate('d=>d.scrollTo(302,700)')
                assert p.locator('#full .dismiss').evaluate('i=>{const r=i.getBoundingClientRect();return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight}')
                p.locator('#size').click()
                expect(p.locator('#size')).to_have_text('原尺寸')
                p.keyboard.press("Escape")
                expect(p.locator('#full')).not_to_be_visible()
        if k==0 or k==4:
            p.get_by_role('button',name='队空',exact=True).click()
            expect(p.locator('#reply')).to_contain_text('队满' if k else '队空')
            p.get_by_role('button',name='队满',exact=True).click()
            expect(p.locator('#reply')).to_contain_text('队满' if k else '队空')
            if k==4:
                expect(p.locator('#views button[aria-pressed=true]')).to_have_text('看讲解')
                if w in (1366,390,320):pic("result")
        p.locator('.primary').click()
    expect(p.locator('#reply')).to_be_empty()
    p.keyboard.press('ArrowRight')
    expect(p.locator('#title')).to_contain_text("三秒")
    p.locator('nav button').nth(2).click()
    p.locator('.previous').click()
    expect(p.locator('#title')).to_contain_text("三秒")
    assert not errors,errors
    print('PASS',w,h,flush=True)
    p.close()
 b.close()
