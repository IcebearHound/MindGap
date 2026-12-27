"""Render synthetic classroom fixtures to images/, inputs.json and truth.json."""
import argparse
import json
import os
from pathlib import Path
from random import Random

for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[name] = "1"

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .lesson import content
from .scenes import SCENES
from score import area, quad


ROOT = Path(__file__).resolve().parent
SEED = 843071
CHALK = {
    "teal": ("#25474b", "#f4edde", "#f3bf74", "#96e3d2"),
    "green": ("#2f5444", "#e9eadd", "#f4d97e", "#f8b6af"),
    "slate": ("#3d4143", "#f5efe2", "#94e0f5", "#f4c989"),
}
MARKER = {
    "ivory": ("#eeeae0", "#192831", "#244a85", "#a6342b"),
    "enamel": ("#ebeff2", "#153f7c", "#aa3929", "#151e29"),
    "glass": ("#cbdcdd", "#233344", "#205147", "#a7214f"),
}
PROJECTED = {
    "paper": ("#ebece6", "#202c3f", "#296792", "#c67b38"),
    "cloud": ("#dce5ec", "#2e4156", "#367678", "#954622"),
    "sand": ("#eadfc6", "#463954", "#a13e4b", "#367479"),
    "navy": ("#18243e", "#e0dfd5", "#63c8d1", "#e9b866"),
    "night": ("#162a29", "#eeeeea", "#e5ba82", "#8fc7b3"),
}


def project(matrix, x, y):
    v = matrix @ np.array([x, y, 1.0])
    return (v[0]/v[2], v[1]/v[2])


def corners(l, t, r, b):
    return [(l, t), (r, t), (r, b), (l, b)]


def camera(view):
    """A single pinhole homography for the wall, all trims, and labelled surfaces."""
    w, h, yaw, pitch, roll = view
    a = np.deg2rad(roll)
    s, c = np.sin(a), np.cos(a)
    move = np.array([[1, 0, w/2], [0, 1, h/2], [0, 0, 1]])
    transform = move @ np.array([[c, -s, 0], [s, c, 0], [yaw/w, pitch/h, 1]]) @ np.linalg.inv(move)
    inverse = np.linalg.inv(transform)
    visible = [project(inverse, x, y) for x, y in corners(0, 0, w, h)]
    x0, y0 = np.floor(np.min(visible, axis=0)).astype(int) - 5
    x1, y1 = np.ceil(np.max(visible, axis=0)).astype(int) + 5
    back = np.array([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]]) @ inverse
    coefficients = (back/back[2, 2]).flatten()[:8]
    return transform, coefficients, int(x0), int(y0), (int(x1-x0), int(y1-y0))


def bounds(view, face):
    width = int(round(view.w*face.width))
    height = int(round(width/face.aspect))
    l, t = round(view.w*face.x-width/2), round(view.h*face.y-height/2)
    return l, t, l+width, t+height


def geometry(scene):
    view = scene.view
    matrix, coeff, x, y, size = camera(view)
    rects = [bounds(view, f) for f in scene.faces]
    polygons = []
    for rect in rects:
        points = [project(matrix, *p) for p in corners(*rect)]
        polygons.append([[round(float(u/view.w), 7), round(float(v/view.h), 7)]
                         for u, v in points])
    nonblank = [p for p, f in zip(polygons, scene.faces) if f.topic >= 0]
    row = {"group": scene.group, "size": [view.w, view.h], "expect": "unclear"}
    if scene.group == "partial":
        assert len(nonblank) == 1 and any(min(p) < -.03 or max(p) > 1.03 for p in nonblank[0])
    else:
        for p in polygons:
            quad(p)
            assert all(.01 < n < .99 for point in p for n in point)
        if scene.group in ("regular", "difficult"):
            assert len(nonblank) == 1
            row.update(expect="board", corners=nonblank[0])
        elif scene.group == "multiple":
            assert len(nonblank) == 2 and .65 < area(nonblank[0])/area(nonblank[1]) < 1/.65
            row.update(expect="several")
        else:
            assert not nonblank
    local = [(l-x, t-y, r-x, b-y) for l, t, r, b in rects]
    return row, polygons, coeff, local, (-x, -y), size


