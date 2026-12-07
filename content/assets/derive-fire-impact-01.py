"""Extract the six Fire Impact frames without changing the production source."""

from hashlib import sha256
from itertools import pairwise
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parent
SOURCE = ASSETS / "../../art/production/effects/fire-impacts-01/impact.png"
SOURCE_SHA256 = "d438da2bc0e44fd41e990816ed4c8c03b9ab0f6466cb4d2ff1d41c696d8b728b"
GUTTERS = (0, 330, 665, 1070, 1456, 1820, 2172)
ORIGIN_X = (194, 510, 870, 1260, 1640, 1980)
ORIGIN_Y = 347
SOURCE_FRAME_SIZE = 416
FRAME_SIZE = 256


def extract_frames(source):
    if source.mode != "RGBA" or source.size != (2172, 724):
        raise ValueError("Expected the 2172 × 724 RGBA delivery")

    for gutter in GUTTERS[1:-1]:
        if source.crop((gutter - 4, 0, gutter + 4, source.height)).getchannel("A").getextrema()[1] > 1:
            raise ValueError(f"Artwork crosses the gutter at x={gutter}")

    atlas = Image.new("RGBA", (len(ORIGIN_X) * FRAME_SIZE, FRAME_SIZE))
    half = SOURCE_FRAME_SIZE // 2
    for index, ((left, right), origin_x) in enumerate(zip(pairwise(GUTTERS), ORIGIN_X, strict=True)):
        strip = source.crop((left, 0, right, source.height))
        # Register the painted origin on one square canvas at the same scale.
        x, y = origin_x - left - half, ORIGIN_Y - half
        crop = (x, y, x + SOURCE_FRAME_SIZE, y + SOURCE_FRAME_SIZE)
        # The delivered matte also has alpha-1 specks far outside all artwork.
        alpha = strip.getchannel("A").point(lambda value: 0 if value == 1 else value)
        bounds = alpha.getbbox()
        if not bounds or not (x <= bounds[0] and y <= bounds[1] and bounds[2] <= crop[2] and bounds[3] <= crop[3]):
            raise ValueError(f"Art would be clipped from Fire Impact frame {index}")
        strip.putalpha(alpha)
        frame = strip.crop(crop).resize((FRAME_SIZE, FRAME_SIZE), Image.Resampling.LANCZOS)
        atlas.paste(frame, (index * FRAME_SIZE, 0))
    return atlas


if __name__ == "__main__":
    if sha256(SOURCE.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Fire Impact source changed. Review the gutters and origins before rebuilding.")
    with Image.open(SOURCE) as source:
        atlas = extract_frames(source)
    atlas.save(ASSETS / "images/fire-impact-01.png")
