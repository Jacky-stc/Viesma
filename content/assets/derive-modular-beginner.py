import argparse
import hashlib
import json
from pathlib import Path
import runpy

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parent
ATLAS = "beginner-modular-body-atlas"
SHEET_SHA256 = "65b15865a21b13553401dbb1121f8bee628edbe887e7de9e512b9ab23d19aa4c"
SIZE = 384
PADDING = 2
BODY = {
    "head": "head", "torso": "torso", "farArm": "far-arm", "nearArm": "near-arm",
    "farLeg": "far-leg", "nearLeg": "near-leg",
}
SHIRT = {
    "upperClothing": ("shirt", (204, 51, 146)),
    "farSleeve": ("far-sleeve", (30, 196, 243)),
    "nearSleeve": ("near-sleeve", (80, 219, 92)),
}
ORDER = (
    "accessoryBack", "backHair", "weaponBack", "farArm", "farSleeve", "farLeg", "nearLeg",
    "torso", "upperClothing", "nearArm", "nearSleeve", "head", "face", "frontHair",
    "weaponFront", "bodyForeground", "accessoryFront",
)
HEAD_LINE = ((110, 212), (193, 212), (205, 208), (214, 211), (222, 214), (285, 214))
FAR_LINE = ((212, 180), (223, 179), (234, 175), (246, 171), (264, 170), (273, 168))
NEAR_LINE = ((206, 212), (216, 211), (230, 208), (250, 208), (264, 209), (270, 217), (273, 224))


def line_at(value, points):
    for (start, left), (end, right) in zip(points, points[1:]):
        if value <= end:
            return left + (value - start) * (right - left) / (end - start)
    return points[-1][1]


def owner(x, y):
    if y < line_at(x, HEAD_LINE):
        return "head"
    if y < 274 and x < line_at(y, FAR_LINE):
        return "farArm"
    if y < 274 and x >= line_at(y, NEAR_LINE):
        return "nearArm"
    if y >= 268 + abs(x - 191) // 5:
        return "farLeg" if x < 191 else "nearLeg"
    return "torso"


def shirt_slots(x, y, part):
    far, near = line_at(y, FAR_LINE), line_at(y, NEAR_LINE)
    if 215 <= y <= 267 and part in ("torso", "farArm", "nearArm") and far - 5 <= x < near + 6:
        yield "upperClothing"
    if 219 <= y <= 247 and part in ("farArm", "torso") and x < far + 3:
        yield "farSleeve"
    if 219 <= y <= 244 and part == "nearArm":
        yield "nearSleeve"


def split(frame, neutral, lift, lift_at):
    images = {slot: Image.new("RGBA", frame.size) for slot in (*BODY, *SHIRT)}
    left, top, right, bottom = neutral.getchannel("A").getbbox()
    for x in range(left, right):
        for y in range(top, bottom):
            first = y - lift_at(x, y, lift)
            after = y + 1 - lift_at(x, y + 1, lift)
            for row in range(first, after):
                source_y = y if row - first <= after - row else y + 1
                color = frame.getpixel((x, row))
                if color != neutral.getpixel((x, source_y)):
                    raise ValueError(f"已驗收畫格與中性來源映射不同 {(lift, x, row)}")
                if not color[3]:
                    continue
                part = owner(x, source_y)
                images[part].putpixel((x, row), color)
                for slot in shirt_slots(x, source_y, part):
                    images[slot].putpixel((x, row), (*SHIRT[slot][1], color[3]))
    return images


def extrude(tile):
    padded = Image.new("RGBA", (tile.width + 2 * PADDING, tile.height + 2 * PADDING))
    pixels = padded.load()
    source = tile.load()
    for y in range(padded.height):
        for x in range(padded.width):
            pixels[x, y] = source[min(max(x - PADDING, 0), tile.width - 1), min(max(y - PADDING, 0), tile.height - 1)]
    return padded


