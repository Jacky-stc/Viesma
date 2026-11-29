"""生成 Thorn Staff 貼圖、Beginner Staff Cast 圖集與素材稽核。"""
import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from math import ceil
from pathlib import Path
import re
from zipfile import ZipFile

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from character_pose_common import json_bytes, pack_pose_row, png, point, require


ASSETS = Path(__file__).resolve().parent
REPO = ASSETS.parents[1]
SOURCE = REPO / "art/production/beginner"
PXO = SOURCE / "attack/staff-cast-01/swing.pxo"
REFERENCE = PXO.with_suffix(".png")
MASTER = SOURCE / "weapon/thorn-staff-01/master.png"
EVIDENCE = REPO / "docs/evidence/vf-staff-1"
CALIBRATION = ASSETS / "staff-cast-01-calibration.json"
HASHES = (
    "a392871daa4f95227868372ddaf46ea39e690364071326e1caca9b49b7626e1d",
    "5b40e306a8a7154446e4790fa094a4abad5e73d604db9d1a22d111577e7bebbf",
    "6fdd2d08072c84af321367881a0a57e38b7619e1dc7c8b2cd97c5d85c00efa1e",
)
ORDER = ("head", "farArm", "farLeg", "nearLeg", "torso", "nearArm")
FRAME_NAMES = ("Windup", "Release", "Recovery")
POSE_ID = "beginner-staff-cast-01"
WEAPON_ID = "thorn-staff-01"
SIZE = (384, 384)
PIVOT = (192, 320)
WU_PER_PX = 0.3125
TEXTURE_LENGTH_WU = 100
MASTER_GRIP = (1273, 380)
MASTER_ORB = (1835, 369)
MASTER_BOTTOM = (59, 380)


def audited_bytes(path, expected):
    data = path.read_bytes()
    require(sha256(data).hexdigest() == expected, f"{path.name} differs from the audited source")
    return data


def read_png(data, size):
    with Image.open(BytesIO(data)) as image:
        require(image.format == "PNG" and image.mode == "RGBA" and image.size == size and data[24:26] == bytes((8, 6)),
                f"Expected a {size} 8-bit RGBA PNG")
        return image.copy()


def pair(value, prefix=""):
    match = re.fullmatch(rf"{prefix}\((-?\d+), (-?\d+)\)", value)
    require(match is not None, f"Unexpected PXO coordinate: {value}")
    return tuple(map(int, match.groups()))


def read_poses(data, reference):
    with ZipFile(BytesIO(data)) as archive:
        doc = json.loads(archive.read("data.json"))
        require(doc["pxo_version"] == 8 and doc["color_mode"] == 5 and (doc["size_x"], doc["size_y"]) == SIZE,
                "Expected the audited PXO 8 RGBA canvas")
        require(len(doc["layers"]) == len(ORDER) + 1 and tuple(layer["name"] for layer in doc["layers"][1:]) == ORDER,
                "Unexpected PXO body layer order")
        require(len(doc["frames"]) == len(FRAME_NAMES), "Expected three PXO frames")
        for layer in doc["layers"]:
            require(layer["visible"] and layer["opacity"] == 1 and layer["type"] == 0 and layer["parent"] == -1
                    and layer["blend_mode"] == 0 and not layer["effects"] and not layer["clipping_mask"],
                    "Expected visible, unmodified PXO pixel layers")
        frames = []
        for index, frame in enumerate(doc["frames"]):
            require(len(frame["cels"]) == len(doc["layers"]), "Unexpected PXO cel count")
            combined = Image.new("RGBA", SIZE)
            body = {}
            cels = {}
            for layer_index, cel in enumerate(frame["cels"]):
                require(cel["opacity"] == 1 and cel["z_index"] == 0, "Unexpected PXO cel blending or order")
                size = pair(cel["image_size"], "Vector2i")
                offset = pair(cel["offset"])
                raw = archive.read(f"image_data/frames/{index + 1}/layer_{layer_index + 1}")
                require(len(raw) == size[0] * size[1] * 4 and all(0 <= p <= limit - length for p, limit, length in zip(offset, SIZE, size)),
                        "Invalid PXO cel data or offset")
                image = Image.frombytes("RGBA", size, raw)
                if layer_index == 0:
                    require(image.getchannel("A").getbbox() is None, "Unexpected visible art in the auxiliary PXO layer")
                    continue
                slot = ORDER[layer_index - 1]
                layer = Image.new("RGBA", SIZE)
                layer.paste(image, offset)
                combined.alpha_composite(layer)
                body[slot] = layer
                cels[slot] = {"offsetPx": point(*offset), "sizePx": size, "rgbaSha256": sha256(raw).hexdigest()}
            exported = reference.crop((index * SIZE[0], 0, (index + 1) * SIZE[0], SIZE[1]))
            delta = ImageChops.difference(combined, exported)
            maximum = ImageChops.lighter(ImageChops.lighter(delta.getchannel("R"), delta.getchannel("G")),
                                         ImageChops.lighter(delta.getchannel("B"), delta.getchannel("A")))
            significant = maximum.point(lambda v: 255 if v > 2 else 0)
            difference = {
                "differentRgbaPixels": SIZE[0] * SIZE[1] - maximum.histogram()[0],
                "differentAlphaPixels": SIZE[0] * SIZE[1] - delta.getchannel("A").histogram()[0],
                "pixelsWithChannelDeltaOver2": significant.histogram()[255],
                "boundsWithChannelDeltaOver2": significant.getbbox(),
            }
            # 比對兩份已稽核來源。兩者維持獨立，來源更新時必須先確認差異。
            require(difference["differentRgbaPixels"] == (219, 537, 174)[index], "PXO/PNG differences changed")
            frames.append((body, combined, exported, cels, frame["duration"], difference, significant))
        return doc["fps"], frames


