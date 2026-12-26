"""Audit recorded judgements and compute per-question scores (no answer generation)."""
import argparse
import json
from fractions import Fraction
from math import isclose
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def check(source, path):
    paper = read(source / "cases.json")
    runs = read(path / "observed.json")
    review = read(path / "review.json")
    assert runs["completed"]
    contents, locations = [], []
    totals = [0, 0, 0, 0]
    for item, shown, grade in zip(paper["cases"], runs["cases"], review["cases"], strict=True):
        code = item["id"]
        for key in ("id", "page", "question"):
            assert item[key] == grade[key] == shown[key], (path, code, key)
        assert grade["answer"] == shown["answer"], (code, "changed answer")
        assert grade["followUpTo"] == item["followUpTo"]
        assert grade["insufficient"] == item["insufficient"]
        assert len(grade["citations"]) == len(shown["citations"]), code
        expected = {(e["type"], e["page"]) for e in item["evidence"]}
        marks = grade["must"]
        if "groups" in grade:
            assert [m["criterion"] for m in marks] == item["must"], code
            marked = [m["score"] for m in marks]
            groups = grade["groups"]
            assert {(g["type"], g["page"]) for g in groups} == expected, code
            assert all(g["score"] in (0, 1) for g in groups)
            hits = sum(g["score"] for g in groups)
            zero = grade["forceZeroReason"]
        else:
            assert [m["text"] for m in marks] == item["must"], code
            marked = [m["met"] for m in marks]
            assert {f"{t}:{p}" for t, p in expected} == set(grade["expected"]), code
            assert set(grade["hits"]) <= set(grade["expected"])
            assert len(set(grade["hits"])) == len(grade["hits"])
            hits = len(grade["hits"])
            zero = grade["zeroOverride"]
        assert all(m in (0, 1) for m in marked)
        assert hits <= len(expected)
        points = 0 if zero else sum(marked)
        contents.append(Fraction(points, len(marked)))
        locations.append(Fraction(hits, len(expected)))
        totals = [a + b for a, b in zip(totals, (points, len(marked), hits, len(expected)))]
    n = len(contents)
    a, b = sum(contents) / n, sum(locations) / n
    assert isclose(a, review["summary"]["contentMean"])
    assert isclose(b, review["summary"]["evidenceMean"])
    correct = contents.count(1)
    s = review["summary"]
    assert correct == s.get("full", s.get("complete"))
    x, y, u, v = totals
    print(f"{path.name}  {runs['build']}  完整 {correct}/{n}  正文 {float(a):.2%} ({x}/{y})"
          f"  证据 {float(b):.2%} ({u}/{v})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("SOURCE", "RESULT"))
    args = parser.parse_args()
    if args.compare:
        check(*args.compare)
    else:
        for source, prefix in [("studio-field", "studio"), ("transfer-quiz", "transfer")]:
            for version in ("result-096", "first-097"):
                check(ROOT / source, ROOT / (prefix + "-" + version))
