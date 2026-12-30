"""Exercise real audio matching and pause-aware playback on a local packaged client.
Uses the bundled synthetic class, never a real microphone or an account.
"""

import argparse
import base64
import io
import re
import wave
from pathlib import Path

from client_smoke import App
from playwright.sync_api import Locator, expect, sync_playwright
from pwa_upgrade import SCOPE, Build, local_site, wait_for_control
from voice_files_smoke import attach
from window_support import await_check, check


def sample(source, start, length, *, quiet=False, copies=1):
    with wave.open(str(source)) as f:
        f.setpos(round(start * f.getframerate()))
        pcm = f.readframes(round(length * f.getframerate()))
        settings = f.getparams()
    stream = io.BytesIO()
    with wave.open(stream, "wb") as out:
        out.setparams(settings)
        out.writeframes((bytes(len(pcm)) if quiet else pcm) * copies)
    return stream.getvalue()


def camera(a, picture, code):
    """Drive the real preview and decoder with a camera-shaped video stream.
    Only synthetic canvas pixels reach it. Leave the microphone guard active.
    """
    p = a.page
    p.evaluate(
        """async url => {
        const tile=new Image();
        tile.src=url;
        await tile.decode();
        const canvas=document.createElement("canvas");
        canvas.width=1280;
        canvas.height=720;
        const ctx=canvas.getContext("2d");
        const mic=navigator.mediaDevices.getUserMedia;
        window.scanTracks=[];
        navigator.mediaDevices.getUserMedia=async opts=>{
            if (!opts.video || opts.audio!==false) return mic();
            const source=canvas.captureStream(12);
            const [video]=source.getVideoTracks();
            const attempt=scanTracks.length;
            const show=attempt===1 || attempt===2;
            scanTracks.push(video);
            function draw() {
                if(video.readyState==="ended") return;
                ctx.fillStyle="#ddd";
                ctx.fillRect(0,0,1280,720);
                if(show) {
                    ctx.save();
                    ctx.translate(640,360);
                    ctx.rotate(0.08);
                    const side=attempt===2?216:548;
                    if(attempt===2)ctx.filter='contrast(.34) brightness(.84)';
                    ctx.drawImage(tile,-side/2,-side/2,side,side);
                    ctx.restore();
                }
                requestAnimationFrame(draw);
            }
            draw();
            return source;
        };
    }""",
        "data:image/png;base64," + base64.b64encode(picture).decode("ascii"),
    )
    a.tap("实时扫码", a.top)
    await_check(
        p,
        "scanTracks.length === 1 && document.querySelector('.mg-camera video')?.readyState>=2",
    )
    a.close()
    await_check(p, "scanTracks[0].readyState==='ended'")
    expect(a.top.locator("textarea")).to_have_value("")
    a.tap("实时扫码", a.top)
    await_check(p, "scanTracks.length === 2 && scanTracks.every(t=>t.readyState==='ended')")
    expect(a.top.locator("textarea")).to_have_value(code)
    # Scan a small, low-contrast frame. The form must receive the original
    # bookmark verbatim. Scanning itself must not navigate the lesson.
    a.top.locator("textarea").fill("")
    a.tap("实时扫码", a.top)
    await_check(p, "scanTracks.length===3 && scanTracks.every(t=>t.readyState==='ended')")
    expect(a.top.locator("textarea")).to_have_value(code)
    # Simulate leaving the page during an empty preview, then return.
    a.top.locator("textarea").fill("")
    a.tap("实时扫码", a.top)
    await_check(p, "scanTracks.length===4 && scanTracks[3].readyState==='live'")
    p.evaluate("window.dispatchEvent(new Event('pagehide'))")
    await_check(p, "scanTracks.every(t=>t.readyState==='ended')")
    expect(a.top).to_contain_text("摄像头已关闭")
    a.close()
    expect(a.top.locator("textarea")).to_have_value("")
    a.top.locator("textarea").fill(code)