def clean_alpha(source):
    alpha = source.getchannel("A")
    core = alpha.point(lambda value: 255 if value >= 4 else 0)
    ImageDraw.floodfill(core, MASTER_GRIP, 128)
    core = core.point(lambda value: 255 if value == 128 else 0)
    effective = core.getbbox()
    require(effective == (59, 116, 2111, 570), "The audited staff silhouette bounds changed")
    # 填滿輪廓內部，再保留三像素邊帶。只移除輪廓外圍的 alpha 1–3 殘點。
    ImageDraw.floodfill(core, (0, 0), 128)
    core = core.point(lambda value: 255 if value != 128 else 0)
    edge = core.filter(ImageFilter.MaxFilter(7))
    removed = Counter(value for value, keep in zip(alpha.getdata(), edge.getdata()) if value and not keep)
    require(removed and max(removed) <= 3, "Cleanup would remove visible outline pixels")
    clean = Image.new("RGBA", source.size)
    clean.paste(source, mask=edge)
    return clean, effective, dict(sorted(removed.items()))


def convex_hull(points):
    def half(sequence):
        result = []
        for x, y in sequence:
            while len(result) >= 2:
                ax, ay = result[-2]
                bx, by = result[-1]
                if (bx - ax) * (y - ay) > (by - ay) * (x - ax):
                    break
                result.pop()
            result.append((x, y))
        return result[:-1]
    ordered = sorted(set(points))
    return half(ordered) + half(reversed(ordered))


def texture_variants(clean, effective):
    trim = clean.getchannel("A").getbbox()
    left, top, right, bottom = trim
    scale = (TEXTURE_LENGTH_WU / WU_PER_PX) / (effective[2] - effective[0])
    size = (ceil((right - left) * scale), ceil((bottom - top) * scale))
    window = (left, top, left + size[0] / scale, top + size[1] / scale)
    textures = {
        mode.name: clean.resize(size, mode, box=window)
        for mode in (Image.Resampling.NEAREST, Image.Resampling.BICUBIC, Image.Resampling.LANCZOS)
    }

    def trimmed(p):
        return point(*(round((coordinate - offset) * scale, 6) for coordinate, offset in zip(p, trim)))
    return textures, trim, scale, trimmed


