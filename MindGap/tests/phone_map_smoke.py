"""Vite, loopback only: py -B -X utf8 tests/phone_map_smoke.py --port 4176"""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
from lesson_swipe_smoke import center, touch


def resize(a, width, height):
    a.page.set_viewport_size({"width": width, "height": height})
    a.page.wait_for_timeout(180)


def fits(a, name):
    a.shot(name)
    sizes = a.page.evaluate("""() => {
      const metrics = (el) => {
        const r = el.getBoundingClientRect();
        return [el.className, el.scrollWidth-el.clientWidth, el.scrollHeight-el.clientHeight,
                r.top, r.bottom, r.width, r.height];
      };
      return [...document.querySelectorAll('.viewport, .content, .tree-space, .trail-focus, .outline-list, .tree-scroll, .trail-actions button, .trail-up, .trail-down')]
        .filter(el=>el.getClientRects().length).map(metrics);
    }""")
    for cls, dx, dy, top, bottom, width, height in sizes:
        if cls == 'tree-scroll' or cls == 'outline-list':
            assert height >= 90, (name, sizes)
            continue
        assert dx <= 1 and dy <= 1, (name, sizes)
        if 'btn' in cls or cls in ['trail-up', 'trail-down']:
            assert min(width, height) >= 43.9, (name, sizes)
            assert 0 <= top and bottom <= a.page.viewport_size['height'], (name, sizes)


def sample(a):
    a.b("对话地图", a.l(".home-tools")).tap()
    expect(a.l(".trail-row")).to_have_count(4)
    fits(a, 'map-390')
    assert a.l('.outline-list').evaluate('el=>el.scrollHeight<=el.clientHeight+1')
    expect(a.l('.trail-row.selected')).to_contain_text('借书续借')
    expect(a.l('.trail-row.selected small')).to_contain_text('接第 2 问')
    expect(a.l('.trail-up')).to_contain_text('重修')
    a.l('.trail-up').tap()
    expect(a.l('.trail-row.selected')).to_contain_text('重修')
    a.l('.trail-up').tap()
    expect(a.l('.trail-down')).to_contain_text('2 条追问')
    a.l('.trail-down').tap()
    expect(a.l('.trail-row')).to_have_count(2)
    expect(a.l('.trail-row .rail-turn')).to_have_count(0)
    a.b('查看全部问题').tap()
    a.l('[data-turn="demo-3"]').tap()
    expect(a.l('.trail-preview')).to_contain_text('左连接')
    a.b('核对原文').tap()
    expect(a.top.locator('.citation-heading')).to_contain_text('P4')
    a.shot('map-source')
    a.close()
    a.b('看讲解').tap()
    expect(a.top.locator('.prompt-box')).to_contain_text('没选课')
    a.close()
    a.b('查看第 2 问讲解').tap()
    expect(a.top.locator('.prompt-box')).to_contain_text('重修')
    a.close()
    a.b('对照两问').tap()
    a.l('[data-turn="demo-2"]').tap()
    expect(a.l('.map-pick')).to_contain_text('再选一问')
    a.l('[data-turn="demo-3"]').tap()
    expect(a.top.locator('.pair-ancestor')).to_contain_text('COUNT')
    a.b('遮住讲解', a.top).tap()
    expect(a.top.locator('.pair-answer')).to_have_count(0)
    a.shot('map-recall')
    a.b('核对 B', a.top).tap()
    expect(a.top.locator('.pair-answer')).to_have_count(1)
    a.close()
    a.b('上次对照').tap()
    expect(a.top.locator('.pair-answer')).to_have_count(2)
    a.close()
    a.b('地图').tap()
    canvas = a.l('.tree-scroll')
    expect(canvas).to_be_visible()
    client = a.page.context.new_cdp_session(a.page)
    x, y = center(canvas)
    start = a.l('.scale').inner_text()
    touch(client, 'touchStart', (x-35, y), (x+35, y))
    for d in (40, 48, 56):
        touch(client, 'touchMove', (x-d, y), (x+d, y))
    touch(client, 'touchEnd')
    client.detach()
    expect(a.l('.scale')).not_to_have_text(start)
    expect(a.top).to_have_count(0)
    a.l('.scale').tap()
    expect(a.l('.scale')).to_have_text('100%')
    a.b('定位当前提问').tap()
    fits(a, 'map-pinch')
    resize(a, 320, 568)
    style = a.page.add_style_tag(content=':root{--safe-top:38px;--safe-left:7px;--safe-right:7px;--safe-bottom:25px}')
    fits(a, 'map-compact-canvas')
    expect(a.l('.tree-node[aria-pressed=true]')).to_be_in_viewport(ratio=0.95)
    style.evaluate('s=>s.remove()')
    a.b('列表').tap()
    expect(a.l('.trail-row.selected')).to_contain_text('没选课')
    fits(a, 'map-compact-saved')
    resize(a, 568, 320)
    a.l('.trail-up').tap()
    a.l('.trail-down').tap()
    expect(a.b('上次对照')).to_be_visible()
    fits(a, 'map-compact-group')
    resize(a, 390, 844)
    a.b('导出对话地图').tap()
    expect(a.top).to_contain_text('4 个问题')
    a.close()
    a.l('.lesson-choice').tap()
    a.top.locator('.item-row').filter(has_text='导数的几何意义').tap()
    expect(a.b('问这一页')).to_be_visible()
    expect(a.l('.trail-row')).to_have_count(0)
    print('PASS: home, parent, siblings, source, answer, pair, pinch and export scope', flush=True)


