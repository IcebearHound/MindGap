"""Run with local Chrome, Python Playwright and the project's TypeScript.
Two fresh browser processes communicate over real WebRTC. No site or account.
"""
from pathlib import Path
import json
import subprocess
from playwright.sync_api import sync_playwright


def sources():
    js = r"""
    const ts = require('typescript'), fs = require('node:fs'), src = {}
    for (const file of ['index.ts','wifi-wire.ts','signal.ts']){
      const source = fs.readFileSync('studio/src/link/wifi/' + file,'utf8')
      src[file]=ts.transpileModule(source, {compilerOptions: {
        target:ts.ScriptTarget.ES2023, module:ts.ModuleKind.ESNext
      }}).outputText
    }
    console.log(JSON.stringify(src))
    """
    return json.loads(subprocess.check_output(["node", "-e", js], cwd=Path(__file__).resolve().parents[1]))


def endpoint(browser, side, scripts, errors):
    page = browser.new_page()
    host = f"https://{side}.invalid/"

    def serve(route):
        url = route.request.url
        if url == host:
            return route.fulfill(body="""<!doctype html><meta charset=utf-8>
                <meta http-equiv="Content-Security-Policy" content="default-src 'self'">""",
                                 content_type='text/html')
        if url.startswith(host) and url[len(host):] in scripts:
            return route.fulfill(body=scripts[url[len(host):]], content_type='application/javascript')
        errors.append("Unexpected network request")
        route.abort()

    page.route("**/*", serve)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(host)
    page.evaluate("""async () => {
        const Native=RTCPeerConnection
        window.RTCPeerConnection=class extends Native {
            constructor(config) {
                super(config)
                if(config.iceServers.length)throw Error("External ICE servers")
                window.peer=this
            }
        }
        window.wifi=await import('/index.ts')
        // Pass closures directly. String predicates compiled with eval are
        // forbidden by this two-browser fixture's default-src 'self' policy.
        window.until=async ready=>{
            const end=performance.now()+30000
            while(!ready()){
                if(performance.now()>=end) throw Error("WebRTC state timed out")
                await new Promise(resolve=>setTimeout(resolve,20))
            }
        }
        window.prepare=()=>{
            window.wire=null;window.problem='';window.rec=[];window.ends=0
            window.controller=new AbortController()
            return controller.signal
        }
        window.info=msg=>window.progress=msg
        window.subscribe=()=>void wire.subscribe(a=>{
            const n=rec.length
            for(let i=0;i<a.length;i++){
                if(a[i]!==((n*31+i*11+(i>>6))&255)) throw Error("Wrong byte")
            }
            rec.push(a.length)
        },()=>ends++)
        window.send=async ([first,sizes])=>{
            for(const [j,size] of sizes.entries()){
                const n=j+first,a=new Uint8Array(size)
                for(let i=0;i<size;i++)a[i]=(n*31+i*11+(i>>6))&255
                await wire.send(a)
                a.fill(0)
            }
        }
    }""")
    return page


def pair(a, b, select=None):
    invite = a.evaluate("""async()=>{window.inv=await wifi.createOffer(prepare(),info);return inv.code}""")
    if select:
        invite = select(a, invite)
    reply = b.evaluate("""async code=>{
        const join=await wifi.joinOffer(code,prepare(),info)
        join.connected.then(w=>window.wire=w,e=>window.problem=e.message)
        return join.code
    }""", invite)
    if select:
        reply = select(b, reply)
    for p, code in ((a, invite), (b, reply)):
        assert p.evaluate("peer.iceGatheringState") == "complete" and 0 < len(code) <= 1600
        if not select:
            print(len(code), p.evaluate("progress"))
    a.evaluate("async code=>{window.wire=await inv.accept(code)}", reply)
    b.evaluate("() => until(() => !!wire || !!problem)")
    assert not b.evaluate("problem")
    for page in (a, b):
        pair_types = page.evaluate("""async()=>{
          const stats=await peer.getStats()
          for (const item of stats.values()) {
            if(item.type==='candidate-pair'&&item.nominated&&item.state==='succeeded'){
              return [item.localCandidateId,item.remoteCandidateId].map(id=>{
                const c=stats.get(id)
                return c.candidateType+'/'+c.protocol
              })
            }
          }
        }""")
        assert pair_types == ["host/udp", "host/udp"], pair_types
    assert a.evaluate("code=>inv.accept(code).then(()=>false,()=>true)", reply)
    assert b.evaluate("code=>wifi.joinOffer(code,controller.signal,info).then(()=>false,()=>true)", invite)
    return invite


def verify(page, sizes):
    page.evaluate("n => until(() => rec.length >= n || !!ends)", len(sizes))
    assert page.evaluate("rec") == sizes


def run(left, right):
    errors, scripts = [], sources()
    a = endpoint(left, 'left', scripts, errors)
    b = endpoint(right, 'right', scripts, errors)
    first = pair(a, b)
    early = [1, 41, 16384, 128]
    a.evaluate("send", [0, early])
    b.evaluate("subscribe()")
    verify(b, early)
    a.evaluate("subscribe()")
    large = [16384] * 1536 + [233]
    a.evaluate("send", [len(early), large])
    verify(b, early + large)
    back = [16383] * 60 + [1023]
    b.evaluate("send", [0, back])
    verify(a, back)
    a.evaluate("wire.close()")
    for p in [a, b]:
        p.evaluate("() => until(() => ends === 1 && peer.connectionState === 'closed')")
        assert p.evaluate("wire.send(new Uint8Array(1)).then(()=>false,()=>true)")
    assert pair(a, b) != first
    b.evaluate("subscribe()")
    a.evaluate("send", [0, [1, 16384, 1]])
    verify(b, [1, 16384, 1])
    a.evaluate("controller.abort()")
    b.evaluate("() => until(() => ends === 1)")
    assert not errors, errors
    print("PASS: ordered direct packets, replay, closure, re-pair, abort")


if __name__ == '__main__':
    with sync_playwright() as pw:
        left = pw.chromium.launch(channel='chrome', headless=True)
        right = pw.chromium.launch(channel='chrome', headless=True)
        try:
            run(left, right)
        finally:
            left.close()
            right.close()