def atlas_registration(id_, image, data, sprites, credit):
    return {
        "id": f"{id_}-atlas", "type": "atlas", "source": f"images/{id_}.png",
        "output": f"game-assets/{id_}-atlas.png", "sha256": sha256(data).hexdigest(),
        "width": image.width, "height": image.height, "optionalInDevelopment": True,
        "rights": {
            "kind": "original", "creator": "Viesma", "license": "project-owned", "attribution": credit,
            "evidence": "provenance/staff-cast-01.md", "generator": Path(__file__).name,
        },
        "sprites": sprites,
    }


def generate(assets, evidence, calibration_path):
    calibration = json.loads(calibration_path.read_text("utf-8-sig"))
    require(calibration["weaponAppearanceId"] == WEAPON_ID, "Unexpected staff calibration weapon")
    reference = read_png(audited_bytes(REFERENCE, HASHES[1]), (SIZE[0] * 3, SIZE[1]))
    fps, frames = read_poses(audited_bytes(PXO, HASHES[0]), reference)
    source = read_png(audited_bytes(MASTER, HASHES[2]), (2172, 724))
    clean, effective, removed = clean_alpha(source)
    textures, trim, scale, trimmed = texture_variants(clean, effective)
    texture = textures["BICUBIC"]
    hull_points = []
    silhouette = texture.getchannel("A").point(lambda value: 255 if value >= 16 else 0)
    for y in range(texture.height):
        bounds = silhouette.crop((0, y, texture.width, y + 1)).getbbox()
        if bounds:
            hull_points.extend((x, edge_y) for x in (bounds[0], bounds[2]) for edge_y in (y, y + 1))
    staff_meta = {
        "nativeAxis": "+X",
        "gripPx": calibration["gripPx"],
        "bottomPx": trimmed(MASTER_BOTTOM),
        "castOriginPx": calibration["castOriginPx"],
        "silhouettePx": [point(*p) for p in convex_hull(hull_points)],
    }
    padding = 2
    weapon_atlas = Image.new("RGBA", (texture.width + 2 * padding, texture.height + 2 * padding))
    weapon_atlas.paste(texture, (padding, padding))
    weapon_bytes = png(weapon_atlas)
    weapon_sprite = {
        "id": WEAPON_ID, "type": "player",
        "renderWidth": TEXTURE_LENGTH_WU, "renderHeight": round(texture.height * WU_PER_PX),
        "clips": {"idle": {"loop": False, "ticksPerFrame": 1, "frames": [
            {"x": padding, "y": padding, "width": texture.width, "height": texture.height},
        ]}},
        "weaponAppearance": {
            "appearanceId": WEAPON_ID, "label": "Thorn Staff 01", "attachment": "mainHand",
            "poseSetId": "beginner", "poseVersion": 1, "defaultSlot": "weaponBack",
            "lengthWorldUnits": TEXTURE_LENGTH_WU, "defaultLengthWorldUnits": calibration["lengthWorldUnits"],
            "staff": staff_meta,
        },
    }
    weapon = atlas_registration(WEAPON_ID, weapon_atlas, weapon_bytes, [weapon_sprite], "Viesma · Thorn Staff 01")
    rows, sprites, poses, frame_audits = [], [], [], []
    y = 0
    require(len(calibration["frames"]) == len(frames), "Expected one calibration per PXO frame")
    for index, (frame, fit, name) in enumerate(zip(frames, calibration["frames"], FRAME_NAMES)):
        body, combined, exported, cels, duration, difference, _ = frame
        require(set(fit) == {"index", "mainHand", "slot"} and fit["index"] == index,
                "Only mainHand and weapon slot can be calibrated per frame")
        require(fit["slot"] == "weaponBack", "Staff must draw immediately behind nearArm")
        row, entries, layers, _ = pack_pose_row(
            {"baseBody": combined, "sourceBody": exported, **body}, f"{POSE_ID}-atlas", f"{POSE_ID}-f{index}", y)
        rows.append((row, y))
        sprites.extend(entries)
        y += row.height + 2
        poses.append({
            **fit, "name": name, "duration": duration, "layers": layers,
            "drawOrder": ["backHair", *ORDER[:-1], "face", "frontHair", "weaponFront", "weaponBack", "nearArm"],
        })
        frame_audits.append({
            "index": index, "name": name, "sourceCels": cels, "duration": duration, "comparison": difference,
        })
    pose_atlas = Image.new("RGBA", (max(row.width for row, _ in rows), y - 2))
    for row, top in rows:
        pose_atlas.paste(row, (0, top))
    pose_bytes = png(pose_atlas)
    pose = atlas_registration(POSE_ID, pose_atlas, pose_bytes, sprites, "Viesma · Beginner Staff Cast 01")
    pose["staffCastPose"] = {
        "weaponAppearanceId": WEAPON_ID, "originalSizePx": {"width": SIZE[0], "height": SIZE[1]}, "pivotPx": point(*PIVOT),
        "sourceFacing": "left", "worldUnitsPerPixel": WU_PER_PX, "sourceFps": fps, "frames": poses,
    }
    (assets / "images").mkdir(parents=True, exist_ok=True)
    for id_, data in ((POSE_ID, pose_bytes), (WEAPON_ID, weapon_bytes)):
        (assets / "images" / f"{id_}.png").write_bytes(data)
    (assets / "experimental-staff-cast-01.json").write_bytes(json_bytes({"schemaVersion": 1, "atlases": [weapon, pose]}))

    evidence.mkdir(parents=True, exist_ok=True)
    (evidence / "asset-audit.json").write_bytes(json_bytes({
        "sources": {p.relative_to(REPO).as_posix(): digest for p, digest in zip((PXO, REFERENCE, MASTER), HASHES)},
        "sourceFps": fps, "frames": frame_audits, "masterSizePx": source.size,
        "rawAlphaBounds": source.getchannel("A").getbbox(), "effectiveBounds": effective, "sourceCrop": trim,
        "removedByAlpha": removed, "uniformScale": scale, "textureSizePx": texture.size, "filter": "BICUBIC",
        "masterAnchors": {"bottomPx": MASTER_BOTTOM, "gripPx": MASTER_GRIP, "castOriginPx": MASTER_ORB},
        "measuredGripPx": trimmed(MASTER_GRIP), "measuredCastOriginPx": trimmed(MASTER_ORB),
        "staff": staff_meta,
    }))
    board = Image.new("RGBA", (1010, 746), "#23374a")
    draw = ImageDraw.Draw(board)
    for index, (name, sample) in enumerate(textures.items()):
        y = 12 + index * 242
        draw.text((15, y), f"{name} / 3x nearest magnification", fill="white")
        board.alpha_composite(sample.resize((sample.width * 3, sample.height * 3), Image.Resampling.NEAREST), (15, y + 16))
    if name == "BICUBIC":
            for key, color in (("bottomPx", "#6fe4c4"), ("gripPx", "#ffe16c"), ("castOriginPx", "#ff9745")):
                p = staff_meta[key]
                x, marker_y = 15 + p["x"] * 3, y + 16 + p["y"] * 3
                draw.ellipse((x - 5, marker_y - 5, x + 5, marker_y + 5), outline=color, width=2)
    (evidence / "staff-derivation.png").write_bytes(png(board))
    comparison = Image.new("RGBA", (3 * 192, 3 * 215), "#23374a")
    draw = ImageDraw.Draw(comparison)
    for index, (_, combined, exported, _, _, difference, significant) in enumerate(frames):
        x = index * 192
        for row, (label, sample) in enumerate((("PXO layers", combined), ("PNG reference", exported),
                                               (f"Delta > 2: {difference['pixelsWithChannelDeltaOver2']} px",
                                                Image.new("RGBA", SIZE, "#ff927a")))):
            y = 215 * row
            if row == 2:
                sample.putalpha(significant)
            draw.text((x + 6, y + 2), f"F{index} {label}", fill="white")
            comparison.alpha_composite(sample.resize((192, 192), Image.Resampling.NEAREST if row < 2 else Image.Resampling.BOX), (x, y + 18))
    (evidence / "pxo-png-comparison.png").write_bytes(png(comparison))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ASSETS)
    parser.add_argument("--evidence", type=Path, default=EVIDENCE)
    parser.add_argument("--calibration", type=Path, default=CALIBRATION)
    args = parser.parse_args()
    generate(args.assets, args.evidence, args.calibration)
