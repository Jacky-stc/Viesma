import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import runpy

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parent
MASTER = ROOT.parents[1] / "art/source/characters/beginner/clothing/hoodie-01/master.png"
SOURCE_HASH = "3f07980c2e75d0899d21e690b339ce466b0c6bd4c9160afc087a066cf00c5e00"
ATLAS_ID = "beginner-hoodie-01-atlas"
FITTING_SCALE = 0.31
SOURCE_ORIGIN = (757, 565)
ORIGIN = (191, 229)
CANVAS = (384, 384)
SLOTS = {"upperClothing": "body", "farSleeve": "far-sleeve", "nearSleeve": "near-sleeve"}
FAR_EDGE = ((437, 679), (460, 666), (482, 661), (510, 659), (535, 657), (560, 653), (590, 636), (610, 630), (640, 624))
NEAR_EDGE = ((443, 871), (464, 844), (480, 807), (500, 800), (515, 827), (539, 811), (550, 803), (565, 795),
             (625, 794), (645, 817), (655, 822), (675, 844))


def clean_master(master):
    alpha = master.getchannel("A")
    signal = alpha.point(lambda value: 255 if value >= 4 else 0)
    support = signal.filter(ImageFilter.MaxFilter(3))
    kept = Image.composite(alpha, Image.new("L", master.size), support)
    cleaned = master.copy()
    cleaned.putalpha(kept)
    return cleaned, alpha, signal, kept


def fit(cleaned, scale, origin):
    tx = origin[0] - scale * SOURCE_ORIGIN[0]
    ty = origin[1] - scale * SOURCE_ORIGIN[1]
    coefficients = (1 / scale, 0, -tx / scale, 0, 1 / scale, -ty / scale)
    fitted = cleaned.transform(CANVAS, Image.Transform.AFFINE, coefficients, Image.Resampling.BICUBIC)
    return fitted, tx, ty


def split(fitted, tx, ty, line_at):
    masks = Image.new("L", CANVAS)
    for y in range(CANVAS[1]):
        source_y = (y + 0.5 - ty) / FITTING_SCALE
        for x in range(CANVAS[0]):
            if not fitted.getpixel((x, y))[3]:
                continue
            source_x = (x + 0.5 - tx) / FITTING_SCALE
            key = 1
            if 437 <= source_y <= 640 and source_x < line_at(source_y, FAR_EDGE):
                key = 2
            elif source_y >= 443 and source_x >= line_at(source_y, NEAR_EDGE):
                key = 3
            masks.putpixel((x, y), key)
    return masks


def animate(fitted, ownership, lift, idle_lift):
    pieces = {slot: Image.new("RGBA", CANVAS) for slot in SLOTS}
    slots = list(SLOTS)
    flat = Image.new("RGBA", CANVAS)
    left, top, right, bottom = fitted.getbbox()
    for x in range(left, right):
        for y in range(top, bottom):
            first = y - idle_lift(x, y, lift)
            after = y + 1 - idle_lift(x, y + 1, lift)
            for row in range(first, after):
                source_y = y if row - first <= after - row else y + 1
                rgba = fitted.getpixel((x, source_y))
                if rgba[3]:
                    slot = slots[ownership.getpixel((x, source_y)) - 1]
                    pieces[slot].putpixel((x, row), rgba)
                    flat.putpixel((x, row), rgba)
    return flat, pieces


