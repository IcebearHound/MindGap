"""Recompute every archived report without photos, network access or third-party code."""
from pathlib import Path
from score import read, score
from hints import report as choice_report

ROOT = Path(__file__).resolve().parent


def replay(folder, models):
    inputs = read(folder / "inputs.json")
    truth = read(folder / "truth.json")
    if (folder / "sources.json").exists():
        sources = read(folder / "sources.json")
        if sorted(inputs) != sorted(sources):
            raise ValueError(f"source list does not cover {folder.name}")
    for tag in models:
        predictions = read(folder / (tag + ".json"))
        expected = read(folder / ("report.json" if tag == "predictions" else tag + "-report.json"))
        actual = score(inputs, truth, predictions)
        if actual != expected:
            raise ValueError(f"saved report differs from the predictions: {folder.name}/{tag}")
        row = actual["overall"]
        print(f"{folder.name:<7} {tag:<12} hit {row['hit']:2}/{row['positives']} "
              f"near {row['near']} wrong {row['wrong']} abstain {row['abstain']:2} "
              f"false crops {row['false_crop']}/{row['negatives']} "
              f"reason {row['negative_reason_match']}/{row['negatives']}")


if __name__ == "__main__":
    replay(ROOT / "field", ["baseline", "v1", "predictions", "v3", "v4", "v5"])
    replay(ROOT / "real", ["baseline", "predictions", "v3", "v4", "v5"])
    replay(ROOT / "final", ["baseline", "predictions", "v4", "v5"])
    replay(ROOT / "next", ["baseline", "predictions", "v5"])
    for group in ("field", "real", "final", "next"):
        dataset = ROOT / group
        v4 = "predictions" if group == "next" else "v4"
        print(group, "v4", choice_report(dataset, dataset, v4))
        print(group, "v5", choice_report(dataset, dataset, "v5"))
