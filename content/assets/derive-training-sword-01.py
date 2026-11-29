"""Derive the reviewed Training Sword atlas and fitting evidence."""

import argparse
from hashlib import sha256
import json
from math import atan2, ceil, cos, degrees, radians, sin
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps


ASSETS = Path(__file__).resolve().parent
REPO = ASSETS.parents[1]
MASTER = REPO / "art/source/characters/beginner/weapons/training-sword-01/master.png"
MASTER_SHA = "51797d43d1ea6a65b179f99c6600eaf047032d1ddbf97c68ee593767701823f6"
GRIP = (513, 1093)
TIP = (511, 240.5)
GUARD = (513, 948)
POMMEL = (513, 1230)
LENGTH_WU = 48
DEFAULT_LENGTH_WU = 64
DEFAULT_CALIBRATION = {"xPx": 8, "yPx": 0.5, "scale": 1.03, "rotationDeg": 107}
# 保留初次遮擋試貼的歷史比較圖。
CALIBRATION = {"xPx": 8, "yPx": 5, "scale": 1, "rotationDeg": -117}
PADDING = 2
ID = "training-sword-01"


def save_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8", newline="\n")


def point(value):
    return {"x": round(value[0], 6), "y": round(value[1], 6)}


def clean_alpha(source):
    alpha = source.getchannel("A")
    core = alpha.point(lambda value: 255 if value >= 4 else 0)
    ImageDraw.floodfill(core, GRIP, 128)
    core = core.point(lambda value: 255 if value == 128 else 0)
    if core.getbbox() != (299, 240, 722, 1270):
        raise ValueError("Training Sword core bounds differ from the audited silhouette")
    edge = core.filter(ImageFilter.MaxFilter(3))
    clean = Image.new("RGBA", source.size)
    clean.paste(source, mask=edge)
    removed = [value for value, keep in zip(alpha.getdata(), edge.getdata()) if value and not keep]
    if not removed or max(removed) >= 8:
        raise ValueError("Training Sword cleanup would remove pixels with alpha 8 or higher")
    histogram = alpha.histogram()
    return clean, core.getbbox(), {
        "transparent": histogram[0],
        "partlyTransparent": sum(histogram[1:255]),
        "opaque": histogram[255],
        "alphaBands": {f"{lo}-{hi}": sum(histogram[lo:hi+1]) for lo, hi in ((1, 3), (4, 15), (16, 63), (64, 127), (128, 223), (224, 249), (250, 254))},
        "removedByAlpha": {value: removed.count(value) for value in sorted(set(removed))},
        "removedVisible": len(removed),
        "isolatedAlpha4Pixels": sum(value >= 4 and not keep for value, keep in zip(alpha.getdata(), core.getdata())),
    }


def derive_texture(clean, core, units_per_px):
    left, top, right, bottom = clean.getbbox()
    scale = LENGTH_WU / units_per_px / (core[3] - core[1])
    size = (ceil((right - left) * scale), ceil((bottom - top) * scale))
    texture = clean.transform(size, Image.Transform.AFFINE, (1 / scale, 0, left, 0, 1 / scale, top), Image.Resampling.BICUBIC)
    origin = point(((GRIP[0] - left) * scale, (GRIP[1] - top) * scale))
    tip = point(((TIP[0] - left) * scale, (TIP[1] - top) * scale))
    # 同一等比逆轉換同時定位剪裁後支點與劍尖。
    atlas = ImageOps.expand(texture, PADDING)
    return texture, atlas, origin, tip, (left, top, right, bottom), scale


def registration(atlas, digest, origin, tip, units_per_px):
    width, height = atlas.width - 2 * PADDING, atlas.height - 2 * PADDING
    return {
        "schemaVersion": 1,
        "atlases": [{
            "id": f"{ID}-atlas", "type": "atlas", "source": f"images/{ID}.png", "output": f"game-assets/{ID}-atlas.png",
            "sha256": digest, "width": atlas.width, "height": atlas.height, "optionalInDevelopment": True,
            "rights": {"kind": "original", "creator": "Viesma", "license": "project-owned",
                       "attribution": "Viesma · Training Sword 01",
                       "evidence": "provenance/training-sword-01.md", "generator": Path(__file__).name},
            "sprites": [{
                "id": ID, "type": "player",
                "renderWidth": round(width * units_per_px), "renderHeight": round(height * units_per_px),
                "clips": {"idle": {"loop": False, "ticksPerFrame": 1, "frames": [
                    {"x": PADDING, "y": PADDING, "width": width, "height": height},
                ]}},
                "weaponAppearance": {
                    "appearanceId": ID, "label": "Training Sword 01", "attachment": "mainHand",
                    "poseSetId": "beginner", "poseVersion": 1, "defaultSlot": "weaponBack",
                    "lengthWorldUnits": LENGTH_WU, "defaultLengthWorldUnits": DEFAULT_LENGTH_WU,
                    "originPx": origin, "bladeTipPx": tip, "defaultCalibration": DEFAULT_CALIBRATION,
                },
            }],
        }],
    }


