"""Keys the generated tezhip frame to alpha for the web.

design/world/raw/frame.png -> public/world/frame.webp (chroma-green keyed to alpha)
The scene sprites themselves come from build_sprites.py.

Usage: python3 tools/world/extract_layers.py
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "design/world/raw"
OUT = ROOT / "public/world"

# Greenness = G - max(R, B). The artwork's own greens (moss, cypress) stay well below LO;
# the generated background sits near 240.
LO, HI = 60.0, 170.0


def dilate(mask: np.ndarray, radius: int) -> np.ndarray:
    out = mask.copy()
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            out |= np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
    return out


def key(src: Path) -> Image.Image:
    rgb = np.asarray(Image.open(src).convert("RGB")).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    greenness = g - np.maximum(r, b)
    t = np.clip((greenness - LO) / (HI - LO), 0.0, 1.0)
    alpha = 1.0 - t * t * (3.0 - 2.0 * t)

    # Remove green spill only on the fringe next to the keyed area, so real greens inside the art survive.
    fringe = dilate(greenness > LO, 2)
    g = np.where(fringe, np.minimum(g, np.maximum(r, b)), g)

    out = np.dstack([r, g, b, alpha * 255.0]).round().clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    key(RAW / "frame.png").save(OUT / "frame.webp", quality=90, alpha_quality=95, method=6)
    for f in sorted(OUT.glob("*.webp")):
        print(f"{f.relative_to(ROOT)}  {f.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
