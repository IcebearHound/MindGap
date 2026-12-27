"""Original stroke lettering, diagrams and lesson layouts. No font or asset files."""
from math import cos, pi, sin
from PIL import Image, ImageDraw

# Each pair of digits is x,y on an 8-unit em. Spaces lift the pen.
GLYPH = {
    " ": "", "A": "083068 1656", "B": "08004061534303 4365674808",
    "C": "6150200117074867", "D": "08004062664708", "E": "60000868 0454",
    "F": "080060 0454", "G": "61501001071758676434", "H": "0008 6068 0464",
    "I": "1060 3038 1858", "J": "105056470816", "K": "0008 600568",
    "L": "000868", "M": "0800346068", "N": "08006860", "O": "105061675818070110",
    "P": "08005061635404", "Q": "105061665818070110 4579", "R": "08005061635404 3468",
    "S": "615010010224556667581807", "T": "0060 3038", "U": "000718586760",
    "V": "003860", "W": "0018345860", "X": "0068 6008", "Y": "003438 6034",
    "Z": "00600868", "0": "105061675818070110", "1": "123038 1858",
    "2": "0210506163450868", "3": "011050615333536567481807",
    "4": "5058 500565", "5": "600003536467581807", "6": "5030120407185867541405",
    "7": "006018", "8": "105061635313010110 135364675818070413",
    "9": "63541403011050616748", "+": "0464 3137", "-": "0464", "=": "0262 0565",
    "(": "50122658", ")": "10525618", "/": "0860", ".": "3738", ":": "3233 3637",
    "?": "02105061633435 3738", "%": "0860 0010110100 5666675756",
    "x": "1368 6318", "y": "133763 633829", "t": "30374867 1363",
    "f": "61503129 0464", "a": "535778 5443231406284756",
    "b": "0008 06435467582807", "c": "632314174868",
    "m": "0308 05234348 45436368", "n": "0308 0533536468", "s": "6323142546675808",
    "v": "033863", "r": "1318 153363", "i": "3338 3031", "p": "0309 044354665707",
    "θ": "206071674808072220 1564", "²": "01104041310454", "π": "0262 2218 425668",
    "Δ": "08306808", "Σ": "6000340868", "°": "0020220200", "×": "1267 6217",
    "→": "0474 517457", "√": "0325385080", "∠": "700767", "∫": "805042372908",
    "光": "4044 1123 7163 0484 24261708 54578886",
    "学": "1022 3042 7052 04038384 256545484737 0787",
    "力": "403607 02726758", "几": "08212060677788",
    "何": "2003 1218 3181 717868 3353563633",
    "函": "11714346 2344 7355 2447 6655 03088883",
    "数": "2024 0123 4123 0242 2204 2233 0524341708 1638 505240 5282 727558 546788",
    "实": "4041 03028283 2334 1435 53461708 0686 5688",
    "验": "013113 1004444718 0635 41506282 5373 4556 5566 8577 4888",
    "分": "301203 506283 24646758 343618",
    "析": "2028 0242 2205 2235 80515538 5383 7378",
    "时": "0111370701 0414 3282 606858 3456",
    "间": "1021 0208 41818878 3353563633 3454",
    "向": "4022 08028288 3454563634",
    "量": "2060632320 2161 0484 2565672725 2656 4548 0888",
    "示": "2171 0383 434838 2517 6577",
    "例": "201208 0111 2151 313416 32533527 3445 6166 808878",
}


class Pen:
    def __init__(self, image, rng, rough):
        self.d = ImageDraw.Draw(image, "RGBA")
        self.r = rng
        self.rough = rough
        self.slant = rng.uniform(-.22, .02) if rough else 0
        self.weight = rng.uniform(.085, .126) if rough else .112

    def path(self, points, color, width=3):
        if self.rough:
            points = [(x+self.r.uniform(-1, 1), y+self.r.uniform(-1, 1)) for x, y in points]
        self.d.line(points, fill=color, width=width, joint="curve")

    def label(self, x, y, text, size, color, width=None):
        unit = size/8
        weight = width or max(2, round(size * self.weight))
        for letter in text:
            tilt = self.slant + self.r.uniform(-.04, .04) if self.rough else 0
            dy = self.r.uniform(-1.8, 1.8) if self.rough else 0
            for line in GLYPH[letter].split():
                pts = [(x+(int(a)+tilt*int(b))*unit, y+int(b)*unit+dy)
                       for a, b in zip(line[::2], line[1::2])]
                self.path(pts, color, weight)
            x += (10.8 if ord(letter) > 0x3000 else 8.7)*unit

    def circle(self, x, y, radius, color, width=3, solid=False):
        self.d.ellipse((x-radius, y-radius, x+radius, y+radius),
                       outline=color, width=width, fill=color if solid else None)


