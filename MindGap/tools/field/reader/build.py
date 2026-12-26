"""Build the fixed, standalone classroom reader from the three demo files."""
import argparse
from array import array
import base64
from html import escape
from io import BytesIO
from pathlib import Path
import re
import sys
import wave


HERE = Path(__file__).resolve().parent
MATERIAL = HERE.parents[3] / "release" / "演示材料" / "数据库系统·聚合与分组"


def deck(markdown):
    pages = re.split(r"^# ", markdown, flags=re.M)
    if len(pages) != 6 or pages[0].strip():
        raise ValueError("课件应包含 5 页一级标题。")
    index, articles = [], []
    for n, page in enumerate(pages[1:], 1):
        title, _, text = page.strip().partition("\n")
        if not title.strip() or not text.strip():
            raise ValueError(f"第 {n} 页缺少标题或正文。")
        index.append(f'<button><b>P{n}</b><span>{escape(title)}</span></button>')
        body = "".join(f"<p>{escape(line)}</p>" for line in text.splitlines() if line)
        hidden = " hidden" if n > 1 else ""
        articles.append(f'<article{hidden}><h2>{escape(title)}</h2>{body}</article>')
    return "\n".join(index), "\n".join(articles)


def seconds(stamp):
    h, m, s, ms = map(int, re.split("[:,]", stamp))
    return h * 3600 + m * 60 + s + ms / 1000


def subtitles(srt, duration):
    stamp = r"(\d{2}:[0-5]\d:[0-5]\d,\d{3})"
    rows = []
    previous = 0
    for n, block in enumerate(srt.strip().split("\n\n"), 1):
        match = re.fullmatch(rf"{n}\n{stamp} --> {stamp}\n(.+)", block, flags=re.S)
        if not match:
            raise ValueError(f"第 {n} 条字幕格式有误。")
        begin, finish, text = match.groups()
        start, end = seconds(begin), seconds(finish)
        if not (previous <= start < end <= duration and text.strip()):
            raise ValueError(f"第 {n} 条字幕时间或内容有误。")
        rows.append(
            f'<button data-start="{start}" data-end="{end}" title="从 {begin[3:]} 播放">'
            f'<time>{begin[3:8]}</time><span>{escape(text)}</span></button>'
        )
        previous = end
    if len(rows) != 11:
        raise ValueError("应有 11 条字幕。")
    return "\n".join(rows)


def waveform(data):
    # Each bar covers the same fraction of the original unmodified WAV.
    with wave.open(BytesIO(data)) as audio:
        if audio.getsampwidth() != 2 or audio.getnchannels() != 1:
            raise ValueError("演示 WAV 应为单声道 16 位 PCM。")
        samples = array("h", audio.readframes(audio.getnframes()))
        if sys.byteorder != "little":
            samples.byteswap()
        if len(samples) != audio.getnframes() or not samples:
            raise ValueError("演示 WAV 不完整。")
        duration = len(samples) / audio.getframerate()
    bars = []
    for i in range(180):
        part = samples[i * len(samples) // 180:(i + 1) * len(samples) // 180]
        height = max(1, round(19 * (max(map(abs, part)) / 32768) ** 0.5))
        bars.append(f"M{4 * i + 2} {20 - height}v{2 * height}")
    return "".join(bars), duration


def build(output: Path) -> Path:
    output = Path(output)
    if output.suffix.lower() != ".html":
        raise ValueError("--output 应指定一个 .html 文件。")
    index, articles = deck(MATERIAL.with_suffix(".md").read_text(encoding="utf-8-sig"))
    wav = MATERIAL.with_suffix(".wav").read_bytes()
    bars, duration = waveform(wav)
    parts = {
        "INDEX": index,
        "ARTICLES": articles,
        "SUBTITLES": subtitles(MATERIAL.with_suffix(".srt").read_text(encoding="utf-8-sig"), duration),
        "WAVEFORM": bars,
        "WAV": base64.b64encode(wav).decode("ascii"),
        "STYLE": (HERE / "reader.css").read_text(encoding="utf-8"),
        "SCRIPT": (HERE / "reader.js").read_text(encoding="utf-8"),
    }
    template = (HERE / "reader.html").read_text(encoding="utf-8")
    html = re.sub(r"{{([A-Z]+)}}", lambda match: parts[match[1]], template)
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_bytes(html.encode("utf-8"))
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="生成单文件同材阅读器")
    parser.add_argument("--output", required=True, type=Path, help="目标 HTML 文件")
    result = build(parser.parse_args().output)
    print(f"{result} · {result.stat().st_size / 1048576:.2f} MiB")
