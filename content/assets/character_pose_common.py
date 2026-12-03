"""共用角色姿勢的素材定標、組合及圖集打包。"""

from collections import Counter
import json
from math import atan2, ceil, cos, degrees, hypot, radians, sin
from pathlib import Path
from runpy import run_path

from PIL import Image, ImageChops, ImageDraw, ImageFilter


ASSETS = Path(__file__).resolve().parent
SHEET = run_path(str(ASSETS / "derive-beginner-production.py"))
extrude = run_path(str(ASSETS / "derive-modular-beginner.py"))["extrude"]
load_reference, load_atlas, box, pair, composite, png, require = (
    SHEET[key] for key in ("load_reference", "load_atlas", "box", "pair", "composite", "png", "require")
)

SIZE, PIVOT, WU_PER_PX = (384, 384), (192, 320), 0.3125
PART_ORDER = ("farArm", "farLeg", "nearLeg", "torso", "nearArm", "head")
FULL_ORDER = ("backHair", "weaponBack", "baseBody", "face", "frontHair", "weaponFront")
ORDER = ("backHair", *PART_ORDER[:4], "weaponBack", *PART_ORDER[4:], "face", "frontHair", "weaponFront")


def point(x, y):
    return {"x": round(x, 6), "y": round(y, 6)}


def bearing(start, end):
    return degrees(atan2(end[1] - start[1], end[0] - start[0]))


def alpha_at_least(image, minimum):
    return image.getchannel("A").point(lambda value: 255 if value >= minimum else 0)


def polygon(size, vertices):
    mask = Image.new("L", size)
    ImageDraw.Draw(mask).polygon(vertices, fill=255)
    return mask


