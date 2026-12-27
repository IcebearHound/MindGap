"""Classroom distance/occlusion challenge for paired evaluation; never fits weights.

Reuses the brush and perspective sampler from slate.py. Room layout, camera
coordinates, angular coverage, occlusion and optical sampling are changed.
"""
import argparse
from io import BytesIO
import json
from math import cos, sin
from pathlib import Path
from random import Random
import struct
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

from camera import face, tint
from slate import panel, place


TARGETS = ("remote", "aside", "case", "oblique", "bright", "marker")
OTHERS = ("wiped", "lines", "pair", "joint", "glass", "paper", "crop", "shelf", "motion")
SPLITS = {"practice": (321915, 9), "hold": (932868, 24)}


def project(r, w, h, kind, ratio, held):
    # Vary both the angular size and the position in the photograph.
    yaw = r.uniform(.63, .93) if kind == "oblique" else r.uniform(.03, .42)
    if r.random() < .5:
        yaw = -yaw
    pitch, roll = r.uniform(-.24, .2), r.uniform(-.13, .13)
    depth = r.uniform(2.3, 4.5)
    q = []
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        u, v = a * cos(yaw), b * cos(pitch) / ratio + a * sin(yaw) * sin(pitch)
        z = depth + b * sin(pitch) / ratio - a * sin(yaw) * cos(pitch)
        q.append(((u * cos(roll) - v * sin(roll)) / z, (v * cos(roll) + u * sin(roll)) / z))
    q = np.asarray(q)
    small = kind in ("remote", "shelf", "pair") or (kind in OTHERS and r.random() < .4)
    width = r.uniform(.18 if held else .21, .31) if small else r.uniform(.37, .76)
    if kind == "aside":
        width = r.uniform(.275, .42)
    if kind == "marker":
        width = r.uniform(.7, .96)
    if kind == "case":
        width = r.uniform(.58, .82)
    low, high = q.min(0), q.max(0)
    scale = min(width * w / (high[0] - low[0]), .84 * h / (high[1] - low[1]))
    slack = np.asarray((w, h)) - scale * (high - low)
    delta = np.asarray((r.uniform(-.31, .31), r.uniform(-.35, .18)))
    if kind in ("aside", "pair"):
        delta[0] = r.choice((-1, 1)) * r.uniform(.31, .42)
    if kind == "crop":
        delta[0] = (.5 - width * .26) / (1 - width)
    return (q - (low + high) * .5) * scale + (w / 2, h / 2) + slack * delta


def room_scene(kind, seed, held):
    r, rng = Random(seed), np.random.default_rng(seed)
    w, h = r.choice(((1112, 724), (1250, 702))) if held else r.choice(((892, 591), (928, 536)))
    wall = Image.new("RGB", (w, h), tint(r, r.randrange(92, 203)))
    d = ImageDraw.Draw(wall)
    if kind == "paper":
        d.rectangle((0, 0, w, h), fill=tint(r, r.randint(192, 250)))
        if r.random() < .78:
            for y in range(14, h, 27):
                d.text((17, y), "基本定理与应用   " * 14, tint(r, 65), face("simsun.ttc", 21))
    else:
        d.polygon([(0, 0), (w, 0), (w, h * .28), (0, h * .21)], tint(r, r.randint(148, 243)))
        for x in range(0, w, r.randrange(120, 280)):
            y = r.uniform(.04, .21) * h
            d.polygon([(x, y), (x + 91, y + 3), (x + 107, y + 19), (x + 7, y + 16)], tint(r, 236))
        # Frames and wall seams can continue past all four corners.
        for y in (.3, .47, .68):
            d.line((0, int(y*h), w, int((y + r.uniform(-.06, .08))*h)), tint(r, r.randint(25, 173)), 8)
        for x in (.07, .35, .81):
            d.rectangle((x*w, h*.21, x*w + r.randrange(5, 31), h), tint(r, r.randint(52, 178)))
        # Many dark patches elsewhere in the room need not be panels.
        for row in range(3):
            for x in range(-16, w, r.randrange(78, 153)):
                y = h * (.68 + row * .103) + r.randint(-12, 12)
                d.rectangle((x, y, x + r.randrange(78, 172), y + 76), tint(r, r.randrange(27, 87), 18))
                d.ellipse((x, y - 32, x + 41, y + 24), tint(r, r.randrange(19, 85)))
    ratio = r.uniform(1.46, 2.87)
    if kind == "case":
        ratio = r.uniform(2.58, 4.27)
    if kind == "marker":
        ratio = r.uniform(1.21, 1.89)
    q = project(r, w, h, kind, ratio, held)
    source = {"wiped": "erased", "lines": "bars", "joint": "divider",
              "shelf": "empty"}.get(kind, kind)
    texture = panel(r, rng, ratio, source, held)
    if kind in ("bright", "marker") or (kind in OTHERS and r.random() < .29):
        texture = ImageOps.invert(texture)
    if kind == "case":
        centre = q.mean(0)
        outer = (q - centre) * (r.uniform(1.04, 1.12), r.uniform(1.12, 1.3)) + centre
        d.polygon([tuple(p) for p in outer], tint(r, r.choice((47, 112, 185))))
    if kind == "pair":
        place(wall, texture.copy(), q + (w - 2*q[:, 0].mean(), r.uniform(-.05, .05)*h), r)
    place(wall, texture, q, r)
    if kind == "oblique" or (kind in TARGETS and r.random() < .16):
        u = r.uniform(.31, .75)
        x, y = q[2] * u + q[3] * (1-u)
        radius = min(59, max(16, (q[2, 0]-q[3, 0]) * .057))
        d.ellipse((x-radius, y-radius, x+radius, y+radius*1.49), tint(r, r.randrange(20, 74)))
        d.ellipse((x-radius*1.7, y+radius, x+radius*1.7, h+radius), tint(r, r.randrange(34, 115)))
    noise = rng.standard_normal((h, w), np.float32)
    slope = np.linspace(-1, 1, w, dtype=np.float32)
    surface = noise * r.uniform(2, 12) + slope * r.uniform(-21, 21)
    raw = np.clip(np.asarray(wall) + surface[:, :, None], 0, 255).astype(np.uint8)
    room = Image.fromarray(raw)
    if kind == "motion":
        room = room.filter(ImageFilter.GaussianBlur(r.uniform(4.7, 7.4)))
    stream = BytesIO()
    room.save(stream, format="JPEG", quality=r.randrange(56, 98))
    step = min(512/max(w, h), (160000/(w*h))**.5)
    method = Image.Resampling.BICUBIC if held else Image.Resampling.BILINEAR
    small = Image.open(stream).resize((int(w*step), int(h*step)), method)
    truth = [dict(x=x/w, y=y/h) for x, y in q] if kind in TARGETS else None
    return small.convert("RGBA"), dict(width=small.width, height=small.height, truth=truth,
                                        seed=seed, kind=kind)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=SPLITS)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    base, count = SPLITS[args.split]
    kinds = TARGETS + OTHERS
    with args.output.open("xb") as out:
        for i in range(count):
            for j, kind in enumerate(kinds):
                image, meta = room_scene(kind, base + i*len(kinds) + j, args.split == "hold")
                header = json.dumps(dict(meta, split="distance-" + args.split)).encode()
                body = zlib.compress(image.tobytes(), 1)
                out.write(struct.pack("<II", len(header), len(body)))
                out.write(header)
                out.write(body)
    print(args.split, len(kinds) * count, "scenes")


if __name__ == "__main__":
    main()
