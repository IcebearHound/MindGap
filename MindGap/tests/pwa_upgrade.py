"""Exercise an in-place Pages upgrade with two unmodified builds and a fresh Chrome context.

py -B -X utf8 tests/pwa_upgrade.py --old ../.work/upgrade-e9/MindGap --new dist --output ../.work/pwa-upgrade/check
Use --from-version and --to-version for other releases. No accounts, live sites or personal data.
"""
import argparse
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import shutil
from threading import Thread
from time import monotonic
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


SCOPE = "/MindGap/"
WORKER = "mindgap-sw.js"
MODEL = "models/bge/model_quantized.onnx"
TITLE = "看展安排"
SLIDES = "# 行前说明\n周六参观展览。\n\n---\n# 参观准备\n请带好学生证。\n".encode()
NOTE = "看展时请从西门进入。"
DRAFT = "集合地点是地铁站 A 口。"


class Build:
    def __init__(self, root, version):
        root = root.resolve(strict=True)

        def asset(name):
            file = (root / name).resolve(strict=True)
            if not file.is_relative_to(root) or not file.is_file():
                raise ValueError("A packaged asset must be inside its build: " + name)
            return file

        self.version = version
        self.files = {WORKER: asset(WORKER)}
        worker = self.files[WORKER].read_text("utf-8")
        manifest = json.loads(worker.split("const build=", 1)[1].split(";\n", 1)[0])
        self.release = manifest["version"]
        self.readers = set(manifest.get("readers", []))
        html = asset("index.html").read_text("utf-8")
        assert re.fullmatch("[0-9a-f]{24}", self.release)
        assert f'name="mindgap-release" content="{self.release}"' in html, root
        self.keys = {}
        # Use existing cache identifiers. Serve only this manifest and its worker.
        for name, size, token, _ in manifest["records"]:
            self.files[name] = asset(name)
            assert self.files[name].stat().st_size == size, name
            self.keys[token + "/" + name] = size
        assert MODEL in self.files and "reader/pdf/worker.js" in self.files
        self.requests = []


class LocalSite(BaseHTTPRequestHandler):
    # Keep HTTP/1.0's connection-close default so shutting down the listener
    # also leaves no persistent connection to the deployment during offline checks.

    def log_message(self, *args):
        pass

    def do_GET(self):
        build = self.server.build
        if self.headers.get("Host") != urlsplit(self.server.url).netloc or not self.path.startswith(SCOPE):
            return self.send_error(404)
        name = self.path[len(SCOPE):] or "index.html"
        if name not in build.files:
            return self.send_error(404)
        build.requests.append(name)
        path = build.files[name]
        mime = {".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
                ".webmanifest": "application/manifest+json"}.get(path.suffix) or mimetypes.guess_type(name)[0]
        with path.open("rb") as stream:
            self.send_response(200)
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(path.stat().st_size))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            try:
                shutil.copyfileobj(stream, self.wfile)
            except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
                # A browser cancelling an active download closes in-flight
                # sockets. Surface all disconnects outside that test step.
                if not getattr(self.server, "cancelling", False):
                    raise


class UpgradeServer(ThreadingHTTPServer):
    # The initial font requests and the service worker use independent
    # short-lived connections. On Windows the default backlog of five can
    # refuse the worker before the first version even starts installing.
    request_queue_size = 64


@contextmanager
def local_site(old):
    with UpgradeServer(("127.0.0.1", 0), LocalSite) as site:
        site.url = f"http://127.0.0.1:{site.server_port}{SCOPE}"
        site.build = old
        thread = Thread(target=site.serve_forever, daemon=True)
        thread.start()
        try:
            yield site
        finally:
            site.shutdown()
            thread.join()


def button(where, name):
    return where.get_by_role("button", name=name, exact=True).first


def dialog(page):
    return page.locator("dialog[open]").last


def snap(page, output, label):
    if output:
        page.screenshot(path=output / (label + ".png"), animations="disabled")