def seed(a):
    a.page.evaluate("""async () => {
      const {newLesson} = await import('/src/core/model.ts');
      const {update} = await import('/src/core/vault.ts');
      const {openMap} = await import('/src/core/open.ts');
      const {readAnswer} = await import('/src/study/marks.ts');
      const l = newLesson('物理实验', '运动与测量'.repeat(18), [
        {title:'观察', text:'先观察起点。'},
        {title:'示意图', text:'从起点指向终点。还要标出单位。'}
      ], 'iris', '2026-12-27');
      const refs = ['从起点指向终点。', '还要标出单位。'].map(quote =>
        ({lesson:l.id,kind:'课件',page:1,time:0,label:'示意图',quote}));
      const turn = (id,parentId,question) => ({id,parentId,question,
        page:0,time:0,day:l.date,createdAt:new Date().toISOString(),mode:'本机',answer:'再看首尾。',refs:[]});
      l.history = [
        turn('r',null,'如何描述运动？'),
        {...turn('a','r','位移怎样画？'+'Displacement'.repeat(44)),mode:'模型生成 · 研读 · 选段 · 本机',
          ...readAnswer('先标出方向。[E1] 再标出单位。[E2]'+'这是较长的讲解，先看首尾。'.repeat(160),refs)},
        {...turn('b','r','怎样测量实际路程？'),answer:'沿路径走一遍。'.repeat(360),refs:refs.slice(0,1)},
        ...Array.from({length:80},(_,i)=>turn('deep'+i,i?'deep'+(i-1):'a','第 '+i+' 层，'+'如果方向改变呢？'.repeat(12))),
        ...Array.from({length:105},(_,i)=>turn('wide'+i,'r','第 '+i+' 次测量的单位？')),
        turn('tail',null,'另一条主线')
      ];
      update(w => {
        w.lessons.push(l);
        Object.assign(w.prefs,{font:'大字',theme:'dark',reduceMotion:true});
      });
      openMap(l.id,'deep79');
    }""")
    expect(a.l('[data-turn="deep79"]')).to_be_visible()


