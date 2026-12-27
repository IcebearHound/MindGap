"""Predeclared scene geometry. All centres and widths are relative to the unwarped view."""
from typing import NamedTuple


class View(NamedTuple):
    w: int
    h: int
    yaw: float     # depth gradient per width
    pitch: float   # depth gradient per height
    roll: float    # degrees clockwise


class Surface(NamedTuple):
    material: str
    topic: int     # negative is blank
    x: float
    y: float
    width: float
    aspect: float
    trim: str = "alloy"


class Scene(NamedTuple):
    group: str
    view: View
    setting: str
    light: str
    faces: tuple[Surface, ...] = ()


V, B, S = View, Surface, Scene

SCENES = [
    S("regular", V(1280, 900, .17, -.08, -1), "timber", "sun",
      (B("green", 0, .48, .48, .76, 2.28),)),
    S("regular", V(1152, 864, -.08, .12, 2), "lab", "overcast",
      (B("slate", 1, .51, .44, .81, 1.96, "oak"),)),
    S("regular", V(1280, 720, -.11, -.09, 0), "hall", "left",
      (B("teal", 2, .46, .45, .72, 2.25),)),
    S("regular", V(900, 1200, .09, -.04, -2), "lab", "sun",
      (B("green", 3, .5, .45, .82, 1.72),)),
    S("regular", V(1200, 900, -.20, .09, 1), "timber", "warm",
      (B("teal", 4, .49, .53, .73, 2.12, "oak"),)),
    S("regular", V(1088, 816, .11, .04, -1), "atrium", "overcast",
      (B("slate", 5, .53, .49, .59, 1.73),)),

    S("regular", V(1248, 832, .05, -.08, 1), "hall", "sun",
      (B("enamel", 4, .44, .47, .67, 1.93, "black"),)),
    S("regular", V(1280, 960, -.16, -.08, -1), "timber", "warm",
      (B("ivory", 0, .56, .49, .65, 1.69),)),
    S("regular", V(768, 1152, -.10, -.10, 1), "hall", "left",
      (B("glass", 1, .51, .42, .81, 1.52, "black"),)),
    S("regular", V(1152, 864, .10, .10, 3), "atrium", "overcast",
      (B("enamel", 2, .47, .5, .74, 2.12, "oak"),)),
    S("regular", V(1216, 836, -.04, -.06, 0), "studio", "warm",
      (B("ivory", 3, .51, .48, .81, 2.02, "black"),)),
    S("regular", V(1280, 820, .16, -.12, -1), "timber", "sun",
      (B("glass", 5, .49, .49, .71, 1.86),)),

    S("regular", V(1280, 800, -.10, -.13, -2), "hall", "dim",
      (B("paper", 0, .53, .47, .68, 1.78, "screen"),)),
    S("regular", V(1248, 936, .11, .08, 2), "lab", "overcast",
      (B("navy", 1, .50, .45, .72, 1.78, "display"),)),
    S("regular", V(1280, 960, -.07, .13, 0), "studio", "warm",
      (B("cloud", 2, .49, .44, .74, 1.78, "screen"),)),
    S("regular", V(810, 1200, -.15, -.06, 1), "timber", "dim",
      (B("sand", 3, .50, .40, .79, 1.6, "display"),)),
    S("regular", V(1056, 792, .19, -.08, 1), "atrium", "sun",
      (B("night", 4, .53, .48, .67, 1.82, "display"),)),
    S("regular", V(1296, 864, .03, -.03, -1), "hall", "dim",
      (B("cloud", 1, .49, .47, .80, 1.78, "bare"),)),

    S("difficult", V(1248, 936, -.34, .13, -3), "lab", "glare",
      (B("green", 3, .39, .50, .60, 1.62, "oak"),)),
    S("difficult", V(1280, 768, .16, .03, 4), "studio", "dim",
      (B("slate", 1, .54, .41, .58, 2.05, "black"),)),
    S("difficult", V(720, 1280, .08, -.08, 1), "atrium", "left",
      (B("teal", 0, .56, .39, .49, 1.79),)),
    S("difficult", V(1200, 900, -.05, -.13, -2), "hall", "overcast",
      (B("green", -1, .24, .43, .40, 1.53), B("green", 2, .70, .43, .42, 1.6))),
    S("difficult", V(1152, 864, -.14, -.06, 2), "lab", "sun",
      (B("ivory", 5, .49, .5, .76, 1.95, "thin"),)),
    S("difficult", V(1280, 848, .33, -.12, 3), "timber", "glare",
      (B("glass", 2, .58, .44, .67, 2.16, "black"),)),
    S("difficult", V(768, 1176, -.19, .12, 3), "atrium", "overcast",
      (B("enamel", 1, .43, .48, .65, 1.39),)),
    S("difficult", V(1280, 720, -.12, -.06, -1), "studio", "warm",
      (B("enamel", 4, .31, .49, .49, 1.7), B("enamel", -1, .77, .49, .36, 1.25))),
    S("difficult", V(1176, 882, .23, -.15, 3), "lab", "overcast",
      (B("paper", 4, .58, .54, .61, 1.78, "bare"),)),
    S("difficult", V(1280, 864, -.24, -.14, -3), "studio", "dim",
      (B("night", 2, .46, .50, .67, 1.78, "display"),)),
    S("difficult", V(864, 1296, .10, -.10, 1), "hall", "dim",
      (B("cloud", 3, .45, .42, .56, 1.77, "screen"),)),
    S("difficult", V(1280, 856, -.29, -.14, 4), "timber", "glare",
      (B("navy", 0, .40, .45, .65, 1.64, "display"),)),

    S("multiple", V(1280, 832, -.02, -.11, 2), "lab", "overcast",
      (B("green", 1, .27, .46, .4, 1.64), B("green", 5, .72, .46, .4, 1.64))),
    S("multiple", V(816, 1224, -.08, .08, -1), "timber", "warm",
      (B("ivory", 2, .49, .27, .74, 1.81), B("ivory", 3, .49, .60, .74, 1.81))),
    S("multiple", V(1232, 816, .06, -.04, 0), "studio", "left",
      (B("enamel", 0, .26, .47, .39, 1.52), B("paper", 2, .71, .46, .42, 1.68, "screen"))),
    S("multiple", V(1272, 768, -.12, -.03, 1), "atrium", "sun",
      (B("slate", 4, .25, .48, .39, 1.68), B("glass", 1, .71, .48, .42, 1.8))),
    S("multiple", V(1200, 900, .10, .04, -1), "hall", "dim",
      (B("cloud", 3, .26, .47, .38, 1.78, "display"),
       B("cloud", 0, .72, .47, .40, 1.78, "display"))),

    S("partial", V(1216, 912, .07, -.05, 1), "lab", "warm",
      (B("teal", 0, .31, .51, .87, 2.12),)),
    S("partial", V(1280, 720, -.09, .09, -2), "hall", "overcast",
      (B("enamel", 3, .5, .40, .77, 1.68),)),
    S("partial", V(800, 1200, .12, .05, 4), "timber", "dim",
      (B("paper", 1, .68, .47, .97, 1.78, "screen"),)),
    S("blank", V(1296, 864, .12, -.09, -1), "timber", "left",
      (B("slate", -1, .52, .45, .72, 2.0),)),
    S("blank", V(1248, 936, -.08, -.11, 1), "atrium", "sun",
      (B("glass", -1, .43, .50, .65, 1.57, "black"),)),
    S("blank", V(816, 1224, .11, -.13, 2), "hall", "dim",
      (B("paper", -1, .50, .40, .81, 1.78, "screen"),)),
    S("no_board", V(1248, 936, .11, -.09, 2), "window", "sun"),
    S("no_board", V(864, 1296, -.18, -.11, 1), "door", "overcast"),
    S("no_board", V(1280, 832, -.18, .12, -1), "picture", "warm"),
    S("no_board", V(1280, 880, -.13, -.10, 0), "shelves", "left"),
    S("no_board", V(1152, 864, .21, -.12, 2), "lab", "sun"),
    S("page", V(864, 1248, 0, 0, 0), "notes", "overcast"),
    S("page", V(1256, 800, 0, 0, 0), "notes", "sun"),
]