def pack(frames, extrude):
    rows = [{slot: (image.getbbox(), image.crop(image.getbbox())) for slot, image in parts.items()} for _, parts in frames]
    heights = [max(tile.height for _, tile in row.values()) + 6 for row in rows]
    width = max(sum(tile.width + 6 for _, tile in row.values()) for row in rows)
    atlas = Image.new("RGBA", (width, sum(heights)))
    sprites = {
        slot: {"id": f"beginner-hoodie-01-{suffix}", "type": "player",
               "renderWidth": max(round(row[slot][1].width * 0.3125) for row in rows),
               "renderHeight": max(round(row[slot][1].height * 0.3125) for row in rows),
               "clips": {"idle": {"loop": True, "ticksPerFrame": 6, "frames": []}}}
        for slot, suffix in SLOTS.items()
    }
    poses = []
    y = 0
    for index, (row, height) in enumerate(zip(rows, heights)):
        layers = {}
        x = 0
        for slot, (box, part) in row.items():
            atlas.paste(extrude(part), (x, y))
            sprite = sprites[slot]
            sprite["clips"]["idle"]["frames"].append({"x": x + 2, "y": y + 2, "width": part.width, "height": part.height})
            layers[slot] = {"spriteId": sprite["id"], "offsetPx": {"x": box[0], "y": box[1]}}
            x += part.width + 6
        y += height
        poses.append({"index": index, "layers": layers})
    sprites["upperClothing"]["poseClothing"] = {
        "poseSetId": "beginner", "poseVersion": 2, "appearanceId": "hoodie-01", "label": "Hoodie 01",
        "originPx": {"x": ORIGIN[0], "y": ORIGIN[1]}, "defaultCalibration": {"xPx": 0, "yPx": 0, "scale": 1},
        "clips": {"idle": {"frames": poses}},
    }
    return atlas, sprites, poses


def unpack(sheet, layers, sprites, index):
    for slot in layers:
        rect = sprites[slot]["clips"]["idle"]["frames"][index]
        x, y, w, h = (rect[key] for key in ("x", "y", "width", "height"))
        offset = layers[slot]["offsetPx"]
        yield slot, sheet.crop((x, y, x + w, y + h)), (offset["x"], offset["y"])


def evidence_panel(images, crop, zoom, destination):
    width = (crop[2] - crop[0]) * zoom
    height = (crop[3] - crop[1]) * zoom
    panel = Image.new("RGB", (width * len(images), height + 21), "#142131")
    draw = ImageDraw.Draw(panel)
    for index, (label, rgba) in enumerate(images):
        draw.text((index * width + 4, 4), label, fill="white")
        matte = Image.new("RGBA", rgba.size, "#e6ebf2")
        matte.alpha_composite(rgba)
        panel.paste(matte.crop(crop).resize((width, height), Image.Resampling.NEAREST), (index * width, 21))
    panel.save(destination, optimize=True)


