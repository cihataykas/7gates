"""Builds the living-miniature sprites from the generated edits.

Reads   design/world/raw/sprites/*.png   (Codex imagegen edits of the 4a scene, chroma-green backgrounds)
Writes  public/world/sprites/*.webp      (keyed, aligned, cropped sprites)
        public/world/palette.png         (palette the pixel-art pass quantizes to)
        src/app/world/scene/sprites.generated.ts (positions in art space, 1672×941)

Each edit is re-registered against its source (plate or island) because the image model can drift
a few pixels; the stairway is split into one sprite per floating step.

Usage: python3 tools/world/build_sprites.py
"""

from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "design/world/raw"
SRC = RAW / "sprites"
OUT = ROOT / "public/world/sprites"
TS = ROOT / "src/app/world/scene/sprites.generated.ts"
ART_W, ART_H = 1672, 941
LO, HI = 60.0, 170.0  # greenness band for the soft key, see extract_layers.py
PALETTE_SIZE = 48
CHAR = RAW / "character"
PLAT = RAW / "platforms"
# Walkable platform kinds and their width in art pixels; the scene places (and reuses) them.
PLATFORM_KINDS = {
    "terrace": 470,
    "islet": 250,
    "meadow": 390,
    "fountain": 520,
    "pier": 600,
    "moongate": 300,
}
FRAME_SCALE = 0.1  # thin frame: the tezhip border at a tenth of its size, shown at 2× with hard pixels
CHAR_HEIGHT = 132  # wanderer height in art pixels, matching the painted one on the stairs

# Things the wanderer can walk behind, cut from island_base: shape in art space and the y of their foot,
# which the scene compares with the wanderer's feet to decide who is drawn in front.
OCCLUDERS = {
    "lantern_left": (("rect", 645, 513, 672, 553), 551),
    "lantern_front": (("rect", 975, 552, 1001, 597), 594),
    "lantern_front_right": (("rect", 1197, 562, 1225, 607), 604),
    "lantern_right": (("rect", 1415, 523, 1445, 567), 564),
    "stone_lantern": (("poly", [(1297, 464), (1329, 497), (1314, 502), (1314, 544), (1327, 548), (1331, 577),
                                (1265, 577), (1269, 548), (1282, 544), (1282, 502), (1266, 497)]), 573),
    "rock_left": (("ellipse", 733, 526, 798, 557), 556),
    "rock_sand": (("ellipse", 1027, 532, 1078, 556), 555),
}

# Sprites keyed from green, the reference they must line up with, and whether to crop to content.
KEYED = {
    "sun": "plate.png",
    "clouds_front": "plate.png",
    "island_base": "island.png",
    "tree": "island.png",
    "waterfalls": "island.png",
    "stairs": "island.png",
    "hero": "island.png",
}


def load_rgb(path: Path) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    if im.size != (ART_W, ART_H):
        im = im.resize((ART_W, ART_H), Image.LANCZOS)
    return np.asarray(im).astype(np.float32)


def dilate(mask: np.ndarray, radius: int, round_: bool = False) -> np.ndarray:
    out = mask.copy()
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if round_ and dx * dx + dy * dy > radius * radius:
                continue
            out |= np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
    return out


def erode(mask: np.ndarray, radius: int) -> np.ndarray:
    return ~dilate(~mask, radius, round_=True)


