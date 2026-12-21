#!/usr/bin/env python3
"""
v2 Offline Asset Builder for "The Interval" (The Creation of Adam — WebGPU).
Generates:
  1. public/data/glyph-atlas.png  — 1024x1024 exact EDT SDF atlas of 64 Instrument Serif glyphs
  2. public/data/glyph-atlas.json — glyph lookup metadata
  3. public/data/hands-particles.bin — 72,000 3D-volumetric, word-mapped particles:
       - 52,000 Sobel-edge + chiaroscuro hand particles with true anatomical Z-relief & real words
       - 12,000 deep background plaster cracks (z = -1.65..-1.30) for 3-layer parallax
       -  8,000 foreground atmospheric dust & echo glyphs (z = +1.15..+2.10) for depth parallax
       - Pre-matched anatomical sagittal brain target (brainX, brainY) for Ch 4 Rorschach Cloak
"""

import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ASSETS_SRC = ROOT / "assets-src"
OUT_DATA = ROOT / "public" / "data"
OUT_DATA.mkdir(parents=True, exist_ok=True)

IMG_PATH = ASSETS_SRC / "hands_detail.jpg"
FONT_CANDIDATES = [
    ROOT / "public" / "fonts" / "InstrumentSerif-Regular.ttf",
    ASSETS_SRC / "InstrumentSerif-Regular.ttf",
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"),
]

# 64-glyph uppercase + punctuation palette for crisp SDF lookup
GLYPHS = list("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?—·'\"()+-/*=#&%$@[]{}~ ")
assert len(GLYPHS) == 64
GLYPH_TO_IDX = {ch: i for i, ch in enumerate(GLYPHS)}

ADAM_TEXT = "DIGNITY · UNFINISHED · CLAY · FREE · WILL · ECART · ABSURD · SILENCE · OMPHALOS · "
GOD_TEXT = "PROJECTION · DIFFERANCE · MIRROR · REASON · CREATOR · VOID · MAKER · INTERVAL · "
PLASTER_TEXT = "GIORNATE · INTONACO · 1511 · FRESCO · LIME · "


def find_font_path() -> Path:
    for p in FONT_CANDIDATES:
        if p.exists():
            return p
    # Try locating woff2/ttf in skills or assets
    for p in ROOT.rglob("*.ttf"):
        if "Instrument" in p.name or "Serif" in p.name:
            return p
    raise FileNotFoundError("No TTF serif font found for SDF atlas generation.")


def compute_edt_sdf(binary_mask: np.ndarray, spread: float = 14.0) -> np.ndarray:
    """Exact 2D Euclidean Distance Transform SDF via Felzenszwalb-Huttenlocher 1D parabolic envelope."""
    h, w = binary_mask.shape
    inf = 1e12

    def edt_1d(f: np.ndarray) -> np.ndarray:
        n = f.shape[0]
        v = np.zeros(n, dtype=np.int32)
        z = np.zeros(n + 1, dtype=np.float64)
        k = 0
        v[0] = 0
        z[0] = -inf
        z[1] = inf
        for q in range(1, n):
            while True:
                r = v[k]
                s = ((f[q] + q * q) - (f[r] + r * r)) / (2.0 * (q - r))
                if s <= z[k]:
                    k -= 1
                else:
                    break
            k += 1
            v[k] = q
            z[k] = s
            z[k + 1] = inf
        out = np.empty(n, dtype=np.float64)
        k = 0
        for q in range(n):
            while z[k + 1] < q:
                k += 1
            r = v[k]
            out[q] = (q - r) ** 2 + f[r]
        return out

    def edt_2d(mask_bool: np.ndarray) -> np.ndarray:
        g = np.where(mask_bool, 0.0, inf)
        tmp = np.empty_like(g)
        for x in range(w):
            tmp[:, x] = edt_1d(g[:, x])
        res = np.empty_like(g)
        for y in range(h):
            res[y, :] = edt_1d(tmp[y, :])
        return np.sqrt(np.maximum(res, 0.0))

    dist_out = edt_2d(binary_mask)
    dist_in = edt_2d(~binary_mask)
    signed = dist_in - dist_out
    norm = np.clip(0.5 + signed / (2.0 * spread), 0.0, 1.0)
    return (norm * 255.0).astype(np.uint8)


