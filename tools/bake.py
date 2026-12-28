"""Bake view-independent coverage maps, tree impostors and a collision grid.

Run from the website root after tools/extract.py. Coordinates in this offline
stage use Blender's east/north/up convention. No geometry is saved to Blender.
"""

import collections
import ctypes as C
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

TMP = Path(".checks/v68")
PUB = Path("public/models/v68")
PUB.mkdir(exist_ok=True, parents=True)
lib = C.CDLL(str((TMP / "raster.so").resolve()))


def ptr(a):
    assert a.flags.c_contiguous
    return C.c_void_p(a.ctypes.data)


def fl(*args):
    return [C.c_float(v) for v in args]


def raw(season, include=lambda name: True):
    root = TMP / season
    d = json.loads((root / "info.json").read_text())
    obs = collections.defaultdict(list)
    for obj in d["objects"]:
        obs[obj["id"]].append(np.array(obj["transform"], dtype=np.float32))
    for mesh in d["meshes"]:
        if not include(mesh["name"]):
            continue
        i = mesh["id"]
        with np.load(root / f"{i}.npz") as z:
            yield mesh, obs[i], z["p"], z["t"], z["m"], z["s"], z["c"], d["materials"]


# V68 contains the entire plaza. Only use the old winter scene as a
# nursery for leafless substitutes, preserving the current tree transforms.
LEAVES = ("树叶", "枝叶 33", "林木66 · 冠层", "东侧65 · 叶", "门前68 · 三棱针簇", "柳岸 · 西南枝")


def source(season):
    if season == "green":
        yield from raw("green")
        return
    bare = list(raw("winter", lambda n: n.startswith("无叶季 · 枝干 ")))
    for row in bare:
        row[0]["id"] += 3000
        row[1].clear()
    for row in raw("green"):
        mesh, obs = row[:2]
        name = mesh["name"]
        if name.startswith("荷丛") or (is_tree(mesh) and name.startswith("柳岸 · ")):
            continue
        if is_tree(mesh) and mesh["max"][2] < 2 and not any(k in name for k in ("灌木", "雪松", "常绿")):
            bare[mesh["id"] % len(bare)][1].extend(obs)
        else:
            yield row
    yield from (row for row in bare if row[1])


def ceremony():
    yield from raw(
        "meet", lambda name: name.startswith(("秋运会 · ", "成列旗帜 · ", "朝向看台的东院墙面"))
    )


def is_tree(mesh):
    return mesh.get("paint") in ("Chlorophyll", "Chlorophyll65", "蕴绿度") or mesh["name"].startswith(
        ("无叶季", "南馆66 · 修枝球冠")
    )


def is_car(mesh):
    return any(k in mesh["name"] for k in ("共享车身", "分轴车壳", "通勤 · 整轴双轮"))


def world(p, at):
    return p @ at[:, :3].T + at[:, 3]


def srgb(mats):
    return np.array([m["color"] for m in mats], dtype=np.uint8)


def normalized(v):
    return v / np.maximum(1e-11, np.linalg.norm(v, axis=1))[:, None]


def normal(tri):
    return normalized(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]))


def as_image(x):
    return Image.fromarray(np.clip(x, 0, 255).astype("uint8"))


