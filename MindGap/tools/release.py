"""发布已经过真包检查的知隙版本。默认只列出文件；不移动标签，不覆盖附件。"""

import argparse
from dataclasses import dataclass
from functools import cached_property
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET
from zipfile import ZipFile

PROJECT = Path(__file__).resolve().parents[1]
OUT = PROJECT.parent / "release"
REPO = "IcebearHound/MindGap"


def run(*args):
    return subprocess.check_output(args, cwd=PROJECT, encoding="utf-8").strip()


def gh(*args):
    return run("gh", *args, "--repo", REPO)


def require(ok, message):
    if not ok:
        raise ValueError(message)


@dataclass(frozen=True)
class Asset:
    path: Path
    label: str

    @property
    def size(self):
        return self.path.stat().st_size

    @cached_property
    def digest(self):
        checksum = sha256()
        with self.path.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                checksum.update(chunk)
        return "sha256:" + checksum.hexdigest()


def verify_android(apk, version):
    """Check the packaged manifest and signer, even when someone swapped the APK after building."""
    if tuple(map(int, version.split("."))) < (0, 12, 0):
        return
    require(os.getenv("ANDROID_HOME") and os.getenv("JAVA_HOME"), "请设置 ANDROID_HOME 和 JAVA_HOME 以核对 APK。")
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools/36.0.0"
    suffix = ".exe" if os.name == "nt" else ""
    cert = (PROJECT / "native/android/release.sha256").read_text("ascii").strip()
    details = run(str(Path(os.environ["JAVA_HOME"]) / "bin" / ("java" + suffix)),
                  "-Duser.language=en", "-jar", str(tools / "lib/apksigner.jar"), "verify", "--print-certs", str(apk))
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: (\S+)", details, re.MULTILINE)
    require(re.fullmatch("[0-9a-f]{64}", cert) and signers == [cert], "APK 并非指定正式证书签发。")
    manifest = ET.parse(PROJECT / "native/android/app/src/main/AndroidManifest.xml").getroot()
    code = manifest.attrib["{http://schemas.android.com/apk/res/android}versionCode"]
    info = run(str(tools / ("aapt2" + suffix)), "dump", "badging", str(apk))
    require(manifest.attrib["package"] == "cn.mindgap.study.app"
            and manifest.attrib["{http://schemas.android.com/apk/res/android}versionName"] == version
            and info.startswith(
                f"package: name='cn.mindgap.study.app' versionCode='{code}' versionName='{version}'"),
            "安装包内的应用标识或版本与源码不一致。")


def verify_windows_source(version, files, head):
    """Read the ProductVersion resources without running or unpacking any application."""
    if tuple(map(int, version.split("."))) < (0, 13, 0):
        return
    portable = files.get(f"MindGap-Windows-x64-{version}.zip")
    require(portable and re.fullmatch(r"[0-9a-f]{40}", head), "缺少可核对的 Windows 解压版或源码提交。")
    product = "ProductVersion\0".encode("utf-16-le")
    expected = product + f"{version}+{head}\0".encode("utf-16-le")
    with ZipFile(portable.path) as archive:
        for name in ("MindGap/MindGap.exe", "MindGap/MindGap.dll"):
            require(archive.namelist().count(name) == 1, f"Windows 客户端文件缺失或重复：{name}")
            content = archive.read(name)
            require(
                content.count(product) == 1 and expected in content,
                f"{name} 的产品版本未对应本次源码提交。请先提交源码，再重新构建并验收 Windows 包。",
            )


