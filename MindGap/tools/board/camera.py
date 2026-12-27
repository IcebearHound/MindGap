"""Render small classroom thumbnails plus truth from the original plane.
No photos, test cases, trained weights or external services are used.
Pillow resolves installed OS fonts. Contents are invented for these scenes.
"""
import argparse
from functools import lru_cache
import io
import json
from math import cos, sin
from pathlib import Path
from random import Random
import struct
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

BOARDS = ("chalk", "projector", "marker", "diagram", "math", "header")
OTHERS = ("blank", "pane", "shutters", "grid", "page", "insert", "notice", "chart", "twins", "defocus")
GEOMETRY = ("axes", "construction", "notes")
SPLITS = {"fit": (7554, 64), "tune": (91918, 20), "develop": (82048, 16), "hold": (17305, 32),
          "geometry": (34185, 48), "probe": (44822, 16), "challenge": (52794, 24),
          "final": (62032, 32), "figures": (71253, 24)}
NOTES = ("平均速度与加速度", "注意初值的变化", "温度场中的热量传递", "代入上式可知", "点的运动轨迹",
         "对任意正整数均成立", "变量的定义域", "实践与理论", "区域面积的估计", "局部近似")
RULES = ("F = m a", "f(x) = 2 cos(x)", "S = (a + b) h / 2", "x(t) = x₀ + v t",
         "A → B → C", "lim f(x) = 3", "sin²x + cos²x = 1", "a + b = c", "x² + y² = r²")


@lru_cache(maxsize=96)
def face(name, size):
    return ImageFont.truetype(name, size)


def tint(r, light, variation=13):
    return tuple(min(255, max(0, light + r.randint(-variation, variation))) for _ in range(3))


def daylight(r, picture):
    """Vary illumination without changing the depicted geometry."""
    x = np.linspace(-1., 1., picture.width, dtype=np.float32)
    y = np.linspace(-1., 1., picture.height, dtype=np.float32)[:, None]
    light = r.uniform(-19, 19) * x + r.uniform(-21, 21) * y
    if r.random() < .6:
        radius = (x - r.uniform(-1, 1))**2 + (y - r.uniform(-1, 1))**2
        light += r.uniform(-10, 39) * np.exp(-5 * radius)
    raw = np.asarray(picture, dtype=np.int16)
    raw += light.astype(np.int16)[:, :, None]
    return Image.fromarray(np.clip(raw, 0, 255).astype(np.uint8))