# Light space spans 640 m. The two channels map the sun and local sky occlusion.
def maps(season):
    winter = season == "winter"
    dim = 4096
    shadow = np.zeros((dim, dim), np.float32)
    # Separate lower morning sun for the opening ceremony, at 10 px/m
    # around the stadium. The normal tour never downloads this texture.
    if not winter:
        meet = np.zeros((2560, 2560), np.float32)

        def morning(tri):
            lib.project(
                ptr(tri), len(tri), ptr(meet), 2560, 2560, *fl(40, 240, 10, 1.14 / 0.474, -0.356 / 0.474)
            )

    overhead = np.zeros((2048, 2048), np.float32)
    reflect = np.zeros((1024, 1024, 4), np.uint8)
    depth = np.full((1024, 1024), -1, np.float32)
    w, h = 2440, 2890
    ground = np.full((h, w), -0.5, np.float32)
    wall = np.zeros((h, w), np.uint8)
    sx, sy = (
        (0.817 / 0.829, -1.29 / 0.829) if winter else (-0.72964859 / 0.6213402, -0.285568267 / 0.6213402)
    )
    for mesh, obs, p, t, m, s, colors, mats in source(season):
        tree = is_tree(mesh)
        vehicle = is_car(mesh)
        if not tree:
            water = np.array(
                [i["name"] in ["镜池", "子在川 · 柳荫水色", "子在川 · 水体折射与风浪"] for i in mats]
            )
            # V68 split the south approach and sloped stone deck into
            # separate meshes. Keep railing, lamp and post meshes solid.
            steps = mesh["name"].startswith(
                (
                    "南阶 · 地台",
                    "南阶 · 交错铺贴",
                    "南阶 · 三踏面",
                    "石桥 · 砌体",
                    "石桥 · 顺坡",
                    "绿栏桥 ",
                )
            ) or any(
                k in mesh["name"]
                for k in [
                    "中轴荷池桥",
                    "明德广场 · 桥面",
                    "镜池石桥",
                    "栏杆桥",
                    "扇形跌水",
                    "扇形台面",
                    "三级旗台",
                    "台阶花池",
                    "内院 · 积水",
                    "西看台",
                ]
            )
            clear = np.array([i["name"] == "廊顶夹胶清玻璃" for i in mats])[m]
            t, m = t[~clear], m[~clear]
            rail = np.array(
                [
                    any(
                        q in i["name"]
                        for q in [
                            "栏板",
                            "栏杆",
                            "桥栏",
                            "石栏",
                            "拉丝钢",
                            "护栏",
                            "护网",
                            "花钵",
                            "栏板",
                            "浸塑",
                        ]
                    )
                    for i in mats
                ]
            )
            kinds = np.where(water[m], 1, 2 if steps else 0).astype(np.uint8)
            kinds[rail[m]] = 4
            if mesh["name"].startswith("学而厅 · 紫褐石阶"):
                # Only horizontal slabs count. Keep the landing and all 31
                # steps, ignoring the vertical risers and side parapets.
                kinds[:] = 3
                kinds[np.array([i["name"].startswith("学而厅 · 紫棕花岗岩") for i in mats])[m]] = 5
            if "荷叶" in mesh["name"] or mesh["name"].startswith(("荷丛", "林下66 · 沟边禾草")):
                kinds[:] = 3
            if "北区落叶" in mesh["name"] or mesh["name"].startswith("地被 33"):
                kinds[:] = 3
            if "廊亭" in mesh["group"]:
                kinds[[mats[j]["name"].startswith("廊架") for j in m]] = 4
        else:
            bark = ~np.array([i["name"].startswith(LEAVES) for i in mats])[m]
        color = srgb(mats)[m].copy()
        if mesh["name"].startswith("地被 33") and colors.size:
            color[:] = colors[t[:, 0]]
        if tree and colors.size:
            color[~bark] = colors[t[~bark, 0]]
        for at in obs:
            if (tree or vehicle) and not (-259 < at[0, 3] < 392 and -135 < at[1, 3] < 590):
                continue
            if tree:
                x, y, _z = at[:, 3]
                if (
                    -192 < x < 294
                    and -28 < y < 550
                    and "灌木" not in mesh["name"]
                    and mesh["min"][2] < 0.3
                ):
                    r = max(at[2, 2] * 0.014, 0.11)
                    xx, yy = round((x + 196) * 5), round((y + 32) * 5)
                    n = round(r * 5)
                    wall[yy - n : yy + n + 1, xx - n : xx + n + 1] |= 1
            tri = np.ascontiguousarray(world(p, at)[t], np.float32)
            if not tree:
                lib.walk(ptr(tri), ptr(kinds), len(t), ptr(ground), ptr(wall), w, h, *fl(-196, -32, 5))
            if not winter and (not tree or (15 < at[0, 3] < 374 and 196 < at[1, 3] < 530)):
                morning(tri)
            lib.terrain(ptr(tri), ptr(color), len(t), ptr(depth), ptr(reflect), 1024)
            lib.project(ptr(tri), len(t), ptr(shadow), dim, dim, *fl(-292, -50, dim / 640, sx, sy))
            lib.project(ptr(tri), len(t), ptr(overhead), 2048, 2048, *fl(-292, -50, 2048 / 640, 0, 0))
    # 25 cm vertical resolution, 15.6 cm horizontal texels.
    light = as_image(np.rint(shadow * 4))
    light.save(PUB / (season + "-sun.webp"), lossless=True, method=5)
    light.resize((1024, 1024), Image.Resampling.NEAREST).save(
        PUB / (season + "-low.webp"), lossless=True, method=4
    )
    Image.fromarray(reflect).save(PUB / (season + "-reflect.webp"), quality=70, method=4)
    roof = as_image(overhead * 15.8)
    canopy = as_image(overhead * 116)
    # Occlusion along bases, independent from the directional shadow.
    ao = Image.blend(
        roof.filter(ImageFilter.GaussianBlur(11)), canopy.filter(ImageFilter.GaussianBlur(2.6)), 0.43
    )
    ao.save(PUB / (season + "-ao.webp"), quality=84, method=6)
    if not winter:
        for _, obs, p, t, *_ in ceremony():
            for at in obs:
                morning(np.ascontiguousarray(world(p, at)[t], np.float32))
        as_image(np.rint(meet * 4)).save(PUB / "meet-sun.webp", lossless=True, method=5)
    if winter:
        return
    # Treads within the usable width override the old ground-level shell.
    deck = (wall & 8) != 0
    wall[deck] = 0
    blocked = ((wall & 1) > 0) | (((wall & 2) > 0) & ((wall & 4) == 0)) | (ground < -0.42)
    blocked = np.asarray(as_image(blocked * 255).filter(ImageFilter.MaxFilter(3))) > 0
    # Centimetres to 1.28 m, then 4 cm increments up to the elevated entrance.
    height = np.where(ground <= 1.28, 32 + np.rint(ground * 100), 160 + np.rint((ground - 1.28) * 25))
    nav = np.where(blocked, 0, np.clip(height, 1, 254)).astype(np.uint8)
    Image.fromarray(nav).save(TMP / "raw.png")
    assert nav[224, 980], "Choose a valid start cell"
    lib.reachable(ptr(nav), w, h, 224 * w + 980)
    Image.fromarray(nav).save(PUB / "walk.png", optimize=True)
    Image.fromarray(nav).transpose(Image.Transpose.FLIP_TOP_BOTTOM).resize((976, 1156)).point(
        lambda v: min(255, v * 4)
    ).save(TMP / (season + "-map.png"))
    print(season, "Walkable surface", round((nav > 0).mean() * 100, 2), "%", flush=True)


