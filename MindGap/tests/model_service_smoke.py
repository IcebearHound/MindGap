"""Check the two native UI paths, without real API keys or third-party requests."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App

bridge = """
window.posts = [];
window.handoffs = [];
window.targets = {ChatGPT:'share',DeepSeek:'paste'};
window.codexCalls = [];
window.cancelled = [];
function receive({id, op, data}, finish) {
  if(op==='ai.targets')return finish({id,ok:true,data:targets});
  if(op==='ai.handoff'){
    handoffs.push(data);
    return finish({id,ok:!window.noApp, error:'应用状态已变'});
  }
  if(op==='codex.status')return finish({id,ok:true,data:['test-model']});
  if(op==='codex.ask'){codexCalls.push(data);return finish({id,ok:true,data:'电脑端的讲解。'});}
  if (op==='model.post') {
    const reply = (status, body, session) => finish({id,ok:true,data:{status,body:JSON.stringify(body),session}});
    posts.push({id,...data,reply});
    const {method, id:rid} = data.body;
    const result = result=>reply(200,{jsonrpc:'2.0',id:rid,result},'test-session');
    if(method==='initialize')result({protocolVersion:'2025-11-25',capabilities:{tools:{}}});
    if(method==='notifications/initialized')reply(202,'');
    if(method==='tools/list')result({tools:[{name:'explain',inputSchema:{type:'object',properties:{prompt:{type:'string'}}}}]});
    if(method==='tools/call')result({content:[{type:'text',text:'这是来自工具的回答。'}]});
    return;
  }
  if(op==='model.cancel')cancelled.push(data.request);
  queueMicrotask(()=>finish({id,ok:true,data:{}}));
}
"""
android = """
window.MindGapNative = {postMessage:s=>receive(JSON.parse(s),detail=>
  dispatchEvent(new CustomEvent('mindgap-native',{detail})))};
"""
windows = """
window.chrome.webview = {addEventListener(_,fn){this.finish=fn;},
  postMessage(msg){receive(msg,data=>this.finish({data}));}};
