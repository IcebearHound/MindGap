"""Check the single-file listening experiment, then use its downloads in the real offline app."""

import argparse
import io
import json
import wave
from pathlib import Path

from client_smoke import App
from playwright.sync_api import expect, sync_playwright
from pwa_upgrade import SCOPE, Build, local_site, wait_for_control
from voice_files_smoke import attach
from window_support import await_check, check


def wave_file(data, seconds):
    with wave.open(io.BytesIO(data)) as f:
        assert (f.getnchannels(), f.getsampwidth(), f.getframerate()) == (1, 2, 16000)
        assert f.getnframes() == round(seconds * 16000)
        return f.readframes(f.getnframes())


def demo(browser, args, width, height, scheme):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        color_scheme=scheme,
        locale="zh-CN",
        accept_downloads=True,
        has_touch=width <= 390,
        is_mobile=width <= 390,
    )
    p = context.new_page()
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.on(
        "request",
        lambda r: errors.append(r.url[:70]) if r.url.startswith(("http:", "https:")) else None,
    )
    p.on("console", lambda m: errors.append(m.text[:120]) if m.type == "error" else None)
    p.add_init_script("""(()=>{
        window.media=0;
        navigator.mediaDevices.getUserMedia=async()=>{media++;throw Error("never expected")};
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){window.player=this;this.muted=true;return play.apply(this,arguments)};
    })()""")
    context.set_offline(True)
    locate = p.locator

    def download(key):
        with p.expect_download() as d:
            locate("#" + key).click()
        return d.value.path().read_bytes()

    try:
        p.goto(args.file.resolve().as_uri())
        assert not errors, errors
        expect(locate("#time")).to_have_text("00:25.5")
        check(p, args, f"lab-{width}")
        locate("#listen").click()
        await_check(p, "player.currentTime>.08 && !player.paused && player.duration===6.4")
        p.evaluate("window.sample=player")
        locate("#play").click()
        await_check(p, "player!==sample && player.currentTime>.05 && !player.paused")
        assert p.evaluate("sample.paused && !sample.getAttribute('src')")
        locate("#crop").press("ArrowRight")
        expect(locate("#time")).to_have_text("00:25.4")
        if width < 905:
            expect(locate("#compact")).to_contain_text("00:25.4")
            locate("#compact").click()
            expect(locate("#result")).to_be_in_viewport()
        assert p.evaluate("player.paused && !player.getAttribute('src')")
        locate("#remove").click()
        expect(locate("#time")).to_have_text("没有可靠的匹配")
        expect(locate("#play")).to_be_hidden()
        locate("#reset").click()
        locate('label[for="change"]').click()
        expect(locate("#help")).to_contain_text("第 3 段")
        locate("#compare").click()
        expect(locate("#part-2")).to_have_attribute("aria-pressed", "true")
        locate("#ab").click()
        await_check(
            p,
            "player.currentTime>.08 && !player.paused && Math.abs(player.duration-3.64)<.002",
        )
        p.evaluate("player.currentTime=2.2")
        await_check(
            p,
            "document.querySelector('#long-wave .cursor').getAttribute('opacity')==='1'",
        )
        locate("#part-0").click()
        assert p.evaluate("player.paused && !player.getAttribute('src')")
        locate("#part-2").click()
        expect(locate("#spot")).to_have_text("变化处 00:28.5")
        expect(locate("#zoom")).to_have_attribute("aria-pressed", "false")
        initial = locate("#interval").inner_text()
        locate("#zoom").focus()
        p.keyboard.press("Space")
        expect(locate("#zoom")).to_have_attribute("aria-pressed", "true")
        assert initial != locate("#interval").inner_text()
        locate("#ab").click()
        await_check(
            p,
            "player.currentTime>.08 && !player.paused && Math.abs(player.duration-2.176)<.002",
        )
        locate("#zoom").click()
        assert p.evaluate("player.paused && !player.getAttribute('src')")
        expect(locate("#interval")).to_have_text(initial)
        locate("#zoom").click()
        locate(".result").evaluate("el=>el.scrollIntoView({block:'center'})")
        check(p, args, f"lab-pair-{width}")
        locate("#reset").click()
        locate(".toggle").click()
        expect(locate("#candidates button")).to_have_count(2)
        locate("#candidates button").last.click()
        expect(locate("#time")).to_have_text("01:25.5")
        locate('label[for="mark"]').click()
        expect(locate("#compare")).to_be_hidden()
        expect(locate("#zoom")).to_be_hidden()
        expect(locate("#candidates button")).to_have_count(2)
        locate("#candidates button").last.click()
        expect(locate("#time")).to_have_text("01:25.5")
        locate("#show-code").click()
        token = locate("#token").input_value()
        assert token.startswith("MG-EAR1.") and len(token) == 350
        locate("#book").evaluate("el=>el.scrollIntoView({block:'center'})")
        expect(locate("#book")).to_be_in_viewport(ratio=1)
        check(p, args, f"lab-book-{width}")
        # At exactly 33 seconds the first syllable still exists in both passes.
        # One more tick removes it. Do not borrow the previous pass's silence.
        locate("#crop").evaluate("""el => {
            el.value = '330'
            el.dispatchEvent(new Event('change'))
        }""")
        expect(locate("#candidates button")).to_have_count(2)
        locate("#crop").press("ArrowRight")
        expect(locate("#time")).to_have_text("没有可靠的匹配")
        expect(locate("#candidates button")).to_have_count(0)
        locate('label[for="piece"]').click()
        expect(locate("#time")).to_have_text("没有可靠的匹配")
        expect(locate("#play")).to_be_hidden()
        locate("#crop").press("ArrowLeft")
        expect(locate("#candidates button")).to_have_count(2)
        if width == 1366:
            locate("#reset").click()
            locate(".toggle").click()
            a = download("export-a")
            b = download("export-b")
            with p.expect_download() as img:
                locate("a[download]").click()
            code = img.value.path().read_bytes()
            assert code.startswith(bytes.fromhex("89504e47"))
            a_pcm = wave_file(a, 6.4)
            b_pcm = wave_file(b, 120)
            n = len(b_pcm) // 2
            assert b_pcm[:n] == b_pcm[n:]
            assert a_pcm != b_pcm[255 * 3200 : 319 * 3200]
            for name, data in (("a.wav", a), ("b.wav", b), ("bookmark.png", code)):
                (args.output / name).write_bytes(data)
        assert not p.evaluate("window.media")
        assert not errors, errors
        expect(locate("#error")).to_have_text("")
        print(
            "PASS",
            width,
            scheme,
            "offline, stop, crop, local mismatch, compare, duplicate and bookmark",
            flush=True,
        )
    except Exception:
        p.screenshot(path=args.output / f"lab-fail-{width}.png")
        print(errors, flush=True)
        raise
    finally:
        context.close()


