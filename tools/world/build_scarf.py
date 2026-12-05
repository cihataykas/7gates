"""Maps the wanderer's scarf on his walk sheet, so its free ends can ripple in the wind (the sprite shader's scarf effect).

Reads   public/world/sprites/wanderer.webp           (the sheet; cell size from sprites.generated.ts)
Writes  public/world/sprites/wanderer_scarf.png      (same size; lossless)
          red   = 255 where the pixel is the scarf (its red cloth and dark-red edge)
          green = how far out along the scarf a pixel is, 0 against his body rising to 255 at the ends. Set over the
                  scarf and a margin around its free part (the room the ripple moves it into); 0 where it lies on him,
                  so the knot at his neck never moves and nothing of his body under it is ever uncovered.

Usage: python3 tools/world/build_scarf.py           (wanderer.webp)
       python3 tools/world/build_scarf.py coffee    (wanderer_coffee.webp → wanderer_coffee_scarf.png)
"""

from pathlib import Path

import re
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
_SUFFIX = f"_{sys.argv[1]}" if len(sys.argv) > 1 else ""
SRC = ROOT / f"public/world/sprites/wanderer{_SUFFIX}.webp"
OUT = ROOT / f"public/world/sprites/wanderer{_SUFFIX}_scarf.png"
_SHEET = re.search(r"WANDERER = \{[^}]*cellW: (\d+), cellH: (\d+)", (ROOT / "src/app/world/scene/sprites.generated.ts").read_text())
CELL_W, CELL_H = int(_SHEET.group(1)), int(_SHEET.group(2))
REACH = 34.0  # px from his body at which a pixel counts as the very end of the scarf
MARGIN = 7  # px of room around the free part for the ripple to move it into


def grow(mask: np.ndarray, size: int) -> np.ndarray:
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(size))) > 127


def shrink(mask: np.ndarray, size: int) -> np.ndarray:
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(size))) > 127


def components(mask: np.ndarray):
    seen = np.zeros_like(mask, bool)
    h, w = mask.shape
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]
        seen[y0, x0] = True
        pts = []
        while stack:
            y, x = stack.pop()
            pts.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        yield np.array(pts)


def cell_masks(rgba: np.ndarray):
    r, g, b, a = (rgba[..., i].astype(np.int32) for i in range(4))
    solid = a > 100
    red = solid & (r > 120) & (r > g * 1.9) & (r > b * 1.9)
    # The scarf is the big red shape in the upper half (shoe soles and specks of trim are red too).
    scarf = np.zeros_like(red)
    for pts in components(red):
        if len(pts) > 60 and pts[:, 0].mean() < CELL_H * 0.45:
            scarf[pts[:, 0], pts[:, 1]] = True
    # Its dark-red outline.
    reddish = solid & (r > 50) & (r > g * 1.35) & (r > b * 1.2)
    scarf = scarf | (grow(scarf, 5) & reddish)
    # His body: everything else, closed so the gaps the scarf leaves across his shoulders are filled in.
    body = shrink(grow(solid & ~scarf, 15), 15) | (solid & ~scarf)
    # Distance out from his body, one pixel at a time.
    dist = np.zeros(red.shape, np.float32)
    reached = body.copy()
    for step in range(1, int(REACH) + MARGIN + 2):
        nxt = grow(reached, 3)
        dist[nxt & ~reached] = step
        reached = nxt
    dist[~reached] = REACH
    free = scarf & ~body
    room = grow(free, MARGIN * 2 + 1) & ~body
    along = np.where(room, np.clip(dist / REACH, 0, 1), 0)
    return scarf, along


def main() -> None:
    sheet = np.asarray(Image.open(SRC).convert("RGBA"))
    h, w, _ = sheet.shape
    out = np.zeros((h, w, 4), np.uint8)
    out[..., 3] = 255
    for row in range(h // CELL_H):
        for col in range(w // CELL_W):
            ys = slice(row * CELL_H, (row + 1) * CELL_H)
            xs = slice(col * CELL_W, (col + 1) * CELL_W)
            scarf, along = cell_masks(sheet[ys, xs])
            out[ys, xs, 0] = scarf * 255
            out[ys, xs, 1] = (along * 255).round().astype(np.uint8)
            print(f"cell {row},{col}: scarf {int(scarf.sum())} px, free {int((along > 0).sum())} px")
    Image.fromarray(out, "RGBA").save(OUT)


if __name__ == "__main__":
    main()