def plot(p, x, y, width, height, ink, accent, style):
    if style == 0:
        p.path([(x, y-height), (x, y+height)], ink)
        p.path([(x-9, y), (x+width, y)], ink)
        points = [(x+i*width/100, y-.81*height*sin(i*.11)) for i in range(101)]
        p.path(points, accent, 5)
        p.label(x+width-14, y+14, "x", 20, ink)
        p.label(x+7, y-height, "y", 20, ink)
    else:
        p.path([(x, y-height), (x, y+height), (x+width, y+height)], ink)
        values = ([.12, .47, .74, .9] if style == 3 else [.12, .29, .22, .46, .53, .62, .86, .91])
        points = [(x+(i+.55)*width/len(values), y+(1-2*v)*height) for i, v in enumerate(values)]
        if style in (1, 3):
            p.path(points, accent, 4)
            for xx, yy in points:
                p.circle(xx, yy, 5, accent, solid=True)
        else:
            for i, (xx, yy) in enumerate(points):
                p.d.rectangle((xx-width*.04, yy, xx+width*.04, y+height-2),
                              fill=accent if i in (2, 6, 7) else ink)


def hand(p, topic, inks, sparse):
    ink, hi, alt = inks
    p.label(47, 31, ["函数", "几何", "力学", "光学", "实验", "函数"][topic], 38, ink)
    p.path([(38, 89), (165, 87)], hi, 4)
    if topic == 0:
        p.label(225, 39, "y = f(x)", 28, ink)
        p.label(57, 137, "f(x) = a x² + b x + c", 23, ink)
        p.label(69, 215, "Δ = b² - 4 a c", 27, hi)
        p.path([(56, 258), (455, 257)], hi)
        if not sparse:
            p.label(76, 316, "x = -b / (2a)", 24, ink)
            p.label(66, 390, "f(0) = c", 24, alt)
        p.path([(547, 318), (948, 318)], ink)
        p.path([(698, 420), (696, 75), (688, 96)], ink)
        p.path([(572+i*3.6, 387-.11*(i-50)**2) for i in range(101)], hi, 5)
        p.label(882, 336, "x", 23, ink)
        p.label(722, 69, "y", 23, ink)
        p.circle(750, 388, 6, alt, solid=True)
    elif topic == 1:
        p.path([(80, 379), (198, 126), (486, 382), (80, 379)], ink, 4)
        p.path([(198, 126), (198, 382), (224, 382), (224, 356), (198, 356)], hi)
        for x, y, t in [(56, 390, "A"), (181, 95, "B"), (477, 394, "C"),
                        (176, 397, "D"), (225, 252, "H")]:
            p.label(x, y, t, 22, ink)
        p.label(520, 117, "Δ ABC", 31, ink)
        p.label(554, 199, "S = a H / 2", 29, hi)
        if not sparse:
            p.label(547, 290, "∠ ADB = 90°", 24, ink)
            p.label(551, 365, "a = AC", 26, alt)
    elif topic == 2:
        p.label(209, 34, "F = m a", 35, hi)
        if not sparse:
            p.label(599, 50, "v(0) = 0", 23, ink)
        p.label(52, 154, "v = a t", 29, ink)
        if not sparse:
            p.label(62, 247, "s = a t² / 2", 26, alt)
            p.label(54, 357, "Δ v = a Δ t", 28, ink)
        p.path([(518, 318), (950, 318)], ink, 5)
        for i in range(15):
            p.path([(532+i*28, 319), (515+i*28, 339)], ink, 2)
        p.path([(578, 307), (578, 195), (760, 196), (760, 307), (578, 307)], ink, 4)
        p.label(645, 230, "m", 28, ink)
        p.path([(760, 246), (938, 245), (916, 231), (938, 245), (916, 258)], hi, 4)
        p.label(850, 194, "F", 26, hi)
    elif topic == 3:
        p.path([(67, 242), (933, 242)], ink, 4)
        for y in range(42, 430, 23):
            p.path([(498, y), (498, y+11)], alt, 2)
        p.path([(219, 66), (498, 242), (773, 61)], hi, 5)
        p.path([(496, 243), (618, 414)], hi, 5)
        p.d.arc((401, 145, 595, 339), 211, 327, fill=ink, width=3)
        p.label(361, 92, "θ1", 21, ink)
        p.label(570, 92, "θ2", 21, ink)
        if not sparse:
            p.label(102, 306, "θ1 = θ2", 32, ink)
            p.label(90, 393, "n = c / v", 24, alt)
            p.label(720, 308, "n2", 29, ink)
    elif topic == 4:
        p.label(228, 37, "T / t", 29, hi)
        for x in (58, 174, 289, 404):
            p.path([(x, 134), (x, 419)], ink, 2)
        for y in range(134, 422, 57):
            p.path([(58, y), (404, y)], ink, 2)
        for i, row in enumerate([("N", "t", "T"), ("1", "0", "22"), ("2", "5", "31"),
                                 ("3", "10", "38"), ("4", "15", "42")]):
            for j, s in enumerate(row):
                p.label(87+j*117, 149+i*57, s, 21, hi if i == 0 else ink)
        plot(p, 500, 256, 425, 143, ink, alt, 3)
    else:
        p.label(217, 38, "y = A sin(x)", 27, hi)
        plot(p, 84, 259, 840, 121, ink, ink, 0)
        if not sparse:
            p.label(159, 409, "T = 2 π", 25, hi)
            p.label(683, 412, "f = 1 / T", 24, alt)


