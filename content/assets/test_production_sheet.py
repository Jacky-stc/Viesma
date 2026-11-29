"""Verify the generated PNG layers, metadata and OpenRaster packets with independent reads."""

from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from xml.etree import ElementTree as ET
from zipfile import ZIP_STORED, ZipFile

from PIL import Image, ImageOps


ASSETS = Path(__file__).resolve().parent
GENERATOR = ASSETS / "derive-beginner-production.py"


def read_png(source):
    with Image.open(source) as image:
        if image.format != "PNG" or image.mode != "RGBA":
            raise ValueError(f"Expected an RGBA PNG: {source}")
        return image.copy()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def hashes(directory):
    return {path.relative_to(directory).as_posix(): sha256(path.read_bytes()).hexdigest() for path in directory.rglob("*") if path.is_file()}


class ProductionSheetTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(cls.enterClassContext(TemporaryDirectory(prefix="viesma-production-")))
        cls.first, cls.second = root / "first", root / "second"
        for output in (cls.first, cls.second):
            subprocess.run([sys.executable, str(GENERATOR), "--output-dir", str(output)], check=True, capture_output=True)
        cls.manifest = read_json(cls.first / "manifest.json")
        character = read_json(ASSETS / "experimental-character.json")["atlases"]
        cls.idle_atlas = next(atlas for atlas in character if atlas["id"] == "beginner-base-body-idle-atlas")
        cls.idle_pose = cls.idle_atlas["sprites"][0]["idlePose"]
        cls.appearance = {
            s["attachedAppearance"]["slot"]: s["attachedAppearance"]
            for a in character for s in a["sprites"] if "attachedAppearance" in s
        }
        cls.modular_atlas = read_json(ASSETS / "experimental-modular-character.json")["atlases"][0]

    def test_independent_runs_have_identical_bytes(self):
        first = hashes(self.first)
        self.assertEqual(first, hashes(self.second))
        self.assertEqual(first.keys(), {*self.manifest["files"], "manifest.json"})
        for path, metadata in self.manifest["files"].items():
            self.assertEqual(first[path], metadata["sha256"], path)
            if path.endswith(".png"):
                self.assertEqual(read_png(self.first / path).size, tuple(metadata["sizePx"]), path)

    def test_idle_clean_and_metadata_match_the_registered_pose(self):
        manifest = self.manifest
        self.assertEqual(manifest["logicalSizePx"], {"width": 384, "height": 384})
        self.assertEqual(manifest["footOriginPx"], self.idle_pose["pivotPx"])
        self.assertEqual(manifest["worldUnitsPerPixel"], self.idle_pose["worldUnitsPerPixel"])
        self.assertEqual(manifest["neutralHeightWorldUnits"], 80)
        self.assertEqual(manifest["sourceFacing"], self.idle_pose["sourceFacing"])
        for slot, source_part in self.appearance.items():
            for key, value in source_part.items():
                self.assertEqual(manifest["appearanceCalibration"][slot][key], value)
        source = read_png(ASSETS / self.idle_atlas["source"])
        self.assertEqual(read_png(self.first / "idle/clean.png").tobytes(), source.tobytes())
        self.assertEqual(manifest["idle"]["loop"], self.idle_pose["clips"]["idle"]["loop"])
        for f, source_frame in zip(manifest["idle"]["frames"], self.idle_pose["clips"]["idle"]["frames"], strict=True):
            for key in ("index", "attachments", "durationTicks", "drawOrder"):
                self.assertEqual(f[key], source_frame[key])
            self.assertEqual(f["trim"]["baseBody"], source_frame["layers"]["baseBody"])

    def test_the_six_exported_parts_decode_and_match_visible_source_pixels(self):
        source = read_png(ASSETS / self.idle_atlas["source"])
        atlas = read_png(ASSETS / self.modular_atlas["source"])
        sprites = {s["id"]: s for s in self.modular_atlas["sprites"]}
        poses = sprites["beginner-modular-head"]["modularIdlePose"]["clips"]["idle"]["frames"]
        for index, (pose, f) in enumerate(zip(poses, self.manifest["idle"]["frames"], strict=True)):
            crop = (384 * index, 0, 384 * (index + 1), 384)
            composition = Image.new("RGBA", (384, 384))
            self.assertEqual(f["modularDrawOrder"], pose["drawOrder"])
            for part in (slot for slot in pose["drawOrder"] if slot in pose["layers"]):
                layer = pose["layers"][part]
                rect = sprites[layer["spriteId"]]["clips"]["idle"]["frames"][index]
                export = read_png(self.first / f"idle/layers/{part}.png").crop(crop)
                expected = Image.new("RGBA", (384, 384))
                x, y = rect["x"], rect["y"]
                offset = layer["offsetPx"]
                expected.paste(atlas.crop((x, y, x + rect["width"], y + rect["height"])), (offset["x"], offset["y"]))
                self.assertEqual(export.tobytes(), expected.tobytes(), part)
                self.assertEqual(f["trim"][part]["offsetPx"], offset)
                self.assertEqual(f["trim"][part]["rectPx"], rect)
                composition.alpha_composite(export)
                if index == 0:
                    self.assertEqual(read_png(self.first / f"character/layers/{part}.png").tobytes(), export.tobytes())
            clean = source.crop(crop)
            self.assertFalse(any(a != b and (a[3] or b[3]) for a, b in zip(clean.getdata(), composition.getdata())))
            if index == 0:
                self.assertEqual(read_png(self.first / "character/recomposed.png").tobytes(), composition.tobytes())
                neutral = read_png(self.first / "character/clean.png")
                self.assertFalse(any(a != b and (a[3] or b[3]) for a, b in zip(neutral.getdata(), composition.getdata())))

    def test_weapon_mirrors_the_body_and_the_anchored_grip_and_attack_stays_empty(self):
        weapon = self.manifest["weapon"]
        left = self.idle_pose["clips"]["idle"]["frames"][0]["attachments"]["mainHand"]
        self.assertEqual(weapon["leftGrip"], left)
        mirror = weapon["rightGrip"]
        self.assertAlmostEqual(mirror["x"] + left["x"], 2 * self.idle_pose["pivotPx"]["x"])
        self.assertEqual(mirror["y"], left["y"])
        self.assertEqual(mirror["rotationDeg"], (180 - left["rotationDeg"]) % 360)
        body = read_png(self.first / "character/clean.png")
        reference = read_png(self.first / "weapon/guide_character.png")
        self.assertEqual(reference.crop((0, 0, 384, 384)).tobytes(), body.tobytes())
        self.assertEqual(reference.crop((384, 0, 768, 384)).tobytes(), ImageOps.mirror(body).tobytes())
        for sheet in ("attack", "weapon"):
            self.assertIsNone(read_png(self.first / f"{sheet}/editable_asset.png").getchannel("A").getbbox())
        self.assertEqual([pose["pose"] for pose in self.manifest["attack"]["candidatePoses"]], ["Windup", "Strike", "Follow-through"])
        for pose in self.manifest["attack"]["candidatePoses"]:
            for key in ("attachments", "drawOrder", "durationTicks"):
                self.assertIsNone(pose[key])

    def test_openraster_layer_order_offsets_visibility_and_composites(self):
        for name, sheet in self.manifest["sheets"].items():
            with self.subTest(name=name), ZipFile(self.first / sheet["ora"]) as archive:
                initial = archive.infolist()[0]
                self.assertEqual((initial.filename, initial.compress_type, archive.read(initial)), ("mimetype", ZIP_STORED, b"image/openraster"))
                image = ET.fromstring(archive.read("stack.xml"))
                size = int(image.attrib["w"]), int(image.attrib["h"])
                self.assertEqual(size, tuple(sheet["sizePx"]))
                layers = list(reversed(image.findall("./stack/layer")))
                self.assertEqual(len(layers), len(sheet["layersBottomToTop"]))
                merged = Image.new("RGBA", size)
                for node, expected in zip(layers, sheet["layersBottomToTop"], strict=True):
                    fields = node.attrib
                    self.assertEqual(fields["name"], expected["name"])
                    self.assertTrue(fields["name"].startswith(("guide_", "editable_asset")))
                    self.assertEqual(fields["composite-op"], "svg:src-over")
                    x, y = int(fields["x"]), int(fields["y"])
                    self.assertEqual({"x": x, "y": y}, expected["offsetPx"])
                    visible = fields["visibility"] == "visible"
                    self.assertEqual(visible, expected["visible"])
                    if fields["name"] == "guide_character":
                        self.assertEqual(visible, name == "weapon")
                    pixels = read_png(BytesIO(archive.read(fields["src"])))
                    self.assertEqual(pixels.tobytes(), read_png(self.first / expected["file"]).tobytes())
                    if visible:
                        merged.alpha_composite(pixels, (x, y))
                self.assertEqual(merged.tobytes(), read_png(BytesIO(archive.read("mergedimage.png"))).tobytes())
                self.assertLessEqual(max(read_png(BytesIO(archive.read("Thumbnails/thumbnail.png"))).size), 256)

    def test_missing_inputs_report_an_error_and_cli_rejects_the_asset_root(self):
        with TemporaryDirectory() as root:
            load_reference = runpy.run_path(str(GENERATOR))["load_reference"]
            with self.assertRaisesRegex(FileNotFoundError, "experimental-character.json"):
                load_reference(Path(root))
        result = subprocess.run([sys.executable, str(GENERATOR), "--output-dir", str(ASSETS)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn("Output directory must be under art/production", result.stderr)


if __name__ == "__main__":
    unittest.main()