def key(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    greenness = g - np.maximum(r, b)
    t = np.clip((greenness - LO) / (HI - LO), 0.0, 1.0)
    alpha = 1.0 - t * t * (3.0 - 2.0 * t)
    fringe = dilate(greenness > LO, 2)
    g = np.where(fringe, np.minimum(g, np.maximum(r, b)), g)
    return np.dstack([r, g, b, alpha * 255.0])


def shift(img: np.ndarray, dx: int, dy: int) -> np.ndarray:
    out = np.zeros_like(img)
    h, w = img.shape[:2]
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    out[yd, xd] = img[ys, xs]
    return out


def register(rgba: np.ndarray, ref: np.ndarray, reach: int = 28) -> tuple[int, int]:
    """Finds the integer shift that best lines the sprite's opaque pixels up with the reference."""

    def score(a: np.ndarray, r: np.ndarray, dx: int, dy: int) -> float:
        s = shift(a, dx, dy)
        m = s[..., 3] > 200
        if m.sum() < 50:
            return 1e9
        return float(np.abs(s[..., :3][m] - r[m]).mean())

    small = rgba[::4, ::4]
    small_ref = ref[::4, ::4]
    q = reach // 4
    best = min(((score(small, small_ref, dx, dy), dx, dy) for dy in range(-q, q + 1) for dx in range(-q, q + 1)))
    _, bx, by = best
    sub = rgba[::2, ::2]
    sub_ref = ref[::2, ::2]
    best = min(
        (score(sub, sub_ref, dx, dy), dx, dy)
        for dy in range(by * 2 - 2, by * 2 + 3)
        for dx in range(bx * 2 - 2, bx * 2 + 3)
    )
    return best[1] * 2, best[2] * 2


def bbox(alpha: np.ndarray, pad: int = 2) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(alpha > 8)
    x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad)
    x1, y1 = min(ART_W, xs.max() + pad + 1), min(ART_H, ys.max() + pad + 1)
    return int(x0), int(y0), int(x1 - x0), int(y1 - y0)


def save(name: str, rgba: np.ndarray, box: tuple[int, int, int, int]) -> dict:
    x, y, w, h = box
    crop = rgba[y : y + h, x : x + w].round().clip(0, 255).astype(np.uint8)
    path = OUT / f"{name}.webp"
    Image.fromarray(crop, "RGBA").save(path, quality=90, alpha_quality=95, method=6)
    return {"id": name, "src": f"/world/sprites/{name}.webp", "x": x, "y": y, "w": w, "h": h}


def components(mask: np.ndarray) -> list[np.ndarray]:
    """4-connected components of a boolean mask, as boolean masks."""
    h, w = mask.shape
    label = np.zeros((h, w), dtype=np.int32)
    comps = []
    for sy, sx in zip(*np.nonzero(mask)):
        if label[sy, sx]:
            continue
        n = len(comps) + 1
        label[sy, sx] = n
        queue = deque([(sy, sx)])
        while queue:
            y, x = queue.popleft()
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not label[ny, nx]:
                    label[ny, nx] = n
                    queue.append((ny, nx))
        comps.append(label == n)
    return comps


def split_steps(rgba: np.ndarray) -> list[dict]:
    """Steps overlap vertically, so they can't be separated by connectivity alone.

    Each step's light top face is a seed; every stone pixel then belongs to the nearest seed above it in its
    column (a step's darker side face hangs below its own top face), and leftovers join their neighbors.
    """
    half = rgba[::2, ::2]
    mask = half[..., 3] > 128
    r, g, b = half[..., 0], half[..., 1], half[..., 2]
    top = mask & ((r + g + b) / 3 > 155) & (r > g + 20)
    seeds = [c for c in components(top) if c.sum() > 45]

    # One step's top face can break into two seeds side by side; merge seeds on the same level.
    info = []
    for c in seeds:
        ys, xs = np.nonzero(c)
        info.append([c, ys.mean(), xs.min(), xs.max()])
    merged = []
    for item in sorted(info, key=lambda i: i[1]):
        prev = merged[-1] if merged else None
        if prev and abs(prev[1] - item[1]) < 5 and item[2] <= prev[3] + 8 and prev[2] <= item[3] + 8:
            prev[0] = prev[0] | item[0]
            prev[2], prev[3] = min(prev[2], item[2]), max(prev[3], item[3])
        else:
            merged.append(item)

    seed = np.zeros(mask.shape, dtype=np.int32)
    for i, item in enumerate(merged):
        seed[item[0]] = i + 1

    h, w = mask.shape
    label = np.zeros_like(seed)
    for x in range(w):
        last, gap = 0, 0
        for y in range(h):
            if seed[y, x]:
                last, gap = seed[y, x], 0
            if mask[y, x]:
                label[y, x] = last
            else:
                gap += 1
                if gap > 2:
                    last = 0
    for _ in range(40):
        open_ = mask & (label == 0)
        if not open_.any():
            break
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nb = np.roll(np.roll(label, dy, axis=0), dx, axis=1)
            label = np.where(mask & (label == 0) & (nb > 0), nb, label)

    steps = []
    for i in range(1, len(merged) + 1):  # merged is sorted top (next to the island) first
        full = np.kron(label == i, np.ones((2, 2), dtype=bool))[:ART_H, :ART_W]
        keep = dilate(full, 1)
        step = rgba.copy()
        step[..., 3] = np.where(keep, step[..., 3], 0)
        steps.append(save(f"step_{i - 1:02d}", step, bbox(step[..., 3], 3)))
    return steps


