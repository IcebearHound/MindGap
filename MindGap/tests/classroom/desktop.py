"""Replay through an unused copy of the native Windows application.

Run only with the synthetic materials. This opt-in test sends classroom
excerpts and text notes to qwen3.5:4b through the same native API as the UI.
"""
from contextlib import contextmanager
from pathlib import Path
import json
import os
import re
import subprocess
import sys
import time

from playwright.sync_api import expect, sync_playwright

from replay import App, ask, enter, now, shot, base

MODEL = "qwen3.5:4b"
START = "https://studio.mindgap.invalid/index.html"


@contextmanager
def portable(pw, directory, build):
    import win32event, win32gui, win32process, pywintypes

    root = directory.resolve(strict=True)
    exe = root / "MindGap.exe"
    profile = root / "MindGapData"
    if profile.exists() or exe.is_symlink() or not exe.is_file():
        raise ValueError("Use a fresh, unpacked copy of MindGap for the test")
    if (f'name="mindgap-release" content="{build}"' not in
            (root / "app/index.html").read_text("utf8")):
        raise ValueError("Unexpected Windows application build")
    try:
        win32event.OpenMutex(0x100000, False, r"Local\MindGap.Study.0.Portable")
    except pywintypes.error as exc:
        if exc.winerror != 2:
            raise
    else:
        raise RuntimeError("A portable client is already running")
    env = os.environ.copy()
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
        "--remote-debugging-port=0 --remote-debugging-address=127.0.0.1 "
        "--disable-gpu --no-first-run --disable-background-networking"
    )
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = subprocess.SW_HIDE
    app = subprocess.Popen([str(exe), "--portable"], cwd=root, env=env, startupinfo=startup)
    try:
        active = profile / "Profile/EBWebView/DevToolsActivePort"
        stop = time.monotonic() + 60
        while not active.is_file() and time.monotonic() < stop and app.poll() is None:
            time.sleep(0.25)
        port, endpoint = active.read_text("ascii").splitlines()[:2]
        if not port.isdigit() or not re.fullmatch(r"/devtools/browser/[a-f0-9-]+", endpoint):
            raise ValueError("Invalid WebView2 debugging endpoint")
        browser = pw.chromium.connect_over_cdp(
            f"ws://127.0.0.1:{port}{endpoint}", is_local=True, no_defaults=True
        )
        ctx = browser.contexts[0]
        page = ctx.pages[0] if ctx.pages else ctx.wait_for_event("page")
        page.wait_for_url(START, wait_until="domcontentloaded")
        assert page.evaluate("!!window.chrome?.webview")
        yield browser, page
    finally:
        if app.poll() is None:
            def close(hwnd, _):
                if win32process.GetWindowThreadProcessId(hwnd)[1] == app.pid:
                    if win32gui.GetWindowText(hwnd).endswith("知隙 · MindGap"):
                        win32gui.PostMessage(hwnd, 16, 0, 0)
            win32gui.EnumWindows(close, None)
            app.wait(timeout=24)


class Native(App):
    def __init__(self, page, out):
        self.page, self.output = page, out
        self.failures = []
        page.on("pageerror", lambda exc: self.failures.append(str(exc)))
        self.l = page.locator
        page.set_default_timeout(60000)
        self.l(".cover-title").wait_for()

    def choose(self, model=MODEL):
        self.tap("学习画像")
        self.page.get_by_role("button", name=re.compile("^讲解引擎")).click()
        self.tap("检测服务", self.top)
        self.tap(model, self.top)
        self.close()
        self.tap("今日学习")
        self.l(".cover-title").wait_for()


def reading(a, ui, quick=False):
    """Use exactly the available options; don't override a hint-only task."""
    toggles = ui.locator(".read-options .toggle")
    if not toggles.count():
        return
    if not toggles.first.locator("input").is_checked():
        toggles.first.click()
    if toggles.count() == 2 and not toggles.last.locator("input").is_checked():
        toggles.last.click()
    expect(toggles.first.locator("input")).to_be_checked()
    if quick:
        a.tap("快读", ui)
        expect(a.b("快读", ui)).to_have_attribute("aria-pressed", "true")


def replay(args):
    info = json.loads((args.source / "cases.json").read_text("utf-8-sig"))
    out = args.out.resolve()
    out.mkdir(exist_ok=False, parents=True)
    result = dict(build=args.build, started=now(), client="Windows", model=MODEL,
                  reading="when available; include text notes", materials=[], cases=[])
    if args.quick:
        result["pace"] = "quick"

    def select_reading(app, ui):
        reading(app, ui, args.quick)

    def save():
        (out / "observed.json").write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
        )

    with sync_playwright() as pw, portable(pw, args.windows, args.build) as (browser, page):
        result["browser"] = browser.version
        expect.set_options(timeout=38000)
        a = Native(page, out)
        try:
            assert a.l('meta[name="mindgap-release"]').get_attribute("content") == args.build
            a.choose()
            print("Selected local model", MODEL, flush=True)
            for m in info["materials"]:
                if args.only and args.only != m["id"]:
                    continue
                if result["materials"]:
                    page.reload(wait_until="domcontentloaded")
                    a.l(".cover-title").wait_for()
                assert all(re.fullmatch("[A-Za-z0-9_-]+", n["id"])
                           for n in [m, *m.get("notes", []), *info["cases"]])
                result["materials"].append(enter(a, args.source, m))
                save()
                for item in info["cases"]:
                    if item["material"] == m["id"]:
                        ask(a, item, result["cases"], save, select_reading)
                        assert not a.failures, a.failures
        except Exception as err:
            shot(a, "failed")
            (out / "exception.txt").write_text(
                str(err) + "\n" + a.l("body").inner_text(), encoding="utf8"
            )
            print("UI failure after", len(result["cases"]), "see local report", flush=True)
            raise
    result["completed"] = now()
    save()


if __name__ == "__main__":
    import argparse

    if sys.platform != "win32":
        raise SystemExit("Use Windows with pywin32 and Playwright installed")
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--windows", required=True, type=Path,
                     help="Unused local build directory; never an existing profile")
    cli.add_argument("--build", required=True)
    cli.add_argument("--source", type=Path, default=base / "studio-field")
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--only")
    cli.add_argument("--quick", action="store_true", help="Select 快读 for this question when available")
    replay(cli.parse_args())
