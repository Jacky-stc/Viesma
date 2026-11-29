"""由同一套母稿生成三格 Beginner 攻擊素體與試貼證據。"""

import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

from character_pose_common import (
    FULL_ORDER, ORDER, PART_ORDER, PIVOT, SHEET, SIZE, alpha_at_least, appearance_and_weapon,
    composite, isolate_source, json_bytes, load_reference, normalize, pack_pose_row, panels, png, require,
)


ASSETS = Path(__file__).resolve().parent
REPO = ASSETS.parents[1]
SOURCE = REPO / "art/source/characters/beginner/attack/one-hand-slash-02"
POSES = ASSETS / "one-hand-slash-02-poses.json"
OUTPUT = REPO / "art/production/beginner/attack/one-hand-slash-02"
EVIDENCE = REPO / "docs/evidence/vf4/one-hand-slash-02"
TIMINGS = ((4, 1, 9), (4, 3, 7))
ATLAS_ID = "beginner-one-hand-slash-02-atlas"


def expand(image, size, offset):
    result = Image.new("RGBA", size)
    result.paste(image, tuple(offset))
    return result


def prepare_pose(spec, idle_head, reference):
    source_path = SOURCE / (spec["name"] + ".png")
    data = source_path.read_bytes()
    require(sha256(data).hexdigest() == spec["sha256"], f"{source_path.name} 母稿變更，須重新描量")
    with Image.open(BytesIO(data)) as image:
        require(image.format == "PNG" and image.mode == "RGBA", "需要 RGBA PNG 母稿")
        source = image.copy()
    clean, audit = isolate_source(source, tuple(spec["seed"]))
    idle_anchors = reference["idle"]["frames"][0]["attachments"]
    original, normalized, layers, anchors, metrics = normalize(clean, idle_head, idle_anchors, spec)
    audit.update(metrics)
    audit.update({"path": source_path.relative_to(REPO).as_posix(), "sha256": spec["sha256"], "sizePx": source.size, "mode": source.mode})
    reassembled = composite(SIZE, layers.values())
    require(reassembled.tobytes() == normalized.tobytes(), f"{spec['name']} 重組像素不符")
    visible_total = sum(alpha_at_least(layer, 1).histogram()[255] for layer in layers.values())
    require(visible_total == alpha_at_least(normalized, 1).histogram()[255], "六片有重複可見像素")
    fittings, size, fit = appearance_and_weapon(
        reference, anchors, layers["nearArm"], spec["bearing"], spec["gripOffset"]
    )
    draw_order = [slot for slot in ORDER if slot not in spec["hidden"]]
    local = {**{slot: expand(image, size, fit["canvasOffsetPx"]) for slot, image in layers.items()}, **fittings}
    equipped = composite(size, (local[slot] for slot in draw_order if slot in local))
    audit["hiddenParts"] = spec["hidden"]
    return {
        "name": spec["name"], "audit": audit, "source": source, "original": original, "normalized": normalized,
        "parts": layers, "reassembled": reassembled, "attachments": anchors, "fit": fit,
        "localLayers": local, "equipped": equipped, "drawOrder": draw_order,
    }