"""


def phone_controls(a, field):
    """Keep the primary action at the end of the row even with enlarged text."""
    p = a.page
    previous = p.evaluate("() => [document.documentElement.dataset.theme, document.documentElement.dataset.scale]")
    for width, height, large in [(320, 568, False), (320, 568, True), (640, 360, True)]:
        p.set_viewport_size(dict(width=width, height=height))
        p.evaluate("""dark => Object.assign(document.documentElement.dataset,
                       {theme: dark ? 'dark':'light', scale: dark ? 'large':'normal'})""", large)
        for text in ['', '请讲一下分组条件。']:
            field.fill(text)
            bar = a.l('.chat-input .chat-buttons')
            expect(bar.locator('button')).to_have_count(4)
            bounds = bar.evaluate("""bar => [bar,...bar.querySelectorAll('button')].map(e=>{
              const r=e.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom,e.scrollWidth-e.clientWidth];
            })""")
            row, *buttons = bounds
            assert all(abs(box[2]-row[2]) < 1 and box[3]-box[2] >= 44 and box[4] <= 1 for box in buttons), bounds
            assert all(left[1] <= right[0] for left,right in zip(buttons,buttons[1:])), bounds
            assert abs(buttons[-1][1]-row[1]) < 1 and row[4] <= 1, bounds
        if width == 320 and large:
            a.shot('android-controls-320')
    p.set_viewport_size(dict(width=360, height=760))
    p.evaluate("([theme,scale]) => Object.assign(document.documentElement.dataset,{theme,scale})", previous)
    assert p.evaluate("!handoffs.length && !posts.length")


def phone_apps(a, field):
    p = a.page
    question = '重修时学分怎么算？'
    field.fill(question)
    a.tap('问手机 AI')
    expect(a.b('发给 ChatGPT', a.top)).to_be_enabled(timeout=105000)
    expect(a.top).to_contain_text('[E1]')
    a.shot('phone-targets')
    assert p.evaluate("!handoffs.length && !posts.length")
    a.tap('发给 ChatGPT', a.top)
    first = p.evaluate('handoffs[0]')
    assert first['target'] == 'ChatGPT' and first['action'] == 'share'
    assert first['text'].startswith(question) and '[E1]' in first['text']
    expect(a.b('保存到问答', a.top)).to_be_disabled()
    a.tap('重新选应用', a.top)
    a.top.locator('.toggle').click()
    p.evaluate("window.noApp = true")
    a.tap('复制并打开 DeepSeek', a.top)
    expect(a.top).to_contain_text('应用状态已变')
    p.evaluate("window.noApp = false")
    a.tap('复制并打开 DeepSeek', a.top)
    assert p.evaluate('handoffs.at(-1)') == {'action':'paste', 'target':'DeepSeek', 'text':question}
    a.tap('重新选应用', a.top)
    a.tap('复制提问', a.top)
    assert p.evaluate('handoffs.at(-1)') == {'action':'copy', 'text':question}
    a.tap('重新选应用', a.top)
    a.top.locator('.toggle').click()
    a.tap('其他应用', a.top)
    assert p.evaluate("handoffs.at(-1).action === 'chooser' && !posts.length")
    reply = '同一课程号按规则计数。[E1]'
    def receive(message):
        p.evaluate("text => dispatchEvent(new CustomEvent('mg-incoming',{detail:{text}}))", message)
    receive(reply)
    expect(a.top).to_contain_text('向课堂提问')
    a.top.get_by_text('作为本题的 AI 回答', exact=True).click()
    area = a.top.locator('textarea')
    expect(area).to_have_value(reply)
    a.shot('phone-return')
    receive('另一条消息不得覆盖')
    expect(a.top).not_to_contain_text('作为本题的 AI 回答')
    a.close()
    expect(area).to_have_value(reply)
    area.fill('https://example.org/share/1')
    a.tap('保存到问答', a.top)
    expect(a.top).to_contain_text('这是分享链接')
    area.fill(reply)
    a.tap('保存到问答', a.top)
    expect(a.l('.answer-head')).to_contain_text('AI App · 手动带回')
    expect(a.l('button.claim-source')).to_have_count(1)
    a.shot('phone-saved')
    receive('普通分享')
    expect(a.top).not_to_contain_text('作为本题的 AI 回答')
    a.close()
    a.tap('新提问')
    p.evaluate('window.targets = {}')
    field.fill('只发题目')
    a.tap('问手机 AI')
    expect(a.b('发给 ChatGPT', a.top)).to_have_count(0)
    a.top.locator('.toggle').click()
    a.tap('选择应用', a.top)
    assert p.evaluate("handoffs.at(-1).text === '只发题目' && !posts.length")
    a.close()


def run(a, mobile):
    p = a.page
    service = 'API / MCP' if mobile else 'Codex / API / MCP'
    a.l('.cover-title').click()
    a.tab('AI 讲解')
    expect(a.l('.service-button')).to_have_count(0)
    p.add_init_script(bridge + (android if mobile else windows))
    p.reload()
    a.l('.cover-title').click()
    a.tab('AI 讲解')
    a.shot('android-blank' if mobile else 'windows-blank')
    field = a.l('.chat-input textarea')
    field.fill('只给提示，不要告诉我答案')
    expect(a.b(service)).to_have_count(0)
    expect(a.b('问手机 AI')).to_have_count(0)
    if mobile:
        phone_controls(a, field)
        phone_apps(a, field)
    q = '课程号重复时怎样计数？'
    field.fill(q)
    if not mobile:
        expect(a.b('问手机 AI')).to_have_count(0)
    a.tap(service)
    a.tap('DeepSeek', a.top)
    secret = a.top.locator('input[type=password]')
    secret.fill('test-only-key')
    a.tap('本机', a.top)
    expect(secret).to_have_value('')
    a.top.locator('input').nth(1).fill('synthetic')
    a.shot('android-config' if mobile else 'windows-config')
    a.tap('预览本题', a.top)
    expect(a.top.locator('.partner-extracts')).to_be_visible(timeout=105000)
    a.shot('android-review' if mobile else 'windows-review')
    assert p.evaluate('posts.length') == 0
    a.tap('确认发送', a.top)
    first = p.evaluate('posts[0].body')
    assert first['model'] == 'synthetic' and q in first['messages'][1]['content']
    assert '[E1]' in first['messages'][1]['content']
    a.tap('停止', a.top)
    assert p.evaluate('cancelled.length===1 && cancelled[0]===posts[0].id')
    p.evaluate("posts[0].reply(200,{choices:[{finish_reason:'stop',message:{content:'迟到'}}]})")
    a.tap('确认发送', a.top)
    p.evaluate("posts[1].reply(401,'private diagnostic')")
    expect(a.top).to_contain_text('服务拒绝访问')
    expect(a.top).not_to_contain_text('private diagnostic')
    a.tap('确认发送', a.top)
    p.evaluate("posts[2].reply(200,{choices:[{finish_reason:'stop',message:{content:'计数依据 [E1]'}}]})")
    expect(a.l('.answer-head')).to_contain_text('研读 · API')
    expect(a.l('button.claim-source')).to_have_count(1)
    expect(a.l('.thread')).not_to_contain_text('迟到')
    a.shot('android-result' if mobile else 'windows-result')
    a.tap('新提问')
    field.fill('解释对照实验')
    a.tap(service)
    a.tap('更改', a.top)
    a.tap('MCP', a.top)
    a.tap('预览本题', a.top)
    a.top.locator('.toggle').click()
    a.tap('确认发送', a.top)
    expect(a.l('.answer-head')).to_contain_text('模型生成 · MCP')
    expect(a.l('.thread')).to_contain_text('这是来自工具的回答')
    last = p.evaluate('posts.at(-1)')
    assert last['session'] == 'test-session' and last['body']['method'] == 'tools/call'
    text = last['body']['params']['arguments']['prompt']
    assert '解释对照实验' in text and q not in text and '[E1]' not in text
    p.reload()
    a.l('.cover-title').click()
    a.tab('AI 讲解')
    a.tap(service)
    expect(a.top.locator('input[type=password]')).to_have_value('')
    expect(a.top.locator('input').nth(1)).to_have_value('')
    if not mobile:
        a.tap('Codex', a.top)
        a.tap('一键连接 Codex', a.top)
        a.top.locator('select').select_option('test-model')
        a.shot('windows-codex')
        a.tap('预览本题', a.top)
        a.top.locator('.toggle').click()
        assert p.evaluate('codexCalls.length') == 0
        a.tap('确认发送', a.top)
        expect(a.l('.answer-head')).to_contain_text('模型生成 · Codex')
        assert p.evaluate("codexCalls.length===1 && codexCalls[0].model==='test-model'")
    else:
        expect(a.b('Codex', a.top)).to_have_count(0)
    assert not a.failures, a.failures


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=4177)
    ap.add_argument('--output', type=Path, required=True)
    args = ap.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel='chrome')
        for width, height in [(360, 760), (1370, 920)]:
            a = App(browser, args.port, args.output, width, height)
            try:
                run(a, width < 720)
                print('PASS preview, consent, cancellation, API citations, MCP, memory only', width)
            except Exception:
                a.page.screenshot(path=args.output/'failure.png')
                raise
            finally:
                a.exit()
        browser.close()