def slide(r, kind, novel):
    dark = kind == "chalk" or (kind not in ("marker", "projector", "page") and r.random() < .4)
    if dark:
        base = r.choice((tint(r, r.randint(25, 82)), (28, 75, 74), (30, 46, 73), (46, 67, 43)))
        ink, accent = tint(r, r.randint(162, 238)), r.choice(((255, 198, 107), (106, 225, 235)))
    else:
        base = tint(r, r.randint(197, 251))
        ink, accent = tint(r, r.randint(16, 101)), r.choice(((42, 85, 172), (179, 46, 68)))
    im = Image.new("RGB", (920, 550), base)
    d = ImageDraw.Draw(im)
    han = r.choice(("simsun.ttc", "msyhbd.ttc") if novel else ("msyh.ttc", "simhei.ttf"))
    math = "times.ttf" if novel else r.choice(("cambria.ttc", "arial.ttf"))

    def note(x, y, size, colour, formula=False):
        text = r.choice(RULES if formula else NOTES)
        d.text((x, y), text, colour, face(math if formula else han, size), anchor="lm")

    def grid(columns, rows, framed):
        for i in range(columns + 1):
            x = 41 + (836 * i) // columns
            if framed or 0 < i < columns:
                d.line((x, 49, x, 501), ink, pen)
        for i in range(rows + 1):
            y = 49 + (452 * i) // rows
            if framed or 0 < i < rows:
                d.line((41, y, 877, y), ink, pen)

    pen = r.randint(3, 9)
    if kind == "pane":
        im.paste(tint(r, r.randint(164, 234), 38), (0, 0, 920, 550))
        if r.random() < .6:
            for _ in range(35):
                x, y = r.randint(-40, 919), r.randint(290, 550)
                d.ellipse((x, y, x + r.randint(22, 110), y + r.randint(12, 87)),
                          tint(r, r.randint(83, 151), 40))
        pen, ink = r.randint(12, 41), tint(r, r.choice((54, 92, 218)))
        grid(r.randint(2, 4), r.randint(1, 3), r.random() < .5)
    elif kind == "shutters":
        pen = r.randint(4, 21)
        grid(1, r.randint(5, 23), r.random() < .32)
    elif kind == "grid":
        a, b = r.randint(3, 7), r.randint(3, 10)
        grid(a, b, r.random() < .6)
        if r.random() < .65:
            for x in range(a):
                for y in range(b):
                    d.text((52 + (836 * x) // a, 56 + (452 * y) // b), str(r.randint(1, 999)),
                           ink, face(math, 25))
    elif kind == "chart":
        d.line((70, 69, 70, 486, 851, 486), ink, pen)
        for x in range(110, 800, 100):
            d.rectangle((x, r.randint(90, 410), x + r.randint(32, 80), 480),
                        tint(r, r.randint(60, 170), 63))
    elif kind == "diagram":
        if r.random() < .78:
            note(69, 64, r.randint(29, 61), ink)
        pts = [(x, r.randint(154, 452)) for x in range(137, 837, r.choice((144, 194, 242)))]
        d.line(pts, ink, pen)
        if novel:
            d.line([pts[0], pts[-1]], accent, pen)
        for i, (x, y) in enumerate(pts):
            rad = r.randint(17, 43)
            draw = d.ellipse if novel or r.random() < .6 else d.rectangle
            draw((x - rad, y - rad, x + rad, y + rad), base, accent, pen)
            d.text((x, y), chr(65 + i), ink, face(math, rad), anchor="mm")
    elif kind == "math":
        for j in range(r.randint(1, 4)):
            note(r.randint(54, 233), 112 + j * 105, r.randint(42, 73), ink if j else accent, True)
    elif kind in GEOMETRY:
        if r.random() < .5:
            band = r.random() < .45
            if band:
                d.rectangle((0, 0, 920, 93), accent)
            note(55, 52, r.randint(24, 54), base if band else accent)
        if kind == "axes":
            cx, cy = r.randint(112, 574), r.randint(232, 343)
            d.line((cx, 98, cx, 494), ink, pen)
            d.line((69, cy, 852, cy), ink, pen)
            phase, period, amp = r.uniform(0, 6), r.randint(24, 137), r.randint(60, 144)
            d.line([(x, cy + amp * sin(phase + x / period)) for x in range(90, 832, 4)], accent, pen)
            if r.random() < .5:
                for x in range(148, 802, 72):
                    d.line((x, cy - 12, x, cy + 12), ink, pen)
        elif kind == "construction":
            a, b, c = (110, 450), (r.randint(206, 523), 125), (r.randint(569, 781), 412)
            d.line([a, b, c, a], ink, pen)
            d.line([b, (b[0], 428)], accent, pen)
            if r.random() < .5:
                d.ellipse((323, 179, 577, 433), outline=accent, width=pen)
            for label, p in zip("ABC", (a, b, c)):
                d.text((p[0] - 24, p[1]), label, accent, face(math, 38), anchor="mm")
        else:
            for y in range(146, 502, r.randint(74, 142)):
                for x in range(89, r.randint(336, 813), r.randint(49, 116)):
                    if novel:
                        d.arc((x, y, x + 56, y + 48), 30, 314, ink, 2 * pen)
                    else:
                        d.line((x, y, x + r.randint(21, 83), y + r.randint(-6, 5)), ink, r.randint(9, 27))
    elif kind != "blank":
        if kind == "header":
            d.rectangle((0, 0, 920, r.randint(96, 125)), accent)
        note(50, 60, r.randint(36, 61), base if kind == "header" else accent)
        if r.random() < .52 and kind != "header":
            d.line((53, 118, r.randint(493, 876), 116), ink, pen)
        count = r.randint(3, 7)
        for j in range(count):
            x = r.randint(70, 184) if kind in ("chalk", "marker") else 72
            y = 163 + j * 355 // count
            size = r.randint(31, min(57, 338 // count))
            note(x, y, size, ink, r.random() < .53)
            if r.random() < .51:
                note(492, y, size - 7, ink, True)
            if kind in ("chalk", "marker") and r.random() < .53:
                d.line((x, y + 26, x + r.randint(140, 422), y + r.randint(18, 31)), accent, pen)
    return daylight(r, im)


def plane(r, w, h, kind, ratio, center):
    # Perspective projection of a rectangle in front of a pinhole camera.
    yaw = r.uniform(-.67, .67)
    pitch = r.uniform(-.37, .37)
    roll = r.uniform(-.16, .16)
    if r.random() < .16:
        yaw = pitch = roll = 0.
    depth = r.uniform(2.0, 4.3)
    pts = []
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        x = a * cos(yaw)
        z = -a * sin(yaw)
        y = b / ratio * cos(pitch) - z * sin(pitch)
        d = depth + z * cos(pitch) + b / ratio * sin(pitch)
        pts.append(((x * cos(roll) - y * sin(roll)) / d, (x * sin(roll) + y * cos(roll)) / d))
    q = np.asarray(pts)
    lo, hi = q.min(0), q.max(0)
    if kind == "twins":
        width, height = r.uniform(.33, .418), .62
    elif kind in ("page", "insert"):
        width, height = r.uniform(.31, .61), .59
    else:
        width = r.uniform(.52 if h > w else .31, .89)
        height = r.uniform(.64, .87)
    scale = min(w * width / (hi[0] - lo[0]), h * height / (hi[1] - lo[1]))
    span = (hi - lo) * scale
    cx = center * w if center else w * .5 + (w - span[0]) * r.uniform(-.29, .29)
    cy = h * .5 + (h - span[1]) * r.uniform(-.31, .23)
    return (q - (hi + lo) / 2) * scale + (cx, cy)


def paste(r, room, picture, quad):
    # Pillow applies the inverse projective map at output pixel centres.
    edge = r.choice((0, 0, 3, 8, 13, 19))
    if edge:
        bordered = Image.new("RGB", (920 + edge * 2, 550 + edge * 2),
                             tint(r, r.choice((24, 52, 86, 147, 203))))
        bordered.paste(picture, (edge, edge))
        picture = bordered
    x0, y0 = np.floor(quad.min(0) - 64).astype(int)
    w, h = np.ceil(quad.max(0) + 64).astype(int) - (x0, y0)
    a, b = [], []
    for (x, y), (i, j) in zip(quad - (x0, y0), ((0, 0), (920, 0), (920, 550), (0, 550))):
        u, v = i + edge, j + edge
        a.extend(((x, y, 1, 0, 0, 0, -u * x, -u * y), (0, 0, 0, x, y, 1, -v * x, -v * y)))
        b.extend((u, v))
    transform = np.linalg.solve(a, b)
    picture.putalpha(255)
    patch = picture.transform((w, h), Image.Transform.PERSPECTIVE, transform, Image.Resampling.BILINEAR)
    room.paste(patch, (int(x0), int(y0)), patch.getchannel("A"))


def render(seed, kind, novel, alternate):
    r = Random(seed)
    sizes = ((1152, 768), (990, 660), (1248, 702)) if not novel else ((1360, 860), (832, 624))
    w, h = r.choice(((1080, 720), (1344, 756)) if alternate else sizes)
    if kind != "twins" and r.random() < .2:
        w, h = h, w
    page = kind in ("page", "insert")
    bg = tint(r, r.randint(217, 253) if page else r.randint(56, 217))
    image = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(image)
    if kind == "page":
        for y in range(25, h - 21, r.randint(24, 41)):
            d.text((33, y), "".join(r.choices(NOTES, k=10)), tint(r, 65), face("msyh.ttc", 19))
    if not page and r.random() < .82:
        for y in (r.randint(1, h // 5), r.randint(4 * h // 5, h - 1)):
            d.line((0, y, w, y + r.randint(-36, 36)), tint(r, r.randint(37, 224)), r.randint(2, 32))
        if r.random() < .6:
            for x in range(18, w, r.randint(112, 238)):
                d.rectangle((x, h * .89, x + 95, h), tint(r, r.randint(26, 163), 48))
        x = r.choice((w * .03, w * .87))
        d.rectangle((x, h * .14, x + w * .1, h * .83), tint(r, r.randint(21, 219)))
    image = daylight(r, image)
    for center in ((.25, .75) if kind == "twins" else (None,)):
        ratio = r.uniform(.58, .93) if kind == "notice" else r.uniform(1.28, 2.38)
        q = plane(r, w, h, kind, ratio, center)
        source = r.choice(BOARDS) if kind in ("page", "insert", "defocus", "notice", "twins") else kind
        paste(r, image, slide(r, source, novel), q)
    k = min(512 / max(w, h), (160000 / (w * h))**.5)
    if kind == "defocus":
        image = image.filter(ImageFilter.GaussianBlur(r.uniform(1.7, 3.8) / k))
    elif r.random() < .42:
        image = image.filter(ImageFilter.GaussianBlur(r.uniform(.3, 1.6)))
    sigma = r.choice((0, 2, 4, 8, 11, 17))
    if sigma:
        noise = np.random.default_rng(seed).standard_normal((h, w), np.float32) * sigma
        raw = np.asarray(image, dtype=np.int16)
        raw += noise.astype(np.int16)[:, :, None]
        image = Image.fromarray(np.clip(raw, 0, 255).astype(np.uint8))
    if r.random() < .81:
        buf = io.BytesIO()
        image.save(buf, format="JPEG", quality=r.randint(61, 98))
        image = Image.open(buf)
    resize = Image.Resampling.LANCZOS if novel else r.choice((Image.Resampling.BOX, Image.Resampling.BILINEAR))
    if alternate:
        resize = Image.Resampling.BICUBIC
    out = image.resize((int(w * k), int(h * k)), resize).convert("RGBA")
    meta = dict(width=out.width, height=out.height, kind=kind, seed=seed, sigma=sigma,
                truth=[dict(x=x / w, y=y / h) for x, y in q] if kind in BOARDS + GEOMETRY else None)
    return out, meta


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=SPLITS)
    parser.add_argument("pack", type=Path)
    args = parser.parse_args()
    seed, repeats = SPLITS[args.split]
    alternate = args.split in ("final", "figures")
    novel = alternate or args.split in ("develop", "hold", "challenge")
    figures = args.split in ("geometry", "probe", "challenge", "figures")
    kinds = GEOMETRY + ("pane", "chart", "grid") if figures else BOARDS + OTHERS
    with args.pack.open("xb") as out:
        for i in range(repeats):
            for j, kind in enumerate(kinds):
                image, meta = render(seed + len(kinds) * i + j, kind, novel, alternate)
                header = json.dumps(dict(meta, split=args.split)).encode()
                data = zlib.compress(image.tobytes(), 1)
                out.write(struct.pack("<II", len(header), len(data)))
                out.write(header)
                out.write(data)
    print(args.split, len(kinds) * repeats, "scenes")


if __name__ == "__main__":
    main()