def long_history(a):
    seed(a)
    assert a.l('.trail-row').count() < 25
    expect(a.l('.trail-row.selected small')).to_contain_text('接第 81 问')
    for w, h in [(320, 568), (568, 320), (667, 375), (844, 390), (390, 844)]:
        resize(a, w, h)
        fits(a, f'map-large-{w}')
    sel = a.l('.trail-node[aria-pressed=true]')
    sel.press('ArrowLeft')
    expect(sel).to_have_attribute('data-turn', 'deep78')
    sel.press('ArrowRight')
    expect(sel).to_have_attribute('data-turn', 'deep79')
    sel.press('End')
    expect(sel).to_have_attribute('data-turn', 'tail')
    expect(a.l('.trail-up')).to_have_count(0)
    expect(a.b('回课堂', a.l('.trail-focus'))).to_be_visible()
    sel.press('Home')
    a.l('.trail-down').tap()
    expect(a.l('.map-group')).to_contain_text('如何描述运动')
    expect(a.l('.tree-status')).to_contain_text('107 条追问')
    expect(sel).to_have_attribute('data-turn', 'a')
    a.b('核对原文').tap()
    expect(a.top.locator('.cite-passage')).to_have_count(2)
    a.top.locator('.cite-passage').last.tap()
    expect(a.top.locator('mark')).to_have_text('还要标出单位。')
    a.close()
    a.close()
    a.b('看讲解').tap()
    expect(a.top.locator('.claim-source')).to_have_count(2)
    a.close()
    a.b('对照两问').tap()
    a.l('[data-turn="a"]').tap()
    a.l('[data-turn="b"]').tap()
    for side, i in [('B',1), ('A',0)]:
        a.b('问题 '+side, a.top).tap()
        head = a.top.locator('.pair-key').nth(i).bounding_box()
        bar = a.top.locator('.pair-switch').bounding_box()
        assert bar['y'] + bar['height'] <= head['y'] <= 300, (bar, head)
        a.shot('map-jump-'+side)
    a.close()
    a.b('查看全部问题').tap()
    a.b('对照两问').tap()
    a.page.keyboard.press('Escape')
    expect(a.l('.map-pick')).to_have_count(0)
    print('PASS: 189 questions, large + dark, short landscape, keyboard, multi-source and long pair', flush=True)


def keyboard(a):
    seed(a)
    field = a.l('.tree-tools input')
    for overlay in (False, True):
        field.tap()
        field.fill('实际路程')
        if overlay:
            a.page.evaluate("""() => {
              Object.defineProperties(visualViewport,{
                height:{value:320,configurable:true},offsetTop:{value:34,configurable:true}
              });
              visualViewport.dispatchEvent(new Event('resize'));
            }""")
        else:
            resize(a, 390, 310)
        expect(a.l("html[data-keyboard]")).to_have_count(1)
        expect(a.l('.trail-row')).to_have_count(1)
        expect(a.l('.trail-dot')).to_have_text('83')
        expect(a.l('.rail-turn')).to_have_count(0)
        field.press('Enter')
        expect(a.l('.trail-node[aria-pressed=true]')).to_have_attribute('data-turn','b')
        fits(a, 'map-keyboard-' + ('overlay' if overlay else 'resize'))
        top, end = (34,354) if overlay else (0,310)
        for element in (field, a.l('.trail-node')):
            box = element.bounding_box()
            assert top <= box['y'] and box['y'] + box['height'] <= end, (box,top,end)
        a.l('.trail-read').tap()
        expect(a.top.locator('.prompt-box')).to_contain_text('实际路程')
        if overlay:
            a.page.evaluate("""() => {
              delete visualViewport.height;
              delete visualViewport.offsetTop;
              visualViewport.dispatchEvent(new Event('resize'));
            }""")
        else:
            resize(a, 390, 844)
        a.close()
        a.b('清除搜索').tap()
        expect(field).to_have_value('')
    print('PASS: phone keyboard resize and pan, filtered numbering, open with keyboard up', flush=True)


if __name__ == '__main__':
    tests = {'sample':sample, 'long':long_history, 'keyboard':keyboard}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4176)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--case', choices=tests, action='append')
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--disable-gpu'])
        for name in args.case or tests:
            app = App(browser, args.port, args.output, 390, 844)
            try:
                tests[name](app)
                assert not app.failures, app.failures
            except Exception:
                if args.output:
                    app.page.screenshot(path=args.output / f'issue-{name}.png', animations='disabled')
                raise
            finally:
                app.exit()
        browser.close()