def pack(frames):
    rows = [{slot: (image.getbbox(), image.crop(image.getbbox())) for slot, image in frame.items()} for frame in frames]
    heights = [max(tile.height for _, tile in row.values()) + 2 * PADDING + 2 for row in rows]
    width = max(sum(tile.width + 2 * PADDING + 2 for _, tile in row.values()) for row in rows)
    sheet = Image.new("RGBA", (width, sum(heights)))
    body_frames, clothing_frames = [], []
    sprites = {
        slot: {
            "id": f"beginner-modular-{suffix}", "type": "player", "renderWidth": 1, "renderHeight": 1,
            "clips": {"idle": {"loop": True, "ticksPerFrame": 6, "frames": []}},
        }
        for slot, suffix in (BODY | {slot: value[0] for slot, value in SHIRT.items()}).items()
    }
    y = 0
    for index, (row, height) in enumerate(zip(rows, heights)):
        layers = {}
        x = 0
        for slot, (box, tile) in row.items():
            padded = extrude(tile)
            sheet.paste(padded, (x, y))
            sprite = sprites[slot]
            sprite["renderWidth"] = max(sprite["renderWidth"], round(tile.width * 0.3125))
            sprite["renderHeight"] = max(sprite["renderHeight"], round(tile.height * 0.3125))
            rect = {"x": x + PADDING, "y": y + PADDING, "width": tile.width, "height": tile.height}
            sprite["clips"]["idle"]["frames"].append(rect)
            layers[slot] = {"spriteId": sprite["id"], "offsetPx": {"x": box[0], "y": box[1]}}
            x += padded.width + 2
        body_frames.append({"index": index, "drawOrder": list(ORDER), "layers": {slot: layers[slot] for slot in BODY}})
        clothing_frames.append({"index": index, "layers": {slot: layers[slot] for slot in SHIRT}})
        y += height
    sprites["head"]["modularIdlePose"] = {
        "schemaVersion": 2, "poseSetId": "beginner", "poseVersion": 2,
        "clips": {"idle": {"frames": body_frames}},
        "clothing": {
            "appearanceId": "diagnostic-shirt", "label": "Diagnostic shirt",
            "clips": {"idle": {"frames": clothing_frames}},
        },
    }
    return sheet, sprites, body_frames


