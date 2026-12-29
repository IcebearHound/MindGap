"""Rebuild the standalone import files with just the Python standard library."""
import argparse
import ast
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import re
import wave


APP = Path(__file__).resolve().parents[2]
OUT = APP.parent / "release" / "演示材料"
SQL = "数据库系统·聚合与分组"
PHYSICS = "大学物理·速度与速率"
CALENDAR = "学习日程·课程、实验与考试.ics"
CLOCK = "校时练习·越往后越慢.srt"
AUDIO = APP / "assets" / "lecture.wav"
ILLUSTRATIONS = {
    "缓冲区·图解.pdf": APP / "assets" / "queue-lesson.pdf",
    "投影局部.png": APP / "assets" / "queue-projection.png",
    "斜拍黑板.jpg": APP / "assets" / "queue-chalk.jpg",
}


def database():
    # Only read string literals from the built-in SQL slide array; do not
    # execute the browser app or include sample notes, cards, or preferences.
    seed = (APP / "studio/src/core/seed.ts").read_text(encoding="utf-8")
    sql = seed.partition("const sql = newLesson(")[2].partition("Object.assign(sql,")[0]
    literal = r"('(?:[^'\\]|\\.)*')"
    slides = re.findall(r"{\s*title:\s*" + literal + r",\s*text:\s*" + literal + r",?\s*}", sql)
    if len(slides) != 5:
        raise ValueError("未读到内置数据库课的全部 5 页，请核对 seed.ts。")
    pages = [f"# {ast.literal_eval(title)}\n\n{ast.literal_eval(text)}" for title, text in slides]
    return "\n\n".join(pages) + "\n"


def stamp(seconds):
    ms = round(seconds * 1000)
    hh, ms = divmod(ms, 3600000)
    mm, ms = divmod(ms, 60000)
    ss, ms = divmod(ms, 1000)
    return f"{hh:02}:{mm:02}:{ss:02},{ms:03}"


def captions(*, drift=False):
    source = (APP / "sample.js").read_text(encoding="utf-8").strip()
    sample = json.loads(source.removeprefix("window.MGSample = ").removesuffix(";"))
    with wave.open(str(AUDIO), "rb") as wav:
        duration = wav.getnframes() / wav.getframerate()
    if abs(duration - sample["duration"]) > 0.001 or len(sample["cues"]) != 11:
        raise ValueError("原始 WAV 与 sample.js 的时长或字幕数量不匹配。")
    rows = []
    previous = 0
    for i, cue in enumerate(sample["cues"], 1):
        start, end = cue["start"], cue["end"]
        if not (previous <= start < end <= duration and cue["text"].strip()):
            raise ValueError(f"第 {i} 段字幕时间或正文有误。")
        previous = end
        if drift:
            # A deliberately misaligned second clock, for an audible correction exercise.
            # Warp the same millisecond-quantized SRT that the student
            # downloaded, not the higher-precision internal timestamps.
            start, end = [2 + 1.1 * (round(t * 1000) / 1000) for t in (start, end)]
        rows.append(f'{i}\r\n{stamp(start)} --> {stamp(end)}\r\n{cue["text"]}\r\n')
    return "\r\n".join(rows)


def calendar(day):
    # Keep UIDs stable for repeat imports of the same edition. Calendar times
    # use the teaching timezone, independent of the computer that builds it.
    items = [
        (1, "1010", "1140", "课程", SQL, "聚合与分组", "明德楼 A208"),
        (2, "1400", "1530", "实验", PHYSICS, "测量平均速率", "物理实验室 203"),
        (4, "0900", "1000", "考试", SQL, "数据库单元测验", "明德楼 B102"),
    ]
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MindGap//Study Demo//ZH"]
    for offset, start, end, kind, subject, title, location in items:
        when = (day + timedelta(days=offset)).strftime("%Y%m%d")
        lines.extend([
            "BEGIN:VEVENT",
            f"UID:mindgap-demo-{day:%Y%m%d}-{offset}@demo.invalid",
            f"DTSTAMP:{day:%Y%m%d}T000000Z",
            f"DTSTART;TZID=Asia/Shanghai:{when}T{start}00",
            f"DTEND;TZID=Asia/Shanghai:{when}T{end}00",
            f"SUMMARY:【示例】{title}",
            f"CATEGORIES:{kind}",
            f"X-COURSE-NAME:{subject}",
            f"LOCATION:{location}",
            "END:VEVENT",
        ])
    return "\r\n".join(lines + ["END:VCALENDAR", ""])


def example_files(base):
    """Compute the exact public examples without looking in the release directory."""
    files = {
        SQL + ".md": database(),
        SQL + ".srt": captions(),
        CLOCK: captions(drift=True),
        PHYSICS + ".md": "# 速度与速率\n\n平均速度是位移与时间的比值。平均速率是路程与时间的比值。\n",
        CALENDAR: calendar(base),
    }
    # Keep the demos and the regression fixtures byte-for-byte identical.
    other = [APP / "tests/holdout/inputs/剪辑入门.md", APP / "tests/versions/看展须知.md",
             APP / "tests/versions/行前说明.srt", APP / "tests/firstlook/导视走查.md",
             APP / "tests/firstlook/口述展签.md", APP / "tests/conditional/概率论课堂.md",
             APP / "tests/corrections/采访收音.md", APP / "tests/corrections/采访收音.srt",
             APP / "tests/ring/缓冲区.md", APP / "tests/ring/缓冲区.srt",
             APP / "tests/scope/inputs/图书角借阅统计.md"]
    return {
        **{name: text.encode("utf-8") for name, text in files.items()},
        SQL + ".wav": AUDIO.read_bytes(),
        **{source.name: source.read_bytes() for source in other},
        **{name: source.read_bytes() for name, source in ILLUSTRATIONS.items()},
    }


def main():
    parser = argparse.ArgumentParser(description="生成知隙演示材料")
    parser.add_argument("--date", type=date.fromisoformat,
                        default=datetime.now(timezone(timedelta(hours=8))).date(),
                        help="日程基准日 YYYY-MM-DD，默认北京时间今天")
    base = parser.parse_args().date
    files = example_files(base)
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"日程基准日：{base}（北京时间）\n{OUT}")
    for name, payload in files.items():
        (OUT / name).write_bytes(payload)
        print(f"  {name}  {len(payload):,} B")


if __name__ == "__main__":
    main()