def pigment(rgb, exposure):
    return tuple(max(0, min(255, int(n*exposure))) for n in rgb)


def room(canvas, origin, rects, scene, rng):
    draw = ImageDraw.Draw(canvas, "RGBA")
    box, line = draw.rectangle, draw.line
    width, height = canvas.size
    x, y = origin
    w, h = scene.view.w, scene.view.h
    room_type = scene.setting
    tone = {
        "lab": (217, 216, 208), "hall": (136, 129, 120), "atrium": (202, 214, 215),
        "studio": (102, 112, 116), "timber": (186, 163, 135)
    }.get(room_type, (209, 204, 192))
    sky = min([y+rng.uniform(.08, .204)*h]+[t-.075*h for l, t, r, b in rects])
    floor = max([y+.772*h]+[b+.107*h for l, t, r, b in rects])
    box((0, 0, width, height), fill=tone)
    step = max(23, round(w*(.049 if room_type == "timber" else .137)))
    for a in range(0, width, step):
        box((a, sky, a+step, floor), fill=pigment(tone, rng.uniform(.96, 1.04)))
        line((a, sky, a, floor), fill=(25, 28, 29, 30), width=2)
        if room_type == "timber":
            for _ in range(12):
                u = rng.randint(a, a+step)
                line((u, sky, u, floor), fill=(55, 38, 29, rng.randrange(2, 10)), width=2)
    if room_type in ("atrium", "lab", "door", "window"):
        rail = sky+(floor-sky)*.76
        box((0, rail, width, floor), fill=pigment(tone, .76))
        line((0, rail, width, rail), fill="#797971", width=6)
    if sky > 0:
        box((0, 0, width, sky), fill=pigment(tone, .88))
        for i in range(-4, 5):
            u = x+w*(.5+i*.21)
            line((u, sky, u+i*sky*.15, 0), fill="#948b80", width=2)
        for v in range(int(sky)-int(h*.14), 0, -int(h*.115)):
            line((0, v, width, v), fill="#938a80", width=2)
        lamp_count = rng.randint(1, 3)
        hw = w*.29/lamp_count
        for i in range(lamp_count):
            u = x+w*(i+.5)/lamp_count
            box((u-hw-6, sky-.09*h, u+hw+6, sky-.052*h), fill="#9d9a8d")
            box((u-hw, sky-.083*h, u+hw, sky-.057*h), fill="#fffeec")
            if room_type in ("hall", "lab"):
                line((u-hw, sky-.07*h, u+hw, sky-.07*h), fill="#c8c5b9", width=2)
        line((0, sky, width, sky), fill=pigment(tone, .62), width=11)
        line((0, sky+6, width, sky+6), fill=pigment(tone, 1.15), width=3)
    if floor < height:
        box((0, floor, width, height), fill=pigment(tone, .6))
        box((0, floor-.024*h, width, floor), fill="#565048")
        for i in range(-5, 6):
            u = x+w*(.5+i*.16)
            line((u, floor, u+i*.34*(height-floor), height), fill=(50, 42, 31, 81), width=2)
        line((0, floor+.105*h, width, floor+.105*h), fill=(50, 42, 31, 73), width=3)

    for side, gap in [(0, min([l for l, t, r, b in rects]+[x+w/2])-x),
                      (1, x+w-max([r for l, t, r, b in rects]+[x+w/2]))]:
        if room_type == "hall":
            curtain = int(min(w*.145, max(w*.033, gap*.54)))
            for u in range(curtain):
                xx = x+w-u if side else x+u
                line((xx, sky, xx, floor), fill=pigment((93, 50, 47), .85+.29*np.sin(u*.21)))
        if gap < w*.123:
            continue
        center = x+w*.061 if not side else x+w*.933
        top = sky+h*.058
        if not side and gap > w*.185 and room_type not in ("door", "window", "picture", "shelves", "hall"):
            # Narrow sidelight with partial blinds.
            l, r = x-.06*w, x+gap*.68
            box((l, top, r, floor-.135*h), fill="#efede2", outline="#61696a", width=9)
            box((l, top+16, r-16, floor-.135*h-16), fill="#bdcfd8")
            for v in range(int(top+18), int(floor-.135*h-19), 17):
                line((l, v, r-16, v), fill="#a6b5b5", width=3)
        elif side and rng.random() > .46:
            # Analog clock with minute ticks.
            radius = int(min(w, h)*.039)
            c = top+radius
            draw.ellipse((center-radius, c-radius, center+radius, c+radius),
                         fill="#dedad0", outline="#343839", width=4)
            for angle in np.arange(12)*np.pi/6:
                dx, dy = radius*np.cos(angle), radius*np.sin(angle)
                line((center+dx*.73, c+dy*.73, center+dx*.87, c+dy*.87), fill="#303233", width=2)
            line((center+radius*.51, c+radius*.22, center, c, center-radius*.22, c-radius*.6),
                 fill="#303233", width=2)
        else:
            radius = int(min(w, h)*.032)
            box((center-radius, top, center+radius, top+radius*3), fill="#353539")
            for c in [top+.72*radius, top+2*radius]:
                d = .60*radius
                draw.ellipse((center-d, c-d, center+d, c+d), fill="#222428", outline="#505052", width=2)
    if not rects:
        distractor(draw, scene.setting, x, y, w, h, floor, rng)