def open_home(context, url, build, title=TITLE, offline=False):
    page = context.new_page()
    response = page.goto(url, wait_until="domcontentloaded", timeout=90000)
    assert response and response.ok and (not offline or response.from_service_worker)
    expect(page.locator(".cover-title")).to_contain_text(title, timeout=90000)
    expect(page.locator('meta[name="mindgap-release"]')).to_have_attribute("content", build.release)
    assert wait_for_control(page) == url + WORKER
    return page


def wait_for_control(page):
    # Event-driven wait, without string evaluation under the release CSP.
    return page.evaluate("""async () => {
        const sw = navigator.serviceWorker;
        if (!sw.controller) await new Promise((ok, fail) => {
            const limit = setTimeout(() => fail(Error('No active controller')), 90000);
            sw.addEventListener('controllerchange', () => {clearTimeout(limit); ok()}, {once:true});
        });
        return sw.controller.scriptURL;
    }""")


def offline_panel(page, build, output=None):
    button(page, "学习画像").click()
    about = page.get_by_role("button", name=re.compile("关于知隙")).first
    expect(about).to_contain_text("MindGap " + build.version)
    about.click()
    expect(dialog(page)).to_contain_text(re.compile(r"浏览器 · " + re.escape(build.version) + r"(?![\d.])"))
    snap(page, output, "version-" + build.release)
    button(dialog(page), "关闭").click()
    page.get_by_role("button", name=re.compile("安装与离线使用")).first.click()
    panel = dialog(page)
    expect(panel.locator("progress")).to_be_visible(timeout=90000)
    expect(panel.locator("progress")).to_have_attribute("max", str(sum(build.keys.values())))
    return panel


def cache_keys(page):
    return set(page.evaluate("""async () => {
        const scope = new URL('./', location.href).href;
        const name = 'mindgap-offline:1:' + scope;
        if (!(await caches.has(name))) throw Error('No MindGap cache');
        const keys = await (await caches.open(name)).keys();
        return keys.map(req => req.url.slice((scope + '.offline/').length));
    }"""))


def complete_package(page, build, output, prefix):
    panel = dialog(page)
    present = cache_keys(page)
    assert present <= build.keys.keys(), "Obsolete resources left after activation"
    saved = sum(build.keys[k] for k in present)
    expect(panel.locator("progress")).to_have_attribute("value", str(saved))
    missing = sum(build.keys.values()) - saved
    snap(page, output, prefix + "-before")
    if missing:
        expect(panel).to_contain_text("按需缓存")
        panel.get_by_role("button", name=re.compile("下载离线包")).click()
        page.get_by_text("已存完整包", exact=True).or_(
            page.locator("dialog [role=alert]")).first.wait_for(timeout=900000)
    expect(dialog(page)).to_contain_text("已存完整包")
    expect(panel.locator("progress")).to_have_attribute("value", str(sum(build.keys.values())))
    assert cache_keys(page) == build.keys.keys(), "Offline manifest and browser cache differ"
    snap(page, output, prefix + "-complete")
    print(build.version, build.release, "already stored", saved, "filled", missing,
          "bytes;", len(build.keys), "resources complete", flush=True)
    button(dialog(page), "关闭").click()
    button(page, "今日学习").click()


def save_note(page, text):
    expect(dialog(page).locator("textarea").first).to_have_value(text)
    button(dialog(page), "保存笔记").click()
    expect(page.locator("dialog[open]")).to_have_count(0)
    expect(page.locator(".page-notes")).to_contain_text(text)


def resume(page, both=True):
    expect(page.locator(".last-known")).to_contain_text("P2")
    button(page, "继续学习").click()
    expect(page.locator(".paper-slide")).to_contain_text("请带好学生证。")
    expect(page.locator(".page-notes")).to_contain_text(NOTE)
    if both:
        expect(page.locator(".page-notes")).to_contain_text(DRAFT)
        expect(page.locator(".page-notes .note-item")).to_have_count(2)


