"""Split the evaluated triangle stream into reusable meshes and geographic cells."""

import collections
import json

import numpy as np
from bake import LEAVES, PUB, TMP, ceremony, is_car, is_tree, source, srgb, world

DIR = TMP / "geo"
DIR.mkdir(exist_ok=True)
batches = collections.defaultdict(list)
layouts = {}
tiles = []
brick = []


def code(material):
    name = material["name"]
    if name.startswith(LEAVES + ("南馆66 · 夏叶", "荷池 · 蜡质表皮")):
        return 4
    if name.startswith(("门前68 · 雪松裂皮", "林木66 · 次生枝", "树干 · 纵裂")):
        return 5
    if any(
        term in name
        for term in (
            "青边浮法",
            "薄片实反射玻璃",
            "实玻璃",
            "浮法玻璃",
            "透光玻璃",
            "夹层清玻璃",
            "门厅玻璃",
            "室外浅绿玻璃",
            "展柜玻璃",
            "夹胶玻璃",
        )
    ):
        return 20
    if name.startswith("子在川 · 水体折射"):
        return 2
    if name.startswith("西场48 · "):
        if "草" in name:
            return 13
        if "直道" in name or "缓冲区" in name:
            return 14
        return 15
    if name.startswith("北区48 · 蓝色集热面"):
        return 16
    if name in ("生活区 · 旧路面", "旧水泥路", "沥青", "西场路 · 磨耗沥青", "东院 · 旧露台", "内环石材"):
        return 17
    if "篮球场硅胶" in name or "篮球场标记" in name:
        return 18
    if name.startswith("学而厅 · 紫棕花岗岩"):
        return 19
    if name.startswith(("西场路 · 剥鳞", "冬 · 剥鳞")):
        return 5
    if name.startswith(("东院 · 花瓣", "东院 · 新梢")):
        return 4
    if name in ("篮球场 · 钢化背板", "学而厅 · 灰绿低透夹胶门", "学而厅 · 透光雨篷"):
        return 1
    if material["brick"]:
        if material["brick"] not in brick:
            brick.append(material["brick"])
        return 32 + brick.index(material["brick"])
    if name in ("子在川 · 柳荫水色", "镜池", "旧地面 · 小片积水"):
        return 2
    if material["glass"] or any(
        c in name
        for c in ["窗玻璃", "带色玻璃", "远景窗", "车辆 · glass", "车辆 · tint", "城市玻璃", "展窗反射"]
    ):
        return 1
    if name.startswith(("桥面 · 烧面板", "石桥 · 踏面火烧板")):
        return 11
    if name in ("石桥 · 芝麻灰石栏", "石桥 · 柱础浅色凿面"):
        return 12
    if name == "草地":
        return 9
    if name == "冬青":
        return 10
    if name in ("北侧空地", "校外 · 短草坪", "校外 · 草坪间色", "绿地土壤"):
        return 3
    if name.startswith(
        ("枝叶 33", "地被 33", "树叶", "月季叶", "荷叶", "冬青", "黄杨", "修剪灌丛", "南门 · 冬青")
    ):
        return 4
    if name.startswith(("枝干 33", "树皮", "冬枝", "冬芽", "残叶")):
        return 5
    if any(
        c in name
        for c in [
            "不锈钢",
            "鎏金",
            "金箔",
            "金字",
            "填金",
            "钛灰",
            "金属车漆",
            "钢管",
            "仿古金",
            "镀铝",
            "拉丝钢",
            "车身",
            "铝板",
            "阳极氧化",
            "铜字",
            "镜面花岗岩",
        ]
    ):
        return 6
    if any(c in name for c in ["沥青", "草坪 · 横向", "跑道", "胶粒", "硅胶", "塑胶"]):
        return 7
    if name == "明德广场 · 汉白玉":
        return 8
    return 0


