"""Collect local UI answers and citation clicks for the frozen holdout inputs."""
from pathlib import Path
import sys


HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from trial import run


if __name__ == "__main__":
    run.INPUT = HERE / "inputs"
    run.main()
