"""Exercise a learner's Windows reading controls in a clean Chrome profile.

The mock stands in for the native WebView2 message channel only. The study
book, inference options, scope boundaries, history and jumps are real UI.
"""
import argparse
from pathlib import Path
import re
import tempfile
from playwright.sync_api import sync_playwright, expect

from client_smoke import App

bridge = """
globalThis.inbox = [];
globalThis.cancelled = [];
window.chrome.webview = {
  addEventListener(_,fn) { this.receive = fn; },
  postMessage({id,op,data}) {
    const finish = data => this.receive({data:{id,ok:true,data}});
    if (op==='chat') {
      inbox.push({id,data,finish,stage:stage=>this.receive({data:{id,stage}})});
    } else {
      if (op==='chat.cancel') cancelled.push(data.request);
      queueMicrotask(()=>finish(op==='models' ? ['test:local'] : {}));
    }
  }
};
"""
note = '我的猜想是用黄色。'
second = '交样之前，请用绿色标出纸上的两道裁切线。'
question = '裁切线怎么标？另外打印稿最迟周几几点交？'


def prepare(a, folder):
    a.page.add_init_script(bridge)
    a.page.reload()
    a.l('.cover-title').wait_for()
    a.tap('学习画像')
    a.page.get_by_role('button', name=re.compile('^讲解引擎')).click()
    a.tap('检测服务', a.top)
    a.tap('test:local', a.top)
    a.close()
    a.tap('今日学习')
    source = folder / '制版课.md'
    source.write_text('# 印刷\n样纸的宽度为 12 cm。\n\n---\n\n# 出片\n' + second, encoding='utf8')
    a.enter(source)
    expect(a.l('.page-rocker')).to_contain_text('2')
    a.tab('笔记')
    a.tap('记一笔')
    a.top.locator('textarea').first.fill(note)
    a.tap('保存笔记', a.top)
    a.tab('AI 讲解')


def send(a, n, notes=False, quick=False):
    a.l('.chat-input textarea').fill(question)
    toggle = a.l('.read-options .toggle')
    if not toggle.first.locator('input').is_checked():
        toggle.first.click()
    if notes:
        toggle.last.click()
    expect(toggle.last.locator('input')).to_be_checked(checked=notes)
    if quick:
        a.tap('快读')
    expect(a.b('快读' if quick else '细读')).to_have_attribute('aria-pressed', 'true')
    a.shot(f'scope-{n}')
    a.tap('发送问题')
    expect(a.l('.ai-wait')).to_contain_text('课堂原文', timeout=105000)
    assert a.page.evaluate("inbox.length") == n
    item = a.page.evaluate("inbox.at(-1).data")
    assert item['model'] == 'test:local' and item['reading'] and (note in item['question']) == notes
    assert question in item['question']
    assert item.get('quick', False) == quick
    m = re.search(r'^\[E(\d+)\] P2课件：.*' + re.escape(second), item['question'], re.M)
    assert m, item['question']
    a.page.evaluate("inbox.at(-1).stage('reading')")
    expect(a.l('.ai-wait')).to_contain_text('对照课堂材料')
    return m[1]


def run(a):
    send(a, 1)
    a.tap('停止')
    assert a.page.evaluate("cancelled.length===1 && cancelled[0]===inbox[0].id")
    a.page.evaluate("inbox[0].stage('writing'); inbox[0].finish('上次回答，不能保存。')")
    expect(a.l('.chat-input textarea')).to_have_value(question)
    expect(a.l('.answer-head')).to_have_count(0)
    k = send(a, 2, notes=True, quick=True)
    a.page.evaluate("inbox.at(-1).stage('writing')")
    expect(a.l('.ai-wait')).to_contain_text('正在撰写')
    a.shot('writing')
    raw = f'**改用绿色**。[E{k}]\n周四下午 17:30 截止。[E99]\n\n12 + 2 = 15 cm [E{k}]\n另加 88 mm。'
    a.page.evaluate("v=>inbox.at(-1).finish(v)", raw)
    expect(a.l('.answer-head')).to_contain_text('模型生成 · 研读 · 快读')
    body = a.l('.study-answer')
    expect(body).to_contain_text('待核对')
    expect(body).not_to_contain_text('17:30')
    expect(body.locator('strong').first).to_have_text('改用绿色')
    expect(body.locator('button.claim-source')).to_have_count(2)
    expect(a.l('.thread')).to_contain_text('1 处需核对')
    expect(a.l('.study-numbers')).to_contain_text('88 mm')
    expect(a.l('.thread')).not_to_contain_text('上次回答')
    a.shot('ready')
    body.locator('.claim-source').first.click()
    expect(a.top.locator('mark')).to_have_text(second)
    a.shot('source')
    a.tap('回到课件', a.top)
    expect(a.l('.page-rocker b')).to_have_text('2')
    a.tap('回到提问')
    expect(a.top).to_contain_text(question)
    expect(a.top.locator('.study-answer .claim-source')).to_have_count(2)
    a.tap('追问', a.top)
    a.top.locator('textarea').first.fill('上一个问题的标记方法再讲一遍。')
    expect(a.top.locator('.read-options input')).to_have_count(1)
    expect(a.top.locator('.read-options input')).not_to_be_checked()
    a.top.locator('.read-options .toggle').first.click()
    expect(a.b('细读', a.top)).to_have_attribute('aria-pressed', 'true')
    a.tap('生成讲解', a.top)
    expect(a.top.locator('.ai-wait')).to_contain_text('课堂原文', timeout=105000)
    q = a.page.evaluate("inbox.at(-1).data.question")
    assert '上一个问题：' + question in q and note not in q and '88 mm' not in q
    a.tap('改用课堂导学', a.top)
    expect(a.top.locator('.answer-head')).to_contain_text('仅本次', timeout=95000)
    a.page.evaluate("inbox.at(-1).finish('迟到不能保存')")
    expect(a.top).not_to_contain_text('迟到不能保存')
    assert a.page.evaluate("cancelled.length===2")
    a.tap('追问' if a.b('追问', a.top).count() else '再问原题', a.top)
    a.top.locator('textarea').first.fill('先别告诉我答案，只要提示。')
    expect(a.top.locator('.read-options')).to_have_count(0)
    a.tap('给我一个提示', a.top)
    expect(a.top.locator('.answer-head')).to_contain_text('启发', timeout=95000)
    assert a.page.evaluate('inbox.length===3')
    a.shot('hint')
    print('PASS scope, late cancel, stages, numbered references and jump, time veto, arithmetic, follow-up, guide, hint')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', default=4177, type=int)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel='chrome')
        a = App(browser, args.port, args.output, 1360, 920)
        try:
            prepare(a, Path(tmp))
            run(a)
        except Exception:
            a.page.screenshot(path=args.output/'failure.png')
            raise
        finally:
            a.exit()
            browser.close()