def prepare(context, site, output):
    old = site.build
    page = open_home(context, site.url, old, "聚合与分组")
    offline_panel(page, old, output)
    complete_package(page, old, output, "old")
    with page.expect_file_chooser() as chooser:
        button(page.locator(".home-tools"), "导入课件").click()
    chooser.value.set_files({"name": TITLE + ".md", "mimeType": "text/markdown", "buffer": SLIDES})
    button(dialog(page), "进入课堂").click()
    button(page, "下一页").click()
    expect(page.locator(".page-rocker b")).to_have_text("2")
    button(page, "记一笔").click()
    dialog(page).locator("textarea").first.fill(NOTE)
    save_note(page, NOTE)
    page.close()
    # Confirm persistence before publishing. A second tab will check for
    # updates while the first has an unsaved note that a reload would lose.
    editor = open_home(context, site.url, old)
    resume(editor, both=False)
    snap(editor, output, "old-saved")
    button(editor, "记一笔").click()
    dialog(editor).locator("textarea").first.fill(DRAFT)
    settings = open_home(context, site.url, old)
    expect(offline_panel(settings, old)).to_contain_text("已存完整包")
    return editor, settings


def upgrade(context, site, new, output):
    old = site.build
    editor, settings = prepare(context, site, output)
    navigations = []
    for page in (editor, settings):
        page.on("framenavigated", lambda frame: navigations.append(frame.url))
    site.build = new
    panel = dialog(settings)
    button(panel, "检查更新").click()
    expect(panel).to_contain_text("新版已就绪", timeout=120000)
    expect(button(panel, "等待重新打开")).to_be_disabled()
    snap(settings, output, "update-ready")
    for page in (editor, settings):
        expect(page.locator('meta[name="mindgap-release"]')).to_have_attribute("content", old.release)
    settings.close()
    editor.bring_to_front()
    assert editor.evaluate("""async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return reg.waiting?.state === 'installed' && reg.active === navigator.serviceWorker.controller;
    }"""), "Update did not wait for the last classroom tab"
    assert old.keys.keys() <= cache_keys(editor), "Old assets removed before activation"
    snap(editor, output, "draft-intact")
    save_note(editor, DRAFT)
    assert not navigations, navigations
    snap(editor, output, "old-both-saved")
    editor.close()
    assert not context.pages

    # No skipWaiting(), reload, cache seeding or storage changes. Open only
    # after the user has saved and closed both old tabs.
    page = open_home(context, site.url, new)
    offline_panel(page, new, output)
    common = old.keys.keys() & new.keys.keys()
    assert common <= cache_keys(page), "Unchanged assets lost during update"
    complete_package(page, new, output, "new")
    downloaded_again = {k.split("/", 1)[1] for k in common} & set(new.requests)
    assert not downloaded_again, sorted(downloaded_again)
    print("Update kept", len(common), "unchanged resources,", sum(new.keys[k] for k in common),
          "bytes; no repeated downloads", flush=True)
    resume(page)
    snap(page, output, "new-resumed")
    page.close()


