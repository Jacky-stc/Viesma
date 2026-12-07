import hashlib
import io
import runpy
import unittest
from pathlib import Path

from PIL import Image


class FireImpactAtlasTest(unittest.TestCase):
    def test_rebuild_preserves_registered_frames_and_detached_embers(self):
        assets = Path(__file__).resolve().parent
        derivation = runpy.run_path(str(assets / "derive-fire-impact-01.py"))
        source = derivation["SOURCE"]
        self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), derivation["SOURCE_SHA256"])
        with Image.open(source) as image:
            atlas = derivation["extract_frames"](image)

        self.assertEqual((atlas.mode, atlas.size), ("RGBA", (1536, 256)))
        alpha = atlas.getchannel("A")
        bounds = [alpha.crop((x, 0, x + 256, 256)).getbbox() for x in range(0, 1536, 256)]
        self.assertEqual(bounds, [
            (82, 78, 173, 178),
            (53, 23, 200, 201),
            (9, 6, 244, 239),
            (16, 8, 243, 239),
            (25, 6, 227, 238),
            (41, 18, 214, 231),
        ])
        self.assertGreater(alpha.getpixel((512 + 84, 19)), 128)  # F2 spark above the core
        self.assertGreater(alpha.getpixel((1280 + 137, 22)), 128)  # F5 upper ember
        self.assertEqual(alpha.getpixel((512, 19)), 0)
        output = io.BytesIO()
        atlas.save(output, format="PNG")
        self.assertEqual(output.getvalue(), (assets / "images/fire-impact-01.png").read_bytes())


if __name__ == "__main__":
    unittest.main()
