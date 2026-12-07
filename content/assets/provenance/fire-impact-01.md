# Fire Impact 01

Viesma supplied the AI-assisted original for this project under its project-owned asset registration. The delivery contains [impact.png](../../../art/production/effects/fire-impacts-01/impact.png). No PXO, generation tool or version, prompts, seed, or external inputs were supplied with it.

The unchanged 2172 × 724 RGBA PNG has SHA-256 `d438da2bc0e44fd41e990816ed4c8c03b9ab0f6466cb4d2ff1d41c696d8b728b`. Its six horizontal images are separated at the source X coordinates 330, 665, 1070, 1456, and 1820. At those gutters the alpha never exceeds 1. The registration uses visual origin X coordinates 194, 510, 870, 1260, 1640, and 1980 and one shared Y coordinate 347. Every frame uses a 416 × 416 source square, so the different sizes and vertical offsets of the artwork are preserved. The derivation clears alpha-1 matte specks and verifies every remaining source pixel lies in its frame, including detached sparks and embers.

Run `python -B content/assets/derive-fire-impact-01.py` with Pillow 10.3.0 to rebuild the 1536 × 256 RGBA development atlas. All six 256 × 256 frames use the same (128, 128) anchor. Their nonzero-alpha bounds, in frame-local coordinates with exclusive right and bottom edges, are (82, 78, 173, 178), (53, 23, 200, 201), (9, 6, 244, 239), (16, 8, 243, 239), (25, 6, 227, 238), and (41, 18, 214, 231).
