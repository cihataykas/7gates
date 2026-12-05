"""Builds the gates on the islands and the worlds behind them from the generated paintings.

Reads   design/world/raw/worlds/*.png   (Codex imagegen paintings, chroma-green where they should be empty)
Writes  public/world/gates/<world>.webp           (each gate, its opening filled with the dark of a door)
        public/world/worlds/<world>/<name>.webp   (each world's paintings: keyed, strips made seamless,
                                                    sprite sheets cut into one image per figure)
        src/app/world/scene/gates.generated.ts    (each gate's size and where its opening is)

Usage: python3 tools/world/build_worlds.py
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_sprites import ROOT, dilate  # noqa: E402

RAW = ROOT / "design/world/raw/worlds"
GATES_OUT = ROOT / "public/world/gates"
WORLDS_OUT = ROOT / "public/world/worlds"
TS = ROOT / "src/app/world/scene/gates.generated.ts"
PALETTES_TS = ROOT / "src/app/world/scene/worlds/palettes.generated.ts"
PIECES_TS = ROOT / "src/app/world/scene/worlds/pieces.generated.ts"
PALETTE_COLORS = 32  # as many as the pixel pass keeps for a world (WORLD_COLORS in pixel-pipeline.tsx)

GATE_HEIGHT = 320  # texture px; the islands show them about 250 realm px tall
SCENE_WIDTH = 1024
STRIP_BLEND = 0.18  # how much of a strip's width is crossfaded into its start to make it wrap

# Each gate's door, the dark its opening is filled with (top, bottom), by the world it leads to.
GATES = {
    "storm": ("#0a1a24", "#02060c"),
    "summit": ("#13203a", "#04070f"),
    "underworld": ("#2a0805", "#050101"),
    "city": ("#141228", "#040309"),
    "forest": ("#0c1c10", "#020603"),
    "beach": ("#0b2430", "#02080c"),
    "train": ("#1c1010", "#060303"),
}

# What each painting is: a full scene ("full"), a part isolated on green ("keyed"), a horizontal strip that must
# wrap ("strip", keyed or not), or a sheet of figures in a grid ("sheet", rows × cols).
WORLD_ART = {
    "storm": {"sky": ("full",), "sea": ("full",), "deck": ("keyed",), "wheel": ("keyed",)},
    "summit": {"peaks": ("keyed",), "top": ("keyed",)},
    "underworld": {
        "cavern": ("full",),
        "lava": ("keyed",),
        "bats": ("frames", 2, 6, "center", "beach_flyers", [1]),
        "flee": ("frames", 1, 4, "feet"),
        "demon_walk": ("frames", 1, 6, "base"),
        "demon_roar": ("frames", 1, 6, "base"),
        "demon_cast": ("frames", 1, 4, "base"),
    },
    "city": {
        "street": ("full",),
        "cafe": ("full",),
        "walk_a": ("frames", 2, 6, "feet"),
        "walk_b": ("frames", 2, 6, "feet"),
        "walk_c": ("frames", 2, 6, "feet"),
        "walk_d": ("frames", 2, 6, "feet"),
        "walk_e": ("frames", 2, 6, "feet"),
        "walk_f": ("frames", 2, 6, "feet"),
        "walk_g": ("frames", 2, 6, "feet"),
        "walk_h": ("frames", 2, 6, "feet"),
        "barista": ("frames", 2, 4, "feet"),
        "counter": ("keyed",),
    },
    "forest": {"scene": ("full",), "monkey_a": ("frames", 2, 6, "feet"), "monkey_b": ("frames", 2, 6, "feet")},
    "beach": {"sea": ("full",), "sand": ("keyed",), "gulls": ("frames", 2, 6, "center", "beach_flyers", [0]), "ships": ("sheet", 2, 2)},
    "train": {
        "passengers_a": ("frames", 3, 4, "feet"),
        "passengers_b": ("frames", 3, 4, "feet"),
        "carriage": ("keyed",),
        "coast": ("full",),
        "shore": ("strip", True),
        "hero_sit": ("frames", 1, 4, "feet"),
        "tunnel": ("keyed",),
        "far": ("strip", False),
        "mid": ("strip", True),
        "near": ("strip", True),
    },
}
# Raw file names: <world>_<name>.png, except where the prompt named them otherwise.
RAW_NAME = {("underworld", "cavern"): "under_cavern", ("underworld", "lava"): "under_lava", ("forest", "scene"): "forest_scene", ("forest", "monkeys"): "forest_monkeys", ("summit", "top"): "summit_top"}


def load(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.float32)


def green(rgb: np.ndarray) -> np.ndarray:
    return (rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2])) > 40


def border_connected(mask: np.ndarray, floor: tuple[int, int] | None = None) -> np.ndarray:
    """The parts of `mask` that touch the image's border (flood-filled with PIL, which is quick). With `floor`, the
    bottom edge between those columns counts as closed (the ground under a gate's opening)."""
    im = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), "L").copy()  # (a copy: writable)
    h, w = mask.shape
    bottom = [x for x in range(w) if not floor or x < floor[0] or x > floor[1]]
    edge = [(x, 0) for x in range(w)] + [(x, h - 1) for x in bottom] + [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)]
    for x, y in edge:
        if im.getpixel((x, y)) == 255:
            ImageDraw.floodfill(im, (x, y), 128)
    return np.asarray(im) == 128


