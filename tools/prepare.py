"""Split the evaluated triangle stream into reusable meshes and geographic cells."""

import collections
import json

import numpy as np
from bake import PUB, TMP, ceremony, is_car, is_tree, source, srgb, world

DIR = TMP / "geo"
DIR.mkdir(exist_ok=True)
batches = collections.defaultdict(list)
layouts = {}
tiles = []
brick = []
species = {}


def code(material):
    name = material["name"]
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
    group = 4 if len(np.unique(t[leaf][:4])) == 6 else 2
    assert count % group == 0
    stride = max(2, round(count / 12500))
    sampled = t[leaf].reshape(-1, group * 3)[::stride]
    if stride > 1:
        coords = p[sampled]
        center = coords.mean(1, keepdims=True)
        p[sampled] = center + (coords - center) * (stride**0.43)
    return (
        np.vstack((t[~leaf], sampled.reshape(-1, 3))),
        np.r_[m[~leaf], m[leaf].reshape(-1, group)[::stride].ravel()],
    )


def split(p, t, m, lut, variant, tag):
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
    tier = np.where((span > 0.85) | (length >= 7), 0, np.where((span > 0.17) | (length >= 1.48), 1, 2))
    if tag.startswith("题字"):
        tier[:] = 1
    if variant != "both":
        tier[:] = 1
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
        )


def palette(mats):
    lut = np.column_stack((srgb(mats), np.array([code(a) for a in mats], np.uint8)))
    # Blender applies a linear multiplier to a shared base color. The four
    # stone finishes therefore have identical diffuse swatches on export.
    for j, material in enumerate(mats):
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
        if tree or car:
            if car and season != "green":
                continue
            # Both scenes use the same car placement. Store column basis in
            # Blender coordinates for compact identical instance transforms.
            desc = trees[mesh["id"]] if tree else {"id": mesh["id"]}
            if car:
                cars.append(desc)
            desc["at"] = np.array(obs, dtype=float).reshape(-1, 12).round(5).tolist()
            if tree:
                name = mesh["name"]
                label = next(
                    (
                        tag
                        for label, tag in [
                            ("灌木", "shrub"),
                            ("垂柳", "willow"),
                            ("雪松", "pine"),
                            ("阔叶", "broad"),
                            ("近路", "avenue"),
                            ("林冠", "canopy"),
                        ]
                        if label in name
                    ),
                    "bare",
                )
                if label == "bare":
                    label += "-" + str(mesh["id"] // 10)
                if name.startswith("复叶 33"):
                    label += "-dense"
                key = species.setdefault(name, len(species))
                desc.update(file="tree-" + label, stock=key)
                if ("tree-" + label, key) in batches:
                    continue
                t, m = tree_lod(p, t, m, lut)
                queue(("tree-" + label, key), p, t, m, lut, colors)
            else:
                queue(("cars", mesh["id"]), p, t, m, lut, colors)
            continue
        name = mesh["name"]
        seasonal = (
            mesh["group"].startswith("冬季｜")
            or "北区落叶" in name
            or "田田荷叶" in name
            or name.startswith(
                (
                    "地被 33",
                    "西场路 · 树穴土面和路缘枯叶",
                    "公寓 4 · 防水层、检修盖及集热支座",
                    "北侧住宅 · 分层檐口和窗组",
                )
            )
        )
        if season == "winter" and not seasonal:
            continue
        variant = season if seasonal else "both"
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
        if np.any(glass):
            queue(("canopies", 0), p, t[glass], m[glass], lut)
            t, m = t[~glass], m[~glass]
        split(p, t, m, lut, variant, mesh["tag"])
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
