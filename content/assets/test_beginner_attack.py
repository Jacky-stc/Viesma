"""檢查三格攻擊套組的重建、圖層、握柄及延伸座標。"""

from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import unittest

from PIL import Image

from character_pose_common import composite, load_reference


ROOT = Path(__file__).resolve().parent
GENERATOR = run_path(str(ROOT / "derive-beginner-attack.py"))


def hashes(path):
    return {file.relative_to(path): sha256(file.read_bytes()).hexdigest() for file in path.rglob("*") if file.is_file()}


class BeginnerAttackTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(cls.enterClassContext(TemporaryDirectory(prefix="viesma-attack-02-")))
        cls.first, cls.second = (root / name for name in ("first", "second"))
        for run in (cls.first, cls.second):
            GENERATOR["generate"](run / "art", run / "evidence", run / "assets")
        cls.manifest = json.loads((cls.first / "art/manifest.json").read_text("utf-8"))

    def test_isolated_builds_match_each_other_and_the_assets(self):
        self.assertEqual(hashes(self.first), hashes(self.second))
        for name, output in (("art", GENERATOR["OUTPUT"]), ("evidence", GENERATOR["EVIDENCE"]), ("assets", ROOT)):
            for relative, expected in hashes(self.first / name).items():
                self.assertEqual(sha256((output / relative).read_bytes()).hexdigest(), expected, relative)

    def test_recomposition_same_head_hidden_arm_and_weapon_extensions(self):
        _, _, idle, _ = load_reference(ROOT)
        head = idle[0]["head"].crop(idle[0]["head"].getbbox())
        for index, frame in enumerate(self.manifest["frames"]):
            directory = self.first / "art" / frame["name"]
            layers = {slot: Image.open(directory / f"{slot}.png") for slot in GENERATOR["PART_ORDER"]}
            full = Image.open(directory / "normalized.png")
            self.assertEqual(composite(full.size, layers.values()).tobytes(), full.tobytes())
            self.assertEqual(layers["head"].crop(layers["head"].getbbox()).tobytes(), head.tobytes())
            self.assertEqual(layers["farArm"].getbbox() is None, index in (1, 2))
            self.assertEqual(frame["attachments"]["foot"], {"x": 192, "y": 320, "rotationDeg": 0})
            self.assertGreaterEqual(frame["fit"]["gripNearArmAlpha"], 128)
            self.assertEqual(frame["fit"]["calibration"]["lengthWorldUnits"], 64)
        windup, strike, recovery = [frame["fit"] for frame in self.manifest["frames"]]
        self.assertLess(windup["weaponBoundsPx"][1], 0)
        self.assertLess(strike["weaponBoundsPx"][0], 0)
        self.assertGreater(recovery["tipPx"]["y"], strike["tipPx"]["y"] + 50)
        self.assertGreater(windup["canvasOffsetPx"][1], -windup["weaponBoundsPx"][1])
        self.assertGreater(strike["canvasOffsetPx"][0], -strike["weaponBoundsPx"][0])

    def test_gif_delivers_three_distinct_frames_for_each_timing(self):
        for name, timing in zip(("a", "b"), GENERATOR["TIMINGS"]):
            with Image.open(self.first / "evidence" / f"attack-{name}.gif") as image:
                self.assertEqual(image.n_frames, 3)
                rasters = []
                for index, ticks in enumerate(timing):
                    image.seek(index)
                    self.assertEqual(image.info["duration"], round(ticks * 100 / 30) * 10)
                    rasters.append(image.convert("RGBA").tobytes())
                self.assertEqual(len(set(rasters)), 3)