def queue(key, p, t, m, lut, colors=None):
    if not len(t):
        return
    # Reuse the original vertex indices except for material boundaries.
    ids, faces = np.unique((t.ravel().astype("int64") << 16) | m.repeat(3), return_inverse=True)
    idx = ids >> 16
    surface = lut[ids & 65535].copy()
    if colors is not None and colors.size:
        leaf = surface[:, 3] == 4
        surface[leaf, :3] = colors[idx[leaf]]
        surface[(surface[:, 3] == 5) & (p[idx, 2] < 0.085), :3] = [177, 171, 158]
    pts = p[idx][:, [0, 2, 1]].copy()
    pts[:, 2] *= -1
    batches[key].append((pts, surface, faces.astype("<u4").ravel()))


def tree_lod(p, t, m, lut):
    # Thin out whole leaves, retaining their outlines, coverage and vertex paint.
    leaf = lut[m, 3] == 4
    count = leaf.sum()
    if count < 5000:
        return t, m
    # A leaf can be a fan, strip or single triangle. Detect connected
    # index ranges instead of assuming a fixed number of triangles.
    ends = np.zeros(len(p), np.int32)
    tl = t[leaf]
    np.maximum.at(ends, tl.min(1), tl.max(1))
    start = np.r_[0, np.nonzero(np.maximum.accumulate(ends)[:-1] <= np.arange(len(p) - 1))[0] + 1]
    group = np.searchsorted(start, tl[:, 0], side="right") - 1
    _, index = np.unique(group, return_inverse=True)
    stride = max(2, round(count / (44000 if count > 350000 else 13500)))
    pick = index.ravel() % stride == 0
    sampled = tl[pick]
    low = np.minimum.reduceat(p, start, axis=0)
    high = np.maximum.reduceat(p, start, axis=0)
    centers = (low[group[pick]] + high[group[pick]]) * 0.5
    p[sampled] = centers[:, None] + (p[sampled] - centers[:, None]) * min(stride**0.43, 3.1)
    return np.vstack((t[~leaf], sampled)), np.r_[m[~leaf], m[leaf][pick]]


