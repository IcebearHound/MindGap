"""Collect only the two installers, the offline guide and its verified examples."""
import argparse
from base64 import b64decode
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

if __package__:
    from .build import ILLUSTRATIONS
else:
    from build import ILLUSTRATIONS


def main():
    parser = argparse.ArgumentParser(description="把已验收的安装包和演示材料打成一份 ZIP")
    parser.add_argument("--include-qa", action="store_true", help="附上已核对的离线问答实测页")
    args = parser.parse_args()
    project = Path(__file__).resolve().parents[2]
    root = project.parent / "release"
    version = json.loads((project / "package.json").read_text("utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("需要正式版本号。")

    guide = (root / "使用指南.html").read_text("utf-8")
    if f"<span>{version}</span> 知隙使用指南" not in guide:
        raise ValueError("请先为当前版本制作离线指南。")
    # Never recurse into the release folder or include a non-demo file from disk.
    examples = re.findall(r'<a [^>]*href="data:[^"]+;base64,([A-Za-z0-9+/=]+)" download="([^"]+)"', guide)
    names = {name for _, name in examples}
    if len(examples) != 18 or len(names) != 18 or not set(ILLUSTRATIONS) <= names:
        raise ValueError("指南中需要十八份独立的演示材料，含两份投影练习。")
    files = [Path("使用指南.html")]
    for payload, name in examples:
        if name in ILLUSTRATIONS:
            if b64decode(payload, validate=True) != ILLUSTRATIONS[name].read_bytes():
                raise ValueError("只接受与内置投影练习一致的 PDF 和图片。")
        elif not re.fullmatch(r"[\w·、-]+\.(md|srt|wav|ics)", name):
            raise ValueError("指南中的下载名称不符合演示材料格式。")
        path = Path("演示材料") / name
        if (root / path).read_bytes() != b64decode(payload, validate=True):
            raise ValueError("指南与独立文件内容不一致：" + name)
        files.append(path)
    if args.include_qa:
        files.append(Path("问答实测.html"))
    files.extend([Path(f"MindGap-Android-{version}.apk"), Path(f"MindGap-Windows-x64-{version}-Setup.exe")])
    for rel in files:
        path = root / rel
        if not path.is_file() or not path.resolve().is_relative_to(root.resolve()) or not path.stat().st_size:
            raise ValueError(f"缺少经过验收的本地文件：{rel}")

    target = root / f"MindGap-{version}-演示包.zip"
    prefix = f"知隙 MindGap {version}/"
    with ZipFile(target, "x") as archive:
        for rel in files:
            method = ZIP_STORED if rel.suffix in (".apk", ".exe") else ZIP_DEFLATED
            archive.write(root / rel, prefix + rel.as_posix(), method)
    print(target, f"· {len(files)} 份文件 · {target.stat().st_size / (1 << 20):.1f} MiB")


if __name__ == "__main__":
    main()
