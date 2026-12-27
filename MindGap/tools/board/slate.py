"""Single-process generator for low-contrast, distant writing on slate.

All drawings and truth are procedural. No images, fonts or class labels from
the product or field tests are inputs. Output uses archive.mts pack format.
"""
from io import BytesIO
import argparse
import json
from math import cos, sin
from pathlib import Path
from random import Random
import struct
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from camera import face, tint


POSITIVE = ("slate", "distance", "steep", "reflection", "wide")
NEGATIVE = ("empty", "erased", "bars", "glass", "book", "pair", "divider", "blur", "cut", "plaque")
SPLITS = {"study": (28583, 10), "fit": (43284, 48), "tune": (63717, 14), "exam": (87155, 24)}
TEXT = ("测量与误差", "三角函数", "由条件可知", "图像的平移", "速度与时间关系",
        "下列命题等价", "作辅助线", "两条直线的交点", "注意单位换算", "复习与思考")
EQ = ("F = ma", "dy / dt = cos(t)", "P(x) + Q(x) = 0", "c = a + b", "t > 2", "x² + y² = R²")


def writing(r, w, h, kind, exam):
    canvas = Image.new("L", (w, h))
    d = ImageDraw.Draw(canvas)
    pen = r.randint(2, 5)
    if kind == "empty":
        return canvas
    if kind in ("bars", "glass"):
        rows, cols = r.randint(3, 8), r.randint(2, 6)
        glass = kind == "glass"
        pen = r.randint(9, 22) if glass else pen
        if glass:
            for _ in range(95):
                u, v = r.randrange(w), r.randrange(h)
                d.ellipse((u, v, u + r.randint(4, 135), v + r.randint(6, 72)), r.randrange(126))
        for i in range(1, cols):
            x = i * w / cols
            d.line((x, 0, x, h), 204, pen)
        for i in range(1, rows):
            y = i * h / rows
            d.line((0, y, w, y), 204, pen)
        if not glass and r.random() < .75:
            for i in range(cols):
                for j in range(rows):
                    d.text(((i + .43) * w / cols, (j + .5) * h / rows), str(r.randint(1, 999)),
                           215, face("arial.ttf", 22), anchor="mm")
        return canvas
    # The exam uses different typefaces, a different diagram and a larger
    # size range. Drift, short gaps, and overdraw approximate hand placement.
    han = "simfang.ttf" if exam else "simkai.ttf"
    latin = "arial.ttf" if exam else "timesi.ttf"
    rows = r.choice((3, 4, 6, 8)) if exam else r.randint(3, 7)
    line = h * .88 / rows
    columns = 2 if r.random() < .65 else 3
    size = int(min(r.randrange(31, 53), .77 * line))
    graph = r.random() < .55
    for j in range(columns - int(graph)):
        for i in range(rows):
            if r.random() < .14:
                continue
            x = w * (j / columns + r.uniform(.032, .08))
            y = (i + .55) * line + .044 * h
            formula = r.random() < .5
            string = r.choice(EQ if formula else TEXT)
            font = face(latin if formula else han, size)
            c = r.randrange(148, 256)
            slope = r.uniform(-.045, .045)
            start = x
            for ch in string:
                if x + size > (j + 1) * w / columns - 8:
                    break
                d.text((x, y + r.uniform(-2, 2) + slope * (x - start)), ch, c, font, anchor="lm")
                x += font.getlength(ch) + r.uniform(-1, 2)
            if r.random() < .26:
                d.line((start, y + size * .6, x, y + size * .6 + slope * (x - start)), 210, pen)
    if graph:
        cx, cy = w * (1 - .5 / columns), h / 2
        a, b = int(.37 * w / columns), int(h * .29)
        if exam:
            d.ellipse((cx - a, cy - b, cx + a, cy + b), outline=212, width=pen)
            d.line((cx, cy - b, cx - a, cy, cx + a, cy, cx, cy - b), 187, pen)
        else:
            d.line((cx, cy - b, cx, cy + b), 223, pen)
            d.line((cx - a, cy, cx + a, cy), 234, pen)
            d.line([(cx + i, cy + .68 * b * sin(4 * i / a)) for i in range(-a, a, 3)], 230, pen)
    return canvas