def compare_boards(frames):
    tags = [f"F{i} {frame['name'].title()}" for i, frame in enumerate(frames)]
    offset_x = max(frame["fit"]["canvasOffsetPx"][0] for frame in frames)
    offset_y = max(frame["fit"]["canvasOffsetPx"][1] for frame in frames)
    width, height = 384 + 2 * offset_x, 384 + offset_y
    equipped, grips, guides, ground_scale = [], [], [], []
    for tag, frame in zip(tags, frames):
        dx, dy = frame["fit"]["canvasOffsetPx"]
        fitted = expand(frame["equipped"], (width, height), (offset_x - dx, offset_y - dy))
        equipped.append((tag, fitted))
        grip = frame["fit"]["gripPx"]
        x, y = round(grip["x"] + dx), round(grip["y"] + dy)
        close = frame["equipped"].crop((x - 46, y - 36, x + 46, y + 36))
        grips.append((tag, close.resize((276, 216), Image.Resampling.NEAREST)))
        guide = SHEET["guides"](SIZE, PIVOT, [frame["attachments"]])
        guides.append((tag, composite(SIZE, (frame["normalized"], *guide.values()))))
        ground_scale.append((tag, fitted.resize((round(width * 0.3125), round(height * 0.3125)), Image.Resampling.LANCZOS)))
    trace = Image.new("RGBA", (width, height))
    draw = ImageDraw.Draw(trace)
    draw.line((0, PIVOT[1] + offset_y, width - 1, PIVOT[1] + offset_y), fill="#7094bd")
    tips, grips_path = [], []
    for index, (frame, color) in enumerate(zip(frames, ("#ffd788", "#ff91b6", "#8cf5d6"))):
        grip, tip = ((frame["fit"][key]["x"] + offset_x, frame["fit"][key]["y"] + offset_y) for key in ("gripPx", "tipPx"))
        tips.append(tip)
        grips_path.append(grip)
        draw.line((*grip, *tip), fill=color, width=3)
        SHEET["tick"](draw, *grip, 6, color)
        SHEET["label"](draw, (tip[0] + 5, tip[1] + 5), f"F{index}", 14, color)
    draw.line(tips, fill="#ced7e5", width=1)
    draw.line(grips_path, fill="#ced7e5", width=1)
    files = {
        "normalized.png": panels("Three normalized poses", "Same 168 x 150 head and (192, 320) root", list(zip(tags, [frame["normalized"] for frame in frames]))),
        "source-comparison.png": panels("Aligned source poses", "F1 and F2 show the source contours at the back of the torso.",
                                         [(f"{tag} source", frame["original"]) for tag, frame in zip(tags, frames)]),
        "equipped.png": panels("Training Sword 01 fitting", "64 WU and 1.03 scale for every frame", equipped, (width, height)),
        "grip.png": panels("Grip comparison", "Three native-left grip crops at 3x", grips, (276, 216)),
        "anchors.png": panels("Pose-specific anchors", "The head, foot root and wrist axes drive attachment", guides),
        "blade-path.png": panels("Blade positions", "Keyframe grip and tip positions in the same logical space", [("F0 / F1 / F2", trace)], (width, height)),
        "game-scale.png": panels("1 CSS px / WU", "The 80 WU Neutral reference informs the shared scale", ground_scale, (round(width * .3125), round(height * .3125))),
        "mirrored.png": panels("Native-left assets mirrored", "All layers reflect about the shared foot root",
                                [(tag, ImageOps.mirror(image)) for tag, image in equipped], (width, height)),
    }
    for tag, frame in zip(tags, frames):
        files[f"{frame['name']}-parts.png"] = panels(f"{tag} layers", "Ordered visible regions and exact recomposition", [
            (slot if frame["parts"][slot].getbbox() else f"{slot} (hidden)", frame["parts"][slot]) for slot in PART_ORDER
        ] + [("Reassembled", frame["reassembled"])])
    recovery = frames[2]
    roi = (182, 174, 249, 236)
    files["recovery-arm.png"] = panels("Recovery rear arm", "4x · The rear contour tucks behind the torso in the fitted pose.",
                                        [(tag, image.crop(roi).resize((268, 248), Image.Resampling.NEAREST))
                                         for tag, image in (("Aligned source", recovery["original"]), ("Final visible layers", recovery["normalized"]))],
                                        (268, 248))
    return files, equipped


