"""Read the finished Blender file without saving any change. Run with Blender --background."""

import json
import sys
from pathlib import Path

import bpy
import numpy as np


def array(items, key, n, kind):
    values = np.empty(len(items) * n, dtype=kind)
    items.foreach_get(key, values)
    return values.reshape(len(items), n) if n > 1 else values


def extract(out):
    out.mkdir(parents=True, exist_ok=True)
    materials = list(bpy.data.materials)
    mat_idx = {m: i for i, m in enumerate(materials)}
    mats = []
    for m in materials:
        color = np.array(m.diffuse_color[:3])
        srgb = np.rint(255 * np.clip(1.055 * color ** (1 / 2.4) - 0.055, 0, 1)).astype(int).tolist()
        nodes = list(m.node_tree.nodes) if m.node_tree else []
        brick = next(
            (
                [n.inputs[k].default_value for k in ["Brick Width", "Row Height", "Mortar Size"]]
                + [n.offset]
                for n in nodes
                if n.type == "TEX_BRICK"
            ),
            None,
        )
        mats.append(
            {
                "name": m.name,
                "color": srgb,
                "brick": brick,
                "glass": any(n.type == "FRESNEL" for n in nodes),
            }
        )
    # Freeze the V68 daily entrance without rendering or saving its timeline.
    scene = bpy.context.scene
    if out.name == "green":
        scene.frame_set(98)

    visible = set()

    def include(layer):
        if layer.exclude or layer.collection.hide_render:
            return
        visible.update(layer.collection.objects)
        for child in layer.children:
            include(child)

    include(bpy.context.view_layer.layer_collection)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    index = {}
    instances = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o.hide_render or o not in visible or not o.visible_camera:
            continue
        orig = o.data
        col = o.users_collection[0].name
        if orig not in index:
            me = o.evaluated_get(depsgraph).data if o.modifiers or orig.shape_keys else orig
            if not me.polygons:
                continue
            me.calc_loop_triangles()
            points = array(me.vertices, "co", 3, "<f4")
            triangles = array(me.loop_triangles, "vertices", 3, "<i4")
            ids = array(me.loop_triangles, "polygon_index", 1, "<i4")
            ix = array(me.polygons, "material_index", 1, "<i4")[ids]
            lut = np.array([mat_idx.get(m, 0) for m in orig.materials] or [0], dtype=np.uint16)
            faces = lut[ix]
            smooth = array(me.polygons, "use_smooth", 1, bool)[ids]
            foliage = next(
                (
                    x
                    for x in me.color_attributes
                    if x.name in ("Chlorophyll", "Chlorophyll65", "Blade", "leaf", "蕴绿度")
                    and x.domain == "POINT"
                ),
                None,
            )
            meta = {
                "paint": foliage.name if foliage else "",
                "id": len(index),
                "name": orig.name,
                "tag": o.name,
                "group": col,
                "tri": len(faces),
                "verts": len(points),
                "materials": {
                    mats[int(i)]["name"]: int(n) for i, n in zip(*np.unique(faces, return_counts=True))
                },
                "min": points.min(0).tolist(),
                "max": points.max(0).tolist(),
            }
            index[orig] = meta
            rgb = np.empty((0, 3), dtype=np.uint8)
            if foliage:
                colors = array(foliage.data, "color", 4, "<f4")
                rgb = np.rint(np.clip(1.055 * colors[:, :3] ** (1 / 2.4) - 0.055, 0, 1) * 255).astype(
                    np.uint8
                )
            np.savez(out / str(meta["id"]), p=points, t=triangles, m=faces, s=smooth, c=rgb)
        instances.append(
            {
                "id": index[orig]["id"],
                "tag": o.name,
                "group": col,
                "transform": [list(row) for row in o.matrix_world][:3],
            }
        )
    sun = next(o for o in scene.objects if o.type == "LIGHT" and o.data.type == "SUN")
    info = {
        "sun": list(sun.matrix_world.col[2])[:3],
        "meshes": list(index.values()),
        "materials": mats,
        "objects": instances,
    }
    (out / "info.json").write_text(json.dumps(info, ensure_ascii=False), encoding="utf8")
    print(
        "Meshes",
        len(index),
        "Instances",
        len(instances),
        "Triangles",
        sum(m["tri"] for m in index.values()),
    )


extract(Path(sys.argv[sys.argv.index("--") + 1]))