def occluders(base: np.ndarray) -> list[dict]:
    out = []
    for name, (shape, foot) in OCCLUDERS.items():
        mask = Image.new("L", (ART_W, ART_H), 0)
        draw = ImageDraw.Draw(mask)
        if shape[0] == "rect":
            draw.rectangle(shape[1:], fill=255)
        elif shape[0] == "ellipse":
            draw.ellipse(shape[1:], fill=255)
        else:
            draw.polygon(shape[1], fill=255)
        m = np.asarray(mask) > 0
        cut = base.copy()
        cut[..., 3] = np.where(m, cut[..., 3], 0)
        sprite = save(f"occ_{name}", cut, bbox(cut[..., 3], 1))
        sprite["foot"] = foot
        out.append(sprite)
    return out


def key_background(rgb: np.ndarray) -> np.ndarray:
    """Like key(), but only removes green connected to the border, so green grass inside the art survives."""
    rgba = key(rgb)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    candidate = (g - np.maximum(r, b)) > 40
    half = candidate[::2, ::2]
    seeds = np.zeros_like(half)
    seeds[0, :] = half[0, :]
    seeds[-1, :] = half[-1, :]
    seeds[:, 0] = half[:, 0]
    seeds[:, -1] = half[:, -1]
    background = np.zeros_like(half)
    for comp in components(half):
        if (comp & seeds).any():
            background |= comp
    background = dilate(np.kron(background, np.ones((2, 2), dtype=bool))[: rgb.shape[0], : rgb.shape[1]], 1)
    rgba[..., 3] = np.where(background, rgba[..., 3], 255.0)
    return rgba


def platforms() -> list[dict]:
    out = []
    if not PLAT.exists():
        return out
    for name, width in PLATFORM_KINDS.items():
        if not (PLAT / f"{name}.png").exists():
            print(f"platform {name:8s} missing, skipped")
            continue
        rgba = key_background(load_rgb_any(PLAT / f"{name}.png"))
        ys, xs = np.nonzero(rgba[..., 3] > 8)
        crop = rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        im = Image.fromarray(crop.round().clip(0, 255).astype(np.uint8), "RGBA")
        height = round(im.height * width / im.width)
        im = im.resize((width, height), Image.LANCZOS)
        im.save(OUT / f"platform_{name}.webp", quality=90, alpha_quality=95, method=6)
        out.append({"id": name, "src": f"/world/sprites/platform_{name}.webp", "x": 0, "y": 0, "w": width, "h": height})
        print(f"platform {name:8s} {width}x{height}")
    return out