def ensure_glyph_atlas():
    atlas_png = OUT_DATA / "glyph-atlas.png"
    atlas_json = OUT_DATA / "glyph-atlas.json"
    if atlas_png.exists() and atlas_json.exists():
        print(f"Reusing existing SDF glyph atlas: {atlas_png}")
        return

    font_path = find_font_path()
    cell = 128
    atlas = Image.new("L", (cell * 8, cell * 8), 0)
    font = ImageFont.truetype(str(font_path), 88)

    for idx, ch in enumerate(GLYPHS):
        gx, gy = idx % 8, idx // 8
        tile = Image.new("L", (cell, cell), 0)
        draw = ImageDraw.Draw(tile)
        if ch.strip():
            bbox = draw.textbbox((0, 0), ch, font=font)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            tx = (cell - tw) / 2 - bbox[0]
            ty = (cell - th) / 2 - bbox[1]
            draw.text((tx, ty), ch, fill=255, font=font)
        mask = np.array(tile) > 127
        sdf = compute_edt_sdf(mask, spread=14.0)
        atlas.paste(Image.fromarray(sdf), (gx * cell, gy * cell))

    atlas.save(atlas_png)
    atlas_json.write_text(json.dumps({"grid": 8, "cellSize": cell, "glyphs": GLYPHS}, indent=2))
    print(f"Generated {atlas_png}")