def slide(p, layout, inks, bg):
    ink, accent, alt = inks
    box = p.d.rectangle
    if layout == 0:
        box((0, 0, 1000, 105), fill=accent)
        p.label(46, 29, "实验  /  分析", 38, bg)
        p.label(797, 47, "LAB 03", 20, bg)
        p.label(62, 162, "T / t", 33, ink)
        p.label(60, 243, "22 → 42", 34, accent)
        p.label(64, 361, "Δ T = 20", 24, ink)
        plot(p, 466, 282, 462, 137, ink, alt, 1)
    elif layout == 1:
        p.label(56, 39, "函数  /  例", 32, ink)
        box((52, 107, 943, 111), fill=accent)
        for j, name in enumerate(("A", "B", "C")):
            x = 83+j*307
            p.circle(x+95, 191, 38, accent, solid=True)
            p.label(x+81, 176, name, 29, bg)
            plot(p, x, 341, 215, 70, ink, alt, j)
    elif layout == 2:
        p.label(71, 61, "时间", 44, ink)
        p.label(72, 173, "24 H", 51, accent)
        p.label(77, 330, "DAY  01", 22, ink)
        start = -90
        for size, color in [(219, accent), (85, alt), (56, ink)]:
            p.d.arc((554, 75, 876, 397), start, start+size-4, fill=color, width=55)
            start += size
        p.label(645, 216, "61%", 41, ink)
    elif layout == 3:
        box((0, 0, 370, 480), fill=ink)
        p.label(46, 117, "向量", 52, bg)
        p.label(49, 255, "A + B", 31, bg)
        p.path([(475, 361), (789, 361), (930, 99), (621, 99), (475, 361)], accent, 7)
        p.path([(475, 361), (930, 99), (903, 103), (930, 99), (912, 125)], alt, 8)
        p.label(589, 380, "A", 27, ink)
        p.label(469, 208, "B", 27, ink)
    else:
        p.label(64, 50, "示例   05", 31, accent)
        p.label(71, 142, "WAVE", 41, ink)
        p.label(69, 282, "y = A sin(x)", 24, ink)
        p.label(67, 377, "T = 2 π", 24, alt)
        plot(p, 465, 239, 462, 156, ink, accent, 0)


def content(rng, medium, topic, palette, sparse=False):
    background, *inks = palette
    page = Image.new("RGB", (1000, 480), background)
    pen = Pen(page, rng, medium != "slide")
    if topic >= 0:
        if medium == "slide":
            slide(pen, topic, inks, background)
        else:
            hand(pen, topic, inks, sparse)
    return page