def largest(mask: np.ndarray) -> np.ndarray | None:
    """The largest 4-connected region of `mask`."""
    im = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), "L").copy()
    best, best_n, label = None, 0, 1
    while True:
        ys, xs = np.nonzero(np.asarray(im) == 255)
        if len(ys) == 0:
            break
        ImageDraw.floodfill(im, (int(xs[0]), int(ys[0])), label)
        region = np.asarray(im) == label
        n = int(region.sum())
        if n > best_n:
            best, best_n = region, n
        label = label + 1 if label < 254 else 1
    return best


def opening(g: np.ndarray) -> np.ndarray | None:
    """A gate's opening: down the middle from under its crown, on each row the run of green around the middle
    column between the gate's two sides (gaps in the ironwork or among the vines beside it stay see-through)."""
    h, w = g.shape
    mid = w // 2
    out = np.zeros_like(g)
    col = g[:, mid]
    if not col.any():
        return None
    solid = np.nonzero(~col)[0]
    if len(solid) == 0:
        return None
    y = solid[0]
    while y < h and not col[y]:
        y += 1
    top = y
    for y in range(top, h):
        if not g[y, mid]:
            continue
        row = g[y]
        left = np.nonzero(~row[:mid])[0]
        right = np.nonzero(~row[mid:])[0]
        if len(left) == 0 or len(right) == 0:
            break
        out[y, left[-1] + 1 : mid + right[0]] = True
    if out.sum() <= 1000:
        return None
    # Whatever hangs in the opening (a bell, a lamp) stops that scan short of the top: take in all the green the gate
    # closes around that the opening reaches (with the ground under it closed), not only the rows below it.
    xs = np.nonzero(out.any(axis=0))[0]
    enclosed = g & ~border_connected(g, (int(xs.min()), int(xs.max())))
    im = Image.fromarray(np.where(enclosed, 255, 0).astype(np.uint8), "L").copy()
    ys, xs = np.nonzero(out & enclosed)
    if len(ys):
        ImageDraw.floodfill(im, (int(xs[len(xs) // 2]), int(ys[len(ys) // 2])), 128)
        out |= np.asarray(im) == 128
    return out


def keyed(rgb: np.ndarray) -> np.ndarray:
    """Every bit of chroma green keyed out (enclosed too: between ropes, through windows). The band is stricter than
    the islands' so painted leaves and grass, far less green than the key, stay whole."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    greenness = g - np.maximum(r, b)
    t = np.clip((greenness - 110.0) / 80.0, 0.0, 1.0)
    alpha = 1.0 - t * t * (3.0 - 2.0 * t)
    fringe = dilate(greenness > 90, 2)
    g = np.where(fringe, np.minimum(g, np.maximum(r, b)), g)
    return np.dstack([r, g, b, alpha * 255.0])


def to_image(rgba: np.ndarray) -> Image.Image:
    mode = "RGBA" if rgba.shape[2] == 4 else "RGB"
    return Image.fromarray(rgba.round().clip(0, 255).astype(np.uint8), mode)


def save(im: Image.Image, path: Path, width: int | None = None) -> Image.Image:
    if width and im.width != width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, quality=88, alpha_quality=95, method=6)
    return im


def hex_rgb(h: str) -> np.ndarray:
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)


def gate(world: str, top: str, bottom: str) -> dict | None:
    src = RAW / f"gate_{world}.png"
    if not src.exists():
        print(f"gate {world:10s} missing, skipped")
        return None
    rgb = load(src)
    g = green(rgb)
    inside = opening(g)
    if inside is None:
        print(f"gate {world:10s} has no opening")
        return None
    outside = g & ~inside
    ys, xs = np.nonzero(inside)
    # Fill it with the door's dark, deepest in the middle, and grow it a little under the arch's soft edge.
    fill = dilate(inside, 2) & ~outside
    oy0, oy1, ox0, ox1 = ys.min(), ys.max(), xs.min(), xs.max()
    yy, xx = np.mgrid[0 : rgb.shape[0], 0 : rgb.shape[1]].astype(np.float32)
    v = np.clip((yy - oy0) / max(1, oy1 - oy0), 0, 1)[..., None]
    cx, cy = (ox0 + ox1) / 2, oy0 + (oy1 - oy0) * 0.55
    r = np.sqrt(((xx - cx) / max(1, (ox1 - ox0) / 2)) ** 2 + ((yy - cy) / max(1, (oy1 - oy0) / 2)) ** 2)[..., None]
    dark = hex_rgb(top) * (1 - v) + hex_rgb(bottom) * v
    dark = dark * (0.55 + 0.45 * np.clip(r, 0, 1))
    rgb = np.where(fill[..., None], dark, rgb)
    rgba = keyed(rgb)
    rgba[..., 3] = np.where(outside, rgba[..., 3], 255.0)
    alpha = rgba[..., 3] > 8
    ays, axs = np.nonzero(alpha)
    x0, x1, y0, y1 = axs.min(), axs.max() + 1, ays.min(), ays.max() + 1
    crop = rgba[y0:y1, x0:x1]
    w, h = x1 - x0, y1 - y0
    im = save(to_image(crop), GATES_OUT / f"{world}.webp", round(GATE_HEIGHT * w / h))
    info = {
        "id": world,
        "src": f"/world/gates/{world}.webp",
        "aspect": round(w / h, 4),
        # The opening, as fractions of the gate's width and height (from its top left).
        "open": {
            "x": round(((ox0 + ox1) / 2 - x0) / w, 4),
            "y": round(((oy0 + oy1) / 2 - y0) / h, 4),
            "w": round((ox1 - ox0) / w, 4),
            "h": round((oy1 - oy0) / h, 4),
        },
    }
    print(f"gate {world:10s} {im.width}x{im.height} opening {info['open']}")
    return info


def seamless(img: np.ndarray, blend: float) -> np.ndarray:
    """Crossfades the end of a strip into its start, so it wraps without a seam."""
    w = img.shape[1]
    o = int(w * blend)
    out = img[:, : w - o].copy()
    k = (np.arange(o, dtype=np.float32) / o)[None, :, None]
    out[:, :o] = img[:, w - o :] * (1 - k) + img[:, :o] * k
    return out


def sheet(rgb: np.ndarray, rows: int, cols: int) -> list[np.ndarray]:
    """Cuts a grid of figures into one image each, trimmed to the figure (its feet at the bottom)."""
    rgba = keyed(rgb)
    h, w = rgba.shape[:2]
    out = []
    for r in range(rows):
        for c in range(cols):
            cell = rgba[r * h // rows : (r + 1) * h // rows, c * w // cols : (c + 1) * w // cols]
            ys, xs = np.nonzero(cell[..., 3] > 40)
            if len(ys) < 50:
                continue
            out.append(cell[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1])
    return out


def frames(rgb: np.ndarray, rows: int, cols: int, anchor: str, keep: list[int] | None) -> list[list[np.ndarray]]:
    """Cuts an animation sheet (each row one figure's frames) into frames that line up: every frame of a row the
    same size, the figure's body (the middle of its upper half) at the same place and, with `anchor` "feet", its feet
    on the bottom edge; with "center", the whole figure's middle in the middle (things that fly); with "right", its
    back and its bottom on the right and bottom edges (a figure rising out of the ground and reaching out to the left);
    with "base", the middle of its feet at the same place (a big figure whose arms reach out)."""
    rgba = keyed(rgb)
    h, w = rgba.shape[:2]
    out = []
    for r in range(rows):
        if keep is not None and r not in keep:
            continue
        cells = []
        for c in range(cols):
            cell = rgba[r * h // rows : (r + 1) * h // rows, c * w // cols : (c + 1) * w // cols]
            a = cell[..., 3] > 40
            ys, xs = np.nonzero(a)
            if len(ys) < 50:
                continue
            cell = cell[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
            a = cell[..., 3] > 40
            if anchor == "base":
                # Where it stands: the middle of its feet, whatever its arms and mane do above.
                low = a[int(a.shape[0] * 0.9) :]
                ax, ay = float(np.nonzero(low)[1].mean()), float(a.shape[0])
            elif anchor == "right":
                # Its back where it comes out of the ground (the lowest rows' right edge), whatever its arms and mane do.
                low = a[int(a.shape[0] * 0.92) :]
                ax, ay = float(np.nonzero(low)[1].max() + 1), float(a.shape[0])
            elif anchor == "feet":
                upper = a[: max(1, a.shape[0] // 2)]
                ax = float(np.nonzero(upper)[1].mean())
                ay = float(a.shape[0])
            else:
                yy, xx = np.nonzero(a)
                ax, ay = float(xx.mean()), float(yy.mean())
            cells.append((cell, ax, ay))
        if not cells:
            continue
        left = max(ax for _, ax, _ in cells)
        right = max(f.shape[1] - ax for f, ax, _ in cells)
        up = max(ay for _, _, ay in cells)
        down = max(f.shape[0] - ay for f, _, ay in cells)
        W, H = int(np.ceil(left + right)), int(np.ceil(up + down))
        row = []
        for f, ax, ay in cells:
            canvas = np.zeros((H, W, 4), np.float32)
            x0, y0 = int(round(left - ax)), int(round(up - ay))
            canvas[y0 : y0 + f.shape[0], x0 : x0 + f.shape[1]] = f[: H - y0, : W - x0]
            row.append(canvas)
        out.append(row)
    return out


def inpaint(rgba: np.ndarray, hole: np.ndarray, steps: int = 400) -> np.ndarray:
    """Fills `hole` from around it (colors and see-through alike), by spreading the edge inward."""
    out = rgba.copy()
    ys, xs = np.nonzero(hole)
    y0, y1, x0, x1 = max(0, ys.min() - 2), ys.max() + 3, max(0, xs.min() - 2), xs.max() + 3
    sub = out[y0:y1, x0:x1]
    m = hole[y0:y1, x0:x1]
    pre = sub.copy()
    pre[..., :3] *= pre[..., 3:] / 255.0
    pre[m] = 0
    known = (~m).astype(np.float32)
    for _ in range(steps):
        acc = np.zeros_like(pre)
        n = np.zeros(known.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            acc += np.roll(np.roll(pre * known[..., None], dy, 0), dx, 1)
            n += np.roll(np.roll(known, dy, 0), dx, 1)
        fill = m & (n > 0)
        pre[fill] = acc[fill] / n[fill][:, None]
        known = np.where(fill, 1.0, known)
    a = np.maximum(pre[..., 3:], 1e-3)
    pre[..., :3] = np.where(pre[..., 3:] > 0, pre[..., :3] * 255.0 / a, 0)
    sub[m] = pre[m]
    return out


def poly_mask(shape, pts) -> np.ndarray:
    im = Image.new("L", (shape[1], shape[0]), 0)
    ImageDraw.Draw(im).polygon(pts, fill=255)
    return np.asarray(im) > 0


def barrel_mask(shape, box, p: float = 4.5) -> np.ndarray:
    x0, y0, x1, y1 = box
    yy, xx = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    cx, cy, a, b = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2
    return np.abs((xx - cx) / a) ** p + np.abs((yy - cy) / b) ** p <= 1


def circle_mask(shape, c, r) -> np.ndarray:
    yy, xx = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    return (xx - c[0]) ** 2 + (yy - c[1]) ** 2 <= r * r


# Things painted into a picture that move on their own (raw px): cut out into a picture of their own (`keep`, the
# part of them drawn; `pivot`, what they turn about or stand on) and the hole they leave filled from around it
# (`fill`, the part of the painting to fill). The ship's wheel is drawn anew (see "wheel"): only its stand is kept.
# The holes are filled from a clean plate of the painting where there is one (`<raw>_clean.png`, the same painting
# with those things painted out), else by spreading their surroundings in.
PIECES = {
    ("storm", "deck"): {
        "lamp": {"keep": ("rect", (884, 194, 982, 362)), "fill": None, "pivot": (934, 200)},
        "stand": {
            "keep": ("poly", [(1150, 468), (1180, 468), (1240, 580), (1252, 586), (1254, 624), (1092, 624), (1096, 586), (1110, 580)]),
            "fill": ("circle", (1163, 449), 116),
            "pivot": (1173, 622),
            "wheel": (1163, 449, 108),
        },
        "barrels": {"keep": ("barrels", [(278, 500, 390, 634), (377, 533, 452, 624)]), "fill": "keep", "pivot": (365, 628)},
        "barrel": {"keep": ("barrels", [(1249, 592, 1371, 743)]), "fill": "keep", "pivot": (1310, 740)},
    },
}


def mask_of(shape, spec) -> np.ndarray:
    kind = spec[0]
    if kind == "rect":
        x0, y0, x1, y1 = spec[1]
        m = np.zeros(shape, bool)
        m[y0:y1, x0:x1] = True
        return m
    if kind == "poly":
        return poly_mask(shape, spec[1])
    if kind == "circle":
        return circle_mask(shape, spec[1], spec[2])
    m = np.zeros(shape, bool)
    for box in spec[1]:
        m |= barrel_mask(shape, box)
    return m


def cut_pieces(wid: str, name: str, rgba: np.ndarray) -> tuple[np.ndarray, dict]:
    pieces = PIECES.get((wid, name))
    if not pieces:
        return rgba, {}
    h, w = rgba.shape[:2]
    plate_src = RAW / f"{wid}_{name}_clean.png"
    plate = keyed(np.asarray(Image.open(plate_src).convert("RGB").resize((w, h), Image.LANCZOS)).astype(np.float32)) if plate_src.exists() else None
    base = rgba.copy()
    info = {}
    for pname, p in pieces.items():
        keep = mask_of((h, w), p["keep"]) & (rgba[..., 3] > 8)
        if plate is not None and p["keep"][0] == "barrels":
            # Just the thing itself: where the painting differs from its clean plate (closed, its gaps filled).
            diff = np.abs(rgba[..., :3] - plate[..., :3]).sum(-1) > 70
            m = Image.fromarray((keep & diff).astype(np.uint8) * 255)
            m = m.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
            filled = np.asarray(m) > 0
            ys, xs = np.nonzero(filled)
            # Row by row from its left edge to its right: a barrel has no holes.
            solid = np.zeros_like(filled)
            for y in np.unique(ys):
                row = np.nonzero(filled[y])[0]
                solid[y, row.min() : row.max() + 1] = True
            keep = solid & keep
        ys, xs = np.nonzero(keep)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        piece = rgba[y0:y1, x0:x1].copy()
        piece[..., 3] = np.where(keep[y0:y1, x0:x1], piece[..., 3], 0)
        save(to_image(piece), WORLDS_OUT / wid / f"{pname}.webp")
        hole = keep if p["fill"] in (None, "keep") else mask_of((h, w), p["fill"]) | keep
        if p["fill"] is None:
            base[..., 3] = np.where(hole, 0, base[..., 3])
        elif plate is not None:
            # A little past the hole, so no outline of what was there is left at its edge.
            grown = np.asarray(Image.fromarray(hole.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5))) > 0
            base[grown] = plate[grown]
        else:
            base = inpaint(base, hole)
        px, py = p["pivot"]
        info[pname] = {"x": x0 / w, "y": y0 / h, "w": (x1 - x0) / w, "h": (y1 - y0) / h, "px": px / w, "py": py / h}
        if "wheel" in p:
            cx, cy, r = p["wheel"]
            info[pname]["wheel"] = {"x": cx / w, "y": cy / h, "r": r / w}
        print(f"{wid}/{name} piece {pname} {x1 - x0}x{y1 - y0}")
    return base, info


def quantize(px: np.ndarray, n: int) -> list[str]:
    side = int(np.ceil(np.sqrt(len(px))))
    flat = np.resize(px, (side * side, 3)).astype(np.uint8)
    q = Image.fromarray(flat.reshape(side, side, 3), "RGB").quantize(n, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()[: n * 3]
    return [f"#{pal[i]:02x}{pal[i + 1]:02x}{pal[i + 2]:02x}" for i in range(0, len(pal), 3)]


def world_palette(images: list[Image.Image]) -> list[str]:
    """The colors the pixel pass may use in a world besides the miniature's own: half its paintings' commonest
    colors (the snow, the sea), half spread over every color they have (each distinct one counted once, to 5 bits
    a channel), so the small bright things keep theirs too."""
    tiles = []
    for im in images:
        rgba = im.convert("RGBA")
        rgba.thumbnail((256, 256))
        a = np.asarray(rgba)
        tiles.append(a[a[..., 3] > 200][:, :3])
    px = np.concatenate(tiles)
    _, first = np.unique(px >> 3, axis=0, return_index=True)
    half = PALETTE_COLORS // 2
    out = quantize(px, half)
    out += [c for c in quantize(px[first], PALETTE_COLORS) if c not in out][: PALETTE_COLORS - half]
    return out


def world(wid: str, art: dict, pieces: dict) -> list[str]:
    seen: list[Image.Image] = []
    for name, spec in art.items():
        raw = spec[4] if spec[0] == "frames" and len(spec) > 4 else RAW_NAME.get((wid, name), f"{wid}_{name}")
        src = RAW / f"{raw}.png"
        if not src.exists():
            print(f"{wid}/{name:9s} missing, skipped")
            continue
        rgb = load(src)
        dest = WORLDS_OUT / wid / f"{name}.webp"
        kind = spec[0]
        if kind == "full":
            im = save(to_image(rgb), dest, SCENE_WIDTH)
        elif kind == "keyed":
            px = keyed(rgb)
            if (wid, name) in PIECES:
                px, info = cut_pieces(wid, name, px)
                pieces.setdefault(wid, {})[name] = info
            im = save(to_image(px), dest, SCENE_WIDTH)
        elif kind == "strip":
            px = keyed(rgb) if spec[1] else rgb
            im = save(to_image(seamless(px, STRIP_BLEND)), dest, SCENE_WIDTH)
        elif kind == "frames":
            rows = frames(rgb, spec[1], spec[2], spec[3], spec[5] if len(spec) > 5 else None)
            for r, row in enumerate(rows):
                for c, f in enumerate(row):
                    save(to_image(f), WORLDS_OUT / wid / f"{name}_{r}_{c}.webp", min(f.shape[1], 420 if name.startswith("demon") else 200))
                seen.append(to_image(row[0]))
            print(f"{wid}/{name:9s} {len(rows)} rows of {[len(r) for r in rows]} frames")
            continue
        else:
            figures = sheet(rgb, spec[1], spec[2])
            for i, f in enumerate(figures):
                save(to_image(f), WORLDS_OUT / wid / f"{name}_{i}.webp", min(f.shape[1], 220))
            seen += [to_image(f) for f in figures]
            print(f"{wid}/{name:9s} {len(figures)} figures")
            continue
        seen.append(im)
        print(f"{wid}/{name:9s} {im.width}x{im.height}")
    return world_palette(seen) if seen else []


def main() -> None:
    gates = [g for w, (top, bottom) in GATES.items() if (g := gate(w, top, bottom))]
    pieces: dict = {}
    palettes = {wid: world(wid, art, pieces) for wid, art in WORLD_ART.items()}
    pl = ["// Generated by tools/world/build_worlds.py — do not edit by hand.", "", "// Things cut out of a painting to move on their own: where each was in it and what it turns about or", "// stands on (fractions of the painting).", "export const PIECES = {"]
    for wid, by in pieces.items():
        pl.append(f"  {wid}: {{")
        for name, ps in by.items():
            pl.append(f"    {name}: {{")
            for pn, i in ps.items():
                extra = f", wheel: {{ x: {i['wheel']['x']:.4f}, y: {i['wheel']['y']:.4f}, r: {i['wheel']['r']:.4f} }}" if "wheel" in i else ""
                pl.append(f"      {pn}: {{ x: {i['x']:.4f}, y: {i['y']:.4f}, w: {i['w']:.4f}, h: {i['h']:.4f}, px: {i['px']:.4f}, py: {i['py']:.4f}{extra} }},")
            pl.append("    },")
        pl.append("  },")
    pl += ["};", ""]
    PIECES_TS.write_text("\n".join(pl))
    out = ["// Generated by tools/world/build_worlds.py — do not edit by hand.", "", "// Each world's own colors, for the pixel pass.", "export const PALETTES = {"]
    for wid, pal in palettes.items():
        out.append(f"  {wid}: [{', '.join(repr(c) for c in pal)}],")
    out += ["};", ""]
    PALETTES_TS.write_text("\n".join(out))
    lines = [
        "// Generated by tools/world/build_worlds.py — do not edit by hand.",
        "",
        "// The gates on the islands: each one's picture, its width over its height, and its opening (fractions of the",
        "// gate's width and height, from its top left).",
        "export const GATES = {",
    ]
    for g in gates:
        o = g["open"]
        lines.append(
            f"  {g['id']}: {{ src: '{g['src']}', aspect: {g['aspect']}, open: {{ x: {o['x']}, y: {o['y']}, w: {o['w']}, h: {o['h']} }} }},"
        )
    lines += ["} as const;", ""]
    TS.write_text("\n".join(lines))
    print(f"wrote {TS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
