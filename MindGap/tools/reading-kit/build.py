"""Package only the reviewed Windows (GGUF) variant of qwen3.5:4b."""
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MODELS = ROOT / ".work/ollama-local/models"
OUT = ROOT / "release/MindGap-Reading"
TAG = Path("manifests/registry.ollama.ai/library/qwen3.5/4b")
LAUNCH = "启动本机研读.cmd"

# Registry blob names and byte counts, not instructions to traverse a cache.
# A tag update needs a separate review of its layers, runtime and licence.
BLOBS = {
    "config": ("788a4d94bc3f431ac0cd067005be4b838a09330427962952420b05d10ecf84db", 177),
    "projector": ("e56a899b1540860385465756dd308c84417410b94dbc1c380adffd20a921ca60", 675569120),
    "model": ("a9d0a3e1d8c91732a3812becd31f8d4a8ff57414903f226306069f0437e2ac50", 2648593216),
    "template": ("b507b9c2f6ca642bffcd06665ea7c91f235fd32daeefdf875a0f938db05fb315", 13),
    "license": ("50cbab8a892c5f2993b8c7351a99182507472def3b1374558308605d99b86b32", 11343),
    "params": ("9371364b27a52acac9d87f88bd93c9db1174d8d6ec57f6888925cdc1788871ff", 65),
}
CONFIG = ('{"model_format":"gguf","model_family":"qwen35","model_families":["qwen35"],'
          '"model_type":"4.2B","file_type":"Q4_K_M","renderer":"qwen3.5","parser":"qwen3.5","requires":"0.30.0"}')
PARAMS = b'{"presence_penalty":1.5,"temperature":1,"top_k":20,"top_p":0.95}\n'


def manifest():
    entries = {}
    for name, (digest, size) in BLOBS.items():
        media = "docker.container.image.v1+json" if name == "config" else "ollama.image." + name
        entries[name] = {"mediaType": "application/vnd." + media, "digest": "sha256:" + digest, "size": size}
    entries["projector"]["from"] = "mmproj.gguf"
    entries["model"]["from"] = "model.gguf"
    return json.dumps({
        "schemaVersion": 2, "mediaType": "application/vnd.docker.distribution.manifest.v2+json",
        "config": entries.pop("config"), "layers": list(entries.values()), "runner": "llamacpp", "format": "gguf",
    }, separators=(",", ":"))


def check(path, size):
    if path.resolve(strict=True) != path or not path.is_file() or path.stat().st_nlink != 1:
        raise ValueError(f"仅接受非链接的普通文件：{path.name}")
    if path.stat().st_size != size:
        raise ValueError(f"文件长度不符：{path.name}")


def approved(models):
    tag = models / TAG
    check(tag, len(manifest()))
    if tag.read_bytes() != manifest().encode("ascii"):
        raise ValueError("此 qwen3.5:4b 清单未经核对，不能打包。")
    blobs = {}
    for name, (digest, size) in BLOBS.items():
        path = models / "blobs" / ("sha256-" + digest)
        check(path, size)
        blobs[name] = path
    for name in ("model", "projector"):
        with blobs[name].open("rb") as stream:
            if stream.read(8) != b"GGUF\x03\0\0\0":
                raise ValueError(f"{name} 不是本版 GGUF 文件。")
    if (blobs["config"].read_bytes() != (CONFIG + "\n").encode("ascii")
            or blobs["params"].read_bytes() != PARAMS or blobs["template"].read_bytes() != b"{{ .Prompt }}"):
        raise ValueError("模型配置与本版不符。")
    licence = blobs["license"].read_text("utf-8")
    if not all(key in licence for key in ("Apache License", "Version 2.0, January 2004",
                                          "4. Redistribution.", "END OF TERMS AND CONDITIONS",
                                          "Copyright 2026 Alibaba Cloud")):
        raise ValueError("请核对模型的 Apache-2.0 许可及署名。")
    return blobs


def build(models, target):
    if target.resolve() != target or target.exists():
        raise FileExistsError("请先另存原有模型包；不可覆盖已有目录或写入链接。")
    blobs = approved(models)
    # Do not interpolate any untrusted input from disk into a command.
    cmd = (HERE / LAUNCH).read_text("utf-8").replace("@MANIFEST@", manifest()).replace("@CONFIG@", CONFIG)
    target.mkdir(parents=True)
    with TemporaryDirectory(dir=target) as stage:
        kit = Path(stage)
        for src in [models / TAG, *blobs.values()]:
            dst = kit / "models" / src.relative_to(models)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
            check(dst, src.stat().st_size)
        shutil.copyfile(blobs["license"], kit / "LICENSE.txt")
        shutil.copyfile(HERE / "使用说明.txt", kit / "使用说明.txt")
        (kit / LAUNCH).write_text(cmd, encoding="utf-8", newline="\r\n")
        # Publish the entry point last, only after the model files are in place.
        for name in ("models", "LICENSE.txt", "使用说明.txt", LAUNCH):
            (kit / name).rename(target / name)


if __name__ == "__main__":
    try:
        build(MODELS, OUT)
    except (ValueError, OSError) as exc:
        raise SystemExit(f"未生成本机研读包：{exc}")
    print(OUT / LAUNCH)