def split(p, t, m, lut, variant, tag, colors=None):
    if not len(t):
        return
    # Contiguous vertex ranges that cannot share any triangle are safe to
    # split. Never cut through a wall, a pane, a window frame or a glyph.
    ends = np.zeros(len(p), np.int32)
    np.maximum.at(ends, t.min(1), t.max(1))
    starts = np.r_[0, np.nonzero(np.maximum.accumulate(ends)[:-1] <= np.arange(len(p) - 1))[0] + 1]
    hi = np.maximum.reduceat(p, starts, axis=0)
    lo = np.minimum.reduceat(p, starts, axis=0)
    mid = (lo + hi) * 0.5
    dim = np.sort(hi - lo, axis=1)
    length = dim[:, 2]
    span = dim[:, 1] + length * 0.055
    tier = np.where((span > 1.90) | (length >= 11), 0, np.where((span > 0.26) | (length >= 1.60), 1, 2))
    # Dense assemblies such as pipe fittings and dressing around the
    # stadium should load near the building instead of at startup.
    if tag.startswith(
        ("北棚66 · 箍带", "东场高跳66", "见贤厅65 · 墙边", "东场65 · 受力绢面", "东场65 · 缎绒台布")
    ):
        tier[:] = 1
    if tag.startswith(("收餐 · 圆凳", "见贤厅65 · 回收托盘", "错缝砌石", "课间 · 桌面")):
        tier[:] = 2
    if tag.startswith("题字"):
        tier[:] = 1
    if variant != "both":
        tier[:] = 2
    # Merge remote surroundings into a low-priority backdrop.
    exterior = (mid[:, 0] < -220) | (mid[:, 0] > 322) | (mid[:, 1] < -70) | (mid[:, 1] > 550)
    tier[exterior & (tier == 2)] = 1
    x = np.clip(np.floor((mid[:, 0] + 50) / 100), -3, 4).astype("i")
    y = np.clip(np.floor((mid[:, 1] + 7) / 100), -2, 6).astype("i")
    # A GLB may carry many independently cullable 28 m submeshes.
    close = np.searchsorted(starts, t[:, 0], side="right") - 1
    cell = (tier * 100 + (y + 2) * 10 + x + 3)[close]
    xx = np.clip(np.floor((mid[:, 0] + 56) / 28), -6, 13).astype("i")
    yy = np.clip(np.floor((mid[:, 1] + 7) / 28), -3, 20).astype("i")
    big = (tier == 0) & (x == 0) & (y < 3) & (y >= 0)
    local = np.where(((tier == 0) & ~big) | exterior, 0, (xx + 6) * 24 + yy + 4)
    codes = cell * 512 + local[close]
    for code_id in np.unique(codes):
        k = code_id // 512
        sel = codes == code_id
        queue(
            (variant, int(k // 100), int(k % 10 - 3), int(k % 100 // 10 - 2), int(code_id % 512)),
            p,
            t[sel],
            m[sel],
            lut,
            colors,
        )


def palette(mats):
    lut = np.column_stack((srgb(mats), np.array([code(a) for a in mats], np.uint8)))
    # Blender applies a linear multiplier to a shared base color. The four
    # stone finishes therefore have identical diffuse swatches on export.
    # The west track paint is mixed with the underlying rubber in the
    # Blender node graph, so the plain viewport color misses its wear.
    track_colors = {
        "磨蚀的内外实线": [182, 153, 139],
        "红胶透底的分道漆": [163, 126, 113],
        "西直道旧标记": [141, 91, 83],
        "黄色短标": [186, 125, 48],
        "黄绿色人造草包边": [88, 133, 43],
    }
    for j, material in enumerate(mats):
        name = material["name"]
        if name.startswith("西场48 · ") and name.split(" · ")[1] in track_colors:
            lut[j, :3] = track_colors[name.split(" · ")[1]]
        if material["name"].startswith("桥面 · 烧面板 "):
            factor = (0.883, 0.916, 1.062, 1.123)[int(material["name"].split()[-1])]
            lut[j, :3] = np.rint((lut[j, :3] + 14.025) * factor ** (1 / 2.4) - 14.025)
    return lut


def collect(season):
    forest = json.loads((TMP / (season + "-atlas.json")).read_text())
    trees = {s["id"]: s for s in forest["stock"]}
    cars = []
    last_mats = None
    for mesh, obs, p, t, m, s, colors, mats in source(season):
        if mats is not last_mats:
            last_mats = mats
            lut = palette(mats)
        tree, car = is_tree(mesh), is_car(mesh)
        if season == "winter" and not tree:
            continue
        if tree or car:
            key = mesh["id"]
            desc = trees[key] if tree else {"id": key}
            if car:
                cars.append(desc)
            desc["at"] = np.array(obs, dtype=float).reshape(-1, 12).round(5).tolist()
            if tree:
                label = "tree-" + str(key // 6)
                desc.update(file=label, stock=key)
                if (label, key) not in batches:
                    t, m = tree_lod(p, t, m, lut)
                    queue((label, key), p, t, m, lut, colors)
            else:
                queue(("cars", key), p, t, m, lut, colors)
            continue
        name = mesh["name"]
        variant = "green" if name.startswith("荷丛") else "both"
        if name.startswith("地被 33"):
            # Preserve the per-vertex Blade paint. Each blade is one five-face
            # strip. Keep whole blades, cull them in small groups by distance.
            pts = world(p, obs[0])
            blades = t.reshape(-1, 5, 3)[::3]
            ids = m.reshape(-1, 5)[::3]
            center = pts[blades[:, 0, 0]]
            cells = np.floor((center[:, :2] + [50, 7]) / 100).astype(int)
            for x, y in np.unique(cells, axis=0):
                here = (cells[:, 0] == x) & (cells[:, 1] == y)
                queue(
                    (variant, 2, int(x), int(y), 510),
                    pts,
                    blades[here].reshape(-1, 3),
                    ids[here].ravel(),
                    lut,
                    colors,
                )
            continue
        if len(obs) > 1:
            t = np.vstack([t + len(p) * i for i in range(len(obs))])
            m = np.tile(m, len(obs))
        p = np.vstack([world(p, at) for at in obs])
        if mesh["tag"] == "明德广场 · 孔子石雕":
            queue(("stone", 0), p, t, m, lut)
            continue
        glass = np.array([a["name"] == "廊顶夹胶清玻璃" for a in mats])[m]
        panes = lut[m, 3] == 20
        if np.any(panes):
            zone = np.floor(p[t[panes, 0], :2] / 60).astype(int)
            districts = zone[:, 0] * 100 + zone[:, 1]
            for j in np.unique(districts):
                select = districts == j
                queue(("canopies", int(j) + 10000), p, t[panes][select], m[panes][select], lut)
            t, m, glass = t[~panes], m[~panes], glass[~panes]
        if np.any(glass):
            queue(("canopies", 0), p, t[glass], m[glass], lut)
            t, m = t[~glass], m[~glass]
        split(p, t, m, lut, variant, mesh["tag"], colors)
    if cars:
        layouts["cars"] = cars
    (PUB / (season + ".json")).write_text(json.dumps(forest, separators=(",", ":")))
    print(season, len(trees), len(batches), flush=True)


def collect_meet():
    crowd = []
    for mesh, obs, p, t, m, _, _, mats in ceremony():
        lut = palette(mats)
        if mesh["name"].startswith("秋运会 · "):
            queue(("crowd", mesh["id"]), p, t, m, lut)
            crowd.append(
                {"id": mesh["id"], "at": np.array(obs, dtype=float).reshape(-1, 12).round(5).tolist()}
            )
        else:
            for at in obs:
                queue(("ceremony", 0), world(p, at), t, m, lut)
    (PUB / "crowd.json").write_text(json.dumps(crowd, separators=(",", ":")))
    print("crowd", len(crowd), sum(len(x["at"]) for x in crowd))


def flush():
    files = collections.defaultdict(list)
    density = collections.Counter()
    for key, parts in batches.items():
        if len(key) == 5:
            density[key[:4]] += sum(len(a[2]) // 3 for a in parts)
    for i, (key, parts) in enumerate(batches.items()):
        pts = np.concatenate([a[0] for a in parts])
        col = np.concatenate([a[1] for a in parts])
        idx = np.concatenate(
            [a[2] + off for a, off in zip(parts, np.cumsum([0] + [len(a[0]) for a in parts[:-1]]))]
        ).astype("<u4")
        name = key[0]
        if len(key) == 5:
            variant, tier, x, y, _ = key
            name = "campus" if tier == 0 else f"{variant[0]}{tier}_{x}_{y}"
            if tier == 1 and density[key[:4]] > 360000 and (x, y) != (0, 0):
                # Subdivide densely furnished academic blocks and dormitories.
                name += "_" + str((key[4] // 24 // 2) * 12 + key[4] % 24 // 2)
            if tier == 2 and density[key[:4]] > 240000:
                name += "_" + str(key[4])
            if tier != 0:
                lo, hi = pts.min(0), pts.max(0)
                entry = next((t for t in tiles if t[0] == name), None)
                if entry is None:
                    tiles.append(
                        [
                            name,
                            tier,
                            variant,
                            *np.floor(lo).astype(int).tolist(),
                            *np.ceil(hi).astype(int).tolist(),
                        ]
                    )
                else:
                    entry[3:6] = np.minimum(entry[3:6], np.floor(lo)).astype(int).tolist()
                    entry[6:9] = np.maximum(entry[6:9], np.ceil(hi)).astype(int).tolist()
        rec = {"i": i, "n": len(pts), "id": key[1] if len(key) == 2 else i}
        files[name].append(rec)
        with (DIR / f"{i}.raw").open("wb") as f:
            pts.astype("<f4").tofile(f)
            col.tofile(f)
            idx.tofile(f)
    original = json.loads((TMP / "winter" / "info.json").read_text())["materials"]
    winter_colors = {m["name"]: m["color"] for m in original}
    layouts.update(
        tiles=tiles, brick=brick, winterGrass=winter_colors["草地"], winterHolly=winter_colors["冬青"]
    )
    (PUB / "campus.json").write_text(json.dumps(layouts, separators=(",", ":")))
    (DIR / "batches.json").write_text(json.dumps(files))
    print(len(files), "files,", len(tiles), "tiles", len(brick), "patterns")


if __name__ == "__main__":
    collect("green")
    collect("winter")
    collect_meet()
    flush()
