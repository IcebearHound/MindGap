"""Report source coverage from run.py records. Correctness still requires reading the answers."""
import argparse
import json
from pathlib import Path
import re


CASES = Path(__file__).resolve().parent / "inputs" / "cases.json"


def page_number(label):
    match = re.search(r"\bP(\d+)\b", label)
    if not match:
        raise ValueError(f"Cannot identify a slide in {label!r}")
    return int(match[1])


def compact(parts):
    return "".join("".join(parts).split())


def coverage(refs, evidence):
    # A preview may be clipped. Do not use the longer dialog text to score it.
    for page, quote in evidence:
        text = compact(quote)
        yield (
            any(page_number(r["label"]) == page for r in refs),
            any(page_number(r["label"]) == page and text in compact(r["preview"]) for r in refs),
            any(page_number(r["dialog"]) == page and text in compact(r["marked"]) for r in refs),
            any(r.get("page") == page for r in refs),
            any(r.get("page") == page and text in compact(r["highlight"]) for r in refs),
        )


def report(folder):
    rows = []
    releases = set()
    print("id   label  preview  marked  landed  highlight")
    for case in json.loads(CASES.read_text(encoding="utf-8")):
        path = folder / (case["id"] + ".json")
        raw = json.loads(path.read_text(encoding="utf-8"))
        if "error" in raw or any(raw[k] != case[k] for k in ("id", "question")):
            raise ValueError(f"Check capture or question mismatch: {path}")
        releases.add(raw["release"])
        if not case["evidence"]:
            continue
        columns = list(zip(*coverage(raw["citations"], case["evidence"])))
        rows.append([all(col) for col in columns])
        print(case["id"], *(f"{''.join('Y' if hit else '-' for hit in col):>7}" for col in columns))
    if len(releases) != 1:
        raise ValueError("Mixed releases in capture directory")
    print("all", *(f"{sum(col):>7}" for col in zip(*rows)))
    print(f"out of {len(rows)} answerable questions; release={releases.pop()}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    report(parser.parse_args().folder)
