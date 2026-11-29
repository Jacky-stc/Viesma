"""驗證 Staff Cast 衍生的可重現性、來源像素與各幀位移。"""

from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import unittest

from PIL import Image


ROOT = Path(__file__).resolve().parent
DERIVE = run_path(str(ROOT / "derive-staff-cast-01.py"))


class StaffCastDerivationTest(unittest.TestCase):
    def test_clean_removes_only_exterior_residuals(self):
        source = DERIVE["read_png"](DERIVE["MASTER"].read_bytes(), (2172, 724))
        clean, bounds, removed = DERIVE["clean_alpha"](source)
        self.assertEqual(bounds, (59, 116, 2111, 570))
        self.assertEqual(removed, {1: 15709, 2: 732, 3: 5})
        self.assertTrue(all(a == b or (a[3] <= 3 and b[3] == 0) for a, b in zip(source.getdata(), clean.getdata())))
        self.assertTrue(all(
            source.getpixel(position) == clean.getpixel(position) and source.getpixel(position)[3] > 200
            for position in (DERIVE["MASTER_GRIP"], DERIVE["MASTER_ORB"])
        ))

    def test_byte_reproduction_source_layers_and_offsets(self):
        sources = (DERIVE["PXO"], DERIVE["REFERENCE"], DERIVE["MASTER"])
        before = tuple(sha256(path.read_bytes()).hexdigest() for path in sources)
        self.assertEqual(before, DERIVE["HASHES"])
        with TemporaryDirectory(prefix="viesma-staff-cast-") as directory:
            folder = Path(directory)
            assets, evidence = folder / "assets", folder / "evidence"
            DERIVE["generate"](assets, evidence, DERIVE["CALIBRATION"])
            for generated, committed in ((assets, ROOT), (evidence, DERIVE["EVIDENCE"])):
                for path in generated.rglob("*"):
                    if path.is_file():
                        relative = path.relative_to(generated)
                        self.assertEqual(path.read_bytes(), (committed / relative).read_bytes(), relative)
            manifest = json.loads((assets / "experimental-staff-cast-01.json").read_text("utf-8"))
            weapon, pose = manifest["atlases"]
            self.assertEqual(len(weapon["sprites"]), 1)
            self.assertEqual(weapon["sprites"][0]["weaponAppearance"]["lengthWorldUnits"], 100)
            self.assertEqual((weapon["width"], weapon["height"]), (325, 76))
            reference = DERIVE["read_png"](sources[1].read_bytes(), (1152, 384))
            fps, raw = DERIVE["read_poses"](sources[0].read_bytes(), reference)
            self.assertEqual(fps, 3)
            frames = pose["staffCastPose"]["frames"]
            self.assertEqual([frame["duration"] for frame in frames], [1, 1, 1])
            self.assertEqual(pose["staffCastPose"]["pivotPx"], {"x": 192, "y": 320})
            with Image.open(assets / pose["source"]) as atlas:
                for pose_frame, (layers, pxo, export, _, _, comparison, _) in zip(frames, raw):
                    by_id = {sprite["id"]: sprite for sprite in pose["sprites"]}

                    def unpack(key):
                        layer = pose_frame["layers"][key]
                        rect = by_id[layer["spriteId"]]["clips"]["idle"]["frames"][0]
                        x, y, width, height = (rect[name] for name in ("x", "y", "width", "height"))
                        result = Image.new("RGBA", pxo.size)
                        offset = layer["offsetPx"]
                        result.paste(atlas.crop((x, y, x + width, y + height)), (offset["x"], offset["y"]))
                        return result

                    resolved = Image.new("RGBA", pxo.size)
                    for slot, source in layers.items():
                        recovered = unpack(slot)
                        self.assertEqual(recovered.getbbox(), source.getbbox(), slot)
                        self.assertTrue(all(a == b or a[3] == b[3] == 0 for a, b in zip(recovered.getdata(), source.getdata())), slot)
                        resolved.alpha_composite(recovered)
                    self.assertEqual(resolved.tobytes(), pxo.tobytes())
                    self.assertEqual(unpack("baseBody").tobytes(), pxo.tobytes())
                    self.assertEqual(unpack("sourceBody").tobytes(), export.tobytes())
                    self.assertEqual(comparison["differentRgbaPixels"], (219, 537, 174)[pose_frame["index"]])
        self.assertEqual(tuple(sha256(path.read_bytes()).hexdigest() for path in sources), before)


if __name__ == "__main__":
    unittest.main()
