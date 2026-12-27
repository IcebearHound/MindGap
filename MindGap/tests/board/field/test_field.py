"""Fixture integrity and scoring semantics only; no detector imports or predictions."""
import unittest
from collections import Counter
from pathlib import Path
from random import Random

from . import generate
from PIL import Image
import score


ROOT = Path(__file__).resolve().parent


class Fixtures(unittest.TestCase):
    def test_manifest(self):
        names = score.read(ROOT / "inputs.json")
        truth = score.read(ROOT / "truth.json")
        self.assertEqual(len(names), 48)
        self.assertEqual(len(set(names)), len(names))
        self.assertEqual(set(names), set(truth))
        self.assertEqual(Counter(v["expect"] for v in truth.values()),
                         {"board": 30, "several": 5, "unclear": 13})
        self.assertEqual(set(names), {p.name for p in (ROOT / "images").glob("*.jpg")})
        for name in names:
            with self.subTest(name=name):
                self.assertRegex(name, r"^[0-9a-f]{12}\.jpg$")
                with Image.open(ROOT / "images" / name) as photo:
                    self.assertEqual(photo.format, "JPEG")
                    self.assertEqual(list(photo.size), truth[name]["size"])
                    self.assertTrue(1024 <= max(photo.size) <= 1440)
                    self.assertFalse(photo.getexif())
                    photo.load()

    def test_projection_and_labels(self):
        truth = score.read(ROOT / "truth.json")
        rng = Random(generate.SEED)
        for scene in generate.SCENES:
            name = f"{rng.getrandbits(48):012x}.jpg"
            row, polygons, coeff, rects, *_ = generate.geometry(scene)
            self.assertEqual(row, truth[name])
            # Apply the exact output-to-source transform used by Pillow to the
            # annotations. The round trip should resolve to a surface edge.
            a, b, c, d, e, f, g, h = coeff
            for poly, rect in zip(polygons, rects):
                for (x, y), (u, v) in zip(poly, generate.corners(*rect)):
                    x *= scene.view.w
                    y *= scene.view.h
                    self.assertAlmostEqual((a*x+b*y+c)/(g*x+h*y+1), u, delta=.001)
                    self.assertAlmostEqual((d*x+e*y+f)/(g*x+h*y+1), v, delta=.001)
            if len(polygons) == 2:
                self.assertEqual(score.overlap(*polygons), 0)


class Scoring(unittest.TestCase):
    target = [[.2, .2], [.8, .2], [.8, .8], [.2, .8]]
    case = {"expect": "board", "size": [1200, 800], "corners": target, "group": "example"}

    def test_measurements(self):
        result = score.evaluate(self.case, self.target)
        self.assertEqual((result["status"], result["iou"]), ("hit", 1))
        self.assertEqual(score.evaluate(self.case, "several")["status"], "abstain")
        for offset, state in [(.04, "hit"), (.08, "near"), (.19, "wrong")]:
            shifted = [[x+offset, y] for x, y in self.target]
            result = score.evaluate(self.case, shifted)
            self.assertEqual(result["status"], state)
            self.assertAlmostEqual(result["iou"], (.6-offset)/(.6+offset), places=5)
        rotated = self.target[1:]+self.target[:1]
        result = score.evaluate(self.case, rotated)
        self.assertEqual((result["status"], result["iou"]), ("wrong", 1))
        self.assertEqual(score.overlap(self.target, [[0, 0], [.1, 0], [.1, .1], [0, .1]]), 0)
        self.assertAlmostEqual(score.overlap(self.target, [[.2, .5], [.5, .2], [.8, .5], [.5, .8]]), .5)

    def test_abstentions_and_precision(self):
        key = {"a": self.case, "b": {"expect": "several", "group": "other"},
               "c": {"expect": "unclear", "group": "other"}}
        none = score.score(list(key), key, dict.fromkeys(key, "unclear"))["overall"]
        self.assertEqual((none["hit"], none["safe"], none["negative_reason_match"]), (0, 2, 1))
        self.assertIsNone(none["precision"])
        all_cropped = score.score(list(key), key, dict.fromkeys(key, self.target))["overall"]
        self.assertEqual((all_cropped["false_crop"], all_cropped["precision"]), (2, .333333))

    def test_invalid_is_not_an_abstention(self):
        for bad in [None, [], "board", self.target[::-1], [[0, 0]]*4,
                    self.target[:3]+[[.1, 1.03]], self.target[:3]+[[True, .9]],
                    self.target[:3]+[[.2, float("nan")]]]:
            with self.assertRaises(ValueError):
                score.evaluate(self.case, bad)
        with self.assertRaises(ValueError):
            score.score(["a"], {"a": self.case}, {})
        with self.assertRaises(ValueError):
            score.unique_keys([("a", "several"), ("a", "unclear")])


if __name__ == "__main__":
    unittest.main()
