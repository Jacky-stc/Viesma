"""以 PNG 匯出製作開發用 V2 素體、Lavender Long 01 及 Lavender Face 01 圖集。"""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from PIL import Image

from character_pose_common import SHEET, composite, json_bytes, pack_pose_row, png, require


ASSETS = Path(__file__).resolve().parent
SOURCE = ASSETS.parents[1] / "art/production/beginner/style-v2"
HAIR_SOURCE = SOURCE / "hair"
SIZE = (512, 512)
CELL_ORDER = ("nearArm", "torso", "nearLeg", "farLeg", "farArm", "head")
PXO_SLOTS = dict(zip(("near-arm", "torso", "near-leg", "far-leg", "far-arm", "head"), CELL_ORDER))
ID = "beginner-v2"
HAIR_ID = "lavender-long-01"
HAIR_SLOTS = {"backHair": "back-hair", "frontHair": "front-hair"}
FACE_ID = "lavender-face-01"
FACE_SOURCE = SOURCE / "face" / FACE_ID


def pixel_differences(actual, reference):
    return [
        (i % actual.width, i // actual.width, a, b)
        for i, (a, b) in enumerate(zip(actual.getdata(), reference.getdata()))
        if a != b
    ]


def read_hair():
    with Image.open(HAIR_SOURCE / "hair-sheet.png") as sheet:
        require(sheet.format == "PNG" and sheet.mode == "RGBA" and sheet.size == (1024, 512),
                "Expected two 512 × 512 RGBA hair cells")
        cells = {slot: sheet.crop((i * 512, 0, (i + 1) * 512, 512)) for i, slot in enumerate(HAIR_SLOTS)}
    with ZipFile(HAIR_SOURCE / "hair-sheet.pxo") as archive:
        project = json.loads(archive.read("data.json"))
        require(project["pxo_version"] == 8 and (project["size_x"], project["size_y"]) == SIZE,
                "Expected a 512 × 512 PXO hair project")
        # 完整姿勢的頭髮圖層提供原始座標，圖集像素使用已交付的兩格 PNG 匯出。
        names = [layer["name"] for layer in project["layers"]]
        audit = {}
        for slot, name in HAIR_SLOTS.items():
            index = names.index(name)
            cel = project["frames"][0]["cels"][index]
            left, top, right, bottom = cells[slot].getbbox()
            tile = cells[slot].crop((left, top, right, bottom))
            require(cel["offset"] == f"({left}, {top})" and cel["image_size"] == f"Vector2i({tile.width}, {tile.height})",
                    f"The PXO and exported {slot} bounds differ")
            original = Image.frombytes("RGBA", tile.size, archive.read(f"image_data/frames/1/layer_{index + 1}"))
            require(tile.getchannel("A").tobytes() == original.getchannel("A").tobytes(), f"The {slot} alpha changed")
            differences = pixel_differences(tile, original)
            audit[slot] = (len(differences), max((abs(a - b) for _, _, p, q in differences for a, b in zip(p, q)), default=0))
    return cells, audit


def read_face():
    with Image.open(FACE_SOURCE / "face.png") as source:
        require(source.format == "PNG" and source.mode == "RGBA" and source.size == SIZE,
                "Expected a 512 × 512 RGBA face export")
        face = source.copy()
    bounds = face.getbbox()
    require(bounds == (231, 85, 285, 125), "The Lavender Face 01 alpha bounds changed")
    tile = face.crop(bounds)
    with ZipFile(FACE_SOURCE / "face.pxo") as archive:
        project = json.loads(archive.read("data.json"))
        require(project["pxo_version"] == 8 and (project["size_x"], project["size_y"]) == SIZE,
                "Expected a 512 × 512 PXO face project")
        index = [layer["name"] for layer in project["layers"]].index(FACE_ID)
        cel = project["frames"][0]["cels"][index]
        require(cel["offset"] == "(231, 85)" and cel["image_size"] == "Vector2i(54, 40)",
                "The PXO and exported face bounds differ")
        original = Image.frombytes("RGBA", tile.size, archive.read(f"image_data/frames/1/layer_{index + 1}"))
        require(tile.getchannel("A").tobytes() == original.getchannel("A").tobytes(), "The face alpha changed")
        differences = pixel_differences(tile, original)
        audit = (len(differences), max((abs(a - b) for _, _, p, q in differences for a, b in zip(p, q)), default=0))
    return face, audit


def generate():
    with ZipFile(SOURCE / "body-sheet.pxo") as archive:
        project = json.loads(archive.read("data.json"))
    require(project["pxo_version"] == 8 and len(project["frames"]) == 1, "Expected one PXO pose")
    visible = [(index, layer) for index, layer in enumerate(project["layers"]) if layer["visible"]]
    require(all(layer["name"] in PXO_SLOTS and layer["opacity"] == 1 and layer["type"] == 0
                and layer["parent"] == -1 and layer["blend_mode"] == 0 and not layer["effects"]
                and not layer["clipping_mask"] and project["frames"][0]["cels"][index]["opacity"] == 1
                and project["frames"][0]["cels"][index]["z_index"] == 0 for index, layer in visible),
            "Expected visible, unmodified body layers")
    order = [PXO_SLOTS[layer["name"]] for _, layer in visible]
    require(len(order) == len(CELL_ORDER) and set(order) == set(CELL_ORDER), "Expected six distinct body slots")
    with Image.open(SOURCE / "body-sheet.png") as sheet, Image.open(SOURCE / "body-sheet-master.png") as master:
        require(sheet.format == master.format == "PNG" and sheet.mode == master.mode == "RGBA"
                and sheet.size == (3072, 512) and master.size == SIZE,
                "Expected a 3072 × 512 RGBA sheet and a 512 × 512 RGBA master")
        cells = {slot: sheet.crop((i * 512, 0, (i + 1) * 512, 512)) for i, slot in enumerate(CELL_ORDER)}
        require(all(cell.getbbox() for cell in cells.values()), "Expected a visible part in each cell")
        assembled = composite(SIZE, (cells[slot] for slot in order))
        bounds = assembled.getbbox()
        require(bounds == master.getbbox(), "The sheet and master silhouette bounds differ")
        differences = pixel_differences(assembled, master)

    hair, hair_pxo_differences = read_hair()
    styled = composite(SIZE, (hair["backHair"], assembled, hair["frontHair"]))
    with Image.open(HAIR_SOURCE / "hair.png") as reference:
        require(reference.format == "PNG" and reference.mode == "RGBA" and reference.size == SIZE,
                "Expected a 512 × 512 RGBA hair reference")
        require(styled.getbbox() == reference.getbbox(), "The styled character and reference silhouette bounds differ")
        hair_differences = pixel_differences(styled, reference)

    face, face_pxo_differences = read_face()
    styled_face = composite(SIZE, (hair["backHair"], assembled, face, hair["frontHair"]))
    with Image.open(FACE_SOURCE / "face-preview.png") as reference:
        require(reference.format == "PNG" and reference.mode == "RGBA" and reference.size == SIZE,
                "Expected a 512 × 512 RGBA face reference")
        require(styled_face.getbbox() == reference.getbbox(), "The face reconstruction and reference silhouette bounds differ")
        face_differences = pixel_differences(styled_face, reference)

    # X 沿用邏輯畫布中線，Y 取最低鞋底的像素下緣。
    pivot = {"x": SIZE[0] // 2, "y": bounds[3]}
    cells.update(hair)
    cells["face"] = face
    atlas, sprites, layers, _ = pack_pose_row(cells, f"{ID}-atlas", ID, world_units_per_pixel=100 / (bounds[3] - bounds[1]))
    require(max(atlas.size) <= 2048, "V2 atlas exceeds the texture size limit")
    for slot, sprite in zip(cells, sprites):
        restored = SHEET["place"](atlas, sprite["clips"]["idle"]["frames"][0], layers[slot]["offsetPx"], SIZE)
        require(restored.tobytes() == cells[slot].tobytes(), f"Atlas changed the {slot} cell")

    data = png(atlas)
    registration = {
        "id": f"{ID}-atlas", "type": "atlas", "source": f"images/{ID}.png", "output": f"game-assets/{ID}-atlas.png",
        "sha256": sha256(data).hexdigest(), "width": atlas.width, "height": atlas.height, "optionalInDevelopment": True,
        "rights": {"kind": "original", "creator": "Viesma", "license": "project-owned",
                   "attribution": "Viesma · Beginner V2", "evidence": "provenance/beginner-v2.md", "generator": Path(__file__).name},
        "sprites": sprites,
        "beginnerV2": {
            "pivotPx": pivot, "drawOrder": order, "layers": {slot: layers[slot] for slot in CELL_ORDER},
            "hair": {"appearanceId": HAIR_ID, "label": "Lavender Long 01", "layers": {slot: layers[slot] for slot in HAIR_SLOTS}},
            "face": {"appearanceId": FACE_ID, "label": "Lavender Face 01", "layer": layers["face"]},
        },
    }
    audit = {
        "pxoCanvas": [project["size_x"], project["size_y"]],
        "cellBounds": {slot: cell.getbbox() for slot, cell in cells.items()},
        "bounds": bounds,
        "pivot": pivot,
        "drawOrder": order,
        "atlasSize": atlas.size,
        "sha256": registration["sha256"],
        "masterDifferences": differences,
        "hairPxoDifferences": hair_pxo_differences,
        "hairReferenceDifferences": hair_differences,
        "facePxoDifferences": face_pxo_differences,
        "faceReferenceDifferences": face_differences,
    }
    return data, {"schemaVersion": 1, "atlases": [registration]}, audit


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="驗證素材及已登錄的圖集")
    args = parser.parse_args()
    data, manifest, audit = generate()
    output = ASSETS / f"images/{ID}.png"
    manifest_path = ASSETS / f"experimental-{ID}.json"
    if args.check:
        require(output.read_bytes() == data, "The checked-in atlas differs from the source cells")
        require(json.loads(manifest_path.read_text("utf-8")) == manifest, "The manifest differs from the generated registration")
        require([(x, y) for x, y, _, _ in audit["masterDifferences"]] ==
                [(221, 138), (292, 180), (293, 180), (292, 181), (301, 256), (220, 311), (220, 312)],
                "The reviewed differences from the master changed")
        require(audit["hairPxoDifferences"] == {"backHair": (12, 2), "frontHair": (7, 2)},
                "The reviewed hair PNG export differences changed")
        require([(x, y, tuple(a - b for a, b in zip(p, q))) for x, y, p, q in audit["hairReferenceDifferences"]] == [
            (284, 97, (0, -1, 0, 0)), (284, 98, (0, -1, 0, 0)), (232, 141, (0, 1, 0, 0)),
            (292, 180, (120, 151, 171, 0)), (293, 180, (30, 65, 84, 0)), (292, 181, (111, 127, 152, 0)),
            (301, 256, (-1, 3, 2, 0)), (220, 311, (-64, -52, -56, -255)), (220, 312, (-64, -52, -56, -255)),
        ], "The reviewed reconstruction differences from the hair reference changed")
        require(audit["facePxoDifferences"] == (40, 1), "The reviewed face PNG export differences changed")
        require([(x, y, tuple(a - b for a, b in zip(p, q))) for x, y, p, q in audit["faceReferenceDifferences"]] == [
            (251, 94, (-1, 0, 0, 0)), (284, 97, (0, -1, 0, 0)), (284, 98, (0, -1, 0, 0)),
            (252, 104, (-1, 0, 0, 0)), (248, 113, (0, -1, 0, 0)), (237, 115, (-1, 0, 0, 0)),
            (278, 115, (0, -1, 0, 0)), (232, 141, (0, 1, 0, 0)),
            (292, 180, (120, 151, 171, 0)), (293, 180, (30, 65, 84, 0)), (292, 181, (111, 127, 152, 0)),
            (301, 256, (-1, 3, 2, 0)), (220, 311, (-64, -52, -56, -255)), (220, 312, (-64, -52, -56, -255)),
        ], "The reviewed reconstruction differences from the face reference changed")
    else:
        output.write_bytes(data)
        manifest_path.write_bytes(json_bytes(manifest))
    print(json.dumps(audit, indent=2))
