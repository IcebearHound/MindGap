"""After publishing: open the actual Pages app and verify public Release access without credentials."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree

from playwright.sync_api import expect, sync_playwright

from downloads_smoke import API, RELEASES


ROOT = Path(__file__).resolve().parents[1]
PAGES = "https://icebearhound.github.io/MindGap/"


def read_public(url, *, sample=False, agent="MindGap-Release-Check"):
    assert url.startswith(RELEASES + "/")
    flags = ["--range", "0-3", "--max-filesize", "4"] if sample else ["--max-filesize", "32768"]
    # Discard curl diagnostics, which can contain temporary signed CDN URLs.
    result = subprocess.run(
        ["curl", "-q", "--silent", "--location", "--fail", "--max-time", "45",
         "--proto", "=https", "--proto-redir", "=https", "--user-agent", agent, *flags, url],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=50,
    )
    if result.returncode:
        raise RuntimeError(f"Anonymous fetch failed for {url.rsplit('/', 1)[-1]} (curl {result.returncode}).")
    return result.stdout


def check_public_bytes(version, assets):
    """Stream every public download, without saving copies or exposing signed CDN URLs."""
    assert re.fullmatch(r"\d+\.\d+\.\d+", version)
    for name, record in sorted(assets.items(), key=lambda item: item[1]["size"]):
        assert re.fullmatch(r"MindGap-[A-Za-z0-9.-]+", name)
        assert isinstance(record["size"], int) and record["size"] > 0
        url = RELEASES + "/download/v" + version + "/" + name
        flags = ["curl", "-q", "--silent", "--fail", "--location", "--connect-timeout", "30",
                 "--max-time", "600", "--max-filesize", str(record["size"]),
                 "--proto", "=https", "--proto-redir", "=https",
                 "--user-agent", "MindGap-Public-Download-Check", url]
        digest = sha256()
        size = 0
        with subprocess.Popen(flags, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as request:
            while block := request.stdout.read(1024 * 1024):
                digest.update(block)
                size += len(block)
            code = request.wait(timeout=620)
        if code:
            raise RuntimeError(f"Anonymous download failed for {name} (curl {code}).")
        assert size == record["size"] and "sha256:" + digest.hexdigest() == record["digest"], name
        print("PASS anonymous full download", name, size, digest.hexdigest(), flush=True)


def check_files(version, assets, packages, manifest):
    """Compare the actual seven source files and the anonymous feed to GitHub."""
    prefix = f"MindGap-{version}-"
    names = {
        prefix + "Guide.html": "使用指南.html",
        prefix + "QA.html": "问答实测.html",
        prefix + "Classroom.zip": prefix + "课堂试用.zip",
        prefix + "Demo.zip": prefix + "演示包.zip",
    }
    for name in (f"MindGap-Android-{version}.apk", f"MindGap-Windows-x64-{version}-Setup.exe",
                 f"MindGap-Windows-x64-{version}.zip"):
        names[name] = name
    assert set(assets) == set(names) | {"MindGap-update.json"}
    for name, local in names.items():
        path = packages / local
        assert assets[name]["size"] == path.stat().st_size, name
        digest = sha256()
        with path.open("rb") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(block)
        assert assets[name]["digest"] == "sha256:" + digest.hexdigest(), name
    item = assets["MindGap-update.json"]
    assert len(manifest) == item["size"] and "sha256:" + sha256(manifest).hexdigest() == item["digest"]
    print("PASS seven verified local files and the anonymous feed match all eight published sizes and SHA-256 digests")


def verify(version, build, output, *, widths=(1366, 390), packages=None, all_bytes=False):
    tag = "v" + version
    release = None
    if all_bytes and (not packages or tuple(map(int, version.split("."))) < (0, 10, 0)):
        raise ValueError("完整下载验收需要同版 release 目录和带更新清单的版本。")
    exe, zip_name, apk = (
        f"MindGap-Windows-x64-{version}-Setup.exe",
        f"MindGap-Windows-x64-{version}.zip",
        f"MindGap-Android-{version}.apk",
    )
    expected = {f"{RELEASES}/download/{tag}/{name}": name for name in (exe, zip_name, apk)}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            for width in widths:
                phone = width < 720
                options = {"has_touch": True, "is_mobile": True, "user_agent": "Mozilla/5.0 (Linux; Android 13)"} if phone else {}
                page = browser.new_page(viewport={"width": width, "height": 844}, locale="zh-CN", **options)
                page.goto(PAGES, timeout=90000, wait_until="domcontentloaded")
                page.locator(".cover-title").wait_for(timeout=60000)
                actual = page.locator('meta[name="mindgap-release"]').get_attribute("content")
                assert actual == build, (actual, build)
                if phone:
                    page.get_by_role("button", name="更多功能").click()
                # On phones the row's accessible name also includes both platforms.
                entry = page.get_by_role("button", name="下载客户端", exact=not phone)
                if phone:
                    expect(entry).to_contain_text("Windows · Android")
                with page.expect_response(API, timeout=20000) as event:
                    entry.click()
                response = event.value
                assert "authorization" not in response.request.all_headers()
                dialog = page.locator("dialog[open]").last
                quota = response.status == 429 or (
                    response.status == 403 and response.headers.get("x-ratelimit-remaining") == "0"
                )
                if all_bytes and quota:
                    expect(dialog).to_contain_text("未核实附件状态")
                    print("CHECK", width, "GitHub API quota reached. Checking pinned public links.", flush=True)
                else:
                    assert response.ok, (width, response.status)
                    release = response.json()
                    assert release["tag_name"] == tag and not release["prerelease"] and not release["draft"]
                links = dialog.locator("a.client-file")
                expect(links).to_have_count(3, timeout=15000)
                assert set(links.evaluate_all("els => els.map(a => a.href)")) == set(expected)
                expect(links.first).to_contain_text("Android" if phone else "Windows 安装版")
                assert dialog.locator(".sheet-content").evaluate("e=>e.scrollWidth <= e.clientWidth+1")
                if output:
                    page.screenshot(path=output / f"release-{width}.png", animations="disabled")
                page.close()
                print("PASS", PAGES, build, width, tag, flush=True)
        finally:
            browser.close()

    if release is None:
        # Only the maintainer's separate audit of the published metadata can
        # use gh. Never use its credentials in either browser, feed or download.
        assert all_bytes and widths
        print("CHECK public metadata separately via maintainer gh. Both feeds and all files stay anonymous.",
              flush=True)
        release = json.loads(subprocess.check_output(
            ["gh", "api", "repos/IcebearHound/MindGap/releases/latest"], stderr=subprocess.DEVNULL
        ))
        assert release["tag_name"] == tag and not release["prerelease"] and not release["draft"]
    assets = {a["name"]: a for a in release["assets"] if a["state"] == "uploaded"}
    assert len(assets) == len(release["assets"]), "Duplicate or unfinished assets"
    for url, name in expected.items():
        header = read_public(url, sample=True)
        assert len(header) == 4 and header.startswith(b"MZ" if name == exe else b"PK")
        print("PASS anonymous download", name, assets[name]["size"], flush=True)
    if tuple(map(int, version.split("."))) >= (0, 10, 0):
        endpoint = RELEASES + "/latest/download/MindGap-update.json"
        mobile = read_public(endpoint, agent="MindGap-Android")
        desktop = read_public(endpoint, agent=f"MindGap/{version}")
        assert mobile == desktop, "Anonymous Android and Windows update feeds differ"
        feed = json.loads(mobile)
        assert feed["schema"] == 1 and feed["version"] == version and feed["summary"].strip()
        manifest = ElementTree.parse(ROOT / "native/android/app/src/main/AndroidManifest.xml").getroot()
        code = manifest.attrib["{http://schemas.android.com/apk/res/android}versionCode"]
        assert feed["android"]["code"] == int(code)
        for platform, name in [("windows", zip_name), ("android", apk)]:
            meta = feed[platform]
            assert meta["size"] == assets[name]["size"]
            assert re.fullmatch(r"[0-9a-f]{64}", meta["sha256"])
            assert "sha256:" + meta["sha256"] == assets[name]["digest"]
        print("PASS anonymous Android and Windows update feeds and both package records", version, code)
        if packages:
            check_files(version, assets, packages, mobile)
        if all_bytes:
            check_public_bytes(version, assets)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    parser.add_argument("--packages", type=Path, help="本次验收使用的本地 release 目录")
    parser.add_argument("--all-bytes", action="store_true",
                        help="匿名完整下载八项附件。遇查询限流时核对网页备用入口，必要时另用 gh 查发布元数据。")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    version = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
    page = (ROOT / "dist/index.html").read_text("utf-8")
    build = re.search(r'name="mindgap-release" content="([0-9a-f]{24})"', page)[1]
    verify(version, build, args.output, packages=args.packages, all_bytes=args.all_bytes)