def distractor(draw, kind, x, y, w, h, floor, rng):
    box, line = draw.rectangle, draw.line
    l, r, t, b = x+w*.215, x+w*.831, y+h*.26, y+h*.694
    if kind == "window":
        box((l-14, t-14, r+14, b+14), fill="#4c5456", outline="#e7e2d6", width=6)
        box((l, t, r, b), fill="#bfd4e2")
        for i in range(14):
            xx = rng.uniform(l, r-.08*w)
            c = rng.uniform(b-.22*h, b-.06*h)
            box((xx, c, xx+.08*w, b), fill=rng.choice(["#b2bcb6", "#b9bcb6", "#9da8a7"]))
            for j in range(4):
                line((xx+8, c+9+j*18, xx+.08*w-8, c+9+j*18), fill="#9da7ad", width=6)
        for i in (1, 2):
            xx = l+(r-l)*i/3
            line((xx, t, xx, b), fill="#525d64", width=14)
        line((l, t+.13*h, r, t+.13*h), fill="#525d64", width=13)
    elif kind == "door":
        box((l, t-.025*h, r, floor), fill="#6a4c35", outline="#39352e", width=14)
        box((l+24, t, r-24, floor-8), fill="#a87e57")
        box((l+85, t+43, r-85, t+.16*h), fill="#adc0bf", outline="#514134", width=9)
        line((r-56, floor-.21*h, r-127, floor-.21*h), fill="#dedbd2", width=10)
        for i in range(5):
            line((l+119, floor-42-i*13, r-112, floor-42-i*13), fill="#5f4c3e", width=6)
    elif kind == "picture":
        box((l-40, t-40, r+40, b+40), fill="#dfd9cd", outline="#483a31", width=19)
        box((l, t, r, b), fill="#c7d7da")
        draw.ellipse((r-160, t+40, r-87, t+113), fill="#d88752")
        for k, color in enumerate(["#889eaa", "#688389", "#415b5a"]):
            draw.polygon([(l, b), (l, b-115+k*40), (l+144, t+60+k*95),
                          (l+304, b-158+k*68), (r-130, b-218+k*71),
                          (r, b-148+k*48), (r, b)], fill=color)
    elif kind == "shelves":
        box((l-16, t-18, r+21, b+18), fill="#493e32", outline="#977959", width=17)
        for i in range(3):
            v = t+(b-t)*(i+1)/3
            xx = l
            while xx < r-35:
                wide = rng.randint(11, 34)
                color = rng.choice(["#aa523c", "#dcdfd5", "#848c74", "#ac8850", "#486175"])
                box((xx, v-rng.uniform(54, 105), xx+wide, v-7), fill=color)
                line((xx+2, v-24, xx+wide-2, v-24), fill="#b8ada0", width=3)
                xx += wide+rng.randint(1, 5)
            line((l, v, r, v), fill="#997452", width=12)


