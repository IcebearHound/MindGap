"""Open the exact exported offline card. Use only the built-in speech sample."""
from __future__ import annotations

import argparse
import array
import base64
import io
import math
from pathlib import Path
import re
import tempfile
import wave

from client_smoke import App
from voice_smoke import clip
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parents[1]
QUESTION = "小林没有选课，左连接之后，为什么仍要数他这一行？"
SECRET = "左连接保留学生这一行。COUNT(*) 数行。"
LITERAL = '举例 </textarea><i id="marker">这是文字</i> & “问题”'


def verify_bytes(path, with_back=False):
    text = path.read_text("utf-8")
    assert ('聚合与分组' not in text and '数据库系统' not in text and "00:47.1" not in text
            and 'demo-' not in text and "file://" not in text and "http://127." not in text)
    assert (SECRET in text) == with_back
    assert text.count('<script ') == 1 and 'Content-Security-Policy' in text
    data = re.findall(r'data:audio/wav;base64,([A-Za-z0-9+/=]+)', text)
    assert len(data)==1, len(data)
    raw = base64.b64decode(data[0],validate=True)
    assert len(raw)==44+2*60800
    with wave.open(io.BytesIO(raw)) as a:
        assert a.getnchannels()==1 and a.getframerate()==16000 and a.getnframes()==60800
        samples=array.array("h",a.readframes(a.getnframes()))
    with wave.open(str(HERE/'assets/lecture.wav')) as orig:
        hz=orig.getframerate()
        orig.setpos(round(47.1*hz))
        selected=array.array("h",orig.readframes(round(3.8*hz)))
    # Encoders can round packet positions by one frame. The output must
    # contain the actual selected sentence at the same offset and duration.
    target=[selected[math.floor(i*hz/16000)] for i in range(len(samples))]
    dot=sum(a*b for a,b in zip(target,samples))
    similarity=dot/math.sqrt(sum(a*a for a in target)*sum(a*a for a in samples))
    assert similarity>.975,similarity
    print("PASS exactly 60,800 mono samples, 3.8 s, similarity",round(similarity,5),"include answer",with_back)


def export(a, output, w):
    clip(a,w)
    a.l(".review-row").filter(has=a.l(".vc-kind")).first.locator(".review-source").click()
    a.top.get_by_role("button", name="导出单张原声卡 离线 HTML", exact=True).click()
    expect(a.b("保存 HTML",a.top)).to_be_enabled(timeout=15000)
    assert not a.top.locator("input[type=checkbox]").is_checked()
    expect(a.top.locator("[name=back]")).to_have_count(0)
    a.top.locator("[name=question]").fill(QUESTION)
    a.shot(f"privacy-{w}")
    a.top.locator("audio").evaluate("a=>a.play()")
    expect(a.top.locator(".vc-export audio")).to_have_js_property("paused",False)
    card=output/f"single-{w}.html"
    with a.page.expect_download() as got:
        a.tap("保存 HTML",a.top)
    assert got.value.suggested_filename=="知隙-原声卡-3.8秒.html"
    got.value.save_as(card)
    verify_bytes(card)
    expect(a.top).to_contain_text("没选过课")
    expect(a.top).not_to_contain_text(QUESTION)
    a.top.get_by_role("button", name="导出单张原声卡 离线 HTML", exact=True).click()
    a.top.locator("input[type=checkbox]").check()
    expect(a.top.locator("[name=back]")).to_have_value(SECRET)
    a.top.locator("[name=back]").fill("临时编辑 " + SECRET)
    a.top.locator("input[type=checkbox]").uncheck()
    expect(a.top.locator("[name=back]")).to_have_count(0)
    a.top.locator("input[type=checkbox]").check()
    expect(a.top.locator("[name=back]")).to_have_value("临时编辑 " + SECRET)
    a.top.locator("[name=back]").fill(SECRET)
    a.top.locator("[name=question]").fill(LITERAL)
    expect(a.b("保存 HTML",a.top)).to_be_enabled(timeout=15000)
    second=output/f"literal-{w}.html"
    with a.page.expect_download() as got:
        a.tap("保存 HTML",a.top)
    got.value.save_as(second)
    verify_bytes(second,True)
    assert not a.failures, a.failures
    return card,second


def open_card(browser,path,output,w,h,scheme,literal=False,no_script=False):
    p=browser.new_page(locale='zh-CN',viewport={'width':w,'height':h},
        color_scheme=scheme,offline=True,has_touch=w<720,is_mobile=w<720,
        java_script_enabled=not no_script)
    p.set_default_timeout(8000)
    failures=[]
    p.on('pageerror',lambda e:failures.append(str(e)))
    p.on('request',lambda req:failures.append(req.url[:90]) if req.url.startswith(('http:','https:')) else None)
    p.on('console',lambda m:failures.append(m.text[:170]) if m.type=='error' else None)
    try:
        p.goto(path.as_uri())
        expect(p.locator('h1')).to_have_text(LITERAL if literal else QUESTION)
        expect(p.locator('#marker')).to_have_count(0)
        expect(p.locator('audio')).not_to_be_visible()
        if not literal and not no_script:
            p.screenshot(path=output/f"front-{w}-{scheme}.png",full_page=True)
        p.locator('textarea').fill('保留这一行')
        p.locator('summary').click()
        expect(p.locator('audio')).to_be_visible()
        expect(p.locator('#back')).to_be_visible(visible=literal)
        assert p.locator('audio').evaluate('a=>a.paused && a.currentTime===0')
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        if not no_script:
            p.locator('#repeat').click()
            p.locator('#speed').click()
            p.locator('#again').click()
            expect(p.locator('audio')).to_have_js_property('paused',False)
            expect(p.locator('#elapsed')).not_to_have_attribute('width','0')
            assert p.locator('audio').evaluate('a=>a.loop && a.playbackRate===1.25')
            p.locator('summary').click()
            expect(p.locator('audio')).to_have_js_property('paused',True)
            p.locator('summary').click()
            p.locator('#done').click()
            expect(p.locator('#status')).to_contain_text("本次练习完成")
            p.locator('summary').click()
            p.locator('#redo').click()
            expect(p.locator('textarea')).to_be_focused()
            p.locator('#clear').click()
            expect(p.locator('textarea')).to_have_value('')
            p.locator('summary').click()
            if not literal:
                p.screenshot(path=output/f"player-{w}-{scheme}.png",full_page=True)
            assert not p.evaluate('localStorage.length')
        assert not failures,failures
        print("PASS offline",w,scheme,'answer' if literal else 'private','no script' if no_script else 'interactive')
    except Exception:
        print(failures)
        p.screenshot(path=output/f"failed-card-{w}.png",full_page=True)
        raise
    finally:
        p.context.close()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=4177)
    parser.add_argument('--channel',choices=['chrome','msedge'],default='chrome')
    parser.add_argument('--output',type=Path)
    opts=parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        out=(opts.output or Path(tmp)).resolve()
        out.mkdir(exist_ok=True,parents=True)
        b=pw.chromium.launch(channel=opts.channel)
        a=App(b,opts.port,out,390,844)
        try:
            path,second=export(a,out,390)
        except Exception:
            a.page.screenshot(path=out/"failed-export.png")
            print(a.l("body").inner_text()[-450:],a.failures)
            raise
        finally:
            a.exit()
        for w,h,scheme in [(390,844,'light'),(320,568,'dark'),(1366,800,'light'),(768,950,'dark')]:
            open_card(b,path,out,w,h,scheme)
        open_card(b,second,out,320,600,'light',True)
        open_card(b,second,out,768,950,'light',True,True)
        b.close()


if __name__=="__main__":
    main()
