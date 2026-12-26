"""Build just the two standalone pages and the three frozen teaching files. No session data."""
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

from reader.build import build as reader, MATERIAL


def main():
    project = Path(__file__).resolve().parents[2]
    version = json.loads((project / "package.json").read_text("utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("需要正式版本号。")
    out = project.parent / "release"
    package = out / f"MindGap-{version}-课堂试用.zip"
    if package.exists():
        raise FileExistsError("不会覆盖已有试用包：" + str(package))
    # These names also determine the relative link from the observation page.
    stage = out / "课堂试用" / version
    stage.mkdir(parents=True, exist_ok=True)
    record = stage / "试用记录.html"
    comparison = stage / "同材阅读器.html"
    intro = stage / "先读我.txt"
    files = [intro, record, comparison]
    material = stage / "课堂材料"
    material.mkdir(exist_ok=True)
    files.extend(material / MATERIAL.with_suffix(s).name for s in [".md", ".wav", ".srt"])
    for f in files:
        if not f.resolve().is_relative_to(out.resolve()) or f.exists():
            raise ValueError("请用新的试用包目录：" + str(f))
    for f in files[3:]:
        f.write_bytes(MATERIAL.with_suffix(f.suffix).read_bytes())
    intro.write_text((Path(__file__).with_name("quickstart.txt").read_text("utf-8")
                      .replace("{version}",version)), encoding="utf-8-sig")
    reader(comparison)
    subprocess.run(["node", "tools/field/build.mjs", str(record)], cwd=project, check=True)
    prefix = f"知隙课堂试用 {version}/"
    with ZipFile(package, "x", compression=ZIP_DEFLATED) as z:
        for f in files:
            z.write(f, prefix + f.relative_to(stage).as_posix())
    print(package, f"· {len(files)} 份文件 · {package.stat().st_size/(1<<20):.1f} MiB")


if __name__ == "__main__":
    main()