def client(browser, args):
    def item(name, mime):
        return {"name": name, "mimeType": mime, "buffer": (args.output / name).read_bytes()}

    with local_site(Build(args.build, "packaged")) as site:
        a = App(browser, site.server_port, args.output, 390, 844, scope=SCOPE)
        try:
            wait_for_control(a.page)
            a.page.context.set_offline(True)
            a.enter(
                {
                    "name": "内容.md",
                    "mimeType": "text/markdown",
                    "buffer": "# 独立课堂".encode(),
                }
            )
            attach(a, item("b.wav", "audio/wav"))
            a.l(".play-clock").click()
            a.tap("以声定位", a.top)
            with a.page.expect_file_chooser() as ev:
                a.tap("选择声音片段", a.top)
            ev.value.set_files(item("a.wav", "audio/wav"))
            for index in range(2):
                expect(a.top).to_contain_text("有多处相似")
                choices = a.top.get_by_role("group", name="候选位置")
                expect(choices.get_by_role("button")).to_have_count(2)
                expect(choices).to_contain_text("00:25.5")
                expect(choices).to_contain_text("01:25.5")
                check(a.page, args, f"lab-client-{index}")
                if not index:
                    a.tap("重选片段", a.top)
                    a.tap("读取声音书签", a.top)
                    a.pick("识别二维码图片", item("bookmark.png", "image/png"), a.top)
                    expect(a.b("用书签定位", a.top)).to_be_enabled()
                    a.tap("用书签定位", a.top)
            assert not a.failures, a.failures
            print(
                "PASS WAV and QR from experiment both recovered 00:25.5 and 01:25.5 in clean offline app"
            )
        finally:
            a.exit()


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    version = json.loads((root / "package.json").read_bytes())["version"]
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument(
        "--file",
        type=Path,
        default=root.parent / "release" / f"知隙-以声定位-{version}.html",
    )
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--build", type=Path, default=root / "dist")
    cli.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    cli.add_argument("--axe", type=Path)
    args = cli.parse_args()
    args.output.mkdir(exist_ok=False, parents=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel=args.channel)
        for row in [
            (1366, 860, "light"),
            (390, 844, "light"),
            (320, 612, "dark"),
            (880, 860, "dark"),
        ]:
            demo(b, args, *row)
        client(b, args)
        b.close()