def update_manifest(version, apk, portable, stage):
    manifest = ET.parse(PROJECT / "native/android/app/src/main/AndroidManifest.xml").getroot()
    android = "{http://schemas.android.com/apk/res/android}"
    require(manifest.attrib[android + "versionName"] == version, "APK 和更新清单版本不同。")
    with ZipFile(portable.path) as archive:
        inventory = json.loads(archive.read("MindGap/install-files.json"))
        expected = ["MindGap/" + name for name in inventory["files"]] + ["MindGap/install-files.json"]
        require(inventory["version"] == version and sorted(expected) == sorted(archive.namelist())
                and len({name.casefold() for name in expected}) == len(expected),
                "Windows 安装清单和解压版文件不一致。")
    notes = (PROJECT / "docs/releases" / f"{version}.md").read_text("utf-8")
    summary = notes.split("\n", 1)[1].strip().split("\n\n", 1)[0].strip()
    require(0 < len(summary.encode("utf-16-le")) <= 1200, "请把发布说明首段控制在 600 字以内。")

    def metadata(asset):
        require(0 < asset.size <= 536870912, "超出更新包大小限制。")
        return dict(size=asset.size, sha256=asset.digest.removeprefix("sha256:"))

    feed = dict(schema=1, version=version, summary=summary, windows=metadata(portable),
                android=dict(**metadata(apk), code=int(manifest.attrib[android + "versionCode"])))
    path = stage / "MindGap-update.json"
    path.write_text(json.dumps(feed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return Asset(path, "客户端更新清单 · 供知隙自动检查和校验")


def compare(archive, member, original):
    with archive.open(member) as bundled, original.open("rb") as local:
        while True:
            part = local.read(262144)
            require(part == bundled.read(262144), f"演示包中的 {original.name} 与独立安装文件不一致。")
            if not part:
                break


def check_examples(archive, base, members, guide):
    if __package__:
        from .demo.bundle import guide_examples
    else:
        from demo.bundle import guide_examples
    examples = guide_examples(guide)
    expected = {base + "演示材料/" + name: content for name, content in examples.items()}
    require(set(expected) == members, "演示包中有未授权或缺失的材料。")
    for entry, content in expected.items():
        require(archive.getinfo(entry).file_size == len(content) and archive.read(entry) == content,
                f"演示包与指南的 {Path(entry).name} 不一致。")


def prepare(version, stage):
    def local(name):
        path = OUT / name
        require(
            path.resolve().parent == OUT.resolve()
            and path.is_file()
            and not path.is_symlink()
            and path.stat().st_size,
            "缺少本版本的正式产物：" + name,
        )
        return path

    apk = local(f"MindGap-Android-{version}.apk")
    verify_android(apk, version)
    setup = local(f"MindGap-Windows-x64-{version}-Setup.exe")
    portable = local(f"MindGap-Windows-x64-{version}.zip")
    with ZipFile(apk) as phone, ZipFile(portable) as pc:
        html = phone.read("assets/index.html")
        require(html == pc.read("MindGap/app/index.html"), "两端的网页构建不同。")
        match = re.search(rb'name="mindgap-release" content="([0-9a-f]{24})"', html)
        require(match, "安装包缺少构建版本。")
        build = match[1].decode()

    prefix = f"MindGap-{version}-"
    trial = stage / (prefix + "Classroom.zip")
    demo = stage / (prefix + "Demo.zip")
    guide = stage / (prefix + "Guide.html")
    qa = stage / (prefix + "QA.html")
    trial.hardlink_to(local(prefix + "课堂试用.zip"))
    demo.hardlink_to(local(prefix + "演示包.zip"))
    with ZipFile(trial) as z:
        base = f"知隙课堂试用 {version}/"
        allowed = ["先读我.txt", "试用记录.html", "同材阅读器.html",
                   *("课堂材料/数据库系统·聚合与分组" + ext for ext in (".md", ".srt", ".wav"))]
        require(
            sorted(z.namelist()) == sorted(base + f for f in allowed),
            "课堂试用包与版本不符。",
        )
    with ZipFile(demo) as z:
        base = f"知隙 MindGap {version}/"
        guide.write_bytes(z.read(base + "使用指南.html"))
        qa.write_bytes(z.read(base + "问答实测.html"))
        require(
            f"<span>{version}</span> 知隙使用指南" in guide.read_text("utf-8")
            and build in qa.read_text("utf-8"),
            "请重新生成与本次构建一致的指南和问答实测。",
        )
        for path in (apk, setup):
            compare(z, base + path.name, path)
        extras = set(z.namelist()) - {
            base + name for name in ("使用指南.html", "问答实测.html", apk.name, setup.name)
        }
        require(extras and len(extras) + 4 == len(z.namelist()), "演示包中有重复项或缺少演示材料。")
        if tuple(map(int, version.split("."))) >= (0, 10, 0):
            check_examples(z, base, extras, guide.read_text("utf-8"))
        else:
            require(all(name == base + "演示材料/" + Path(name).name
                        and Path(name).suffix in (".md", ".srt", ".wav", ".ics", ".pdf", ".png")
                        for name in extras), "演示包中有非演示材料。")

    files = [
        Asset(guide, "使用指南与示例材料 · 下载后离线打开"),
        Asset(qa, "问答实测 · 下载后离线打开"),
        Asset(trial, "课堂试用 · 空白记录工具与对照材料"),
        Asset(apk, "Android · APK"),
        Asset(setup, "Windows x64 · 安装版"),
        Asset(portable, "Windows x64 · 解压版"),
        Asset(demo, "完整演示包 · Windows 安装版、APK、指南、材料与问答实测"),
    ]
    assets = {file.path.name: file for file in files}
    if tuple(map(int, version.split("."))) >= (0, 10, 0):
        feed = update_manifest(version, assets[apk.name], assets[portable.name], stage)
        assets[feed.path.name] = feed
    return build, assets


def notes(version, build):
    title, changes = (PROJECT / "docs/releases" / f"{version}.md").read_text("utf-8").strip().split("\n", 1)
    require(title.startswith(f"# 知隙 {version} · ") and changes.strip(), "请写明本版名称和变化。")
    android = ("Android 0.12.0 起可直接安装同签名更新。0.11.0 或更早版本请在「资料接力 → 备份全部」导出学习包，"
               "手动安装新版 APK，打开「知隙 MindGap」选择「从旧版迁入」。核对资料前请保留旧版。"
               if tuple(map(int, version.split("."))) >= (0, 12, 0)
               else "Android 使用项目开发签名。升级前从「资料接力」导出备份；Android 同签名可覆盖安装，不要先卸载。")
    return (
        title[2:],
        changes.strip()
        + f"""

## 怎么选下载

- 手机选 **APK**。Windows 选 **Setup.exe** 或解压版 **x64 ZIP**。
- 可以[直接打开网页版](https://icebearhound.github.io/MindGap/)，或下载 **Guide.html** 查看本版使用指南。下载 **QA.html** 可离线核对回答和出处。
- **Demo.zip** 已含 Windows 安装版、APK、指南、问答和示例。**Classroom.zip** 另供课堂试用，只有空白记录工具和示例材料。

Windows 体验版未做发行代码签名。{android}[安装与升级](https://github.com/{REPO}/blob/v{version}/MindGap/README.md)

构建 `{build}`""",
    )


def remote_asset_names(assets, files):
    present = set()
    for item in assets:
        name = item["name"]
        require(name in files and name not in present, "有意料之外的附件：" + name)
        require(
            item["state"] == "uploaded"
            and item["size"] == files[name].size
            and item.get("digest") == files[name].digest
            and item["label"] == files[name].label,
            "请先核对远端附件：" + name,
        )
        present.add(name)
    return present


def refs(tag):
    names = ("refs/heads/main", "refs/heads/gh-pages", "refs/tags/" + tag)
    pairs = run("git", "ls-remote", "origin", *names).splitlines()
    found = {ref: sha for sha, ref in (line.split() for line in pairs)}
    return tuple(found.get(n) for n in names)


def publish(version, build, files, title, body, stage):
    tag = "v" + version
    url = run("git", "remote", "get-url", "origin")
    require(
        re.fullmatch(r"(?:https://github\.com/|git@github\.com:)IcebearHound/MindGap(?:\.git)?", url, re.I),
        "发布目标不是知隙专用仓库。",
    )
    require(
        run("gh", "repo", "view", REPO, "--json", "visibility", "--jq", ".visibility") == "PUBLIC",
        "请核对仓库权限。",
    )
    head, pages, old = refs(tag)
    require(
        head and pages and head == run("git", "rev-parse", "origin/main") == run("git", "rev-parse", "HEAD"),
        "本地提交必须与远端 main 一致，请先核对已验证的源码。",
    )
    require(
        not run("git", "status", "--porcelain", "--untracked-files=normal"),
        "存在未提交的改动，请先核对构建来源。",
    )
    require(not old or old == head, "标签已指向其他提交，不会移动。")
    verify_windows_source(version, files, head)
    require(
        json.loads(run("git", "show", head + ":MindGap/package.json"))["version"] == version,
        "远端 main 不是这个版本。",
    )
    require(
        run("git", "show", "-s", "--format=%s", pages) == f"Publish MindGap {build} from {head[:12]}",
        "Pages 发布分支不对应本版，请先核对公开入口。",
    )

    def view():
        info = json.loads(
            gh(
                "release",
                "view",
                tag,
                "--json",
                "tagName,name,body,targetCommitish,isDraft,isPrerelease,assets,url",
            )
        )
        require(
            info["tagName"] == tag
            and info["name"] == title
            and info["targetCommitish"] == head
            and info["body"].replace("\r\n", "\n").strip() == body
            and not info["isPrerelease"],
            "已存在的发布与本次说明或提交不同，请人工核对。",
        )
        return info, remote_asset_names(info["assets"], files)

    tags = json.loads(gh("release", "list", "--limit", "100", "--json", "tagName"))
    if not any(t["tagName"] == tag for t in tags):
        require(not old, "标签已存在但未找到相应发布，请人工核对。")
        path = stage / "notes.md"
        path.write_text(body, encoding="utf-8")
        gh("release", "create", tag, "--draft", "--target", head, "--title", title, "--notes-file", str(path))
    release, present = view()
    if release["isDraft"]:
        for name, asset in files.items():
            if name not in present:
                print("上传", name, flush=True)
                gh("release", "upload", tag, str(asset.path) + "#" + asset.label)
        release, present = view()
        require(
            release["isDraft"] and present == set(files) and refs(tag) == (head, pages, old),
            "草稿、分支或附件有变，停止发布。",
        )
        gh("release", "edit", tag, "--draft=false", "--latest")
        release, present = view()
    require(
        not release["isDraft"] and present == set(files) and refs(tag)[2] == head,
        "标签或附件仍未确认，请检查 GitHub Releases。",
    )
    print(release["url"], "·", head, "· 已发布", len(present), "个附件。")


def main():
    cmd = argparse.ArgumentParser(description=__doc__)
    cmd.add_argument("--publish", action="store_true", help="向知隙公开 GitHub 仓库发布")
    cmd.add_argument(
        "--version",
        default=json.loads((PROJECT / "package.json").read_text("utf-8"))["version"],
        help="默认读取本地版本；发布时必须与远端 main 相同",
    )
    args = cmd.parse_args()
    require(re.fullmatch(r"\d+\.\d+\.\d+", args.version), "只支持正式版本号。")
    with TemporaryDirectory(dir=OUT, prefix="github-") as d:
        stage = Path(d)
        build, files = prepare(args.version, stage)
        title, body = notes(args.version, build)
        print(title, "·", build)
        for name, asset in files.items():
            print(name, f"{asset.size / 1048576:.1f} MiB", asset.label)
        if args.publish:
            publish(args.version, build, files, title, body, stage)
        else:
            if tuple(map(int, args.version.split("."))) >= (0, 13, 0):
                verify_windows_source(args.version, files, run("git", "rev-parse", "HEAD"))
            print("只检查了本地附件。请先验收客户端、推送 main、核对 Pages，再加 --publish 发布。")


if __name__ == "__main__":
    main()
