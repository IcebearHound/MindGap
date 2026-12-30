"""Real MediaRecorder and client controls with Chrome's synthetic microphone only."""
from pathlib import Path
import argparse
import io
import tempfile
import wave
import base64
import re

from playwright.sync_api import sync_playwright, expect
from client_smoke import App
from voice_files_smoke import home, row


def capture(a, folder):
    docs = folder / "一次课堂录音.md"
    docs.write_text("# 信号实验\n只使用浏览器测试音频通道。\n", "utf-8")
    a.enter(docs)
    a.tap("课堂录音")
    a.tap("我已获同意，开始录音")
    expect(a.l(".record-clock")).to_contain_text("录音中")
    a.page.wait_for_timeout(1400)
    a.tap("没跟上")
    a.page.wait_for_timeout(1500)
    a.tap("暂停录音")
    a.tap("继续录音")
    a.page.wait_for_timeout(2000)
    a.tap("结束录音")
    a.l(".play-clock").wait_for()
    home(a)
    a.l(".cover-rewind").click()
    a.l(".rewind .vc-save").click()
    expect(a.b("加入复习",a.top)).to_be_enabled(timeout=15000)
    a.shot("voice-record")
    expect(a.top.locator(".vc-wave")).to_have_attribute("data-resolution","selection")
    length = a.top.locator(".voice-player audio").evaluate("a=>a.duration")
    assert 3 < length < 15, length
    a.top.locator("[name=question]").fill("课堂上听到的信号是什么？")
    a.tap("加入复习",a.top)
    expect(a.l(".rewind .vc-save")).to_contain_text("查看原声卡")
    a.close()
    a.page.reload()
    a.l(".cover-title").wait_for()
    row(a).click()
    a.top.get_by_role("button", name="导出单张原声卡 离线 HTML", exact=True).click()
    expect(a.b("保存 HTML",a.top)).to_be_enabled(timeout=15000)
    a.shot("voice-record-export")
    with a.page.expect_download() as d:
        a.tap("保存 HTML",a.top)
    content = Path(d.value.path()).read_text("utf-8")
    assert "一次课堂录音" not in content and "只使用浏览器" not in content
    wav = base64.b64decode(re.search(r"data:audio/wav;base64,([A-Za-z0-9+/=]+)",content)[1])
    with wave.open(io.BytesIO(wav),"rb") as r:
        assert r.getframerate()==16000 and abs(r.getnframes()/16000-length) < .0001
        assert r.getnchannels()==1 and r.getsampwidth()==2
        signal = memoryview(r.readframes(r.getnframes())).cast("h")
        assert max(abs(x) for x in signal)>100, "unexpected silence"
    assert not a.failures,a.failures
    print("PASS recorded locally with fake mic, pause, resume, save, replay and export",length,"s")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output",type=Path)
    parser.add_argument("--channel",choices=["chrome","msedge"],default="chrome")
    opts=parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        b=pw.chromium.launch(channel=opts.channel,args=["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
        a=App(b,opts.port,opts.output,390,844)
        try:
            capture(a,Path(tmp))
        except Exception:
            if opts.output:
                a.page.screenshot(path=opts.output/"failed.png")
            print(a.l("body").inner_text()[-430:], a.failures)
            raise
        finally:
            a.exit()
            b.close()


if __name__=="__main__":
    main()