def atlas(season):
    stock = []
    for mesh, obs, p, t, m, s, colors, mats in source(season):
        if is_tree(mesh):
            stock.append((mesh, obs, p, t, m, colors, mats))
    # Two perpendicular elevations and a top view per tree. Use the real
    # Chlorophyll attribute and identical local bounds to the detailed crown.
    tile = 144
    cols = 21
    rows = math.ceil(len(stock) * 3 / cols)
    sheet = Image.new("RGBA", (cols * tile, rows * tile))
    listing = []
    for i, (mesh, obs, p, t, m, colors, mats) in enumerate(stock):
        leaf = np.array([a["name"].startswith(LEAVES) for a in mats])[m]
        color = srgb(mats)[m]
        if colors.size:
            color[leaf] = colors[t[leaf]].mean(1)
        tri = p[t]
        center = tri.mean(1)
        norm = normal(tri)
        tilt = np.clip((center[:, 2] / max(1, p[:, 2].max()) - 0.23) * 0.4, -0.2, 0.38)
        brightness = 0.76 + tilt + 0.18 * np.abs(norm @ np.array([0.5, -0.4, 0.65], np.float32))
        color = np.clip(color * brightness[:, None], 0, 255).astype(np.uint8)
        if "无叶" in mesh["name"]:
            color[:] = np.maximum(color, 45)
        white = (center[:, 2] < 0.085) & ~leaf
        color[white] = [178, 175, 162]
        lo, hi = p.min(0), p.max(0)
        # Render orthographic views directly into the atlas at 2x resolution.
        for axis, (a, b, c, sgn) in enumerate([(0, 2, 1, -1), (1, 2, 0, 1), (0, 1, 2, 1)]):
            n = tile * 2
            points = p[:, [a, b, c]].copy()
            points[:, 0] = 6 + (p[:, a] - lo[a]) / (hi[a] - lo[a]) * (n - 12)
            points[:, 1] = 6 + (hi[b] - p[:, b]) / (hi[b] - lo[b]) * (n - 12)
            points[:, 2] *= sgn
            arr = np.zeros((n, n, 4), np.uint8)
            tris = np.ascontiguousarray(points[t], np.float32)
            col = np.ascontiguousarray(
                np.clip(
                    color
                    * (
                        0.88
                        + 0.15 * (0.5 + sgn * (center[:, c] - (hi[c] + lo[c]) * 0.5) / (hi[c] - lo[c]))
                    )[:, None],
                    0,
                    255,
                ),
                np.uint8,
            )
            lib.atlas(ptr(tris), ptr(col), len(t), ptr(arr), n, n)
            thumb = Image.fromarray(arr).resize((tile, tile), Image.Resampling.LANCZOS)
            if "无叶季" in mesh["name"]:
                thumb.putalpha(thumb.getchannel("A").point(lambda a: min(255, a * 1.75)))
            j = i * 3 + axis
            sheet.paste(thumb, (j % cols * tile, j // cols * tile))
        listing.append({"id": mesh["id"], "low": lo.tolist(), "high": hi.tolist(), "n": len(obs)})
    sheet.putalpha(sheet.getchannel("A").point(lambda x: min(255, max(0, round(x / 17) * 17))))
    sheet.save(PUB / (season + "-trees.webp"), quality=84, method=4)
    (TMP / (season + "-atlas.json")).write_text(
        json.dumps({"cols": cols, "rows": rows, "stock": listing})
    )


if __name__ == "__main__":
    for season in ("green", "winter"):
        now = time.time()
        if "atlas" not in sys.argv:
            maps(season)
        if "maps" not in sys.argv:
            atlas(season)
        print(season, round(time.time() - now, 1), "s", flush=True)