def isolate_source(source, seed):
    raw = source.getchannel("A")
    core = alpha_at_least(source, 4)
    ImageDraw.floodfill(core, seed, 128)
    core = core.point(lambda value: 255 if value == 128 else 0)
    perimeter = core.filter(ImageFilter.MaxFilter(3))
    isolated = ImageChops.subtract(alpha_at_least(source, 4), perimeter)
    width = isolated.width
    pixels = {(index % width, index // width) for index, alpha in enumerate(isolated.tobytes()) if alpha}
    components = Counter()
    while pixels:
        connected = [pixels.pop()]
        for x, y in connected:
            for neighbor in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if neighbor in pixels:
                    pixels.remove(neighbor)
                    connected.append(neighbor)
        components[len(connected)] += 1
    clean = Image.new("RGBA", source.size)
    clean.paste(source, mask=perimeter)
    removed = ImageChops.subtract(raw, clean.getchannel("A"))
    return clean, {
        "alphaHistogram": raw.histogram(), "alphaNonzeroBoundsPx": raw.getbbox(),
        "alphaAtLeast16BoundsPx": alpha_at_least(source, 16).getbbox(),
        "mainComponentAlphaAtLeast4BoundsPx": core.getbbox(), "cleanBoundsPx": clean.getbbox(),
        "removedNonzeroAlpha": {i: count for i, count in enumerate(removed.histogram()) if i and count},
        "isolatedComponentSizesAtAlpha4": dict(sorted(components.items())),
        "isolatedSinglePixelsAtAlpha4": components[1],
    }


def layer_pixels(image, mask):
    result = Image.new("RGBA", image.size)
    result.paste(image, mask=mask)
    return result


def contact(image, bounds):
    alpha = alpha_at_least(image, 128)
    extent = alpha.crop(bounds).getbbox()
    require(extent is not None, "找不到腳底")
    y = bounds[1] + extent[3]
    xs = [x for x in range(bounds[0], bounds[2]) if alpha.getpixel((x, y - 1))]
    return {"x": (xs[0] + xs[-1] + 1) / 2, "y": y, "xSpanPx": [xs[0], xs[-1] + 1], "contactPixels": len(xs)}


def normalize(clean, idle_head, idle_attachments, pose):
    origin = pose["origin"]
    head_edge = pose["headEdge"]
    part_edges = pose["partEdges"]
    landmarks = pose["landmarks"]
    head_placement = pose["headPlacement"]
    ox, oy = origin
    trace = polygon(clean.size, [(x + ox, y + oy) for x, y in head_edge])
    source_head = ImageChops.multiply(alpha_at_least(clean, 16), trace).getbbox()
    head_bounds = idle_head.getbbox()
    sole_boxes = pose["soleBoxes"]
    far_sole, near_sole = (contact(clean, (ox + left, oy + top, ox + right, oy + bottom))
                          for left, top, right, bottom in sole_boxes)
    source_foot = ((far_sole["x"] + near_sole["x"]) / 2, max(far_sole["y"], near_sole["y"]))
    scale = (head_bounds[3] - head_bounds[1]) / (source_head[3] - source_head[1])

    def local(vertex):
        return PIVOT[0] + (vertex[0] + ox - source_foot[0]) * scale, PIVOT[1] + (vertex[1] + oy - source_foot[1]) * scale

    def mask(vertices):
        return polygon(SIZE, [tuple(round(value) for value in local(vertex)) for vertex in vertices])

    original = clean.transform(SIZE, Image.Transform.AFFINE, (
        1 / scale, 0, source_foot[0] - PIVOT[0] / scale,
        0, 1 / scale, source_foot[1] - PIVOT[1] / scale,
    ), Image.Resampling.BICUBIC)
    # 鞋底的接觸邊界落在像素列 320 的上緣。清除 resample 低 alpha 外溢。
    original.paste((0, 0, 0, 0), (0, PIVOT[1], SIZE[0], SIZE[1]))
    head = Image.new("RGBA", SIZE)
    head.paste(idle_head.crop(head_bounds), tuple(head_placement))
    body = layer_pixels(original, ImageChops.invert(ImageChops.lighter(mask(head_edge), alpha_at_least(head, 1))))
    # 換頭後只沿肩上緣補回母稿剪影內的接合像素，以相鄰肩片原色延伸。
    join = mask(pose["join"])
    retouch = join.getbbox()
    seam_pixels = 0
    for y in range(retouch[1], retouch[3]):
        for x in range(retouch[0], retouch[2]):
            if not join.getpixel((x, y)) or head.getpixel((x, y))[3] or original.getpixel((x, y))[3] < 128:
                continue
            if body.getpixel((x, y))[3] >= 192:
                continue
            for dx, dy in ((0, 1), (0, 2), (1, 2), (1, 3)):
                color = body.getpixel((x + dx, y + dy))
                if color[3] >= 192:
                    body.putpixel((x, y), color)
                    seam_pixels += 1
                    break
    layers = {"head": head}
    available = Image.new("L", SIZE, 255)
    hidden = pose["hidden"]
    for slot, edge in part_edges.items():
        owned = ImageChops.multiply(available, mask(edge))
        layers[slot] = layer_pixels(body, owned)
        available = ImageChops.subtract(available, owned)
    layers["torso"] = layer_pixels(body, available)
    for slot in hidden:
        body.paste((0, 0, 0, 0), mask=alpha_at_least(layers[slot], 1))
        layers[slot] = Image.new("RGBA", SIZE)
    normalized = composite(SIZE, (body, head))
    layers = {slot: layers[slot] for slot in PART_ORDER}
    require(all(bool(layer.getbbox()) == (slot not in hidden) for slot, layer in layers.items()), "素體部件的可見區和遮擋標記不符")
    dx, dy = head_placement[0] - head_bounds[0], head_placement[1] - head_bounds[1]
    anchors = {
        slot: {**point(idle_attachments[slot]["x"] + dx, idle_attachments[slot]["y"] + dy), "rotationDeg": 0}
        for slot in ("head", "face")
    }
    for slot, wrist in (("torso", None), ("mainHand", "nearWrist"), ("offHand", "farWrist")):
        center = local(landmarks[slot])
        angle = round(bearing(local(landmarks[wrist]), center)) % 360 if wrist else pose["torsoAngle"]
        anchors[slot] = {**point(*center), "rotationDeg": angle}
    anchors["foot"] = {**point(*PIVOT), "rotationDeg": 0}
    soles = {}
    for slot in ("near", "far"):
        soles[slot] = contact(layers[f"{slot}Leg"], (0, 300, 384, 320))
        anchors[f"{slot}Sole"] = {**point(soles[slot]["x"], soles[slot]["y"]), "rotationDeg": 0}
    sole_rows = [sole["y"] for sole in soles.values()]
    require(max(sole_rows) == PIVOT[1] and min(sole_rows) >= PIVOT[1] - 3, "有效腳底接觸列超出容許值")

    def segment_lengths(joints):
        return [round(hypot(landmarks[b][0] - landmarks[a][0], landmarks[b][1] - landmarks[a][1]), 3)
                for a, b in zip(joints, joints[1:])]

    audit = {
        "headBoundsPx": source_head, "headBoundsAlphaThreshold": 16, "neutralHeadBoundsPx": head_bounds,
        "sourceFootOriginPx": source_foot, "sourceSoles": {"near": near_sole, "far": far_sole},
        "landmarkPx": {slot: point(x + ox, y + oy) for slot, (x, y) in landmarks.items()},
        "sourceTorsoShoulderToHipPx": segment_lengths(("nearShoulder", "nearHip"))[0],
        "sourceArmSegmentsPx": {side: segment_lengths(tuple(side + suffix for suffix in ("Shoulder", "Elbow", "Wrist")))
                                for side in ("near", "far")},
        "sourceLegSegmentsPx": {side: segment_lengths(tuple(side + suffix for suffix in ("Hip", "Knee", "Ankle")))
                                for side in ("near", "far")},
        "sourceHeadToLogicalScale": scale, "headTranslationFromIdlePx": [dx, dy], "logicalSoles": soles,
        "headReplacementBoundsPx": head.getbbox(), "normalizedOriginalBoundsPx": original.getbbox(),
        "normalizedBoundsPx": normalized.getbbox(), "shoulderJoinRetouchPixels": seam_pixels,
    }
    return original, normalized, layers, anchors, audit


def affine(image, source, target, scale, angle, size):
    radians_inverse = radians(angle)
    c, s = cos(radians_inverse) / scale, sin(radians_inverse) / scale
    x, y = source
    tx, ty = target
    return image.transform(size, Image.Transform.AFFINE,
                           (c, s, x - c * tx - s * ty, -s, c, y + s * tx - c * ty), Image.Resampling.BICUBIC)


def appearance_and_weapon(reference, anchors, near_arm, blade_bearing, grip_offset):
    manifests = ("experimental-character.json", "experimental-modular-character.json", "experimental-training-sword-01.json")
    atlases = {atlas["id"]: atlas for name in manifests for atlas in json.loads((ASSETS / name).read_text("utf-8"))["atlases"]}

    def texture(atlas, sprite):
        return load_atlas(ASSETS, atlas).crop(box(sprite["clips"]["idle"]["frames"][0]))

    atlas = atlases["training-sword-01-atlas"]
    weapon_sprite = atlas["sprites"][0]
    weapon = weapon_sprite["weaponAppearance"]
    image = texture(atlas, weapon_sprite)
    origin, tip = pair(weapon["originPx"]), pair(weapon["bladeTipPx"])
    scale = weapon["defaultCalibration"]["scale"] * weapon["defaultLengthWorldUnits"] / weapon["lengthWorldUnits"]
    main = anchors["mainHand"]
    dx, dy = grip_offset
    grip = (main["x"] + dx, main["y"] + dy)
    cal = {"xPx": dx, "yPx": dy, "scale": weapon["defaultCalibration"]["scale"],
           "rotationDeg": (blade_bearing - main["rotationDeg"] + 180) % 360 - 180,
           "lengthWorldUnits": weapon["defaultLengthWorldUnits"], "slot": "weaponBack"}
    rotation = blade_bearing - bearing(origin, tip)
    projection = hypot(tip[0] - origin[0], tip[1] - origin[1]) * scale
    fitted_tip = (grip[0] + projection * cos(radians(blade_bearing)), grip[1] + projection * sin(radians(blade_bearing)))
    require(near_arm.getpixel(tuple(map(int, grip)))[3] >= 128, "握柄須位於近手可見區")
    padding = 224
    working = (SIZE[0] + 2 * padding, SIZE[1] + 2 * padding)
    sword = affine(image, origin, (grip[0] + padding, grip[1] + padding), scale, rotation, working)
    sword_box = sword.getbbox()
    appearance = {}
    for slot, meta in reference["appearanceCalibration"].items():
        atlas = atlases[meta["atlasId"]]
        sprite = next(sprite for sprite in atlas["sprites"] if sprite["id"] == meta["spriteId"])
        cal_part = meta["defaultCalibration"]
        x, y = pair(anchors[meta["attachment"]])
        appearance[slot] = (texture(atlas, sprite), pair(meta["originPx"]),
                            (x + cal_part["xPx"], y + cal_part["yPx"]), cal_part["scale"])
    expanded_layers = {"weaponBack": sword}
    for slot, (sprite, origin_part, target, scale_part) in appearance.items():
        expanded_layers[slot] = affine(sprite, origin_part, (target[0] + padding, target[1] + padding), scale_part, 0, working)
    boxes = [layer.getbbox() for layer in expanded_layers.values()]
    left, top = (min(b[i] for b in boxes) for i in (0, 1))
    right, bottom = (max(b[i] for b in boxes) for i in (2, 3))
    require(0 < left < right < working[0] and 0 < top < bottom < working[1], "試貼工作範圍裁切武器")
    overhang = max(0, padding - left, right - padding - SIZE[0])
    extension = 8 * ceil((overhang + 2) / 8) if overhang else 0
    above = 8 * ceil((padding - top + 2) / 8) if top < padding else 0
    below = 8 * ceil((bottom - padding - SIZE[1] + 2) / 8) if bottom > padding + SIZE[1] else 0
    size = (SIZE[0] + 2 * extension, SIZE[1] + above + below)
    crop = (padding - extension, padding - above, working[0] - padding + extension, padding + SIZE[1] + below)
    fittings = {slot: layer.crop(crop) for slot, layer in expanded_layers.items()}
    return fittings, size, {
        "calibration": cal, "gripPx": point(*grip), "tipPx": point(*fitted_tip), "bladeBearingDeg": blade_bearing,
        "spriteRotationDeg": round(rotation, 6), "gripNearArmAlpha": near_arm.getpixel(tuple(map(int, grip)))[3],
        "weaponBoundsPx": [value - padding for value in sword_box],
        "canvasOffsetPx": [extension, above],
    }


def pack_pose_row(atlas_layers, atlas_id, prefix, row_y=0, *, world_units_per_pixel=WU_PER_PX):
    bounds = {}
    tiles = {}
    for slot, image in atlas_layers.items():
        left, top, right, bottom = image.getbbox()
        # 完整比較圖直接取樣。保留透明邊，讓縮放行為與六片的離屏合成一致。
        margin = 2 if slot in ("baseBody", "sourceBody") else 0
        bounds[slot] = (left - margin, top - margin, right + margin, bottom + margin)
        tiles[slot] = image.crop(bounds[slot])
    size = (sum(tile.width + 6 for tile in tiles.values()), max(tile.height for tile in tiles.values()) + 4)
    atlas = Image.new("RGBA", size)
    sprites, layers, trim = [], {}, {}
    x = 0
    for slot, tile in tiles.items():
        atlas.paste(extrude(tile), (x, 0))
        sprite_id = prefix + "-" + "".join("-" + char.lower() if char.isupper() else char for char in slot)
        rect = {**point(x + 2, row_y + 2), "width": tile.width, "height": tile.height}
        sprites.append({
            "id": sprite_id, "type": "player",
            "renderWidth": max(1, round(tile.width * world_units_per_pixel)),
            "renderHeight": max(1, round(tile.height * world_units_per_pixel)),
            "clips": {"idle": {"loop": False, "ticksPerFrame": 1, "frames": [rect]}},
        })
        layers[slot] = {"spriteId": sprite_id, "offsetPx": point(*bounds[slot][:2])}
        trim[slot] = {**layers[slot], "rectPx": rect, "atlasId": atlas_id}
        x += tile.width + 6
    return atlas, sprites, layers, trim


def panels(title, subtitle, images, cell=(384, 384)):
    width, height = cell
    canvas, draw = SHEET["board"](len(images) * (width + 16) + 16, height + 104, title, subtitle)
    for i, (caption, image) in enumerate(images):
        x = 16 + i * (width + 16)
        draw.rectangle((x, 92, x + width - 1, 92 + height - 1), fill=SHEET["PANEL"])
        SHEET["label"](draw, (x, 69), caption, 14, SHEET["MINT"])
        canvas.alpha_composite(image, (x + (width - image.width) // 2, 92 + (height - image.height) // 2))
    return canvas


def json_bytes(value):
    return (json.dumps(value, indent=2) + "\n").encode("utf-8")