def example(a, args, w):
    p = a.page
    wait_for_control(p)
    p.evaluate("""() => {
       window.micRequests=0;
       navigator.mediaDevices.getUserMedia=async()=>{micRequests++; throw Error('No microphone expected')};
       const play=HTMLMediaElement.prototype.play;
       HTMLMediaElement.prototype.play=function(...args){
         window.preview=this;
         return play.apply(this,args);
       };
    }""")
    if w == 320:
        a.tap("更多功能")
        a.top.get_by_text("学习画像", exact=True).click()
        a.tap("大字")
        a.tap("深色")
        a.tap("今日")
    a.l(".cover-title").click()
    a.tab("转写")
    expect(a.l(".play-primary")).to_be_enabled()
    original = a.l(".play-clock b").inner_text()
    p.context.set_offline(True)
    check(p, args, f"{w}-lesson")
    a.tap("原声精听")
    expect(a.l(".ls-line")).to_contain_text("P3")
    expect(a.l(".ls-console strong")).to_contain_text("00:26.4")
    check(p, args, f"{w}-listen")
    a.tap("播放这句", a.top)
    await_check(p, "preview.currentTime>.15 && !preview.paused")
    a.tap("下一句", a.top)
    assert p.evaluate("preview.paused && !preview.getAttribute('src')")
    a.tap("附近转写", a.top)
    expect(a.l(".ls-quotes")).to_contain_text("课程号去重")
    a.tap("调整起止", a.top)
    initial = a.l(".ls-console strong").inner_text()
    expect(a.b("还原选段", a.top)).to_be_disabled()
    a.tap("结束推后 0.1 秒", a.top)
    a.tap("开始提前 0.1 秒", a.top)
    expect(a.l(".ls-line")).to_contain_text("手动选段")
    assert a.l(".ls-console strong").inner_text() != initial
    a.tap("还原选段", a.top)
    expect(a.l(".ls-console strong")).to_have_text(initial)
    expect(a.l(".ls-line")).to_contain_text("按停顿分句")
    a.l(".ls-trim input").first.press("ArrowLeft")
    expect(a.l(".ls-console strong")).to_contain_text("00:32.8")
    a.top.locator(".ls-trim").scroll_into_view_if_needed()
    check(p, args, f"{w}-change")
    if w == 390:
        a.tap("播放这句", a.top)
        await_check(p, "preview.currentTime>.1 && !preview.paused")
        p.evaluate("""async () => {
            window.listenSamples=async ()=>new Int16Array(await (await fetch(preview.src)).arrayBuffer(),44);
            window.fullPhrase=await listenSamples();
            window.beforePart=preview;
        }""")
        for label, at in [("听结尾", -19200), ("听开头", 0)]:
            a.tap(label, a.top)
            await_check(
                p,
                "preview!==beforePart && !preview.paused && preview.currentTime>0 && preview.duration===1.2",
            )
            assert p.evaluate(
                """async at=>{
              if(!beforePart.paused || beforePart.getAttribute("src"))return false;
              window.beforePart=preview;
              const buffer=await listenSamples();
              const offset=at<0?fullPhrase.length+at:at;
              return buffer.length===19200 && buffer.every((v,i)=>v===fullPhrase[offset+i]);
            }""",
                at,
            )
        a.tap("结束提前 0.1 秒", a.top)
        assert p.evaluate("preview.paused && !preview.getAttribute('src')")
        a.tap("结束推后 0.1 秒", a.top)
    a.tap("留白复述", a.top)
    await_check(p, "preview.currentTime>0 && !preview.paused")
    assert not a.l(".ls-quotes,.ls-trim").count()
    if w == 390:
        expect(a.top).to_contain_text("轮到你说", timeout=10000)
        check(p, args, f"{w}-repeat")
        a.tap("跳到核对", a.top)
        expect(a.top).to_contain_text("重听核对")
        expect(a.top).to_contain_text("一轮结束", timeout=9500)
        a.tap("留白复述", a.top)
        await_check(p, "preview.currentTime>0 && !preview.paused")
    p.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    expect(a.b("留白复述", a.top)).to_be_visible()
    assert p.evaluate("preview.paused && !preview.getAttribute('src')")
    a.tap("以声定位", a.top)
    check(p, args, f"{w}-entry")
    a.tap("试找 6.4 秒示例", a.top)
    expect(a.l(".ls-where")).to_contain_text("00:33.0 – 00:39.4")
    expect(a.l(".ls-where")).to_contain_text("P3")
    expect(a.b("试听课堂原声", a.top)).to_be_enabled()
    check(p, args, f"{w}-match")
    expect(a.b("只听变化附近", a.top)).to_have_count(0)
    a.tap("换一小段", a.top)
    expect(a.l(".ls-where")).to_contain_text("00:33.0 – 00:39.4")
    expect(a.l(".ls-focus")).to_contain_text("00:36.0")
    expect(a.b("对听第 3 段，差异较大", a.top)).to_have_attribute("aria-pressed", "true")
    expect(a.l(".ls-example")).to_contain_text("0.26 秒")
    a.tap("只听变化附近", a.top)
    expect(a.b("只听变化附近", a.top)).to_have_attribute("aria-pressed", "true")
    expect(a.l(".ls-change")).to_have_count(2)
    a.l(".ls-pair-strip").scroll_into_view_if_needed()
    check(p, args, f"{w}-zoom")
    a.tap("先听 A，再听 B", a.top)
    await_check(
        p,
        "preview.currentTime>.12 && !preview.paused && Math.abs(preview.duration-2.176)<.002",
    )
    a.tap("试试加噪声", a.top)
    expect(a.b("换一小段", a.top)).to_be_enabled()
    assert p.evaluate("preview.paused && !preview.getAttribute('src')")
    expect(a.l(".ls-pair")).to_have_count(0)
    a.tap("逐段对听", a.top)
    a.tap("对听第 3 段", a.top)
    expect(a.b("对听第 3 段", a.top)).to_have_attribute("aria-pressed", "true")
    expect(a.top.locator(".ls-pair-strip")).to_contain_text("00:35.4 – 00:37.0")
    check(p, args, f"{w}-pair")
    a.tap("先听 A，再听 B", a.top)
    expect(a.b("停止对听", a.top)).to_contain_text("正在听 A")
    await_check(
        p,
        "preview.currentTime>.1 && !preview.paused && Math.abs(preview.duration-3.64)<.002",
    )
    p.evaluate("preview.currentTime=2.1")
    expect(a.b("停止对听", a.top)).to_contain_text("正在听 B")
    a.tap("对听第 5 段", a.top)
    assert p.evaluate("preview.paused && !preview.getAttribute('src')")
    a.tap("逐段对听", a.top)
    a.tap("试听片段", a.top)
    await_check(p, "preview.currentTime>.15 && !preview.paused")
    p.evaluate("window.prev=preview")
    a.tap("试听课堂原声", a.top)
    await_check(p, "preview!==prev && preview.currentTime>.1 && !preview.paused")
    assert p.evaluate("prev.paused && !prev.getAttribute('src')")
    a.tap("精听这一处", a.top)
    assert p.evaluate("preview.paused && !preview.getAttribute('src')")
    expect(a.l(".ls-line")).to_contain_text("定位选段")
    if w == 390:
        a.tap("调整起止", a.top)
        a.tap("开始推后 0.1 秒", a.top)
        expect(a.l(".ls-line")).to_contain_text("手动选段")
        a.tap("还原选段", a.top)
        expect(a.l(".ls-line")).to_contain_text("定位选段")
        expect(a.l(".ls-console strong")).to_have_text("00:33.0 – 00:39.4")
    a.tap("以声定位", a.top)
    expect(a.l(".ls-where")).to_contain_text("00:33.0 – 00:39.4")
    a.tap("精听这一处", a.top)
    a.tap("声音书签", a.top)
    expect(a.top).to_contain_text("在另一份录音中找到这 6.4 秒")
    expect(a.b("保存二维码", a.top)).to_be_enabled()
    check(p, args, f"{w}-bookmark")
    a.top.locator("summary").click()
    code = a.top.locator("textarea").input_value()
    assert code.startswith("MG-EAR1.") and len(code) == 350
    with p.expect_download() as png:
        a.tap("保存二维码", a.top)
    picture = png.value.path().read_bytes()
    assert picture.startswith(bytes.fromhex("89504e47"))
    (args.output / f"{w}-mark.png").write_bytes(picture)
    a.close()
    if w == 390:
        a.tap("存原声卡", a.top)
        expect(a.top).to_contain_text("把这句存为原声卡")
        a.top.locator('[name="question"]').fill("为什么要按课程号去重")
        expect(a.b("加入复习", a.top)).to_be_enabled()
        a.tap("加入复习", a.top)
        expect(a.l(".ls-line")).to_contain_text("定位选段")
        a.tap("存原声卡", a.top)
        expect(a.top).to_contain_text("为什么要按课程号去重")
        a.top.get_by_role("button", name=re.compile("生成声音书签")).click()
        expect(a.top).to_contain_text("在另一份录音中找到这 6.4 秒")
        a.top.locator("summary").click()
        expect(a.top.locator("textarea")).to_have_value(code)
        a.close()
        a.close()
    a.close()
    assert a.l(".play-clock b").inner_text() == original
    a.l(".play-clock").click()
    a.tap("以声定位", a.top)
    with a.page.expect_file_chooser() as ev:
        a.tap("选择声音片段", a.top)
    wav = Path("assets/lecture.wav")

    def select(f, content):
        (f.set_input_files if isinstance(f, Locator) else f.set_files)(
            {"name": "private-example.wav", "mimeType": "audio/wav", "buffer": content}
        )

    select(ev.value, sample(wav, 5, 1.0))
    expect(a.top).to_contain_text("太短")
    file = a.top.locator("input[type=file]")
    select(file, sample(wav, 5, 6.1, quiet=True))
    expect(a.top).to_contain_text("声音变化太少")
    assert not a.b("精听这一处", a.top).count()
    check(p, args, f"{w}-quiet")
    a.tap("重选片段", a.top)
    if w in (320, 390, 1366):
        query = bytearray(sample(wav, 33, 6.4))
        with wave.open(str(wav)) as lecture:
            rate = lecture.getframerate()
            lecture.setpos(rate * 48)
            different = lecture.readframes(round(0.26 * rate))
        start = 44 + 2 * 3 * rate
        query[start : start + len(different)] = different
        select(file, bytes(query))
        expect(a.top).to_contain_text("第 3 段差异较大")
        expect(a.b("逐段对听", a.top)).to_be_enabled()
        a.tap("逐段对听", a.top)
        expect(a.b("对听第 3 段，差异较大", a.top)).to_have_attribute("aria-pressed", "true")
        expect(a.l(".ls-example")).to_have_count(0)
        detail = a.b("只听变化附近", a.top)
        expect(detail).to_have_attribute("aria-pressed", "false")
        expect(a.l(".ls-focus")).to_contain_text("00:36.0")
        expect(a.l(".ls-change")).to_have_count(2)
        wide = a.l(".ls-pair-strip small").inner_text()
        a.tap("先听 A，再听 B", a.top)
        await_check(p, "preview.currentTime>.08 && !preview.paused")
        detail.focus()
        p.keyboard.press("Space")
        expect(detail).to_have_attribute("aria-pressed", "true")
        assert p.evaluate("preview.paused && !preview.getAttribute('src')")
        assert wide != a.l(".ls-pair-strip small").inner_text()
        a.l(".ls-pair-strip").scroll_into_view_if_needed()
        check(p, args, f"{w}-difference")
        a.tap("先听 A，再听 B", a.top)
        await_check(p, "preview.currentTime>.08 && !preview.paused && preview.duration<2.64")
        assert 1.85 < p.evaluate("preview.duration")
        p.evaluate("preview.currentTime=preview.duration-.53")
        expect(a.b("停止对听", a.top)).to_contain_text("正在听 B")
        a.tap("对听第 2 段", a.top)
        assert p.evaluate("preview.paused && !preview.getAttribute('src')")
        expect(detail).to_have_count(0)
        a.tap("对听第 3 段，差异较大", a.top)
        expect(detail).to_have_attribute("aria-pressed", "false")
        expect(a.l(".ls-pair-strip small")).to_have_text(wide)
        a.tap("重选片段", a.top)
    select(file, sample(wav, 46.3, 5))
    expect(a.l(".ls-where")).to_contain_text("00:46.3")
    a.tap("精听这一处", a.top)
    a.tap("回到这句", a.top)
    expect(a.l(".play-clock b")).to_have_text("00:46")
    expect(a.l(".play-primary")).to_have_attribute("aria-label", "播放")
    a.l(".play-clock").click()
    a.tap("以声定位", a.top)
    a.tap("读取声音书签", a.top)
    check(p, args, f"{w}-read")
    field = a.top.locator("textarea")
    field.fill(code[:-1] + ("1" if code[-1] == "0" else "0"))
    a.tap("用书签定位", a.top)
    expect(a.top).to_contain_text("书签不完整")
    field.fill("https://example.invalid/")
    a.tap("用书签定位", a.top)
    expect(a.top).to_contain_text("请使用知隙的声音书签")
    a.pick(
        "识别二维码图片",
        {"name": "book.png", "mimeType": "image/png", "buffer": picture},
        a.top,
    )
    expect(field).to_have_value(code)
    if w != 320:
        field.fill("")
        camera(a, picture, code)
    a.tap("用书签定位", a.top)
    expect(a.l(".ls-where")).to_contain_text("00:33.0 – 00:39.4")
    assert not a.b("试听片段", a.top).count()
    assert not a.b("逐段对听", a.top).count()
    expect(a.b("试听课堂原声", a.top)).to_be_enabled()
    check(p, args, f"{w}-mark-found")
    a.close()
    assert not p.evaluate("micRequests")
    assert not a.failures, a.failures
    print(
        "PASS",
        w,
        "offline boundaries, listen/recite, local sample, A/B comparison, rejection, resume",
        flush=True,
    )