def panel(r, rng, ratio, kind, exam):
    w, h = 960, int(960 / ratio)
    base = r.randint(29, 105)
    colour = np.array(tint(r, base, 22), np.float32)
    if r.random() < .55:
        colour += [-13, 16, 3]
    mask = writing(r, w, h, kind, exam)
    if kind == "erased":
        mask = mask.filter(ImageFilter.GaussianBlur(r.uniform(3, 9)))
    ink = np.asarray(mask, np.float32) / 255
    ink *= r.uniform(.38, .88) if kind != "erased" else r.uniform(.08, .25)
    ink *= np.clip(1 + .28 * rng.standard_normal((h, w), np.float32), 0, 1.35)
    board = colour + (r.randint(170, 244) - colour) * ink[:, :, None]
    # Dust and partially wiped areas are spatially correlated.
    for scale, strength in ((1, 7), (9, 6), (46, 7)):
        z = rng.standard_normal((h // scale, w // scale), np.float32)
        if scale != 1:
            z = np.asarray(Image.fromarray(z).resize((w, h), Image.Resampling.BILINEAR))
        board += z[:, :, None] * r.uniform(.3, 1.5) * strength
    x = np.linspace(-1, 1, w, dtype=np.float32)
    y = np.linspace(-1, 1, h, dtype=np.float32)[:, None]
    gradient = r.uniform(-28, 28) * x + r.uniform(-18, 18) * y
    if kind == "reflection" or r.random() < .43:
        disk = (x - r.uniform(-.9, .9))**2 + .62 * (y - r.uniform(-.9, .9))**2
        gradient += (r.uniform(52, 103) if kind == "reflection" else r.uniform(12, 57)) * np.exp(-3.4 * disk)
    board += gradient[:, :, None]
    result = Image.fromarray(np.clip(board, 0, 255).astype(np.uint8))
    if kind == "divider":
        x = r.randint(w // 3, w * 2 // 3)
        ImageDraw.Draw(result).line((x, 0, x, h), tint(r, 200), r.randint(9, 37))
    return result


def position(r, w, h, ratio, kind, exam, index):
    yaw = r.uniform(.51, .97) if kind == "steep" else r.uniform(0, .59)
    yaw *= r.choice((-1, 1))
    roll = r.uniform(-.21, .21) if exam else r.uniform(-.13, .13)
    pitch = r.uniform(-.28, .23)
    if kind in ("book", "plaque") and r.random() < .6:
        yaw = roll = pitch = 0
    distance = r.uniform(2.4, 5.9)
    q = []
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        z = -a * sin(yaw)
        u, v = a * cos(yaw), b * cos(pitch) / ratio - z * sin(pitch)
        f = distance + b * sin(pitch) / ratio + z * cos(pitch)
        q.append(((u * cos(roll) - v * sin(roll)) / f, (v * cos(roll) + u * sin(roll)) / f))
    q = np.asarray(q)
    low, high = q.min(0), q.max(0)
    width = {"distance": (.28, .47), "book": (.31, .65), "wide": (.63, .91),
             "pair": (.32, .423), "cut": (.55, .83), "plaque": (.3, .56)}.get(kind, (.46, .86))
    scale = min(w * r.uniform(*width) / (high[0] - low[0]), h * .70 / (high[1] - low[1]))
    cx = w * (.5 + r.uniform(-.09, .09) * min(1, 3 * (1 - scale * (high[0] - low[0]) / w)))
    cy = h * r.uniform(.366, .562)
    if kind == "pair":
        cx = (.25 + index / 2) * w
    elif kind == "cut":
        cx = scale * (high[0] - low[0]) * r.uniform(.18, .42)
    return (q - (high + low) / 2) * scale + (cx, cy)


def place(room, im, quad, r):
    edge = r.choice((0, 4, 7, 11, 17))
    w, h = im.size
    points = ((0, 0), (w, 0), (w, h), (0, h))
    a, b = [], []
    for (x, y), (u, v) in zip(quad, points):
        u += edge
        v += edge
        a.extend(((x, y, 1, 0, 0, 0, -u * x, -u * y), (0, 0, 0, x, y, 1, -v * x, -v * y)))
        b.extend((u, v))
    mapping = np.linalg.solve(a, b)
    border = Image.new("RGBA", (w + 2 * edge, h + 2 * edge), tint(r, r.choice((27, 64, 147, 212))))
    if edge > 5:
        ImageDraw.Draw(border).rectangle((1, 1, border.width - 2, border.height - 2), outline=tint(r, 107),
                                         width=edge // 3)
    border.paste(im, (edge, edge))
    warped = border.transform(room.size, Image.Transform.PERSPECTIVE, mapping, Image.Resampling.BILINEAR)
    room.paste(warped, (0, 0), warped.getchannel("A"))


def render(kind, seed, exam):
    r, rng = Random(seed), np.random.default_rng(seed)
    w, h = r.choice(((1092, 752), (1190, 672))) if exam else r.choice(((960, 640), (992, 558)))
    paper = kind == "book"
    room = Image.new("RGB", (w, h), tint(r, r.randint(213, 246) if paper else r.randint(112, 222), 11))
    d = ImageDraw.Draw(room)
    if paper:
        if r.random() < .8:
            for y in range(23, h, 25):
                d.text((26, y), "".join(r.choices(TEXT, k=12)), tint(r, 57), face("msyh.ttc", 18))
    else:
        for _ in range(r.randint(1, 5)):
            y = r.choice((r.randrange(h // 3), r.randrange(3 * h // 4, h)))
            d.line((0, y, w, y + r.randint(-60, 60)), tint(r, r.randint(46, 225)), r.randint(3, 21))
        for _ in range(r.randint(1, 6)):
            x = r.randrange(w)
            d.rectangle((x, r.randrange(h // 2), x + r.randint(12, 93), h), tint(r, r.randint(72, 204)))
        for x in range(-16, w, r.randint(111, 208)):
            d.rectangle((x, h * r.uniform(.79, .98), x + 118, h), tint(r, r.randint(47, 128), 33))
    for index in range(2 if kind == "pair" else 1):
        ratio = r.uniform(3.6, 5.4) if kind == "wide" else r.uniform(1.68, 3.47)
        if kind == "plaque":
            ratio = r.uniform(.74, 1.05)
        q = position(r, w, h, ratio, kind, exam, index)
        place(room, panel(r, rng, ratio, kind, exam), q, r)
    if not paper and r.random() < (.48 if exam else .27):
        x = r.randint(w // 4, 3 * w // 4)
        y = int(min(h * .82, q[:, 1].max() - r.uniform(0, .095) * h))
        d.ellipse((x - 39, y, x + 45, y + 114), tint(r, r.randint(23, 72)))
        d.ellipse((x - 91, y + 81, x + 94, h + 176), tint(r, r.randint(44, 157), 48))
    if kind == "blur":
        room = room.filter(ImageFilter.GaussianBlur(r.uniform(3.8, 6.5)))
    elif r.random() < .5:
        room = room.filter(ImageFilter.GaussianBlur(r.uniform(.33, 1.2)))
    noise = rng.standard_normal((h, w), np.float32) * r.uniform(1, 11)
    room = Image.fromarray(np.clip(np.asarray(room) + noise[:, :, None], 0, 255).astype(np.uint8))
    buf = BytesIO()
    room.save(buf, format="JPEG", quality=r.randint(54, 96))
    s = min(512 / w, (160000 / (w * h))**.5)
    kernel = Image.Resampling.LANCZOS if exam else r.choice((Image.Resampling.BILINEAR, Image.Resampling.BOX))
    out = Image.open(buf).resize((int(w * s), int(h * s)), kernel).convert("RGBA")
    # For fit only, describe the plane of *both* classes, including a
    # plausible but inappropriate framed crop such as an inset in a book.
    region = [dict(x=x / w, y=y / h) for x, y in q]
    truth = region if kind in POSITIVE else None
    meta = dict(width=out.width, height=out.height, seed=seed, kind=kind, truth=truth)
    return out, meta, region


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=SPLITS)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    base, count = SPLITS[args.split]
    kinds = POSITIVE + NEGATIVE
    with args.output.open("xb") as out:
        for i in range(count):
            for j, kind in enumerate(kinds):
                image, meta, region = render(kind, base + i * len(kinds) + j, args.split == "exam")
                if args.split == "fit" and kind != "cut":
                    meta["region"] = region
                header = json.dumps(dict(meta, split=args.split)).encode()
                body = zlib.compress(image.tobytes(), 1)
                out.write(struct.pack("<II", len(header), len(body)))
                out.write(header)
                out.write(body)
    print(args.split, len(kinds) * count, "scenes")


if __name__ == "__main__":
    main()
