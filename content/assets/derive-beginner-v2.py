"""以已清理的六格 PNG 製作開發用 V2 素體圖集。"""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from PIL import Image

from character_pose_common import SHEET, composite, json_bytes, pack_pose_row, png, require


ASSETS = Path(__file__).resolve().parent
SOURCE = ASSETS.parents[1] / "art/production/beginner/style-v2"
SIZE = (512, 512)
CELL_ORDER = ("nearArm", "torso", "nearLeg", "farLeg", "farArm", "head")
PXO_SLOTS = dict(zip(("near-arm", "torso", "near-leg", "far-leg", "far-arm", "head"), CELL_ORDER))
ID = "beginner-v2"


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
        differences = [
            (i % 512, i // 512, actual, expected)
            for i, (actual, expected) in enumerate(zip(assembled.getdata(), master.getdata()))
            if actual != expected
        ]

    # X 沿用邏輯畫布中線，Y 取最低鞋底的像素下緣。
    pivot = {"x": SIZE[0] // 2, "y": bounds[3]}
    atlas, sprites, layers, _ = pack_pose_row(
        cells, f"{ID}-atlas", ID, world_units_per_pixel=100 / (bounds[3] - bounds[1])
    )
    require(max(atlas.size) <= 2048, "V2 atlas exceeds the texture size limit")
    for slot, sprite in zip(CELL_ORDER, sprites):
        restored = SHEET["place"](atlas, sprite["clips"]["idle"]["frames"][0], layers[slot]["offsetPx"], SIZE)
        require(restored.tobytes() == cells[slot].tobytes(), f"Atlas changed the {slot} cell")

    data = png(atlas)
    registration = {
        "id": f"{ID}-atlas", "type": "atlas", "source": f"images/{ID}.png", "output": f"game-assets/{ID}-atlas.png",
        "sha256": sha256(data).hexdigest(), "width": atlas.width, "height": atlas.height, "optionalInDevelopment": True,
        "rights": {"kind": "original", "creator": "Viesma", "license": "project-owned",
                   "attribution": "Viesma · Beginner V2", "evidence": "provenance/beginner-v2.md", "generator": Path(__file__).name},
        "sprites": sprites,
        "beginnerV2": {"pivotPx": pivot, "drawOrder": order, "layers": layers},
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
    else:
        output.write_bytes(data)
        manifest_path.write_bytes(json_bytes(manifest))
    print(json.dumps(audit, indent=2))
