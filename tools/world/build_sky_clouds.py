"""Lifts the small clouds floating in the painted sky off it, so they can drift.

Reads   public/world/sprites/sky.webp
Writes  public/world/sprites/sky_clear.webp           (the sky with those clouds painted out)
        public/world/sprites/clouds/cloud_NN.webp     (each cloud, keyed)
        src/app/world/scene/sky-clouds.generated.ts   (each cloud's rect in sky space, 1672×941)

A pixel belongs to a cloud where it is much lighter than the rest of its row (the sky is a smooth vertical
gradient, the clouds are pale cream). Only clouds above the cloud sea are lifted; the hole each leaves is filled
with the sky from beside it in the same rows, so the gradient and the brushwork carry on.

Usage: python3 tools/world/build_sky_clouds.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "public/world/sprites/sky.webp"
OUT = ROOT / "public/world/sprites"
TS = ROOT / "src/app/world/scene/sky-clouds.generated.ts"
TOP_OF_SEA = 575  # sky px: clouds must end above this
LIFT = 26  # how much lighter than its row a pixel must be to count as cloud
EDGE_FADE = 90.0  # px over which a cloud cut by the painting's edge fades out


def grow(mask: np.ndarray, size: int) -> np.ndarray:
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(size))) > 127


def shrink(mask: np.ndarray, size: int) -> np.ndarray:
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(size))) > 127


def blur(mask: np.ndarray, radius: float) -> np.ndarray:
    im = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))
    return np.asarray(im).astype(np.float32) / 255


def components(mask: np.ndarray):
    """Bounding slices and masks of the 8-connected blobs of `mask`."""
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
        ys = np.array([p[0] for p in pts])
        xs = np.array([p[1] for p in pts])
        sl = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
        m = np.zeros((ys.max() - ys.min() + 1, xs.max() - xs.min() + 1), bool)
        m[ys - ys.min(), xs - xs.min()] = True
        yield sl, m


PAD = 10  # px of feathering around each fill, so no patch shows a straight edge


def fill(dst: np.ndarray, src: np.ndarray, mask: np.ndarray, sl, m: np.ndarray) -> None:
    """Paints over one cloud with the sky beside it in the same rows (the side holding the least of any other cloud)."""
    h, w = mask.shape
    ys, xs = sl
    y0, y1 = max(0, ys.start - PAD), min(h, ys.stop + PAD)
    x0, x1 = max(0, xs.start - PAD), min(w, xs.stop + PAD)
    cw = x1 - x0 + 12
    options = [k * cw for k in (1, -1, 2, -2, 3, -3) if 0 <= x0 + k * cw and x1 + k * cw <= w]
    dx = min(options, key=lambda o: mask[y0:y1, x0 + o : x1 + o].sum())
    pm = np.zeros((y1 - y0, x1 - x0), np.float32)
    pm[ys.start - y0 : ys.stop - y0, xs.start - x0 : xs.stop - x0] = m
    blend = np.maximum(blur(pm, 4.0), blur(pm, 1.0))[..., None].clip(0, 1)
    # Fade to nothing at the padded box's own edge.
    blend = blend * blur(np.pad(np.ones((y1 - y0 - 2, x1 - x0 - 2), np.float32), 1), 1.5)[..., None]
    patch = src[y0:y1, x0 + dx : x1 + dx].copy()
    # The sky is not quite the same tone a cloud's width away: match the patch to the ring of sky around the hole.
    ring = (blur(pm, 4.0) < 0.05) & ~mask[y0:y1, x0:x1]
    if ring.sum() > 50:
        patch += dst[y0:y1, x0:x1][ring].mean(0) - patch[ring].mean(0)
    dst[y0:y1, x0:x1] = dst[y0:y1, x0:x1] * (1 - blend) + patch * blend


def main() -> None:
    sky = np.asarray(Image.open(SRC).convert("RGB")).astype(np.float32)
    h, w, _ = sky.shape
    lum = sky @ np.array([0.3, 0.59, 0.11], np.float32)
    med = np.median(lum, axis=1, keepdims=True)
    mask = (lum - med) > LIFT
    mask[TOP_OF_SEA + 40 :] = False
    mask = shrink(grow(mask, 7), 7)
    # A wide margin, so the faint wisps around each cloud go with it instead of being cut off at the key's edge.
    mask = grow(mask, 15)
    lift = lum - med
    clear = sky.copy()
    clouds = []
    for sl, m in components(mask):
        ys, xs = sl
        if ys.stop > TOP_OF_SEA:
            continue
        small = (ys.stop - ys.start) * (xs.stop - xs.start) < 3000
        # Small blobs are wisps only if they are much lighter than the sky; those are painted out, not kept.
        if small and (lum[sl][m] - med[ys][:, 0][:, None].repeat(m.shape[1], 1)[m]).mean() < 45:
            continue
        if not small:
            # Keyed by how much lighter than the sky each pixel is, so the edge thins out the way the painting does.
            key = ((lift[sl] - 4) / (LIFT - 4)).clip(0, 1)
            key = key * key * (3 - 2 * key)
            soft = key * blur(m.astype(np.float32), 2.0)
            # A cloud the painting's edge cuts through fades out toward that edge instead of ending in a straight line.
            cols = np.arange(xs.start, xs.stop, dtype=np.float32)
            fade = np.minimum(1, np.minimum(cols / EDGE_FADE, (w - 1 - cols) / EDGE_FADE)).clip(0, 1)
            soft = soft * (fade * fade * (3 - 2 * fade))[None, :]
            rgba = np.dstack([sky[sl], (soft * 255).clip(0, 255)])
            clouds.append((xs.start, ys.start, xs.stop - xs.start, ys.stop - ys.start, rgba))
        fill(clear, clear, mask, sl, m)
    # Again from the cleaned sky, so no patch brings in a piece of another cloud.
    first = clear.copy()
    for sl, m in components(mask):
        if sl[0].stop <= TOP_OF_SEA:
            fill(clear, first, mask, sl, m)
    Image.fromarray(clear.round().clip(0, 255).astype(np.uint8)).save(OUT / "sky_clear.webp", quality=92, method=6)
    lines = [
        "// Generated by tools/world/build_sky_clouds.py — do not edit by hand.",
        "",
        "// The small clouds lifted off the sky painting (sky space, 1672×941), to drift across sky_clear.",
        "export const SKY_CLOUDS = [",
    ]
    for j, (x, y, cw, ch, rgba) in enumerate(sorted(clouds, key=lambda c: c[1])):
        name = f"cloud_{j:02d}"
        Image.fromarray(rgba.round().clip(0, 255).astype(np.uint8), "RGBA").save(
            OUT / "clouds" / f"{name}.webp", quality=92, alpha_quality=95, method=6
        )
        lines.append(f"  {{ src: '/world/sprites/clouds/{name}.webp', x: {x}, y: {y}, w: {cw}, h: {ch} }},")
        print(f"{name} {cw}x{ch} at ({x}, {y})")
    lines += ["];", ""]
    TS.write_text("\n".join(lines))


if __name__ == "__main__":
    main()