def write_evidence(evidence, master, clean, alpha, signal, kept, frames, atlas, sprites, poses):
    evidence.mkdir(parents=True, exist_ok=True)
    body_atlas = json.loads((ROOT / "experimental-modular-character.json").read_bytes())["atlases"][0]
    body_sprites = {sprite["id"]: sprite for sprite in body_atlas["sprites"]}
    body_poses = body_sprites["beginner-modular-head"]["modularIdlePose"]["clips"]["idle"]["frames"]
    body_sheet = Image.open(ROOT / body_atlas["source"])
    original = Image.open(ROOT / "images/beginner-base-body-idle.png")
    crop = (109, 60, 283, 324)
    subject = clean.getbbox()
    outliers = Image.new("RGBA", master.size)
    dropped = Counter()
    for index, (a, k) in enumerate(zip(alpha.getdata(), kept.getdata())):
        if a and not k:
            x, y = index % master.width, index // master.width
            outliers.putpixel((x, y), (209, 51, 114, 255))
            dropped[a] += 1
    full = outliers.copy()
    full.alpha_composite(clean)
    panel = Image.new("RGB", (1152, 470), "#142131")
    draw = ImageDraw.Draw(panel)
    draw.text((8, 5), "Master / isolated Alpha grains highlighted", fill="white")
    draw.text((702, 5), "Main silhouette / retained edge alpha", fill="white")
    for source, box, position, scale in ((full, (0, 0, 1536, 1024), (8, 26), 0.415), (clean, (550, 310, 980, 700), (702, 26), 1)):
        matte = Image.new("RGBA", source.size, "#e6ebf2")
        matte.alpha_composite(source)
        inset = matte.crop(box)
        panel.paste(inset.resize(tuple(round(axis * scale) for axis in inset.size), Image.Resampling.NEAREST), position)
    panel.save(evidence / "alpha-audit.png", optimize=True)
    comparisons = []
    fits = []
    for index, (flat, pieces) in enumerate(frames):
        pose = poses[index]
        reconstructed = Image.new("RGBA", CANVAS)
        drawn = {slot: (part, offset) for slot, part, offset in unpack(atlas, pose["layers"], sprites, index)}
        for slot in ("farSleeve", "upperClothing", "nearSleeve"):
            reconstructed.alpha_composite(*drawn[slot])
        changed = sum(a != b for a, b in zip(flat.getdata(), reconstructed.getdata()))
        if changed:
            raise ValueError(f"Hoodie F{index} lost {changed} RGBA pixels during atlas packing")
        comparisons.append({"index": index, "rgbaDifferences": changed, "bounds": flat.getbbox()})
        body = body_poses[index]
        references = {slot: body_sprites[layer["spriteId"]] for slot, layer in body["layers"].items()}
        layers = {slot: (part, offset) for slot, part, offset in unpack(body_sheet, body["layers"], references, index)}
        ordered = Image.new("RGBA", CANVAS)
        for slot in body["drawOrder"]:
            if slot in layers:
                ordered.alpha_composite(*layers[slot])
            elif slot in drawn:
                ordered.alpha_composite(*drawn[slot])
        fits.append((f"F{index} / current draw order", ordered))
        if index == 0:
            neutral = original.crop((0, 0, *CANVAS))
            initial = Image.new("RGBA", CANVAS)
            for slot in body["drawOrder"]:
                if slot in layers and slot != "head":
                    initial.alpha_composite(*layers[slot])
            initial.alpha_composite(flat)
            initial.alpha_composite(*layers["head"])
            evidence_panel([("Neutral body", neutral), ("Flat garment fitting", initial), ("Three layers in pose order", ordered)],
                           crop, 2, evidence / "initial-fit.png")
            evidence_panel([(slot, pieces[slot]) for slot in SLOTS], (116, 148, 268, 283), 3, evidence / "layers.png")
            evidence_panel([("Fitted master", flat), ("Decoded atlas recomposed", reconstructed)], (116, 148, 268, 283), 3,
                           evidence / "recomposition.png")
    evidence_panel(fits, crop, 2, evidence / "idle-fitting.png")
    metrics = {"masterSize": master.size, "masterMode": master.mode, "masterSha256": SOURCE_HASH, "alphaBounds": alpha.getbbox(),
               "alpha4Bounds": signal.getbbox(), "retainedBounds": subject, "discardedByAlpha": dict(sorted(dropped.items())),
               "sourceToLogicalScale": FITTING_SCALE, "sourceOrigin": SOURCE_ORIGIN, "logicalOrigin": ORIGIN, "frames": comparisons}
    (evidence / "asset-metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--evidence-dir", type=Path, required=True)
    args = parser.parse_args()
    if sha256(MASTER.read_bytes()).hexdigest() != SOURCE_HASH:
        raise ValueError("Hoodie 01 master differs from the audited input")
    master = Image.open(MASTER)
    if master.mode != "RGBA" or master.size != (1536, 1024):
        raise ValueError("Expected the audited RGBA master canvas")
    helpers = runpy.run_path(str(ROOT / "derive-modular-beginner.py"))
    idle = runpy.run_path(str(ROOT / "derive-beginner-character.py"))
    clean, alpha, signal, kept = clean_master(master)
    fitted, tx, ty = fit(clean, FITTING_SCALE, ORIGIN)
    masks = split(fitted, tx, ty, helpers["line_at"])
    frames = [animate(fitted, masks, lift, idle["idle_lift"]) for lift in idle["IDLE_LIFTS"]]
    atlas, sprites, poses = pack(frames, helpers["extrude"])
    output = args.output_dir / "images/beginner-hoodie-01.png"
    output.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(output, optimize=True)
    with Image.open(output) as decoded:
        write_evidence(args.evidence_dir, master, clean, alpha, signal, kept, frames, decoded, sprites, poses)
    manifest = {"schemaVersion": 1, "atlases": [{
        "id": ATLAS_ID, "type": "atlas", "source": "images/beginner-hoodie-01.png", "output": f"game-assets/{ATLAS_ID}.png",
        "sha256": sha256(output.read_bytes()).hexdigest(), "width": atlas.width, "height": atlas.height, "optionalInDevelopment": True,
        "rights": {"kind": "original", "creator": "Viesma", "license": "project-owned", "attribution": "Viesma · Beginner Hoodie 01",
                   "evidence": "provenance/beginner-character.md", "generator": Path(__file__).name}, "sprites": list(sprites.values()),
    }]}
    (args.output_dir / "experimental-hoodie-01.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
