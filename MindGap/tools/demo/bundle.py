"""Collect only the two installers, the offline guide and its verified examples."""
import argparse
from base64 import b64decode
from datetime import datetime
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

if __package__:
    from .build import CALENDAR, example_files
else:
    from build import CALENDAR, example_files


def guide_examples(guide):
    """Verify even a correctly named file against its public, repository-owned source."""
    links = re.findall(r'<a [^>]*href="data:[^"]+;base64,([A-Za-z0-9+/=]+)" download="([^"]+)"', guide)
    examples = {name: b64decode(payload, validate=True) for payload, name in links}
    stamp = re.search(rb"(?m)^DTSTAMP:(\d{8})T000000Z\r?$", examples.get(CALENDAR, b""))
    if not stamp or len(examples) != len(links):
        raise ValueError("指南中的演示日程无效，或有重复材料。")
    base = datetime.strptime(stamp[1].decode("ascii"), "%Y%m%d").date()
    # Rebuild using the original edition date, also when a draft resumes another day.
    if examples != example_files(base):
        raise ValueError("指南中的材料名或内容与本版自制示例不一致。")
    return examples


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
    files = [Path("使用指南.html")]
    for name, payload in guide_examples(guide).items():
        path = Path("演示材料") / name
        if (root / path).read_bytes() != payload:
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