def title(draw, x, y, value, size=16):
    draw.text((x, y), value, fill="#f0f5fd", font=ImageFont.load_default(size=size))


def contact_sheet(folder, source, clean, texture, trim, origin, tip):
    # 對照前後使用相同構圖與底色，另放大輸出圖框標示支點。
    board = Image.new("RGBA", (1120, 760), "#162536")
    draw = ImageDraw.Draw(board)
    title(draw, 16, 10, "Training Sword 01 / Source and atlas derivation", 24)
    for x, label, image in ((20, "Source RGBA / light matte", source), (375, "Cleaned / same matte", clean)):
        pane = Image.new("RGBA", (335, 650), "#d6e1ed")
        fitted = ImageOps.contain(image, pane.size, Image.Resampling.LANCZOS)
        pane.alpha_composite(fitted, ((pane.width - fitted.width) // 2, (pane.height - fitted.height) // 2))
        board.alpha_composite(pane, (x, 72))
        title(draw, x, 47, label)
    zoom = 4
    left, top = 795, 82
    sprite = texture.resize((texture.width * zoom, texture.height * zoom), Image.Resampling.NEAREST)
    board.alpha_composite(sprite, (left, top))
    grip = (left + zoom * origin["x"], top + zoom * origin["y"])
    blade = (left + zoom * tip["x"], top + zoom * tip["y"])
    draw.line((*grip, *blade), fill="#61f2c3", width=2)
    draw.ellipse((grip[0] - 6, grip[1] - 6, grip[0] + 6, grip[1] + 6), outline="#f6cc79", width=2)
    title(draw, 747, 47, "Trimmed atlas frame / 4x")
    title(draw, 735, 708, "Gold: grip pivot    Mint: native blade axis")
    title(draw, 20, 728, f"Master crop (exclusive): {trim}")
    board.save(folder / "source-and-axis.png")


def fitted_image(body, texture, anchor, origin, native_axis, scale=1, front=False):
    rotation = radians(anchor["rotationDeg"] + CALIBRATION["rotationDeg"] - native_axis)
    c, s = cos(rotation) / scale, sin(rotation) / scale
    x, y = anchor["x"] + CALIBRATION["xPx"], anchor["y"] + CALIBRATION["yPx"]
    sword = texture.transform(body.size, Image.Transform.AFFINE,
                              (c, s, origin["x"] - c * x - s * y, -s, c, origin["y"] + s * x - c * y),
                              Image.Resampling.BICUBIC)
    result = Image.new("RGBA", body.size)
    for layer in ((body, sword) if front else (sword, body)):
        result.alpha_composite(layer)
    return result


def fitting_sheets(folder, texture, origin, native_axis, master, pose):
    width = height = master.height
    frames = pose["clips"]["idle"]["frames"]
    anchor = frames[0]["attachments"]["mainHand"]
    neutral = master.crop((0, 0, width, height))
    front = fitted_image(neutral, texture, anchor, origin, native_axis, front=True)
    behind = fitted_image(neutral, texture, anchor, origin, native_axis)
    fit = Image.new("RGBA", (4 * width, height + 320), "#162536")
    draw = ImageDraw.Draw(fit)
    title(draw, 16, 11, "Training Sword 01 / Grip occlusion and mirror", 24)
    for column, (name, image) in enumerate((("A / In front", front), ("B / Behind", behind),
                                           ("B / Mirrored right", ImageOps.mirror(behind)))):
        x = column * width
        fit.alpha_composite(image, (x, 65))
        title(draw, x + 16, 43, name)
    for column, (name, image, x) in enumerate((("A / Grip 3x", front, anchor["x"]),
                                              ("B / Grip 3x", behind, anchor["x"]),
                                              ("B / Right grip 3x", ImageOps.mirror(behind), width - anchor["x"]))):
        cx, cy = round(x), round(anchor["y"])
        crop = image.crop((cx - 48, cy - 33, cx + 48, cy + 33)).resize((288, 198), Image.Resampling.NEAREST)
        fit.alpha_composite(crop, (column * width + 16, height + 99))
        title(draw, column * width + 16, height + 75, name)
    fit.crop((0, 0, 3 * width, fit.height)).save(folder / "occlusion-and-mirror.png")
    for name, heading, cases in (
        ("sizes", "48 WU is 60% of the 80 WU neutral body", [
            (f"{length} WU / {length / 80:.0%}", fitted_image(neutral, texture, anchor, origin, native_axis, length / LENGTH_WU))
            for length in (36, 48, 64)
        ]),
        ("idle", "Training Sword 01 / Four original Idle frames", [
            (f"F{index}", fitted_image(master.crop((index * width, 0, (index + 1) * width, height)), texture,
                                      frame["attachments"]["mainHand"], origin, native_axis))
            for index, frame in enumerate(frames)
        ]),
    ):
        board = Image.new("RGBA", (width * len(cases), height + 70), "#162536")
        draw = ImageDraw.Draw(board)
        title(draw, 16, 10, heading, 24)
        for index, (label, image) in enumerate(cases):
            title(draw, index * width + 16, 44, label)
            board.alpha_composite(image, (index * width, 65))
        board.save(folder / f"{name}.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ASSETS)
    parser.add_argument("--evidence-dir", type=Path, default=REPO / "docs/evidence/vf4/training-sword-01")
    args = parser.parse_args()
    master_bytes = MASTER.read_bytes()
    if sha256(master_bytes).hexdigest() != MASTER_SHA:
        parser.error("The master PNG does not match the audited SHA-256")
    with Image.open(MASTER) as image:
        if image.format != "PNG" or image.mode != "RGBA" or master_bytes[24:26] != bytes((8, 6)):
            parser.error("Expected an 8-bit RGBA PNG")
        source = image.copy()
    meta = json.loads((ASSETS / "experimental-character.json").read_text(encoding="utf-8"))
    idle = next(atlas for atlas in meta["atlases"] if atlas["id"] == "beginner-base-body-idle-atlas")
    pose = idle["sprites"][0]["idlePose"]
    units = pose["worldUnitsPerPixel"]
    clean, core, stats = clean_alpha(source)
    texture, atlas, grip, tip, trim, scale = derive_texture(clean, core, units)
    atlas_file = args.output_dir / "images" / f"{ID}.png"
    atlas_file.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(atlas_file, optimize=True)
    manifest = registration(atlas, sha256(atlas_file.read_bytes()).hexdigest(), grip, tip, units)
    save_json(args.output_dir / "experimental-training-sword-01.json", manifest)
    evidence = args.evidence_dir
    evidence.mkdir(parents=True, exist_ok=True)
    native = degrees(atan2(tip["y"] - grip["y"], tip["x"] - grip["x"]))
    save_json(evidence / "audit.json", {
        "masterSha256": MASTER_SHA, "masterSizePx": source.size, "pngColorType": master_bytes[25],
        "rawAlphaBounds": source.getbbox(), "coreBounds": core, "cleanAlphaBounds": clean.getbbox(),
        **stats,
        "masterGripPx": point(GRIP), "masterTipPx": point(TIP), "masterGuardPx": point(GUARD), "masterPommelPx": point(POMMEL),
        "trimOffsetPx": point(trim[:2]), "uniformSourceScale": scale,
        "textureSizePx": texture.size, "atlasSizePx": atlas.size, "gripPx": grip, "bladeTipPx": tip, "nativeAxisDeg": native,
        "weaponType": "one-handed-sword", "lengthWorldUnits": LENGTH_WU, "nominalLengthPx": LENGTH_WU / units,
        "defaultCalibration": CALIBRATION,
    })
    contact_sheet(evidence, source, clean, texture, trim, grip, tip)
    with Image.open(ASSETS / idle["source"]) as sheet:
        fitting_sheets(evidence, texture, grip, native, sheet, pose)


if __name__ == "__main__":
    main()
