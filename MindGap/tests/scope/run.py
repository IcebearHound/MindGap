"""Exercise the two synthetic lesson sets on one packaged build, in isolated Chrome."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from trial import run
from holdout.sources import coverage
import pwa_upgrade as web


def verify(folder, cases, release):
    failures = []
    found = withheld = 0
    for case in cases:
        key = case["id"]
        row = json.loads((folder / (key + ".json")).read_text("utf-8"))
        if (row["question"] != case["question"] or row["release"] != release or
                row["id"] != key or "error" in row):
            raise ValueError(f"Unexpected UI capture: {key}")
        if case["evidence"]:
            hits = list(coverage(row["citations"], case["evidence"]))
            # Previews can be clipped. Verify the actual dialog and the selected ranges.
            if not all(label and marked and landed and highlight
                       for label, _, marked, landed, highlight in hits) or "资料不足" in row["mode"]:
                failures.append(key)
            else:
                found += 1
        elif row["citations"] or "资料不足" not in row["mode"]:
            failures.append(key)
        else:
            withheld += 1
    print(folder.name, "all required sources highlighted:", found,
          "unsupported without citations:", withheld, "to review:", failures, flush=True)
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=HERE.parents[1] / "dist")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    build = web.Build(args.build, "local")
    print("Release", build.release, flush=True)
    args.output.mkdir(exist_ok=False, parents=True)
    web.SCOPE = "/"
    failures = []
    with web.local_site(build) as server:
        for name in ("inputs", "transfer"):
            source = HERE / name
            capture = args.output / name
            questions = (source / "cases.json").read_bytes()
            print(name, "cases SHA-256", sha256(questions).hexdigest(), flush=True)
            run.main(["--port", str(server.server_port), "--release", build.release,
                      "--output", str(capture)], folder=source)
            failures.extend(verify(capture, json.loads(questions), build.release))
    if failures:
        raise SystemExit("Review evidence: " + ", ".join(failures))
    print("Read the answer text against must/avoid separately.")


if __name__ == "__main__":
    main()