def register_atlas(frames, assets):
    rows, sprites, poses = [], [], []
    y = 0
    for index, frame in enumerate(frames):
        layers = {"baseBody": frame["normalized"], "sourceBody": frame["original"], **frame["parts"]}
        row, entries, references, trim = pack_pose_row(
            {slot: image for slot, image in layers.items() if image.getbbox()}, ATLAS_ID, f"beginner-one-hand-slash-02-f{index}", y
        )
        rows.append((row, y))
        y += row.height + 2
        sprites.extend(entries)
        frame["trim"] = trim
        poses.append({
            "index": index, "durationTicks": TIMINGS[1][index],
            "attachments": frame["attachments"], "layers": {slot: references.get(slot) for slot in layers},
            "drawOrder": frame["drawOrder"], "fullDrawOrder": FULL_ORDER, "weaponCalibration": frame["fit"]["calibration"],
        })
    atlas = Image.new("RGBA", (max(row.width for row, _ in rows), y - 2))
    for row, top in rows:
        atlas.paste(row, (0, top))
    data = png(atlas)
    manifest = {"schemaVersion": 1, "atlases": [{
        "id": ATLAS_ID, "type": "atlas", "source": "images/beginner-one-hand-slash-02.png", "output": f"game-assets/{ATLAS_ID}.png",
        "sha256": sha256(data).hexdigest(), "width": atlas.width, "height": atlas.height, "optionalInDevelopment": True,
        "rights": {"kind": "original", "creator": "Viesma", "license": "project-owned", "attribution": "Viesma · Beginner one-hand slash 02",
                   "evidence": "provenance/beginner-one-hand-slash-02.md", "generator": "derive-beginner-attack.py"},
        "sprites": sprites,
        "attackPose": {"originalSizePx": {"width": 384, "height": 384}, "pivotPx": {"x": 192, "y": 320}, "sourceFacing": "left",
                       "worldUnitsPerPixel": 0.3125, "frames": poses},
    }]}
    (assets / "images").mkdir(parents=True, exist_ok=True)
    (assets / "images/beginner-one-hand-slash-02.png").write_bytes(data)
    (assets / "experimental-beginner-attack.json").write_bytes(json_bytes(manifest))


def generate(output, evidence, assets):
    specs = json.loads(POSES.read_text("utf-8"))
    _, _, idle_parts, reference = load_reference(ASSETS)
    frames = [prepare_pose(spec, idle_parts[0]["head"], reference) for spec in specs]
    boards, animation = compare_boards(frames)
    register_atlas(frames, assets)
    evidence.mkdir(parents=True, exist_ok=True)
    output.mkdir(parents=True, exist_ok=True)
    for name, image in boards.items():
        (evidence / name).write_bytes(png(image))
    for name, timing in zip(("a", "b"), TIMINGS):
        images = []
        for _, frame in animation:
            backdrop = Image.new("RGBA", frame.size, "#243749")
            backdrop.alpha_composite(frame)
            images.append(backdrop.convert("RGB"))
        images[0].save(evidence / f"attack-{name}.gif", save_all=True, append_images=images[1:],
                       duration=[round(ticks * 100 / 30) * 10 for ticks in timing], loop=0, disposal=2)
    records = []
    for frame in frames:
        folder = output / frame["name"]
        folder.mkdir(parents=True, exist_ok=True)
        for slot, image in {"normalized": frame["normalized"], **frame["parts"]}.items():
            (folder / f"{slot}.png").write_bytes(png(image))
        ora_layers = [SHEET["layer"](slot, slot) for slot in frame["drawOrder"] if slot in frame["localLayers"]]
        (folder / "layers.ora").write_bytes(SHEET["make_ora"](
            frame["name"], frame["equipped"].size, ora_layers, frame["localLayers"]
        ))
        records.append({key: frame[key] for key in ("name", "audit", "attachments", "fit", "drawOrder", "trim")})
    (output / "manifest.json").write_bytes(json_bytes({
        "logicalSizePx": SIZE, "footOriginPx": PIVOT, "worldUnitsPerPixel": 0.3125, "sourceFacing": "left",
        "visualTimingsTicks": TIMINGS, "frames": records,
    }))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--evidence", type=Path, default=EVIDENCE)
    parser.add_argument("--assets", type=Path, default=ASSETS)
    args = parser.parse_args()
    generate(args.output, args.evidence, args.assets)
