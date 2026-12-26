"""Recount the two reviewed runs, or audit source coverage on a new run.

Body correctness is a reading judgment, never inferred from the citation checks.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
INPUT = HERE / "inputs"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def compact(s):
    return "".join(s.split())


def source_checks(question, refs):
    pages = (INPUT / (question["course"] + ".md")).read_text("utf-8").split("---")
    titles = {i: s.strip().splitlines()[0].removeprefix("# ") for i, s in enumerate(pages, 1)}
    tagged = [(int(re.search(r"P(\d+)", r["label"])[1]), r) for r in refs]
    checks = []
    for page, quote in question["evidence"]:
        assert quote in pages[page - 1], (question["id"], page, quote)
        cards = [r for n, r in tagged if n == page]
        landed = [r for r in cards if r.get("page") == page and r.get("title") == titles[page]]
        snippet = any(compact(quote) in compact(r["preview"]) for r in cards)
        highlighted = any(compact(quote) in compact("".join(r["highlight"])) for r in landed)
        checks.append((bool(cards), snippet, bool(landed), highlighted))
    return dict(zip(("card", "preview", "landed", "exact"), map(all, zip(*checks))))


def recount(cases, rows, reviewed):
    assert [q["id"] for q in cases] == [r["id"] for r in rows]
    totals = Counter()
    for q, row in zip(cases, rows):
        key = q["id"]
        if not reviewed:
            assert "error" not in row and q["question"] == row["question"], key
        verdict = row["verdict"] if reviewed else "待读"
        checks = source_checks(q, row["citations"])
        if reviewed and checks:
            checks["body"] = verdict == "答全"
            checks["joint"] = checks["body"] and checks["exact"]
        elif reviewed:
            checks["abstain"] = verdict == "明确不足"
        totals.update(checks)
        print(key, verdict, " ".join(f"{k}={int(v)}" for k, v in checks.items()))
    print(dict(totals))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", type=Path, help="Directory from run.py; UI checks only")
    opts = parser.parse_args()
    cases = read(INPUT / "cases.json")
    assert len(cases) == 24 and sum(bool(q["evidence"]) for q in cases) == 20
    if opts.raw:
        rows = [read(opts.raw / (q["id"] + ".json")) for q in cases]
        assert len({r["release"] for r in rows}) == 1
        recount(cases, rows, False)
    else:
        for run in read(HERE / "results.json"):
            print(run["version"], run["release"])
            recount(cases, run["rows"], True)


if __name__ == "__main__":
    main()
