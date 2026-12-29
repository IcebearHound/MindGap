"""Compare two cold PWA installs on loopback, including service worker traffic.

All requests go to a fresh local site. Totals are uncompressed file bytes
served by that site, not a prediction of data usage on a public connection.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import median
from time import monotonic

from playwright.sync_api import expect, sync_playwright

from pwa_upgrade import Build, SCOPE, cache_keys, local_site, wait_for_control


def measure(browser, site, width):
    context = browser.new_context(locale="zh-CN", viewport={"width": width, "height": 844},
                                  is_mobile=width < 720, has_touch=width < 720)
    build = site.build
    build.requests.clear()
    errors = []
    try:
        p = context.new_page()
        p.on("pageerror", lambda error: errors.append(str(error)))
        p.on("requestfailed", lambda r: errors.append((r.url, r.failure)))
        context.on("request", lambda r: errors.append(r.url)
                   if r.url.startswith(("http:", "https:")) and not r.url.startswith(site.url) else None)
        before = monotonic()
        p.goto(site.url, wait_until="domcontentloaded", timeout=60000)
        expect(p.locator(".cover-title")).to_be_visible()
        wait_for_control(p)
        p.evaluate("document.fonts.ready")
        elapsed = round((monotonic() - before) * 1000)
        # Give both builds the same quiet period for the worker's last
        # startup requests. A stable count is also required on slow hosts.
        for _ in range(12):
            count = len(build.requests)
            p.wait_for_timeout(400)
            if len(build.requests) == count:
                break
        else:
            raise RuntimeError("Startup did not settle")
        keys = cache_keys(p)
        assert keys <= build.keys.keys()
        need = p.locator('meta[name="mindgap-shell"]').get_attribute("content").split()
        assert set(need) <= {key.split("/", 1)[1] for key in keys}
        requests = Counter(build.requests)
        assert not any(f.startswith(("models/", "reader/", "ort/")) or f.endswith(".wav") for f in requests)
        assert not errors, errors
        context.set_offline(True)
        response = p.reload(wait_until="domcontentloaded")
        assert response.ok and response.from_service_worker
        expect(p.locator(".cover-title")).to_be_visible()
        assert p.url.endswith(SCOPE)
        assert not errors, errors
        return {
            "build": build.release,
            "width": width,
            "requests": sum(requests.values()),
            "bytes": sum(build.files[f].stat().st_size * n for f, n in requests.items()),
            "repeatBytes": sum(build.files[f].stat().st_size * (n - 1) for f, n in requests.items()),
            "chineseFontBytes": sum(build.files[f].stat().st_size * n for f, n in requests.items()
                                    if f.startswith("assets/noto-sans-sc-")),
            "readyMs": elapsed,
        }
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--old", type=Path, required=True)
    parser.add_argument("--new", type=Path, default=Path("dist"))
    parser.add_argument("--output", type=Path)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    args = parser.parse_args()
    builds = [Build(args.old, "previous"), Build(args.new, "current")]
    if args.runs < 1 or builds[0].release == builds[1].release:
        parser.error("Provide two different builds and a positive number of runs.")
    samples = []
    with sync_playwright() as pw, local_site(builds[0]) as site:
        browser = pw.chromium.launch(channel=args.channel)
        try:
            for width in (390, 1366):
                for i in range(args.runs):
                    for build in builds if not i % 2 else builds[::-1]:
                        site.build = build
                        samples.append(measure(browser, site, width))
                for build in builds:
                    rows = [s for s in samples if s["width"] == width and s["build"] == build.release]
                    values = {k: median(r[k] for r in rows)
                              for k in ("requests", "bytes", "repeatBytes", "chineseFontBytes", "readyMs")}
                    print("Median", width, build.release, values, flush=True)
        finally:
            browser.close()
    if args.output:
        args.output.write_text(json.dumps({"browser": browser.version, "samples": samples}, indent=2), "utf8")


if __name__ == "__main__":
    main()