def build_anatomical_brain_targets(n_points: int, rng: np.random.Generator) -> np.ndarray:
    """
    Build an unmistakable anatomical sagittal human brain silhouette + folded sulci/gyri
    + cerebellum + brainstem (Meshberger 1990 JAMA overlay) on the right side of the frame.
    Returns array of shape (n_points, 2) with world coordinates (bx, by).
    """
    W, H = 560, 420
    yy, xx = np.mgrid[0:H, 0:W]
    # Normalized coords u in [-1.5, 1.5], v in [-1.15, 1.15] (v+ is up)
    u = (xx - W * 0.50) / (W * 0.34)
    v = (H * 0.52 - yy) / (H * 0.38)

    # 1. Smooth organic cerebral hemisphere (union of frontal/parietal/occipital dome + temporal lobe, zero hard steps)
    u_rot = u * 0.985 + v * 0.17
    v_rot = -u * 0.17 + v * 0.985
    main_dome = (((u_rot - 0.02) / 1.16) ** 2) + (((v_rot - 0.16) / 0.78) ** 2) <= 1.0
    frontal_lobe = (((u_rot + 0.62) / 0.60) ** 2) + (((v_rot + 0.05) / 0.56) ** 2) <= 1.0
    temporal_lobe = (((u_rot + 0.18) / 0.58) ** 2) + (((v_rot + 0.26) / 0.34) ** 2) <= 1.0
    occipital_lobe = (((u_rot - 0.62) / 0.56) ** 2) + (((v_rot - 0.02) / 0.52) ** 2) <= 1.0
    cortex = main_dome | frontal_lobe | temporal_lobe | occipital_lobe

    # 2. Cerebellum tucked smoothly under the occipital lobe (bottom-right)
    cereb_r = (((u - 0.48) / 0.42) ** 2) + (((v + 0.48) / 0.27) ** 2)
    cerebellum = cereb_r <= 1.0

    # 3. Rounded pons bulge + tapered medulla brainstem descending smoothly
    pons = (((u - 0.02) / 0.19) ** 2) + (((v + 0.44) / 0.17) ** 2) <= 1.0
    stem_center = 0.02 + 0.16 * np.clip((-v - 0.45) / 0.55, 0.0, 1.0)
    stem_half_w = 0.13 - 0.045 * np.clip((-v - 0.45) / 0.55, 0.0, 1.0)
    medulla = (v <= -0.35) & (v >= -0.96) & (np.abs(u - stem_center) <= stem_half_w)
    brainstem = pons | medulla

    # 4. Internal Corpus Callosum & lateral ventricle arch (gives instant anatomical interior read)
    cc_r = ((u_rot / 0.52) ** 2) + (((v_rot - 0.05) / 0.24) ** 2)
    corpus_callosum = (cc_r <= 1.0) & (cc_r >= 0.58) & (v_rot > -0.04)

    brain_mask = cortex | cerebellum | brainstem

    # Compute crisp silhouette boundary & folded gyri/sulci ridges inside the cortex
    gx = np.abs(np.diff(brain_mask.astype(np.float32), axis=1, prepend=0))
    gy = np.abs(np.diff(brain_mask.astype(np.float32), axis=0, prepend=0))
    outline = np.clip(gx + gy, 0.0, 1.0)
    # Dilate outline slightly
    from PIL import ImageFilter
    outline_img = Image.fromarray((outline * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))
    outline_thick = np.array(outline_img, dtype=np.float32) / 255.0

    # Organic cortical sulci/gyri waves (domain-warped sinusoidal folds, NOT concentric bullseyes!)
    warp_x = u * 5.2 + 0.65 * np.sin(v * 6.8 + u * 2.1)
    warp_y = v * 5.8 + 0.65 * np.cos(u * 5.4 - v * 2.3)
    gyri_wave = np.sin(warp_x + np.cos(warp_y * 1.15)) * np.cos(warp_y - np.sin(warp_x * 0.9))
    sulci_ridges = np.clip(1.0 - np.abs(gyri_wave) * 3.8, 0.0, 1.0) * cortex.astype(np.float32)

    # Cerebellum folia (fine horizontal striations)
    folia = np.clip(0.5 + 0.5 * np.sin(v * 38.0 + u * 5.0), 0.0, 1.0) * cerebellum.astype(np.float32)

    # Combine probability density: strong outer silhouette + folded gyri + corpus callosum + folia + brainstem
    density = (
        outline_thick * 3.4
        + sulci_ridges * 2.1
        + corpus_callosum.astype(np.float32) * 2.4
        + folia * 1.9
        + brainstem.astype(np.float32) * 1.5
        + brain_mask.astype(np.float32) * 0.32
    )
    density *= brain_mask.astype(np.float32)

    # Save debug preview of anatomical brain mask
    preview = np.clip(density / (density.max() + 1e-6) * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(preview).save(ASSETS_SRC / "preview_brain_mask.png")

    flat = density.ravel()
    probs = flat / flat.sum()
    chosen = rng.choice(flat.size, size=n_points, replace=True, p=probs)
    cy = chosen // W
    cx = chosen % W

    # Sub-pixel jitter for organic letter packing
    jx = cx + rng.uniform(-0.45, 0.45, size=n_points)
    jy = cy + rng.uniform(-0.45, 0.45, size=n_points)

    # Map into world coordinates on the right side of the gap: x in [0.15, 4.35], y in [-1.55, 1.75]
    bx = 2.15 + ((jx - W * 0.50) / (W * 0.50)) * 2.25
    by = 0.16 + ((H * 0.52 - jy) / (H * 0.50)) * 1.62
    return np.stack([bx, by], axis=1).astype(np.float32)


def build_particles():
    if not IMG_PATH.exists():
        raise FileNotFoundError(f"Missing reference artwork: {IMG_PATH}")

    img = Image.open(IMG_PATH).convert("RGB")
    orig_w, orig_h = img.size
    # Crop to the exact iconic two-hands band (removes Adam's lower-left knee & centers fingertips at y ~ 0.06)
    img = img.crop((0, int(orig_h * 0.06), orig_w, int(orig_h * 0.68)))
    W, H = img.size
    arr = np.asarray(img, dtype=np.float32) / 255.0
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    # Sobel edge magnitude for anatomical contour emphasis
    gx = np.zeros_like(lum)
    gy = np.zeros_like(lum)
    gx[:, 1:-1] = (lum[:, 2:] - lum[:, :-2]) * 0.5
    gy[1:-1, :] = (lum[2:, :] - lum[:-2, :]) * 0.5
    sobel = np.sqrt(gx * gx + gy * gy)
    sobel = np.clip(sobel / (np.percentile(sobel, 98.5) + 1e-6), 0.0, 1.0)

    # Separate hands from pale plaster background using warmth + darkness + edge
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    warmth = np.clip((r - b) * 2.6, 0.0, 1.0)
    darkness = np.clip((0.78 - lum) * 2.2, 0.0, 1.0)

    # Hand mask: warm skin tones & chiaroscuro shadow areas in the lower/middle band
    yy, xx = np.mgrid[0:H, 0:W]
    ny = yy / H
    nx = xx / W

    # Suppress top plaster margin from hand mask
    hand_band = np.clip((ny - 0.14) / 0.14, 0.0, 1.0) * np.clip((0.90 - ny) / 0.12, 0.0, 1.0)
    hand_score = (warmth * 0.65 + darkness * 0.55 + sobel * 0.45) * hand_band
    hand_mask = hand_score > 0.36

    # Plaster cracks: sharp dark lines outside the hand mask
    crack_score = (sobel * 1.15 + np.clip(0.72 - lum, 0.0, 1.0) * 0.85) * (~hand_mask).astype(np.float32)
    crack_score = np.where(crack_score > 0.24, crack_score ** 1.4, 0.0)

    # World coordinate mapping: x in [-5.65, +5.65], y in [-2.35, +2.35] (matches aspect ratio)
    world_w = 11.6
    world_h = world_w * (H / W)

    # Identify gap X coordinate (between left Adam fingertip and right God fingertip)
    gap_nx = 0.478
    gap_x = (gap_nx - 0.5) * world_w  # ~ -0.249

    rng = np.random.default_rng(1511)

    # 1. Sample 52,000 hand particles (weighted strongly toward Sobel contours + chiaroscuro skin)
    N_HANDS = 52000
    hand_weight = np.where(hand_mask, 0.25 + sobel * 1.85 + warmth * 0.75 + darkness * 0.55, 0.0)
    hw_flat = hand_weight.ravel()
    hw_probs = hw_flat / hw_flat.sum()
    h_idx = rng.choice(hw_flat.size, size=N_HANDS, replace=True, p=hw_probs)
    hy = h_idx // W
    hx = h_idx % W

    # 2. Sample 12,000 deep background plaster cracks
    N_CRACKS = 12000
    cw_flat = crack_score.ravel()
    cw_probs = cw_flat / cw_flat.sum()
    c_idx = rng.choice(cw_flat.size, size=N_CRACKS, replace=True, p=cw_probs)
    cy = c_idx // W
    cx = c_idx % W

    # 3. Sample 8,000 foreground atmospheric dust & floating echo glyphs
    N_DUST = 8000
    dx = rng.uniform(0, W - 1, size=N_DUST)
    dy = rng.uniform(0, H - 1, size=N_DUST)

    TOTAL = N_HANDS + N_CRACKS + N_DUST
    # Stride = 14 floats: wx, wy, wz, size, r, g, b, alpha, glyphIdx, handId, sobel, seed, brainX, brainY
    STRIDE = 14
    out = np.zeros((TOTAL, STRIDE), dtype=np.float32)

    # Populate Hands (0..N_HANDS)
    jx = hx + rng.uniform(-0.4, 0.4, size=N_HANDS)
    jy = hy + rng.uniform(-0.4, 0.4, size=N_HANDS)
    wx = (jx / W - 0.5) * world_w
    wy = (0.5 - jy / H) * world_h
    h_lum = lum[hy, hx]
    h_sob = sobel[hy, hx]
    h_rgb = arr[hy, hx]

    # True 3D sculptural Z-relief:
    # Brighter sunlit skin & fingertips closer to gap bulge forward (+z); shadows & outer wrists curve back (-z)
    dist_gap = np.abs(wx - gap_x)
    prox_gap = np.clip(1.0 - dist_gap / 5.5, 0.0, 1.0)
    wz = (h_lum - 0.48) * 0.72 + prox_gap * 0.34 - (1.0 - prox_gap) * 0.28 + rng.uniform(-0.06, 0.06, size=N_HANDS)

    hand_id = np.where(wx < gap_x, 0.0, 1.0).astype(np.float32)

    # Art-directed chiaroscuro fresco palette (bright warm alabaster highlights, deep umber/sienna shadows)
    cr = np.clip(h_rgb[:, 0] * 1.18 + 0.06, 0.14, 0.97)
    cg = np.clip(h_rgb[:, 1] * 1.10 + 0.03, 0.10, 0.90)
    cb = np.clip(h_rgb[:, 2] * 0.98 + 0.01, 0.07, 0.78)

    size = 0.044 + (1.0 - h_sob) * 0.022 + rng.uniform(-0.005, 0.006, size=N_HANDS)
    alpha = 0.72 + h_sob * 0.24
    seed = rng.uniform(0.0, 1.0, size=N_HANDS)

    # Assign curated philosophical words sequentially along horizontal bands so zooming in reveals readable text!
    glyph_idx = np.zeros(N_HANDS, dtype=np.float32)
    for side, text_str in [(0.0, ADAM_TEXT), (1.0, GOD_TEXT)]:
        mask_side = hand_id == side
        idxs = np.where(mask_side)[0]
        # Quantize Y into readable text lines (~24 lines across hand height), sort by (line, X)
        y_bins = np.floor((wy[idxs] + 2.5) * 6.5).astype(np.int32)
        order = np.lexsort((wx[idxs], y_bins))
        sorted_idxs = idxs[order]
        tlen = len(text_str)
        chars = [GLYPH_TO_IDX.get(text_str[k % tlen], 0) for k in range(len(sorted_idxs))]
        glyph_idx[sorted_idxs] = np.array(chars, dtype=np.float32)

    # Pre-matched anatomical sagittal brain targets for God's hand (handId == 1.0)
    brain_x = wx.copy()
    brain_y = wy.copy()
    god_idxs = np.where(hand_id == 1.0)[0]
    brain_pts = build_anatomical_brain_targets(len(god_idxs), rng)

    # Spatial proximity correspondence: sort both source (God's hand) and target (brain) along a shared spatial curve
    # so particles glide smoothly along short arcs without exploding into confetti!
    src_key = wx[god_idxs] * 0.65 + wy[god_idxs] * 0.35 + rng.uniform(-0.08, 0.08, size=len(god_idxs))
    dst_key = brain_pts[:, 0] * 0.65 + brain_pts[:, 1] * 0.35
    src_order = np.argsort(src_key)
    dst_order = np.argsort(dst_key)
    brain_x[god_idxs[src_order]] = brain_pts[dst_order, 0]
    brain_y[god_idxs[src_order]] = brain_pts[dst_order, 1]

    out[:N_HANDS, 0] = wx
    out[:N_HANDS, 1] = wy
    out[:N_HANDS, 2] = wz
    out[:N_HANDS, 3] = size
    out[:N_HANDS, 4] = cr
    out[:N_HANDS, 5] = cg
    out[:N_HANDS, 6] = cb
    out[:N_HANDS, 7] = alpha
    out[:N_HANDS, 8] = glyph_idx
    out[:N_HANDS, 9] = hand_id
    out[:N_HANDS, 10] = h_sob
    out[:N_HANDS, 11] = seed
    out[:N_HANDS, 12] = brain_x
    out[:N_HANDS, 13] = brain_y

    # Populate Deep Background Plaster Cracks (handId = 2.0, z = -1.65..-1.30)
    s0, s1 = N_HANDS, N_HANDS + N_CRACKS
    cwx = (cx / W - 0.5) * world_w * 1.18
    cwy = (0.5 - cy / H) * world_h * 1.18
    cwz = rng.uniform(-1.65, -1.30, size=N_CRACKS)
    c_order = np.lexsort((cwx, np.floor((cwy + 3.0) * 5.0)))
    c_glyphs = np.zeros(N_CRACKS, dtype=np.float32)
    plen = len(PLASTER_TEXT)
    c_glyphs[c_order] = np.array([GLYPH_TO_IDX.get(PLASTER_TEXT[k % plen], 0) for k in range(N_CRACKS)], dtype=np.float32)

    out[s0:s1, 0] = cwx
    out[s0:s1, 1] = cwy
    out[s0:s1, 2] = cwz
    out[s0:s1, 3] = rng.uniform(0.038, 0.068, size=N_CRACKS)
    out[s0:s1, 4] = rng.uniform(0.55, 0.72, size=N_CRACKS)
    out[s0:s1, 5] = rng.uniform(0.50, 0.65, size=N_CRACKS)
    out[s0:s1, 6] = rng.uniform(0.43, 0.56, size=N_CRACKS)
    out[s0:s1, 7] = rng.uniform(0.18, 0.42, size=N_CRACKS)
    out[s0:s1, 8] = c_glyphs
    out[s0:s1, 9] = 2.0
    out[s0:s1, 10] = sobel[cy, cx]
    out[s0:s1, 11] = rng.uniform(0.0, 1.0, size=N_CRACKS)
    out[s0:s1, 12] = cwx
    out[s0:s1, 13] = cwy

    # Populate Foreground Atmospheric Dust & Faint Echo Glyphs (handId = 3.0, z = +1.15..+2.15)
    s0, s1 = N_HANDS + N_CRACKS, TOTAL
    dwx = (dx / W - 0.5) * world_w * 1.35
    dwy = (0.5 - dy / H) * world_h * 1.45
    dwz = rng.uniform(1.15, 2.15, size=N_DUST)
    d_glyphs = np.array(
        [GLYPH_TO_IDX.get(ADAM_TEXT[k % len(ADAM_TEXT)], 0) for k in range(N_DUST)],
        dtype=np.float32,
    )

    out[s0:s1, 0] = dwx
    out[s0:s1, 1] = dwy
    out[s0:s1, 2] = dwz
    out[s0:s1, 3] = rng.uniform(0.022, 0.048, size=N_DUST)
    out[s0:s1, 4] = rng.uniform(0.68, 0.88, size=N_DUST)
    out[s0:s1, 5] = rng.uniform(0.60, 0.78, size=N_DUST)
    out[s0:s1, 6] = rng.uniform(0.48, 0.64, size=N_DUST)
    out[s0:s1, 7] = rng.uniform(0.04, 0.13, size=N_DUST)
    out[s0:s1, 8] = d_glyphs
    out[s0:s1, 9] = 3.0
    out[s0:s1, 10] = 0.2
    out[s0:s1, 11] = rng.uniform(0.0, 1.0, size=N_DUST)
    out[s0:s1, 12] = dwx
    out[s0:s1, 13] = dwy

    bin_path = OUT_DATA / "hands-particles.bin"
    with open(bin_path, "wb") as f:
        f.write(b"ADAM")
        f.write(struct.pack("<IIf", TOTAL, STRIDE, float(gap_x)))
        f.write(out.tobytes())

    size_mb = bin_path.stat().st_size / (1024 * 1024)
    print(f"Wrote {bin_path} ({TOTAL:,} particles, stride={STRIDE}, gapX={gap_x:.4f}, {size_mb:.2f} MB)")


if __name__ == "__main__":
    ensure_glyph_atlas()
    build_particles()