def texture(size, rng, scale):
    w, h = size
    pixels = rng.integers(0, 256, (max(2, h//scale), max(2, w//scale)), dtype=np.uint8)
    return Image.fromarray(pixels).resize(size, Image.Resampling.BICUBIC)


def face_image(face, size, scene, rng, pixels):
    medium, palette = (("chalk", CHALK) if face.material in CHALK else
                       ("marker", MARKER) if face.material in MARKER else ("slide", PROJECTED))
    page = content(rng, medium, face.topic, palette[face.material],
                   sparse=scene.group == "difficult")
    if medium != "slide":
        # Diffuse erased strokes and granular pigment.
        roller = ImageDraw.Draw(page, "RGBA")
        for _ in range(53):
            x, y = rng.randint(-70, 925), rng.randint(0, 480)
            roller.line((x, y, x+rng.randint(40, 305), y+rng.randint(-24, 24)),
                        fill=(232, 229, 209, rng.randint(2, 9)) if medium == "chalk"
                        else (48, 56, 85, rng.randint(1, 4)), width=rng.randint(4, 35))
        if medium == "chalk":
            base = Image.new("RGB", page.size, palette[face.material][0])
            page = Image.composite(base, page, texture(page.size, pixels, 1).point(lambda n: n*.25))
    page = page.resize(size, Image.Resampling.LANCZOS)
    w, h = size
    a, b = np.linspace(0, 1, w, dtype="f")[None, :], np.linspace(0, 1, h, dtype="f")[:, None]
    if medium == "slide":
        shade = 1.01 - .27*((a-.49)**2+(b-.46)**2)
        bloom = 10 if face.trim == "bare" else 4
    else:
        shade = 1 + rng.uniform(-.17, .17)*(a-.5) + rng.uniform(-.12, .07)*(b-.5)
        bloom = 0
    if scene.light == "glare" or (medium == "marker" and scene.light == "sun"):
        cx, cy = rng.uniform(.12, .88), rng.uniform(.18, .61)
        bloom = bloom + np.exp(-((a-cx)**2/.024+(b-cy)**2/.079)) * (103 if medium == "chalk" else 72)
    strength = .00015 if medium == "slide" else .00041
    shade = shade + (np.asarray(texture(size, pixels, 57), dtype="f")-128)*strength
    result = (np.asarray(page, dtype="f")*shade[..., None] + np.asarray(bloom)[..., None])
    return Image.fromarray(result.clip(0, 255).astype("uint8"))


def mount(image, face, bounds, scene, rng, pixels):
    l, t, r, b = bounds
    w, h = r-l, b-t
    trim = face.trim
    if trim != "bare":
        d = ImageDraw.Draw(image, "RGBA")
        frame = max(3, round(.024*w if trim == "oak" else .016*w))
        if trim == "thin":
            frame = 3
        colors = {"alloy": "#a4aaac", "black": "#37373a", "oak": "#856345",
                  "screen": "#2a2b2c", "display": "#202126", "thin": "#c5c6c0"}
        for n, alpha in [(16, 10), (10, 22), (5, 42)]:
            d.rectangle((l-frame-n//3, t-frame, r+frame+n, b+frame+n), fill=(20, 19, 15, alpha))
        d.rectangle((l-frame, t-frame, r+frame, b+frame), fill=colors[trim],
                    outline="#41423e" if trim != "thin" else "#aaaba7", width=2)
        d.rectangle((l-2, t-2, r+2, b+2), outline="#55544e", width=2)
        if trim == "screen":
            d.rectangle((l-frame-9, t-frame-15, r+frame+9, t-frame-1), fill="#c7c6bc")
            d.line((l-frame-9, b+frame, r+frame+9, b+frame), fill="#303032", width=6)
        elif trim == "display":
            d.ellipse((r-18, b+4, r-14, b+8), fill="#64bd95")
            d.line((l+31, b+frame, l+31, b+frame+h*.19), fill="#2a2929", width=4)
        else:
            if trim == "alloy":
                d.line((l-frame, t-frame+2, r+frame, t-frame+2), fill="#ebebdc", width=3)
            for xx, yy in corners(l-frame/2, t-frame/2, r+frame/2, b+frame/2):
                d.ellipse((xx-2, yy-2, xx+2, yy+2), fill="#3e423f")
            d.rectangle((l-9, b+frame-4, r+9, b+frame+6), fill="#8e9290", outline="#474843")
            d.rectangle((l+w*.72, b-2, l+w*.81, b+frame-5), fill="#525559")
            for i in range(3):
                xx = l+w*(.18+i*.08)
                d.line((xx, b+frame-7, xx+w*.054, b+frame-7), fill="#deded4", width=4)
    image.paste(face_image(face, (w, h), scene, rng, pixels), (l, t))


def foreground(photo, lowest, scene, rng):
    w, h = photo.size
    draw = ImageDraw.Draw(photo, "RGBA")
    base = max(lowest+.045, rng.uniform(.70, .83))*h
    if base > .96*h:
        return
    x = rng.choice([-.04, .07, .59, .75])*w
    u = w*rng.uniform(.22, .37)
    wood = rng.choice([(118, 87, 59), (154, 116, 78), (85, 84, 77)])
    draw.rectangle((x, base+7, x+u, h), fill=wood)
    draw.rectangle((x+13, base+28, x+u-14, h), outline=pigment(wood, .78), width=6)
    draw.polygon([(x+9, base), (x+u-10, base), (x+u+12, base+20), (x-12, base+20)],
                 fill=pigment(wood, 1.23))
    draw.line((x-12, base+20, x+u+12, base+20), fill=pigment(wood, .65), width=6)
    for i, color in enumerate(["#414d53", "#dad6c7", "#935c40", "#dbd9ce"]):
        draw.line((x+17+i, base+7-i*5, x+u*.46+i, base+7-i*5), fill=color, width=5)
    if rng.random() > .55 and base-lowest*h > 61:
        # Water bottle on the lectern, kept clear of the target.
        c = x+u*.79
        draw.rounded_rectangle((c-11, base-40, c+11, base+6), radius=4, fill="#7d989b")
        draw.rectangle((c-11, base-30, c+11, base-14), fill="#d6dad7")
        draw.rectangle((c-6, base-49, c+6, base-40), fill="#324550")
        draw.line((c-8, base-36, c-8, base+2), fill=(255, 255, 255, 115), width=2)
    if lowest > .86 or rng.random() < .17:
        return
    # Sloping rows of seats and desks at a different depth than the wall.
    pitch = rng.uniform(.27, .48)*w
    shift = rng.uniform(-.25, .06)*w
    start = max(lowest+.04, rng.uniform(.834, .944))
    seating = {"hall": (96, 67, 60), "lab": (94, 107, 112), "timber": (98, 99, 91)}
    color = seating.get(scene.setting, (76, 87, 90))
    for i in range(2 if h > w else 1):
        for j in range(-1, 6):
            xx = shift + j*pitch-i*.19*w
            yy = (start+i*.085)*h+(xx-w/2)*scene.view.roll*.01
            yy = max(yy, (lowest+.026)*h)
            if yy > h or xx > w or xx+pitch < 0:
                continue
            if scene.setting != "hall":
                draw.polygon([(xx+14, yy), (xx+.91*pitch, yy),
                              (xx+.96*pitch, yy+24), (xx, yy+24)], fill="#bf986f")
                draw.rectangle((xx, yy+24, xx+.96*pitch, yy+32), fill="#705443")
                for v in [xx+26, xx+.89*pitch]:
                    draw.rectangle((v, yy+32, v+10, h+45), fill="#5e554c")
                yy += 21
            chair = pigment(color, rng.uniform(.89, 1.17))
            left, right = xx+.154*pitch, xx+.846*pitch
            draw.rounded_rectangle((left, yy, right, yy+250), radius=22,
                                   fill=chair, outline=pigment(chair, .67), width=5)
            draw.line((left+20, yy+6, right-20, yy+6), fill=pigment(chair, 1.2), width=2)
            if scene.setting != "hall":
                draw.rounded_rectangle((left+.2*pitch, yy+19, right-.2*pitch, yy+36),
                                       radius=8, fill=pigment(chair, .42))


def sensor(image, scene, rng, pixels):
    width, height = image.size
    focus = rng.uniform(.45, 1.05)
    if scene.group == "difficult":
        focus += .42
    frame = np.asarray(image.filter(ImageFilter.GaussianBlur(focus)), dtype="f")
    x = np.linspace(-.5, .5, width, dtype="f")[None, :]
    y = np.linspace(-.5, .5, height, dtype="f")[:, None]
    gain = {
        "warm": (1.076, 1.005, .919), "overcast": (.986, .998, 1.027),
        "dim": (.933, .947, .976), "sun": (1.060, 1.021, .961),
        "left": (1.017, .998, .962), "glare": (1.02, .996, .989),
    }[scene.light]
    field = (1 + rng.uniform(-.14, .05)*y - .39*(x*x+y*y))
    if scene.light == "sun":
        field += .105*np.tanh(19*(x-.39*y-.19))
    if scene.light == "left":
        field -= .40*x
    field += (np.asarray(texture(image.size, pixels, 86), dtype="f")-128)*.00041
    frame *= field[..., None]
    frame *= np.array(gain, dtype="f")
    noise = rng.uniform(2.4, 4.7) if scene.light != "dim" else 6.3
    frame += pixels.standard_normal(field.shape, dtype="f")[..., None]*noise
    frame += pixels.standard_normal(frame.shape, dtype="f")*1.63
    return Image.fromarray(frame.clip(0, 255).astype("uint8"))


def render(scene, index):
    rng = Random(SEED+index)
    pixels = np.random.default_rng(SEED+index)
    row, polygons, coeff, rects, origin, size = geometry(scene)
    w, h = row["size"]
    if scene.group == "page":
        count = 3 if h > w else 1
        image = Image.new("RGB", (w, h), "#f1efe7")
        for j in range(count):
            page = content(rng, "marker", (index+j)%6, ("#f1efe7", "#263340", "#26518b", "#b65342"))
            image.paste(page.resize((w, h//count), Image.Resampling.LANCZOS), (0, j*(h//count)))
    else:
        wall = Image.new("RGB", size)
        room(wall, origin, rects, scene, rng)
        if scene.light == "dim":
            wall = wall.point(lambda n: n*.55)
        for face, rect in zip(scene.faces, rects):
            mount(wall, face, rect, scene, rng, pixels)
        image = wall.transform((w, h), Image.Transform.PERSPECTIVE, coeff, Image.Resampling.BICUBIC)
        lowest = max([.57]+[p[1] for poly in polygons for p in poly])
        foreground(image, lowest, scene, rng)
    return sensor(image, scene, rng, pixels), row, rng.randint(77, 95)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT)
    parser.add_argument("--review", action="store_true", help="also create local review sheets")
    args = parser.parse_args()
    images = args.out / "images"
    images.mkdir(parents=True, exist_ok=True)
    rng = Random(SEED)
    names = [f"{rng.getrandbits(48):012x}.jpg" for _ in SCENES]
    assert len(set(names)) == len(SCENES)
    truth = {}
    for i, (name, scene) in enumerate(zip(names, SCENES)):
        image, truth[name], quality = render(scene, i)
        image.save(images / name, quality=quality)
        if args.review:
            slot = i % 12
            if not slot:
                sheet = Image.new("RGB", (1440, 1280), "#161819")
            with Image.open(images / name) as jpg:
                jpg.thumbnail((470, 312), Image.Resampling.LANCZOS)
                sheet.paste(jpg, ((slot%3)*480+(480-jpg.width)//2, (slot//3)*320+(320-jpg.height)//2))
            if slot == 11 or i == len(SCENES)-1:
                sheet.save(args.out / f"review-{i//12+1}.jpg", quality=92)
    rng.shuffle(names)
    for path, data in [("inputs.json", names), ("truth.json", truth)]:
        dest = args.out / path
        if dest.exists():
            if json.loads(dest.read_text(encoding="utf-8")) != data:
                parser.error(f"existing {dest} differs from generated labels; use --out for new data")
        else:
            dest.write_text(json.dumps(data, sort_keys=True, indent=2)+"\n",
                            encoding="utf-8", newline="\n")
    print(f"Generated {len(truth)} classroom fixtures.")


if __name__ == "__main__":
    main()