def compare_frames(source_frames, sheet, sprites, poses, evidence):
    metrics = []
    board = Image.new("RGB", (790, 4 * 292), "#14202e")
    parts_image = Image.new("RGB", (6 * 180, 290), "#14202e")
    draw, part_labels = ImageDraw.Draw(board), ImageDraw.Draw(parts_image)
    crop = (105, 56, 284, 326)
    for index, (source, pose) in enumerate(zip(source_frames, poses)):
        result = Image.new("RGBA", source.size)
        for slot in (slot for slot in ORDER if slot in BODY):
            rect = sprites[slot]["clips"]["idle"]["frames"][index]
            x, y, w, h = (rect[key] for key in ("x", "y", "width", "height"))
            offset = pose["layers"][slot]["offsetPx"]
            result.alpha_composite(sheet.crop((x, y, x + w, y + h)), (offset["x"], offset["y"]))
            if index == 0:
                part = Image.new("RGBA", source.size, "#e9edf1")
                part.alpha_composite(sheet.crop((x, y, x + w, y + h)), (offset["x"], offset["y"]))
                tile_x = list(BODY).index(slot) * 180
                parts_image.paste(part.crop(crop), (tile_x, 20))
                part_labels.text((tile_x + 4, 4), slot, fill="white")
        diff = Image.new("RGB", source.size, "#e9edf1")
        stats = {"frame": index, "rgba": 0, "alpha": 0, "visible": 0, "transparentRgb": 0}
        for number, (a, b) in enumerate(zip(source.getdata(), result.getdata())):
            if a[3] > 0:
                diff.putpixel((number % SIZE, number // SIZE), (178, 192, 205))
            if a != b:
                stats["rgba"] += 1
                stats["alpha"] += int(a[3] != b[3])
                visible = a[3] > 0 or b[3] > 0
                stats["visible" if visible else "transparentRgb"] += 1
                diff.putpixel((number % SIZE, number // SIZE), (255, 49, 58) if visible else (195, 4, 111))
        for name in ("black", "white"):
            matte = Image.new("RGBA", source.size, name)
            stats[name] = sum(a != b for a, b in zip(Image.alpha_composite(matte, source).getdata(), Image.alpha_composite(matte, result).getdata()))
        stats["footDeltaPx"] = result.getbbox()[3] - source.getbbox()[3]
        foot_band = (0, 274, SIZE, SIZE)
        stats["footBandDelta"] = sum(
            a != b and (a[3] > 0 or b[3] > 0)
            for a, b in zip(source.crop(foot_band).getdata(), result.crop(foot_band).getdata())
        )
        if any(stats[key] for key in ("alpha", "visible", "black", "white", "footDeltaPx", "footBandDelta")):
            raise ValueError(f"分層後出現可見差異 {stats}")
        metrics.append(stats)
        matte = Image.new("RGBA", source.size, "#e9edf1")
        panels = [Image.alpha_composite(matte, image) for image in (source, result)]
        y = index * 292
        for column, (panel, label) in enumerate(zip((*panels, diff), ("Original", "Recomposed", "RGBA delta, alpha = 0"))):
            x = 103 + 216 * column
            board.paste(panel.crop(crop), (x, y + 20))
            draw.text((x, y + 3), label, fill="white")
        draw.text((7, y + 25), f"F{index}\n{stats['rgba']} RGBA px\n0 visible px", fill="white")
    evidence.mkdir(parents=True, exist_ok=True)
    board.save(evidence / "recomposition.png", optimize=True)
    parts_image.save(evidence / "six-body-parts.png", optimize=True)
    (evidence / "pixel-metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser(description="Derive the development modular Beginner atlas from the accepted Idle PNG")
    parser.add_argument("--output-dir", type=Path, required=True, help="Asset root for the new PNG and its manifest")
    parser.add_argument("--evidence-dir", type=Path, required=True, help="Location for packed atlas pixel comparisons")
    args = parser.parse_args()
    source = ROOT / "images/beginner-base-body-idle.png"
    if hashlib.sha256(source.read_bytes()).hexdigest() != SHEET_SHA256:
        raise ValueError("唯讀 Idle 來源不是已驗收版本")
    derive = runpy.run_path(str(ROOT / "derive-beginner-character.py"))
    with Image.open(source) as original:
        frames = [original.crop((i * SIZE, 0, (i + 1) * SIZE, SIZE)) for i in range(4)]
    split_frames = [split(frame, frames[0], lift, derive["idle_lift"]) for frame, lift in zip(frames, derive["IDLE_LIFTS"])]
    sheet, sprites, poses = pack(split_frames)
    output = args.output_dir / "images/beginner-modular-body.png"
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output, optimize=True)
    with Image.open(output) as decoded:
        compare_frames(frames, decoded, sprites, poses, args.evidence_dir)
    atlas = {
        "id": ATLAS, "type": "atlas", "source": "images/beginner-modular-body.png", "output": f"game-assets/{ATLAS}.png",
        "sha256": hashlib.sha256(output.read_bytes()).hexdigest(), "width": sheet.width, "height": sheet.height,
        "optionalInDevelopment": True,
        "rights": {
            "kind": "original", "creator": "Viesma", "license": "project-owned",
            "attribution": "Viesma · Beginner modular body and diagnostic shirt",
            "evidence": "provenance/beginner-character.md", "generator": Path(__file__).name,
        },
        "sprites": list(sprites.values()),
    }
    manifest = json.dumps({"schemaVersion": 1, "atlases": [atlas]}, indent=2)
    (args.output_dir / "experimental-modular-character.json").write_text(manifest + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
