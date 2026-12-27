"""Check the two native UI paths, without real API keys or third-party requests."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App

bridge = """
window.posts = [];
window.codexCalls = [];
window.cancelled = [];
function receive({id, op, data}, finish) {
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
    q = '课程号重复时怎样计数？'
    field.fill(q)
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
