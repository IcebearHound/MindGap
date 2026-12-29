"""Compare served startup scripts and first usable home frame using two local builds.

Only the browser tab's script responses through the first home frame are counted.
No service worker or stored profile is reused. Local timings are diagnostic.
"""

import argparse
import gzip
import json
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright
from pwa_upgrade import SCOPE, Build, local_site


def next_frame(page, trigger, selector):
    # Track the user-visible wait from the actual click. Exclude time spent
    # waiting for Playwright to bring the button into view.
    page.evaluate("""selector => {
        window.nextFrame = new Promise(resolve => {
            document.addEventListener('click', () => {
                const start = performance.now();
                const check = () => {
                    const el = document.querySelector(selector);
                    if (el?.getClientRects().length) {
                        requestAnimationFrame(() => resolve(Math.round(performance.now() - start)));
                    } else requestAnimationFrame(check);
                };
                requestAnimationFrame(check);
            }, {capture: true, once: true});
        });
    }""", selector)
    trigger.click(timeout=10000)
    page.locator(selector).first.wait_for(timeout=10000)
    return page.evaluate("() => window.nextFrame")


def capture(browser, site, width, flow=False):
    mobile = width < 720
    ctx = browser.new_context(
        viewport={"width": width, "height": 844},
        is_mobile=mobile,
        has_touch=mobile,
        service_workers="block",
        locale="zh-CN",
    )
    try:
        page = ctx.new_page()
        names = set()
        failures = []

        def record(response):
            if response.request.resource_type != "script" or not response.ok:
                return
            assert response.url.startswith(site.url)
            names.add(urlsplit(response.url).path.removeprefix(SCOPE))

        page.on("response", record)
        page.on("pageerror", lambda e: failures.append(str(e)))
        page.add_init_script("""
            const observer = new MutationObserver(() => {
                if (!document.querySelector('.cover-title')) return;
                observer.disconnect();
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    document.documentElement.dataset.homeFrame = String(Math.round(performance.now()));
                }));
            });
            observer.observe(document, {childList:true, subtree:true});
        """)
        page.goto(site.url, wait_until="domcontentloaded", timeout=40000)
        page.locator("html[data-home-frame]").wait_for(state="attached", timeout=20000)
        assert page.locator(".cover-title").is_visible() and names and not failures, failures
        samples = {"home": int(page.locator("html").get_attribute("data-home-frame"))}
        scripts = sorted(names)
        if flow:
            samples["lesson"] = next_frame(page, page.locator(".cover-title"), ".example-slide")
            samples["composer"] = next_frame(
                page, page.get_by_role("tab", name="AI 讲解", exact=True), ".chat-input textarea"
            )
            assert not failures, failures
        return samples, scripts
    finally:
        ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--old", type=Path, required=True)
    parser.add_argument("--new", type=Path, default=Path("dist"))
    parser.add_argument("--runs", type=int, default=7)
    parser.add_argument("--flow", action="store_true", help="also measure opening the lesson and question box")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    builds = [Build(args.old, "previous"), Build(args.new, "current")]
    report = []
    with sync_playwright() as pw, local_site(builds[0]) as site:
        browser = pw.chromium.launch(channel="chrome")
        try:
            for width in (1366, 390):
                rows = {b: [] for b in builds}
                files = {}
                for i in range(args.runs):
                    for b in builds if not i % 2 else builds[::-1]:
                        site.build = b
                        ms, names = capture(browser, site, width, args.flow)
                        assert names == files.setdefault(b, names), (files[b], names)
                        rows[b].append(ms)
                for b in builds:
                    scripts = [b.files[f].read_bytes() for f in files[b]]
                    size = sum(map(len, scripts))
                    zipped = sum(len(gzip.compress(s, compresslevel=6, mtime=0)) for s in scripts)
                    values = {name: [r[name] for r in rows[b]] for name in rows[b][0]}
                    timing = median(values["home"])
                    print(b.release, width, size, "bytes", zipped, "gzip", timing, "ms median", flush=True)
                    if args.flow:
                        print("  lesson", median(values["lesson"]), "ms, composer", median(values["composer"]), "ms")
                    report.append(
                        {
                            "build": b.release,
                            "width": width,
                            "chrome": browser.version,
                            "scripts": files[b],
                            "size": size,
                            "gzip": zipped,
                            "samples": values.pop("home"),
                            **values,
                            "median": timing,
                        }
                    )
        finally:
            browser.close()
    if args.output:
        args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
