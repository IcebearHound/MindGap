"""Offline geometric scoring for the classroom fixtures. No model or network calls."""
import argparse
import json
import math
from collections import Counter
from pathlib import Path

PASS = (0.82, 0.08)   # minimum overlap, maximum relative corner error
NEAR = (0.65, 0.15)
KINDS = ("hit", "near", "wrong", "abstain", "safe", "false_crop")


def unique_keys(items):
    result = dict(items)
    if len(result) != len(items):
        raise ValueError("duplicate JSON key")
    return result


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_keys)


def cross(a, b, p):
    return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0])


def edges(points):
    return zip(points, points[1:]+points[:1])


def area(points):
    return abs(sum(a[0]*b[1] - a[1]*b[0] for a, b in edges(points))) / 2


def quad(value):
    if not (isinstance(value, list) and len(value) == 4):
        raise ValueError("expected four [x,y] pairs or an abstention")
    for p in value:
        if not (isinstance(p, list) and len(p) == 2 and
                all(type(n) in (float, int) and 0 <= n <= 1 for n in p)):
            raise ValueError("expected coordinates in [0,1]")
    # In image coordinates clockwise winding has positive cross products.
    if any(cross(value[i-2], value[i-1], value[i]) <= 0 for i in range(4)):
        raise ValueError("expected a strictly convex, clockwise quad")
    return value


def overlap(predicted, target):
    """Sutherland-Hodgman clipping in normalized image space."""
    current = predicted
    for a, b in edges(target):
        result = []
        for u, v in edges(current):
            cu, cv = cross(a, b, u), cross(a, b, v)
            if (cu >= 0) != (cv >= 0):
                t = cu / (cu - cv)
                result.append([u[i] + t*(v[i]-u[i]) for i in range(2)])
            if cv >= 0:
                result.append(v)
        current = result
    intersection = area(current)
    return min(1.0, intersection / (area(predicted) + area(target) - intersection))


def evaluate(case, value):
    expect = case["expect"]
    if value in ("several", "unclear"):
        return {"status": "abstain" if expect == "board" else "safe", "decision": value}
    predicted = quad(value)
    if expect != "board":
        return {"status": "false_crop", "decision": "crop"}
    target = quad(case["corners"])
    w, h = case["size"]

    def distance(a, b):
        return math.hypot(w*(b[0]-a[0]), h*(b[1]-a[1]))

    diagonal = (distance(target[0], target[2]) + distance(target[1], target[3])) / 2
    delta = max(distance(a, b) for a, b in zip(target, predicted)) / diagonal
    iou = overlap(predicted, target)
    status = "wrong"
    if iou >= PASS[0] and delta <= PASS[1]:
        status = "hit"
    elif iou >= NEAR[0] and delta <= NEAR[1]:
        status = "near"
    return {"status": status, "decision": "crop", "iou": round(iou, 6),
            "max_corner_over_diagonal": round(delta, 6)}


def summary(rows):
    tally = Counter(r["status"] for r in rows)
    positives = sum(r["expect"] == "board" for r in rows)
    negatives = len(rows)-positives
    crops = sum(r["decision"] == "crop" for r in rows)
    reason = sum(r["expect"] == r["decision"] for r in rows if r["expect"] != "board")

    def ratio(n, d):
        return round(n/d, 6) if d else None

    return {"n": len(rows), "positives": positives, "negatives": negatives,
            **{k: tally[k] for k in KINDS}, "crops": crops,
            "hit_rate": ratio(tally["hit"], positives),
            "precision": ratio(tally["hit"], crops),
            "false_crop_rate": ratio(tally["false_crop"], negatives),
            "negative_reason_match": reason,
            "negative_reason_rate": ratio(reason, negatives)}


def score(inputs, truth, predictions):
    if not isinstance(predictions, dict):
        raise ValueError("expected an object keyed by basename")
    if len(inputs) != len(truth) or set(inputs) != set(truth):
        raise ValueError("manifest and truth disagree")
    if set(truth) != set(predictions):
        raise ValueError(f"missing: {sorted(truth.keys()-predictions.keys())}; "
                         f"extra: {sorted(predictions.keys()-truth.keys())}")
    cases = {}
    for name in inputs:
        case = truth[name]
        try:
            result = evaluate(case, predictions[name])
        except ValueError as error:
            raise ValueError(f"{name}: {error}") from error
        cases[name] = {"group": case["group"], "expect": case["expect"], **result}
    rows = list(cases.values())
    groups = {key: summary([r for r in rows if r["group"] == key])
              for key in sorted({r["group"] for r in rows})}
    return {"overall": summary(rows), "groups": groups, "cases": cases}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="directory with inputs.json and truth.json")
    parser.add_argument("predictions", type=Path)
    parser.add_argument("--output", type=Path, help="write summary and per-photo diagnostics")
    args = parser.parse_args()
    try:
        inputs = args.dataset / "inputs.json"
        truth = args.dataset / "truth.json"
        data = score(read(inputs), read(truth), read(args.predictions))
        if args.output:
            with args.output.open("x", encoding="utf-8", newline="\n") as stream:
                json.dump(data, stream, indent=2)
                stream.write("\n")
    except (OSError, ValueError) as error:
        parser.error(str(error))
    for label, row in [("overall", data["overall"]), *data["groups"].items()]:
        fields = [f"{label:<12} n={row['n']:2}"]
        if row["positives"]:
            fields.append(f"hit={row['hit']}/{row['positives']}  near={row['near']}  "
                          f"wrong={row['wrong']}  abstain={row['abstain']}")
        if row["negatives"]:
            fields.append(f"false_crop={row['false_crop']}/{row['negatives']}  safe={row['safe']}  "
                          f"reason={row['negative_reason_match']}/{row['negatives']}")
        fields.append(f"precision={row['hit']}/{row['crops']}" if row["crops"] else "precision=n/a")
        print("  ".join(fields))


if __name__ == "__main__":
    main()