def tree_mask(tree: np.ndarray) -> None:
    """Which tree pixels are leaves (saturated gold), so the shader can flutter leaves without bending the trunk."""
    rgb = tree[..., :3] / 255.0
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-5), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    leaf = (tree[..., 3] > 100) & (sat > 0.62) & (mx > 0.62) & (r >= g) & (g > b * 1.3)
    # The sprite's own box, so the trunk shape below can be described relatively.
    x0, y0, w, h = bbox(tree[..., 3])
    trunk = Image.new("L", (ART_W, ART_H), 0)
    shape = [(0.42, 1.0), (0.47, 0.72), (0.52, 0.5), (0.535, 0.36), (0.6, 0.3), (0.7, 0.33), (0.73, 0.5), (0.72, 0.72), (0.8, 1.0)]
    ImageDraw.Draw(trunk).polygon([(x0 + u * w, y0 + v * h) for u, v in shape], fill=255)
    # The spirit curling around the right-hand branch stays still too.
    ImageDraw.Draw(trunk).ellipse([x0 + 815, y0 + 150, x0 + 920, y0 + 260], fill=255)
    leaf &= np.asarray(trunk) == 0
    leaf &= np.arange(ART_H)[:, None] < y0 + 0.85 * h  # roots and fallen leaves stay still
    # Branches share the leaves' gold highlights, so tell them apart by shape: close the small gaps inside leaf
    # clusters, then open away anything thinner than ~10px (the branches), keeping only the leafy masses.
    leaf = erode(dilate(leaf, 2, round_=True), 2)
    leaf = dilate(erode(leaf, 5), 5, round_=True)
    mask = np.where(dilate(leaf, 1) & (tree[..., 3] > 40), 255, 0).astype(np.uint8)
    Image.fromarray(mask[y0 : y0 + h, x0 : x0 + w], "L").save(OUT / "tree_mask.png")


def thin_frame() -> dict:
    """A small 9-slice of the tezhip border (corners kept whole, edges cut from plain stretches to tile) and its cartouche."""
    frame = np.asarray(Image.open(ROOT / "public/world/frame.webp").convert("RGBA"))
    top, side, bottom, edge = 102, 76, 75, 300
    w, h = side * 2 + edge, top + bottom + edge
    nine = np.zeros((h, w, 4), dtype=np.uint8)
    H, W = frame.shape[:2]
    nine[:top, :side] = frame[:top, :side]
    nine[:top, side + edge :] = frame[:top, W - side :]
    nine[h - bottom :, :side] = frame[H - bottom :, :side]
    nine[h - bottom :, side + edge :] = frame[H - bottom :, W - side :]
    nine[:top, side : side + edge] = frame[:top, side + 60 : side + 60 + edge]
    nine[h - bottom :, side : side + edge] = frame[H - bottom :, side + 60 : side + 60 + edge]
    nine[top : top + edge, :side] = frame[top + 60 : top + 60 + edge, :side]
    nine[top : top + edge, side + edge :] = frame[top + 60 : top + 60 + edge, W - side :]
    small = Image.fromarray(nine, "RGBA").resize((round(w * FRAME_SCALE), round(h * FRAME_SCALE)), Image.LANCZOS)
    small.save(ROOT / "public/world/frame9.png")

    cart = frame[:122, 578:1094].copy()
    blue = (cart[..., 2].astype(int) > cart[..., 0].astype(int) + 25) & (cart[..., 2] > 90)
    cart[..., 3] = np.where(blue, 0, cart[..., 3])
    ch = 23
    cw = round(cart.shape[1] * ch / cart.shape[0])
    Image.fromarray(cart, "RGBA").resize((cw, ch), Image.LANCZOS).save(ROOT / "public/world/cartouche.png")
    sl = {k: round(v * FRAME_SCALE) for k, v in (("top", top), ("side", side), ("bottom", bottom))}
    print(f"frame9 {small.size} slice {sl}, cartouche {cw}x{ch}")
    return {**sl, "cartW": cw, "cartH": ch}