def offline(context, url, build, output):
    context.set_offline(True)
    page = open_home(context, url, build, offline=True)
    assert not page.evaluate("navigator.onLine")
    expect(offline_panel(page, build)).to_contain_text("已存完整包")
    expect(page.locator("html")).not_to_have_attribute("data-device-fonts", "")
    button(dialog(page), "关闭").click()
    button(page, "今日学习").click()
    resume(page)
    snap(page, output, "offline-resumed")
    button(page, "关联资料").click()
    dialog(page).get_by_role("button", name=re.compile("课堂文件")).click()
    with page.expect_download() as event:
        dialog(page).locator(".file-row .item-row").filter(has_text=TITLE + ".md").click()
    assert event.value.path().read_bytes() == SLIDES
    button(dialog(page), "关闭").click()
    button(dialog(page), "关闭").click()

    # Observe the real learner action before probing public assets directly.
    responses = []
    context.on("response", lambda r: responses.append(urlsplit(r.url).path) if r.ok and r.from_service_worker else None)
    page.get_by_role("tab", name="AI 讲解").click()
    page.locator(".chat-input textarea").fill("笔记里，看展时从哪扇门进？")
    button(page, "发送问题").click()
    expect(page.locator(".answer-head")).to_contain_text("原句答疑", timeout=95000)
    # A warning about keyword fallback disappears by itself. Do not wait it out.
    assert not page.locator(".toast").all_inner_texts(), "Offline guide reported a warning"
    expect(page.locator(".thread > .rich")).to_have_text(NOTE)
    expect(page.locator(".thread .cite-meta")).to_contain_text("笔记 · P2")
    expect(page.locator(".thread .cite-quote")).to_have_text(NOTE)
    assert SCOPE + MODEL in responses and any(p.endswith(".wasm") for p in responses), responses
    snap(page, output, "offline-answer")
    page.locator(".thread .cite").click()
    expect(dialog(page).locator(".citation-context mark")).to_have_text(NOTE)
    button(dialog(page), "回到笔记").click()
    expect(page.locator(".highlight-note")).to_contain_text(NOTE)
    wav = next(name for name in build.files if name.endswith(".wav"))
    result = page.evaluate("""async wav => {
        const r = await fetch(wav, { headers: {Range: 'bytes=0-3'} });
        return [r.status, await r.text()];
    }""", wav)
    assert result == [206, "RIFF"], result
    print("Offline: P2, two saved notes, original Markdown, model-backed answer, note link and WAV range", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--old", type=Path, required=True)
    parser.add_argument("--new", type=Path, required=True)
    parser.add_argument("--from-version", default="0.9.2")
    parser.add_argument("--to-version", default="0.9.3")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    old, new = Build(args.old, args.from_version), Build(args.new, args.to_version)
    if old.release == new.release or old.version == new.version:
        parser.error("Provide two different packaged releases and version numbers")
    if args.output:
        if any(args.output.resolve().is_relative_to(p.resolve()) for p in [args.old, args.new]):
            parser.error("Choose an output directory outside the packaged builds")
        args.output.mkdir(parents=True, exist_ok=True)
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True,
            args=["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        context = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 900})
        context.set_default_timeout(40000)
        context.on("page", lambda p: p.on("pageerror", lambda exc: errors.append(str(exc)[:180])))
        start = monotonic()
        events = []

        def event(text):
            events.append(f"{monotonic()-start:.1f}s {text}")

        # Observe, never drive, worker activation. On a failed installation a
        # closed context would otherwise discard even the URL of a failed asset.
        context.on("serviceworker", lambda w: event("worker " + urlsplit(w.url).path))
        context.on("requestfailed", lambda r: event(str(r.failure) + " " + urlsplit(r.url).path))
        context.on("console", lambda msg: event(msg.text[:220]) if msg.type == "error" else None)
        try:
            with local_site(old) as site:
                context.on("request", lambda r: errors.append("Unexpected host " + urlsplit(r.url).netloc)
                           if r.url.startswith(("http:", "https:")) and not r.url.startswith(site.url) else None)
                upgrade(context, site, new, args.output)
            # The real server is also stopped: an online SW request cannot mask a cache miss.
            offline(context, site.url, new, args.output)
            assert not errors, errors
            print("PASS", old.version, "→", new.version, "with offline recovery", flush=True)
        except Exception:
            if len(events) > 12:
                print("First service worker events:", events[:8], flush=True)
            print("Service worker events:", events[-12:], flush=True)
            for build in (old, new):
                print(build.version, len(build.requests), "requests, last:", build.requests[-4:], flush=True)
            for i, page in enumerate(context.pages):
                if page.url.startswith(site.url):
                    print(page.evaluate("""async () => {
                        const sw = navigator.serviceWorker, reg = await sw?.getRegistration();
                        return {controller: !!sw?.controller, registered: !!reg,
                            installing: reg?.installing?.state, waiting: reg?.waiting?.state,
                            active: reg?.active?.state};
                    }"""), flush=True)
                print(page.locator("body").inner_text()[-900:], errors[:4], flush=True)
                snap(page, args.output, f"failure-{i}")
            raise
        finally:
            context.close()
            browser.close()


if __name__ == "__main__":
    main()