def received(a, args, w, picture):
    """Fresh profile and an unrelated lesson title. Crop the first 7.5 s and
    play the cropped tape twice. No timestamps, cues or shared IndexedDB."""
    p = a.page
    wait_for_control(p)
    p.context.set_offline(True)
    p.evaluate("""() => {
       window.micRequests=0;
       navigator.mediaDevices.getUserMedia=async()=>{micRequests++;throw Error('mic not expected')};
       const play=HTMLMediaElement.prototype.play;
       HTMLMediaElement.prototype.play=function(...args){
         window.preview=this;
         return play.apply(this,args);
       };
    }""")
    a.enter(
        {
            "name": "别的文件.md",
            "mimeType": "text/markdown",
            "buffer": "# 空白课件\n没有转写".encode(),
        }
    )
    body = sample(Path("assets/lecture.wav"), 7.5, 60, copies=2)
    attach(a, {"name": "课前剪短.wav", "mimeType": "audio/wav", "buffer": body})
    a.l(".play-clock").click()
    a.tap("以声定位", a.top)
    a.tap("读取声音书签", a.top)
    a.pick(
        "识别二维码图片",
        {"name": "scan.png", "mimeType": "image/png", "buffer": picture},
        a.top,
    )
    expect(a.b("用书签定位", a.top)).to_be_enabled()
    a.tap("用书签定位", a.top)
    expect(a.top).to_contain_text("有多处相似")
    group = a.top.get_by_role("group", name="候选位置")
    expect(group.get_by_role("button")).to_have_count(2)
    expect(group).to_contain_text("00:25.5")
    expect(group).to_contain_text("01:25.5")
    a.tap("试听课堂原声", a.top)
    await_check(p, "preview.currentTime>.15&&!preview.paused")
    group.locator('[aria-pressed="false"]').click()
    assert p.evaluate("preview.paused&&!preview.getAttribute('src')")
    group.get_by_role("button", name=re.compile("01:25.5")).click()
    expect(a.l(".ls-where")).to_contain_text("01:25.5")
    expect(a.b("试听课堂原声", a.top)).to_be_enabled()
    check(p, args, f"{w}-twice")
    a.tap("精听这一处", a.top)
    expect(a.l(".ls-console strong")).to_contain_text("01:25.5")
    expect(a.b("附近转写", a.top)).to_have_count(0)
    a.tap("以声定位", a.top)
    expect(a.l(".ls-where")).to_contain_text("01:25.5")
    a.tap("精听这一处", a.top)
    a.tap("回到这句", a.top)
    expect(a.l(".play-clock b")).to_have_text("01:25")
    a.l(".play-clock").click()
    a.tap("以声定位", a.top)
    a.tap("分句精听", a.top)
    expect(a.l(".ls-meta")).to_contain_text("按停顿分句")
    check(p, args, f"{w}-without-text")
    a.tap("存原声卡", a.top)
    expect(a.top).to_contain_text("把这句存为原声卡")
    a.top.locator('[name="question"]').fill("这一句在说什么")
    expect(a.b("加入复习", a.top)).to_be_enabled()
    a.tap("加入复习", a.top)
    a.close()
    assert not p.evaluate("micRequests")
    assert not a.failures, a.failures
    print(
        "PASS",
        w,
        "isolated library, cropped 7.5s, 2 QR positions, no transcript, original card",
        flush=True,
    )


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--build", type=Path, default=Path("dist"))
    cli.add_argument("--channel", default="chrome", choices=["chrome", "msedge"])
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--axe", type=Path)
    cli.add_argument("--width", type=int, nargs="*", default=[390, 1366, 320])
    args = cli.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as pw, local_site(Build(args.build, "tested")) as site:
        b = pw.chromium.launch(channel=args.channel)
        for w in args.width:
            a = App(
                b,
                site.server_port,
                args.output,
                w,
                568 if w == 320 else 844,
                scope=SCOPE,
            )
            try:
                example(a, args, w)
            except Exception:
                a.page.screenshot(path=args.output / f"{w}-failed.png")
                print(a.failures[:3], flush=True)
                raise
            finally:
                a.exit()
            if w in (390, 1366):
                a = App(b, site.server_port, args.output, w, 844, scope=SCOPE)
                try:
                    received(a, args, w, (args.output / f"{w}-mark.png").read_bytes())
                except Exception:
                    a.page.screenshot(path=args.output / f"{w}-recv-failed.png")
                    print(a.failures[:3], flush=True)
                    raise
                finally:
                    a.exit()
        b.close()


if __name__ == "__main__":
    main()
