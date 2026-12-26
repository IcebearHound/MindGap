"""Compare both native packages, and optionally a Windows install, to the same Pages build."""
import argparse
import json
from pathlib import Path
import re
from zipfile import ZipFile


def files(folder):
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())


def check_list(label, actual, expected):
    if actual != expected:
        missing = sorted(set(expected) - set(actual))
        extra = sorted(set(actual) - set(expected))
        raise ValueError(f"{label} 资源清单不符：缺少 {missing[:4]}，多出 {extra[:4]}，"
                         f"重名 {len(actual) - len(set(actual))} 项。")


def compare(source, other, name):
    while True:
        block = source.read(262144)
        if block != other.read(262144):
            raise ValueError(f"资源内容不符：{name}")
        if not block:
            return


def check_assets(dist, label, names, reader):
    for name in names:
        with (dist / name).open("rb") as source, reader(name) as actual:
            compare(source, actual, label + " / " + name)
    print(f"{label} · {len(names)} 项与 dist 逐字节一致", flush=True)


def main():
    parser = argparse.ArgumentParser(description="核对客户端实际打包的资源与网页构建是否一致。")
    parser.add_argument("--installed", type=Path, help="可选：已安装的 Windows 目录（含 MindGap.exe）")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    dist = root / "dist"
    version = json.loads((root / "package.json").read_text("utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        parser.error("需要正式版本号。")
    names = files(dist)
    if not {"index.html", "third-party.md", "mindgap-sw.js"} <= set(names):
        parser.error("请先在 MindGap 目录运行 npm run build 和 npm run verify:publish。")
    packages = [
        (f"MindGap-Android-{version}.apk", "assets/"),
        (f"MindGap-Windows-x64-{version}.zip", "MindGap/app/"),
    ]
    for name, prefix in packages:
        with ZipFile(root.parent / "release" / name) as package:
            members = sorted(i.filename[len(prefix):] for i in package.infolist()
                             if not i.is_dir() and i.filename.startswith(prefix))
            check_list(name, members, names)
            check_assets(dist, name, names, lambda key: package.open(prefix + key))
    if args.installed:
        if not (args.installed / "MindGap.exe").is_file():
            parser.error("请选择 Windows 安装目录。")
        app = args.installed / "app"
        check_list("Windows 安装版", files(app), names)
        check_assets(dist, "Windows 安装版", names, lambda key: (app / key).open("rb"))


if __name__ == "__main__":
    main()