def character() -> dict | None:
    """Walk strips (4 frames each), a standing frame per direction and a sit pose → one sheet: rows down, up, left,
    right; columns the four walk frames, then the standing one (when its idle_*.png exists); plus the sit frame."""
    if not CHAR.exists():
        return None
    frames: dict[str, list[np.ndarray]] = {}
    idle = [n for n in ("idle_down", "idle_up", "idle_left", "idle_right") if (CHAR / f"{n}.png").exists()]
    idle = idle if len(idle) == 4 else []
    for name in ("walk_down", "walk_up", "walk_left", "walk_right", "sit", *idle):
        rgba = key(load_rgb_any(CHAR / f"{name}.png"))
        mask = rgba[::2, ::2, 3] > 128
        comps = [c for c in components(mask) if c.sum() > 400]
        want = 4 if name.startswith("walk") else 1
        comps = sorted(comps, key=lambda c: -int(c.sum()))[:want]
        comps.sort(key=lambda c: np.nonzero(c)[1].mean())
        crops = []
        for c in comps:
            full = dilate(np.kron(c, np.ones((2, 2), dtype=bool))[: rgba.shape[0], : rgba.shape[1]], 2)
            part = rgba.copy()
            part[..., 3] = np.where(full, part[..., 3], 0)
            ys, xs = np.nonzero(part[..., 3] > 8)
            crops.append(part[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1])
        frames[name] = crops
        print(f"{name:11s} {len(crops)} frames")

    def scaled(img: np.ndarray, height: int) -> Image.Image:
        im = Image.fromarray(img.round().clip(0, 255).astype(np.uint8), "RGBA")
        w = max(1, round(im.width * height / im.height))
        return im.resize((w, height), Image.LANCZOS)

    def hat_width(img: np.ndarray) -> float:
        # The hat's brim is the widest thing in his top fifth and does not change with the pose: what a standing
        # frame is sized by, so it matches the walk.
        a = img[: max(1, img.shape[0] // 5), :, 3] > 128
        cols = np.nonzero(a.any(axis=0))[0]
        return float(cols.max() - cols.min() + 1)

    rows = []
    for d in ("down", "up", "left", "right"):
        walk = frames[f"walk_{d}"]
        median_h = float(np.median([f.shape[0] for f in walk]))
        k = CHAR_HEIGHT / median_h
        row = [scaled(f, round(f.shape[0] * k)) for f in walk]
        if idle:
            stand = frames[f"idle_{d}"][0]
            brim = float(np.median([hat_width(f) for f in walk])) * k
            row.append(scaled(stand, round(stand.shape[0] * brim / hat_width(stand))))
        rows.append(row)
    cols = len(rows[0])
    cell_w = max(im.width for row in rows for im in row) + 4
    cell_h = max(im.height for row in rows for im in row) + 4
    sheet = Image.new("RGBA", (cell_w * cols, cell_h * 4), (0, 0, 0, 0))
    for r, row in enumerate(rows):
        for c, im in enumerate(row):
            sheet.alpha_composite(im, (c * cell_w + (cell_w - im.width) // 2, r * cell_h + cell_h - im.height - 2))
    sheet.save(OUT / "wanderer.webp", quality=92, alpha_quality=95, method=6)
    sit = scaled(frames["sit"][0], round(CHAR_HEIGHT * 0.66))
    sit.save(OUT / "wanderer_sit.webp", quality=92, alpha_quality=95, method=6)
    return {"cellW": cell_w, "cellH": cell_h, "cols": cols, "sitW": sit.width, "sitH": sit.height}


def load_rgb_any(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.float32)


def palette(images: list[np.ndarray]) -> list[list[int]]:
    """Median-cut palette over the visible scene, so the pixel pass keeps the miniature's own colors."""
    sky = images[0][..., :3]
    comp = sky.copy()
    for layer in images[1:]:
        a = layer[..., 3:4] / 255.0
        comp = comp * (1 - a) + layer[..., :3] * a
    im = Image.fromarray(comp.round().clip(0, 255).astype(np.uint8), "RGB").resize((ART_W // 2, ART_H // 2))
    q = im.quantize(colors=PALETTE_SIZE, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    flat = q.getpalette()[: PALETTE_SIZE * 3]
    colors = [flat[i : i + 3] for i in range(0, len(flat), 3)]
    strip = np.array(colors, dtype=np.uint8).reshape(1, PALETTE_SIZE, 3)
    Image.fromarray(strip, "RGB").save(ROOT / "public/world/palette.png")
    return colors


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    refs = {name: load_rgb(RAW / name) for name in ("plate.png", "island.png")}

    sky = load_rgb(SRC / "sky.png")
    sky_rgba = np.dstack([sky, np.full(sky.shape[:2], 255.0)])
    sprites = {"sky": save("sky", sky_rgba, (0, 0, ART_W, ART_H))}

    layers = {}
    for name, ref_name in KEYED.items():
        rgba = key(load_rgb(SRC / f"{name}.png"))
        dx, dy = register(rgba, refs[ref_name])
        rgba = shift(rgba, dx, dy)
        layers[name] = rgba
        print(f"{name:13s} shift ({dx:+d}, {dy:+d})")

    for name in ("sun", "clouds_front", "island_base", "tree", "waterfalls", "hero"):
        sprites[name] = save(name, layers[name], bbox(layers[name][..., 3]))
    steps = split_steps(layers["stairs"])
    print(f"stairs        {len(steps)} steps")

    occ = occluders(layers["island_base"])
    plats = platforms()
    tree_mask(layers["tree"])
    thin = thin_frame()
    char = character()
    colors = palette([sky_rgba, layers["sun"], layers["island_base"], layers["waterfalls"], layers["tree"], layers["hero"]])

    lines = [
        "// Generated by tools/world/build_sprites.py — do not edit by hand.",
        "",
        "export type SpriteDef = { id: string; src: string; x: number; y: number; w: number; h: number };",
        "",
        f"export const ART = {{ width: {ART_W}, height: {ART_H} }};",
        "",
        "export const SPRITES = {",
    ]
    for name, s in sprites.items():
        lines.append(f"  {name}: {fmt(s)},")
    lines += ["} satisfies Record<string, SpriteDef>;", "", "export const STEPS: SpriteDef[] = ["]
    lines += [f"  {fmt(s)}," for s in steps]
    lines += ["];", "", "// Cut-outs the wanderer can walk behind; `foot` is the y their base touches the ground.",
              "export const OCCLUDERS: (SpriteDef & { foot: number })[] = ["]
    lines += [f"  {{ ...{fmt(o)}, foot: {o['foot']} }}," for o in occ]
    lines += ["];", ""]
    lines += ["// Walkable platform kinds (size in art pixels); the world map places them.", "export const PLATFORM_KINDS = {"]
    lines += [f"  {p['id']}: {{ src: '{p['src']}', w: {p['w']}, h: {p['h']} }}," for p in plats]
    lines += ["};", ""]
    lines += [
        "// Thin 9-slice frame (source px per side) and the cartouche that holds the nav, both drawn at 2× with hard pixels.",
        f"export const THIN_FRAME = {{ src: '/world/frame9.png', top: {thin['top']}, side: {thin['side']}, bottom: {thin['bottom']} }};",
        f"export const CARTOUCHE = {{ src: '/world/cartouche.png', w: {thin['cartW']}, h: {thin['cartH']} }};",
        "",
    ]
    if char:
        lines += [
            "// Wanderer sheet: rows down, up, left, right; 4 walk frames per row, then (cols 5) a standing one. Feet sit",
            "// 2px above each cell's bottom.",
            f"export const WANDERER = {{ src: '/world/sprites/wanderer.webp', cellW: {char['cellW']}, cellH: {char['cellH']}, "
            f"cols: {char['cols']}, "
            f"sit: {{ src: '/world/sprites/wanderer_sit.webp', w: {char['sitW']}, h: {char['sitH']} }} }};",
            "",
        ]
    lines += [f"export const PALETTE_SIZE = {len(colors)};", ""]
    TS.write_text("\n".join(lines))
    total = sum(f.stat().st_size for f in OUT.glob("*.webp"))
    print(f"{len(sprites) + len(steps)} sprites, {total // 1024} KB, palette {len(colors)} colors")


def fmt(s: dict) -> str:
    return (
        f"{{ id: '{s['id']}', src: '{s['src']}', x: {s['x']}, y: {s['y']}, w: {s['w']}, h: {s['h']} }}"
    )


if __name__ == "__main__":
    main()
