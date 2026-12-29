"""Vite only: saved study turns in a fresh local browser, without a model or paired device."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from client_smoke import App


def seed(a, mobile):
    a.page.evaluate("""async mobile => {
      const {newLesson} = await import('/src/core/model.ts');
      const {update} = await import('/src/core/vault.ts');
      const {openMap} = await import('/src/core/open.ts');
      const {readAnswer} = await import('/src/study/marks.ts');
      const l = newLesson('物理实验', '运动与测量', [
        {title:'观察', text:'沿曲线行走。'},
        {title:'画图', text:'标出箭头。\\n连接起点与终点。'},
      ], 'iris', '2026-12-27');
      l.anchors = {0:0, 1:60};
      l.terms = [{term:'位移', definition:'从初位置指向末位置的有向线段。'}];
      l.cues = [{start:62.125,end:68,text:'不要沿曲线测量。',origin:'manual'}];
      l.notes = [{id:'mine',type:'note',time:79,text:'个人观察：向东走。',star:false,created:l.date,updated:1}];
      const base = {lesson:l.id,kind:'课件',page:1,time:60,label:'画图',quote:'标出箭头。'};
      const refs = [base, {...base,quote:'连接起点与终点。'},
        {...base,kind:'转写',time:62.125,quote:l.cues[0].text},
        {...base,kind:'笔记',time:79,note:'mine',quote:l.notes[0].text}];
      const turn = {parentId:null,page:0,time:0,day:l.date,createdAt:new Date().toISOString()};
      const model = '模型生成 · 研读 · 选段 · 本机';
      l.history = [
        {...turn,id:'a',question:'位移怎样画？',mode:model,
          ...readAnswer('**位移**看首尾。[E2] 还要标出方向。[E1,E2]', refs)},
        {...turn,id:'b',parentId:'a',question:'测量时要注意什么？',mode:'同伴答复 · 对端手写',
          ...readAnswer('别沿弯路走。[E3] 笔记里另有例子。[E4] 对照图示。[E2]', refs)},
        {...turn,id:'old',question:'旧讲解',mode:'原文研读 · 本机',answer:'原字〔据1〕',refs:[base]},
        {...turn,id:'hint',question:'只给提示',mode:'语义导学 · 启发 · 标准',answer:'想想起点。',refs:[{...base,quote:''}]},
        {...turn,id:'stale',question:'原句已校订',mode:model,
          ...readAnswer('旧注[E1]', [{...base,quote:'已改掉的一句。'}])},
      ];
      update(w => {
        w.lessons.push(l);
        if(mobile) Object.assign(w.prefs, {font:'大字', theme:'dark', reduceMotion:true});
      });
      openMap(l.id,'a');
    }""", mobile)
    a.l('[data-turn="a"]').wait_for()


def atlas(a, label):
    with a.page.expect_download() as download:
        a.tap(label, a.top)
    rows = [json.loads(line)['payload'] for line in download.value.path().read_text('utf-8').splitlines()]
    answers = [row['message'] for row in rows if row.get('type') == 'agent_message']
    assert '〔课件 P2 · 引文 2〕' in answers[0]
    assert '〔转写 P2 · 01:02.125〕' in answers[1] and '〔笔记 P2 · 01:19〕' in answers[1]
    assert '个人观察' not in answers[1]
    assert any(row.get('parent_turn_id') == 'mg-1' for row in rows)
    return answers


def sidebar(a):
    panel = a.l('.branch-panel')
    chips = panel.locator('.map-copy .claim-source')
    expect(chips).to_have_count(3)
    a.shot('map')
    chips.nth(1).press('Enter')
    expect(a.top.locator('mark')).to_have_text('标出箭头。')
    a.page.keyboard.press('Escape')
    panel.locator('.citations summary').click()
    panel.locator('.cite-passage').first.click()
    expect(a.top.locator('mark')).to_have_text('连接起点与终点。')
    a.close()
    a.tap('位移', panel.get_by_role('heading'))
    expect(a.top.locator('.concept')).to_contain_text('有向线段')
    a.close()
    a.l('[data-turn="old"]').click()
    expect(panel).to_contain_text('原字〔据1〕')
    expect(chips).to_have_count(0)
    a.l('[data-turn="hint"]').click()
    expect(panel).not_to_contain_text('标出箭头')
    expect(panel.locator('[title*="标出箭头"]')).to_have_count(0)
    a.l('[data-turn="stale"]').click()
    chips.first.click()
    expect(a.top).to_contain_text('已改掉的一句。')
    expect(a.b('回到课件', a.top)).to_have_count(0)
    a.close()
    a.tap('导出对话地图')
    answers = atlas(a, '导出给 AgentAtlas')
    assert len(answers) == 5 and answers[2] == '原字〔据1〕'
    a.close()


def compare(a, mobile):
    a.tap('对照两问')
    for key in ['a', 'b']:
        node = a.l('[data-turn="' + key + '"]')
        if mobile:
            node.tap()
        else:
            node.press('Enter')
    sides = a.top.locator('.pair-side')
    left = sides.first.locator('.claim-source')
    right = sides.last.locator('.claim-source')
    expect(left).to_have_count(3)
    expect(right).to_have_count(3)
    name = 'phone' if mobile else 'desktop'
    a.shot('pair-' + name)
    a.tap('遮住讲解', a.top)
    expect(a.top.locator('.pair-answer, .pair-evidence, .inline-term, .claim-source')).to_have_count(0)
    expect(a.top.locator('.pair-ancestor')).to_be_disabled()
    expect(a.top.locator('.pair-actions')).to_have_count(0)
    expect(a.top).not_to_contain_text('别沿弯路走')
    a.shot('recall-' + name)
    a.tap('核对 A', a.top)
    expect(right).to_have_count(0)
    expect(a.top).not_to_contain_text('个人观察')
    expect(a.top).not_to_contain_text('两问同引')
    left.last.click()
    expect(a.top.locator('mark')).to_have_text('连接起点与终点。')
    a.close()
    a.tap('核对 B', a.top)
    expect(sides.first).to_contain_text('两问同引')
    if mobile:
        right.first.tap()
    else:
        right.first.press('Enter')
    expect(a.top.locator('mark')).to_have_text('不要沿曲线测量。')
    expect(a.top).to_contain_text('01:02.125')
    a.shot('cue-' + name)
    a.close()
    right.nth(1).click()
    expect(a.top.locator('mark')).to_have_text('个人观察：向东走。')
    a.close()
    sides.first.locator('.pair-source').first.click()
    expect(a.top.locator('mark')).to_have_text('连接起点与终点。')
    a.close()
    a.tap('做成对照卡', a.top)
    back = a.top.locator('textarea[name="answer"]').input_value()
    assert '〔据' not in back and '〔课件 P2 · 引文 1〕' in back and '〔转写 P2 · 01:02.125〕' in back
    a.tap('加入复习', a.top)
    expect(a.top).to_contain_text('两问对照')
    assert a.page.evaluate("""async () => {
      const {data,getLesson} = await import('/src/core/vault.ts');
      const l = getLesson(data().active);
      return l.cards.at(-1).basis.refs.length===4 && l.history[0].answer.includes('〔据1〕');
    }""")
    left.first.click()
    a.tap('回到课件', a.top)
    expect(a.l('.page-rocker b')).to_have_text('2')
    a.tap('回到提问')
    expect(a.top).to_contain_text('位移怎样画？')
    expect(a.top.locator('.study-answer .claim-source')).to_have_count(3)


def single(a):
    a.top.locator('.item-row').filter(has_text='测量时要注意什么？').click()
    expect(a.top.locator('.answer-head')).to_contain_text('同伴答复')
    answers = atlas(a, '导出路径')
    assert len(answers) == 2
    a.tap('摘录', a.top)
    a.tap('复习卡', a.top)
    assert a.top.locator('textarea[name="answer"]').input_value() == answers[1]
    a.tap('加入复习', a.top)
    assert a.page.evaluate("""async answer => {
      const {data,getLesson} = await import('/src/core/vault.ts');
      const l = getLesson(data().active), b = l.history[1], note = l.notes.at(-1), card = l.cards.at(-1);
      return note.text === b.question + '\\n' + answer && card.answer === answer &&
        [card.basis, note].every(x => JSON.stringify(x.refs) === JSON.stringify(b.refs));
    }""", answers[1])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=4193)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel='chrome')
        for mobile, dims in [(False, (1400, 920)), (True, (340, 780))]:
            a = App(browser, args.port, args.output, *dims)
            try:
                seed(a, mobile)
                if not mobile:
                    sidebar(a)
                compare(a, mobile)
                if not mobile:
                    single(a)
                assert not a.failures, a.failures
                print('PASS', dims, flush=True)
            except Exception:
                if args.output:
                    a.page.screenshot(path=args.output / 'failure.png')
                raise
            finally:
                a.exit()
        browser.close()
