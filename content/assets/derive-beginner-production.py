"""Export the Beginner production sheets from the registered development atlases."""

import argparse
from hashlib import sha256
from io import BytesIO
import json
from math import cos, radians, sin
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from textwrap import wrap
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps


ASSET_ROOT = Path(__file__).resolve().parent
REPO = ASSET_ROOT.parents[1]
PRODUCTION_ROOT = REPO / "art/production"
BG, PANEL, INK, MUTED, MINT, GOLD = "#101c2a", "#192b3c", "#f1f5fb", "#adc3d8", "#8cf5d6", "#ffd788"
PARTS = ("head", "torso", "farArm", "nearArm", "farLeg", "nearLeg")
POSES = ("Windup", "Strike", "Follow-through")
ANCHOR_LABELS = {
    "head": (26, -16), "face": (-21, -8), "torso": (-33, -14),
    "mainHand": (26, 5), "offHand": (-24, 9), "nearSole": (21, 17), "farSole": (-21, 17),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def box(rect):
    x, y, w, h = (rect[key] for key in ("x", "y", "width", "height"))
    return x, y, x + w, y + h


def pair(point):
    return point["x"], point["y"]


def png(image):
    buffer = BytesIO()
    image.save(buffer, "PNG", compress_level=9)
    return buffer.getvalue()


def load_atlas(asset_root, atlas):
    path = asset_root / atlas["source"]
    data = path.read_bytes()
    require(sha256(data).hexdigest() == atlas["sha256"], f"{path}: SHA-256 differs from manifest")
    with Image.open(BytesIO(data)) as image:
        require(image.format == "PNG" and image.size == (atlas["width"], atlas["height"]), f"{path}: invalid PNG dimensions")
        return image.convert("RGBA")


def place(texture, rect, offset, size):
    x, y, right, bottom = box(rect)
    ox, oy = pair(offset)
    require(0 <= x < right <= texture.width and 0 <= y < bottom <= texture.height, f"Invalid atlas rect: {rect}")
    require(0 <= ox <= size[0] - (right - x) and 0 <= oy <= size[1] - (bottom - y), f"Invalid canvas offset: {offset}")
    result = Image.new("RGBA", size)
    result.paste(texture.crop((x, y, right, bottom)), (ox, oy))
    return result


def composite(size, images):
    result = Image.new("RGBA", size)
    for image in images:
        result.alpha_composite(image)
    return result


def count_differences(source, result):
    return sum(a != b and bool(a[3] or b[3]) for a, b in zip(source.getdata(), result.getdata()))


def load_reference(asset_root):
    manifests = ("experimental-character.json", "experimental-modular-character.json")
    catalogs = [json.loads((asset_root / name).read_text(encoding="utf-8")) for name in manifests]
    atlases = {atlas["id"]: atlas for catalog in catalogs for atlas in catalog["atlases"]}
    idle_atlas = atlases["beginner-base-body-idle-atlas"]
    neutral_atlas = atlases["beginner-base-body-atlas"]
    modular_atlas = atlases["beginner-modular-body-atlas"]
    idle = load_atlas(asset_root, idle_atlas)
    neutral_texture = load_atlas(asset_root, neutral_atlas)
    modular = load_atlas(asset_root, modular_atlas)
    sprites = {sprite["id"]: sprite for sprite in modular_atlas["sprites"]}
    idle_sprite = idle_atlas["sprites"][0]
    pose = idle_sprite["idlePose"]
    modular_pose = sprites["beginner-modular-head"]["modularIdlePose"]
    idle_clip = pose["clips"]["idle"]
    frame_clip = idle_sprite["clips"]["idle"]
    poses, modular_poses = idle_clip["frames"], modular_pose["clips"]["idle"]["frames"]
    size = pose["originalSizePx"]["width"], pose["originalSizePx"]["height"]
    pivot = pair(pose["pivotPx"])
    require(pose["sourceFacing"] == "left" and 2 * pivot[0] == size[0], "Expected native left and a centred horizontal mirror pivot")
    require(len(poses) == len(modular_poses) == len(frame_clip["frames"]) == 4, "Expected four registered Idle frames")
    require(idle.size == (size[0] * len(poses), size[1]), "Idle atlas is not a four-cell logical strip")
    require(idle_clip["loop"] == frame_clip["loop"] and pose["poseSetId"] == modular_pose["poseSetId"], "Idle clip or pose set mismatch")
    neutral_rect = neutral_atlas["sprites"][0]["clips"]["idle"]["frames"][0]
    require(neutral_rect["width"] % 2 == 0, "Neutral texture requires a whole-pixel horizontal offset")
    neutral_offset = {"x": pivot[0] - neutral_rect["width"] // 2, "y": pivot[1] - neutral_rect["height"]}
    neutral = place(neutral_texture, neutral_rect, neutral_offset, size)
    parts, frames = [], []
    for index, (frame, module, registered_rect) in enumerate(zip(poses, modular_poses, frame_clip["frames"])):
        require(frame["index"] == module["index"] == index, f"Idle frame {index}: index mismatch")
        require(frame["durationTicks"] == frame_clip["ticksPerFrame"] > 0, f"Idle frame {index}: duration mismatch")
        attachments = frame["attachments"]
        require(set(attachments) == {*ANCHOR_LABELS, "foot"}, f"Idle frame {index}: missing or unknown attachment")
        require(pair(attachments["foot"]) == pivot, f"Idle frame {index}: foot differs from pivot")
        base = frame["layers"]["baseBody"]
        require(base["atlasId"] == idle_atlas["id"] and base["rectPx"] == registered_rect, f"Idle frame {index}: invalid base frame reference")
        x = index * size[0]
        source = idle.crop((x, 0, x + size[0], size[1]))
        extracted = place(idle, base["rectPx"], base["offsetPx"], size)
        require(count_differences(source, extracted) == 0, f"Idle frame {index}: trim loses visible pixels")
        require(set(module["layers"]) == set(PARTS), f"Idle frame {index}: incomplete six-part pose")
        ordered = [slot for slot in module["drawOrder"] if slot in PARTS]
        require(len(ordered) == len(set(ordered)) == len(PARTS), f"Idle frame {index}: incomplete six-part drawOrder")
        layers, trim = {}, {}
        for slot in ordered:
            layer = module["layers"][slot]
            sprite = sprites[layer["spriteId"]]
            rect = sprite["clips"]["idle"]["frames"][index]
            layers[slot] = place(modular, rect, layer["offsetPx"], size)
            trim[slot] = {"atlasId": modular_atlas["id"], "rectPx": rect, **layer}
        result = composite(size, layers.values())
        difference = count_differences(source, result)
        require(difference == 0, f"Idle frame {index}: six-part composite differs at {difference} visible pixels")
        if index == 0:
            require(count_differences(source, neutral) == 0, "Neutral art differs from Idle F0")
        parts.append(layers)
        frames.append({
            "index": index, "sheetOriginPx": {"x": x, "y": 0}, "durationTicks": frame["durationTicks"],
            "attachments": attachments, "drawOrder": frame["drawOrder"], "modularDrawOrder": module["drawOrder"],
            "trim": {"baseBody": base, **trim}, "visibleRecompositionDifferences": difference,
        })
    require(all(tuple(frame) == tuple(parts[0]) for frame in parts), "Idle body order changes between cells; use separate layered documents")
    appearance = {}
    for atlas in atlases.values():
        for sprite in atlas["sprites"]:
            if (attached := sprite.get("attachedAppearance")) and attached["appearanceId"] in ("face-01", "red-01"):
                appearance[attached["slot"]] = {"atlasId": atlas["id"], "spriteId": sprite["id"], **attached}
    require(set(appearance) == {"face", "backHair", "frontHair"}, "Registered Face 01 and Red 01 calibration is incomplete")
    visible = neutral.getchannel("A").getbbox()
    require(visible is not None, "Neutral art is transparent")
    neutral_height = (visible[3] - visible[1]) * pose["worldUnitsPerPixel"]
    sources = [f"content/assets/{name}" for name in manifests]
    sources.extend(f"content/assets/{atlas['source']}" for atlas in (neutral_atlas, idle_atlas, modular_atlas))
    return neutral, idle, parts, {
        "sourceFiles": sources, "poseSetId": pose["poseSetId"], "poseVersion": pose["poseVersion"],
        "modularPoseVersion": modular_pose["poseVersion"], "sourceFacing": pose["sourceFacing"],
        "logicalSizePx": pose["originalSizePx"], "footOriginPx": pose["pivotPx"], "worldUnitsPerPixel": pose["worldUnitsPerPixel"],
        "neutralHeightWorldUnits": neutral_height, "neutralBoundsPx": visible, "neutralTrim": {
            "atlasId": neutral_atlas["id"], "rectPx": neutral_rect, "offsetPx": neutral_offset,
        },
        "appearanceCalibration": appearance, "idle": {"loop": idle_clip["loop"], "frames": frames},
    }


def label(draw, point, value, size=13, fill=INK, anchor=None, stroke=0):
    draw.text(point, value, font=ImageFont.load_default(size=size), fill=fill, anchor=anchor, stroke_width=stroke, stroke_fill=BG)


def tick(draw, x, y, radius, color):
    draw.line((x - radius, y, x + radius, y), fill=color)
    draw.line((x, y - radius, x, y + radius), fill=color)


def axis(draw, point, angle, length, color):
    x, y = point
    direction = radians(angle)
    end = x + length * cos(direction), y + length * sin(direction)
    draw.line((x, y, *end), fill=color, width=2)
    for side in (-145, 145):
        tip = direction + radians(side)
        draw.line((*end, end[0] + 7 * cos(tip), end[1] + 7 * sin(tip)), fill=color, width=2)


def guides(size, pivot, handouts, headings=()):
    width, height = size
    grid, origin, anchors = (Image.new("RGBA", (width * len(handouts), height)) for _ in range(3))
    g, o, a = map(ImageDraw.Draw, (grid, origin, anchors))
    for index, points in enumerate(handouts):
        start = width * index
        for x in range(0, width, 32):
            g.line((start + x, 0, start + x, height - 1), fill="#739bc247")
        for y in range(0, height, 32):
            g.line((start, y, start + width - 1, y), fill="#739bc247")
        g.rectangle((start, 0, start + width - 1, height - 1), outline="#739bc2", width=2)
        if headings:
            label(g, (start + 14, 12), headings[index], 14, MINT, stroke=1)
        px, py = start + pivot[0], pivot[1]
        o.line((start, py, start + width - 1, py), fill=MINT)
        tick(o, px, py, 7, MINT)
        label(o, (px, py + 40), f"foot  ({pivot[0]}, {py})", fill=MINT, anchor="mm")
        for name, (dx, dy) in ANCHOR_LABELS.items():
            if name not in points:
                continue
            x, y = pair(points[name])
            x += start
            tick(a, x, y, 3, GOLD)
            axis(a, (x, y), points[name]["rotationDeg"], 10, GOLD)
            a.line((x, y, x + dx, y + dy), fill=GOLD)
            label(a, (x + dx, y + dy), name, 12, GOLD, "lm" if dx > 0 else "rm", stroke=1)
    return {"guide_grid": grid, "guide_origin": origin, "guide_anchors": anchors}


def board(width, height, title, subtitle):
    image = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(image)
    label(draw, (18, 9), title, 24)
    label(draw, (19, 42), subtitle, 14, MUTED)
    return image, draw


def strip(size, frames):
    result = Image.new("RGBA", (size[0] * len(frames), size[1]))
    for index, frame in enumerate(frames):
        result.paste(frame, (index * size[0], 0))
    return result


def format_anchors(points):
    return [f"{name:8}   {p['x']:>6g}  {p['y']:>6g} px  /  {p['rotationDeg']:>3g} deg" for name, p in points.items()]


def character_board(neutral, recomposed, silhouette, parts, frame, guide, meta):
    width, height = neutral.size
    result, draw = board(3 * width, height + 371, "Beginner / Character Reference",
                         f"Native left  /  {width} x {height} logical px  /  {meta['worldUnitsPerPixel']} WU/px  /  {meta['neutralHeightWorldUnits']:g} WU neutral height")
    for index, (name, image) in enumerate((("Neutral & anchors", guide), ("Six-part recomposition", recomposed), ("Outer contour", silhouette))):
        x = index * width
        draw.rectangle((x + 1, 85, x + width - 2, height + 84), fill=PANEL)
        label(draw, (x + 15, 65), name, 15, MINT)
        result.alpha_composite(image, (x, 85))
    label(draw, (15, height + 98), "Anchor   /   x   y   rotation", 14, MINT)
    for index, line in enumerate(format_anchors(frame["attachments"])):
        label(draw, (15 + (index % 4) * (3 * width // 4), height + 121 + 18 * (index // 4)), line, 13, MUTED)
    start_y = height + 163
    label(draw, (15, start_y), "Six editable body layers / F0 trim offsets", 16, MINT)
    body_box = meta["neutralBoundsPx"]
    for index, (name, image) in enumerate(parts.items()):
        x = index * (width // 2)
        thumb = image.crop(body_box)
        thumb.thumbnail((width // 2 - 22, 137), Image.Resampling.NEAREST)
        draw.rectangle((x + 6, start_y + 25, x + width // 2 - 7, start_y + 194), fill=PANEL)
        result.alpha_composite(thumb, (x + (width // 2 - thumb.width) // 2, start_y + 29))
        offset = frame["trim"][name]["offsetPx"]
        label(draw, (x + 13, start_y + 174), f"{name}  ({offset['x']}, {offset['y']})", 13)
    return result


def idle_board(image, frames, size):
    width, height = size
    details = []
    for f in frames:
        offsets = [f"{slot} ({p['offsetPx']['x']},{p['offsetPx']['y']})" for slot, p in f["trim"].items()]
        details.append((
            ("Anchor   /   x   y   rotation", format_anchors(f["attachments"])),
            ("Trim offsets   /   x, y", wrap("  ".join(offsets), width=51)),
            ("Full-body drawOrder   /   back to front", wrap(" > ".join(f["drawOrder"]), width=52)),
            ("Modular drawOrder   /   back to front", wrap(" > ".join(f["modularDrawOrder"]), width=52)),
        ))
    detail_height = max(sum(25 + 16 * len(lines) for _, lines in groups) for groups in details)
    result, draw = board(image.width, height + 104 + detail_height, "Beginner / Idle Animation Production",
                         f"{len(frames)} x {width} x {height} logical px   /   native left   /   original playback order")
    draw.rectangle((0, 85, image.width - 1, height + 84), fill=PANEL)
    result.alpha_composite(image, (0, 85))
    for f, groups in zip(frames, details):
        x, y = f["index"] * width + 14, height + 97
        label(draw, (x, 65), f"F{f['index']}    {f['durationTicks']} ticks", 15, MINT)
        for heading, lines in groups:
            label(draw, (x, y), heading, 13, MINT)
            y += 20
            for line in lines:
                label(draw, (x, y), line, 12, MUTED)
                y += 16
            y += 5
    return result


def weapon_grip_guide(size, points, safe_box):
    grip = Image.new("RGBA", (2 * size[0], size[1]))
    grip_draw = ImageDraw.Draw(grip)
    for index, point in enumerate(points):
        offset = size[0] * index
        x, y = pair(point)
        left, top, right, bottom = safe_box
        if index:
            left, right = size[0] - right, size[0] - left
        grip_draw.rectangle((offset + left, top, offset + right - 1, bottom - 1), outline="#80b7da")
        end_x = offset + x
        grip_draw.ellipse((end_x - 11, y - 11, end_x + 11, y + 11), outline="#f39cb4", width=2)
        grip_draw.line((end_x, y, end_x + 33, y), fill="#80b7da")
        tick(grip_draw, end_x, y, 6, GOLD)
        axis(grip_draw, (end_x, y), point["rotationDeg"], 46, GOLD)
    return grip


def weapon_preview(image, hand, points, size, hand_bounds):
    width, height = size
    result, draw = board(image.width, height + 319, "Beginner / Weapon Fitting",
                         "F0 neutral / grip pivot, sample +X axis and possible hand foreground")
    draw.rectangle((0, 85, image.width - 1, height + 84), fill=PANEL)
    result.alpha_composite(image, (0, 85))
    pair_hand = (hand, ImageOps.mirror(hand))
    for index, (point, crop) in enumerate(zip(points, pair_hand)):
        x, y = index * width + 15, height + 104
        name = "LEFT / ORIGINAL" if index == 0 else "RIGHT / MIRRORED"
        label(draw, (x, 65), f"{name}  ({point['x']:.2f}, {point['y']:.2f})  /  {point['rotationDeg']:g} deg", 14, MINT)
        label(draw, (x, y), "Main hand contour / 3x", 15, MINT)
        zoomed = crop.resize((crop.width * 3, crop.height * 3), Image.Resampling.NEAREST)
        draw.rectangle((x, y + 23, x + zoomed.width, y + 23 + zoomed.height), fill=PANEL)
        result.alpha_composite(zoomed, (x, y + 23))
        grip_x = points[0]["x"] - hand_bounds[0]
        grip_x = crop.width - grip_x if index else grip_x
        center = x + 3 * grip_x, y + 23 + 3 * (point["y"] - hand_bounds[1])
        tick(draw, *center, 7, GOLD)
        label(draw, (x, y + 32 + zoomed.height), "Gold: grip pivot and sample local +X", 12)
        label(draw, (x, y + 50 + zoomed.height), "Pink: optional foreground study area", 12)
        label(draw, (x, y + 68 + zoomed.height), "Blue inset: logical working area", 12)
    return result


def layer(name, file, visible=True):
    return {"name": name, "file": file, "offsetPx": {"x": 0, "y": 0}, "visible": visible}


def make_ora(name, size, layers, files):
    preview = composite(size, (files[item["file"]] for item in layers if item["visible"]))
    root = ET.Element("image", {"w": str(size[0]), "h": str(size[1]), "name": name, "version": "0.0.6"})
    stack = ET.SubElement(root, "stack")
    thumb = preview.copy()
    thumb.thumbnail((256, 256), Image.Resampling.LANCZOS)
    data = BytesIO()
    with ZipFile(data, "w") as archive:
        archive.writestr(ZipInfo("mimetype"), "image/openraster")
        for item in reversed(layers):
            source = f"data/{item['name']}.png"
            x, y = pair(item["offsetPx"])
            ET.SubElement(stack, "layer", {
                "name": item["name"], "src": source, "x": str(x), "y": str(y),
                "opacity": "1.0", "composite-op": "svg:src-over", "visibility": "visible" if item["visible"] else "hidden",
            })
            archive.writestr(ZipInfo(source), png(files[item["file"]]))
        archive.writestr(ZipInfo("stack.xml"), ET.tostring(root, encoding="utf-8", xml_declaration=True))
        archive.writestr(ZipInfo("mergedimage.png"), png(preview))
        archive.writestr(ZipInfo("Thumbnails/thumbnail.png"), png(thumb))
    return data.getvalue()


def generate(asset_root, output):
    neutral, idle, parts, manifest = load_reference(asset_root)
    size = neutral.size
    pivot = pair(manifest["footOriginPx"])
    frames = manifest["idle"]["frames"]
    attachments = [f["attachments"] for f in frames]
    neutral_parts = parts[0]
    recomposed = composite(size, neutral_parts.values())
    outline = Image.new("RGBA", size, MINT)
    alpha = neutral.getchannel("A")
    outline.putalpha(ImageChops.subtract(alpha.filter(ImageFilter.MaxFilter(3)), alpha))
    files = {"character/clean.png": neutral, "character/recomposed.png": recomposed, "character/silhouette.png": outline, "idle/clean.png": idle}
    sheets = {}

    def register(name, sheet_size, bottom, named_guides, top):
        for guide_name, image in named_guides.items():
            files[f"{name}/{guide_name}.png"] = image
        layers = bottom + [layer(key, f"{name}/{key}.png") for key in named_guides] + top
        sheets[name] = {"sizePx": sheet_size, "ora": f"{name}/layers.ora", "layersBottomToTop": layers, "annotated": f"{name}/annotated.png"}
        return composite(sheet_size, (files[item["file"]] for item in layers if item["visible"]))

    for name, clean, parts_by_frame, points in (("character", neutral, parts[:1], attachments[:1]), ("idle", idle, parts, attachments)):
        editable = []
        for part in neutral_parts:
            path = f"{name}/layers/{part}.png"
            files[path] = strip(size, [frame[part] for frame in parts_by_frame])
            editable.append(layer(f"editable_asset_{part}", path))
        canvas = register(name, clean.size, [layer("guide_character", f"{name}/clean.png", False), *editable],
                          guides(size, pivot, points), [])
        files[f"{name}/annotated.png"] = (character_board(neutral, recomposed, outline, neutral_parts, frames[0], canvas, manifest)
                                          if name == "character" else idle_board(canvas, frames, size))

    point = attachments[0]["mainHand"]
    mirrored = {**point, "x": round(2 * pivot[0] - point["x"], 10), "rotationDeg": (180 - point["rotationDeg"]) % 360}
    weapon = strip(size, (neutral, ImageOps.mirror(neutral)))
    working = frames[0]["trim"]["baseBody"]
    ox, oy = pair(working["offsetPx"])
    safe_box = ox, oy, ox + working["rectPx"]["width"], oy + working["rectPx"]["height"]
    hand_x, hand_y = map(round, pair(point))
    crop = hand_x - 24, hand_y - 20, hand_x + 24, hand_y + 20
    hand = neutral_parts["nearArm"].crop(crop)
    files["weapon/guide_character.png"] = weapon
    files["weapon/guide_hand_detail.png"] = strip(hand.size, (hand, ImageOps.mirror(hand)))
    files["weapon/editable_asset.png"] = Image.new("RGBA", weapon.size)
    grip_guides = guides(size, pivot, ({}, {}))
    grip_guides["guide_anchors"] = weapon_grip_guide(size, (point, mirrored), safe_box)
    canvas = register("weapon", weapon.size, [layer("guide_character", "weapon/guide_character.png")], grip_guides,
                      [layer("editable_asset", "weapon/editable_asset.png")])
    files["weapon/annotated.png"] = weapon_preview(canvas, hand, (point, mirrored), size, crop)
    manifest["weapon"] = {"referenceIdleFrame": 0, "leftGrip": point, "rightGrip": mirrored, "workingBoundsPx": safe_box, "leftHandDetailBoundsPx": crop}

    attack_size = size[0] * len(POSES), size[1]
    files["attack/editable_asset.png"] = Image.new("RGBA", attack_size)
    blank_guides = guides(size, pivot, ({},) * len(POSES), POSES)
    del blank_guides["guide_anchors"]
    canvas = register("attack", attack_size, [], blank_guides, [layer("editable_asset", "attack/editable_asset.png")])
    attack, draw = board(canvas.width, canvas.height + 108, "Beginner / Attack Pose Draft",
                         "Three candidate drawing poses / playback frame count and timing open")
    draw.rectangle((0, 85, canvas.width - 1, canvas.height + 84), fill=PANEL)
    attack.alpha_composite(canvas, (0, 85))
    candidates = []
    for index, name in enumerate(POSES):
        x = index * size[0]
        candidates.append({"pose": name, "sheetOriginPx": {"x": x, "y": 0}, "attachments": None, "drawOrder": None, "durationTicks": None})
    files["attack/annotated.png"] = attack
    manifest["attack"] = {"candidatePoses": candidates}

    encoded = {path: png(image) for path, image in files.items()}
    for name, sheet in sheets.items():
        encoded[sheet["ora"]] = make_ora(name, sheet["sizePx"], sheet["layersBottomToTop"], files)
    manifest["sheets"] = sheets
    manifest["files"] = {path: {"sizePx": files[path].size, "sha256": sha256(encoded[path]).hexdigest()} for path in files}
    manifest["files"].update({sheet["ora"]: {"sizePx": sheet["sizePx"], "sha256": sha256(encoded[sheet["ora"]]).hexdigest()} for sheet in sheets.values()})
    encoded["manifest.json"] = (json.dumps({"schemaVersion": 1, **manifest}, indent=2) + "\n").encode("utf-8")
    for name in encoded:
        require((output / name).resolve().is_relative_to(output), f"Output path leaves the production sheet directory: {name}")
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".production-", dir=output) as temporary:
        staged = Path(temporary)
        for name, data in encoded.items():
            path = staged / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        for name in encoded:
            target = output / name
            target.parent.mkdir(parents=True, exist_ok=True)
            (staged / name).replace(target)
    return len(encoded)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=PRODUCTION_ROOT / "beginner",
                        help="Generated output directory under art/production or outside the repository")
    args = parser.parse_args()
    output = args.output_dir.resolve()
    try:
        require(not output.is_relative_to(REPO) or output.is_relative_to(PRODUCTION_ROOT),
                "Output directory must be under art/production or outside the repository")
        total = generate(ASSET_ROOT, output)
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser.exit(1, f"Beginner production sheet: {error}\n")
    print(f"Wrote {total} files to {output}")


if __name__ == "__main__":
    main()
