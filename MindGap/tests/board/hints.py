"""Count useful, explicitly selectable frames. Not an automatic detection score."""
from pathlib import Path
import argparse

from score import read, score, evaluate


def count_hints(inputs, truth, automatic, hints):
    cases = score(inputs, truth, automatic)["cases"]
    if not isinstance(hints, dict) or set(hints) != set(cases):
        raise ValueError("hint inventory does not match photos")
    misses = recovered = negatives = offered = positive_offers = 0
    for name, row in cases.items():
        choices = hints[name]
        if not isinstance(choices, list) or len(choices) > 3:
            raise ValueError(f"{name}: expected up to three choices")
        if row["decision"] == "crop":
            if choices:
                raise ValueError(f"{name}: automatic frame cannot count as assistance")
            continue
        if not all(isinstance(q, list) for q in choices):
            raise ValueError(f"{name}: invalid suggestion")
        states = [evaluate(truth[name], q)["status"] for q in choices]
        if row["expect"] == "board":
            misses += 1
            positive_offers += bool(choices)
            recovered += "hit" in states
        else:
            negatives += 1
            offered += bool(choices)
    return (f"after abstention: an option meets both thresholds {recovered}/{misses} "
            f"(options shown {positive_offers}/{misses}); "
            f"negative scenes with options {offered}/{negatives}")


def report(folder, outputs, model):
    choices = "v5-hints.json" if model == "v5" else "hints.json"
    return count_hints(read(folder / "inputs.json"), read(folder / "truth.json"),
                       read(outputs / (model + ".json")), read(outputs / choices))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("outputs", type=Path)
    parser.add_argument("--model", default="predictions", choices=("predictions", "v4", "v5"))
    args = parser.parse_args()
    print(report(args.dataset, args.outputs, args.model))
