#!/usr/bin/env python3
# Generate realistic, restrained MSFS 2024 full-cockpit PBR maps (DirectX BC5 normal + OMR comp), one ultra-fine aviation enamel micro-detail map, and a de-embossed cockpit_2 ceiling albedo.
import json
import pathlib
import numpy as np
from PIL import Image
from scipy import ndimage
ROOT = pathlib.Path(__file__).resolve().parents[3]
FELIS_OBJ = ROOT / "felis_ce" / "objects"
OUT_DIR = ROOT / "port" / "msfs" / "stage" / "cockpit_pbr"
def write_raw(path: pathlib.Path, arr: np.ndarray):
    h, w, ch = arr.shape
    header = f"{w} {h} {ch}\n".encode("ascii")
    with open(path, "wb") as f:
        f.write(header)
        f.write(np.ascontiguousarray(arr).tobytes())
def write_normal_raw(path: pathlib.Path, nx: np.ndarray, ny: np.ndarray):
    nz = np.sqrt(np.maximum(0.08, 1.0 - np.clip(nx * nx + ny * ny, 0.0, 0.92)))
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx_u = np.clip(np.round(nx * inv * 127.0), -127, 127).astype(np.int8)
    ny_u = np.clip(np.round(ny * inv * 127.0), -127, 127).astype(np.int8)
    write_raw(path, np.dstack([nx_u, ny_u]))
def write_comp_raw(path: pathlib.Path, ao: np.ndarray, rough: np.ndarray, metal: np.ndarray):
    rgb = np.dstack([
        np.clip(np.round(ao * 255.0), 0, 255),
        np.clip(np.round(rough * 255.0), 0, 255),
        np.clip(np.round(metal * 255.0), 0, 255),
    ]).astype(np.uint8)
    write_raw(path, rgb)
def periodic_hf_noise(size: int, seed: int, freq_min: float, freq_max: float, power: float = 0.25) -> np.ndarray:
    # Strictly high-frequency tileable noise with zero low/mid-frequency tiling patterns.
    rng = np.random.default_rng(seed)
    white = rng.standard_normal((size, size))
    F = np.fft.rfft2(white)
    fy = np.fft.fftfreq(size)[:, None] * size
    fx = np.fft.rfftfreq(size)[None, :] * size
    rad = np.sqrt(fx * fx + fy * fy)
    hp = np.clip((rad - freq_min) / max(1.0, freq_min * 0.25), 0.0, 1.0)
    lp = np.clip((freq_max - rad) / max(1.0, freq_max * 0.10), 0.0, 1.0)
    weight = hp * lp / np.maximum(1.0, rad) ** power
    field = np.fft.irfft2(F * weight, s=(size, size))
    std = float(np.std(field)) or 1.0
    return (field - float(np.mean(field))) / std
def height_to_dx_normal(h: np.ndarray, strength: float, wrap: bool = False):
    mode = "wrap" if wrap else "nearest"
    gx = ndimage.sobel(h, axis=1, mode=mode) * (1.0 / 8.0)
    gy = ndimage.sobel(h, axis=0, mode=mode) * (1.0 / 8.0)
    return -gx * strength, -gy * strength
def rgb_to_hsv_np(rgb: np.ndarray):
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    cmax = np.maximum(np.maximum(r, g), b)
    cmin = np.minimum(np.minimum(r, g), b)
    delta = cmax - cmin
    h = np.zeros_like(cmax)
    nz = delta > 1e-5
    mr = nz & (cmax == r)
    mg = nz & (cmax == g) & (~mr)
    mb = nz & (~mr) & (~mg)
    h[mr] = ((g[mr] - b[mr]) / delta[mr]) % 6.0
    h[mg] = ((b[mg] - r[mg]) / delta[mg]) + 2.0
    h[mb] = ((r[mb] - g[mb]) / delta[mb]) + 4.0
    h = (h / 6.0) % 1.0
    s = np.where(cmax > 1e-5, delta / np.maximum(cmax, 1e-5), 0.0)
    return h, s, cmax
def generate_detail_maps():
    # Generate two ultra-fine, non-repeating detail pairs (enamel paint + soft cockpit vinyl/leather).
    sz = 512
    specs = []
    neutral = np.full((sz, sz), 0.502, dtype=np.float32)
    g1 = periodic_hf_noise(sz, 311, 145.0, 248.0, power=0.15)
    g2 = periodic_hf_noise(sz, 312, 185.0, 252.0, power=0.05)
    nx, ny = height_to_dx_normal(0.65 * g1 + 0.35 * g2, strength=0.095, wrap=True)
    write_normal_raw(OUT_DIR / "TU154_CK_DETAIL_ENAMEL_NORM.raw", nx, ny)
    r_enamel = np.clip(0.502 + 0.026 * g1, 0.43, 0.57)
    write_comp_raw(OUT_DIR / "TU154_CK_DETAIL_ENAMEL_COMP.raw", neutral, r_enamel, neutral)
    specs.append(("TU154_CK_DETAIL_ENAMEL_NORM", "normal"))
    specs.append(("TU154_CK_DETAIL_ENAMEL_COMP", "comp"))
    l1 = periodic_hf_noise(sz, 411, 115.0, 235.0, power=0.25)
    l2 = periodic_hf_noise(sz, 412, 165.0, 248.0, power=0.10)
    # Soft rounded pebble profile (compress sharp peaks)
    pebble_h = np.tanh(0.85 * (0.70 * l1 + 0.30 * l2))
    lx, ly = height_to_dx_normal(pebble_h, strength=0.12, wrap=True)
    write_normal_raw(OUT_DIR / "TU154_CK_DETAIL_VINYL_NORM.raw", lx, ly)
    r_vinyl = np.clip(0.502 + 0.030 * pebble_h, 0.42, 0.58)
    write_comp_raw(OUT_DIR / "TU154_CK_DETAIL_VINYL_COMP.raw", neutral, r_vinyl, neutral)
    specs.append(("TU154_CK_DETAIL_VINYL_NORM", "normal"))
    specs.append(("TU154_CK_DETAIL_VINYL_COMP", "comp"))
    return specs
def build_clean_cockpit2_albedo(src_path: pathlib.Path) -> np.ndarray:
    # Remove baked coarse 'bitter-melon' emboss artifacts from cockpit_2.png sage ceiling liner.
    im = Image.open(src_path).convert("RGBA")
    rgba = np.asarray(im, dtype=np.float32) / 255.0
    rgb = rgba[:, :, :3]
    alpha = rgba[:, :, 3]
    hue, sat, val = rgb_to_hsv_np(rgb)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    # Mask the sage/pale-green leatherette ceiling, escape hatch cover, and shaded roof corners
    is_sage_liner = (
        np.clip((sat - 0.045) / 0.075, 0.0, 1.0)
        * np.clip((0.55 - sat) / 0.12, 0.0, 1.0)
        * np.clip(1.0 - np.abs(hue - 0.30) / 0.095, 0.0, 1.0)
        * np.clip((val - 0.18) / 0.12, 0.0, 1.0)
    )
    # Detect sharp structural boundaries (screw slots, hatch borders, panel edges) to preserve them crisp
    grad = np.hypot(ndimage.sobel(ndimage.gaussian_filter(lum, 1.0), axis=1),
                    ndimage.sobel(ndimage.gaussian_filter(lum, 1.0), axis=0))
    # True structural edges have strong gradient even at larger scale; baked bumpy skin is mid-frequency ripple
    grad_macro = np.hypot(ndimage.sobel(ndimage.gaussian_filter(lum, 4.5), axis=1),
                          ndimage.sobel(ndimage.gaussian_filter(lum, 4.5), axis=0))
    edge_protect = np.clip((grad_macro - 0.22) * 3.0, 0.0, 1.0)
    # Edge-preserving bilateral filter inside sage liner: removes coarse baked emboss without bleeding dark neighboring UV islands or panel shadows across UV seam edges.
    sage_core = ndimage.minimum_filter(is_sage_liner, size=3)
    w_mask = np.clip(is_sage_liner, 0.0, 1.0)
    sigma_s = 7.0
    sigma_r = 0.062
    bins = np.linspace(0.16, 0.92, 20, dtype=np.float32)
    step = float(bins[1] - bins[0])
    idx_f = np.clip((lum - float(bins[0])) / step, 0.0, len(bins) - 1 - 1e-4)
    idx0 = idx_f.astype(np.int32)
    frac = (idx_f - idx0).astype(np.float32)
    num_stack = np.empty((len(bins), rgb.shape[0], rgb.shape[1], 3), dtype=np.float32)
    den_stack = np.empty((len(bins), rgb.shape[0], rgb.shape[1]), dtype=np.float32)
    inv_2sr2 = 0.5 / (sigma_r * sigma_r)
    for bi, c_val in enumerate(bins):
        rw = np.exp(-((lum - float(c_val)) ** 2) * inv_2sr2).astype(np.float32) * w_mask
        den_stack[bi] = ndimage.gaussian_filter(rw, sigma=sigma_s)
        for ch in range(3):
            num_stack[bi, :, :, ch] = ndimage.gaussian_filter(rgb[:, :, ch] * rw, sigma=sigma_s)
    yy, xx = np.ogrid[:rgb.shape[0], :rgb.shape[1]]
    num0 = num_stack[idx0, yy, xx]
    num1 = num_stack[idx0 + 1, yy, xx]
    den0 = den_stack[idx0, yy, xx]
    den1 = den_stack[idx0 + 1, yy, xx]
    num_i = num0 * (1.0 - frac[:, :, None]) + num1 * frac[:, :, None]
    den_i = np.maximum(den0 * (1.0 - frac) + den1 * frac, 1e-5)
    rgb_smooth = np.where(den_i[:, :, None] > 1e-4, num_i / den_i[:, :, None], rgb)
    # Keep 6% subtle micro-variation so it feels like real fabric/vinyl rather than flat plastic
    blend = sage_core * (1.0 - edge_protect) * 0.94
    rgb_clean = rgb * (1.0 - blend[:, :, None]) + rgb_smooth * blend[:, :, None]
    # Subtle color harmonization: slightly calm the overly bright lime-green cast on the ceiling liner
    lum_c = 0.299 * rgb_clean[:, :, 0] + 0.587 * rgb_clean[:, :, 1] + 0.114 * rgb_clean[:, :, 2]
    desat = lum_c[:, :, None] + (rgb_clean - lum_c[:, :, None]) * 0.85
    tone_w = sage_core * 0.55
    rgb_out = rgb_clean * (1.0 - tone_w[:, :, None]) + (desat * 0.96) * tone_w[:, :, None]
    out_rgba = np.dstack([
        np.clip(np.round(rgb_out * 255.0), 0, 255),
        np.clip(np.round(alpha * 255.0), 0, 255),
    ]).astype(np.uint8)
    write_raw(OUT_DIR / "TU154_COCKPIT_2_ALBA.raw", out_rgba)
    return rgb_out
def build_pbr(src_rgb_or_path, out_stem: str, profile: str, target_size: int, rus_path: pathlib.Path = None):
    # Build realistic, calibrated DirectX normal + OMR COMP tailored to each cockpit sheet.
    if isinstance(src_rgb_or_path, pathlib.Path):
        img = Image.open(src_rgb_or_path).convert("RGB")
        if img.width != target_size or img.height != target_size:
            img = img.resize((target_size, target_size), Image.Resampling.LANCZOS)
        rgb = np.asarray(img, dtype=np.float32) / 255.0
    else:
        im = Image.fromarray(np.clip(np.round(src_rgb_or_path * 255.0), 0, 255).astype(np.uint8))
        if im.width != target_size or im.height != target_size:
            im = im.resize((target_size, target_size), Image.Resampling.LANCZOS)
        rgb = np.asarray(im, dtype=np.float32) / 255.0
    # Bilingual text exclusion mask: detects every printed letter/label that differs between EN & RUS
    lang_text = np.zeros(rgb.shape[:2], dtype=np.float32)
    if rus_path is not None and rus_path.exists():
        im_r = Image.open(rus_path).convert("RGB")
        if im_r.width != target_size or im_r.height != target_size:
            im_r = im_r.resize((target_size, target_size), Image.Resampling.LANCZOS)
        rgb_r = np.asarray(im_r, dtype=np.float32) / 255.0
        diff = np.max(np.abs(rgb - rgb_r), axis=2)
        raw_mask = (diff > 0.045).astype(np.float32)
        # Dilate by 5px and soften so stroke edges leave zero halo in normal or AO
        dil = ndimage.maximum_filter(raw_mask, size=7)
        lang_text = np.clip(ndimage.gaussian_filter(dil, sigma=1.4) * 1.4, 0.0, 1.0)
        # Replace differing text pixels in working RGB with local surrounding background color so multi-scale blurs, cavity AO, and material classification see clean uninterrupted paint/lens
        keep = np.clip(1.0 - dil, 0.0, 1.0)
        k_blur = np.maximum(ndimage.gaussian_filter(keep, sigma=5.0), 1e-4)
        rgb_bg = np.dstack([
            ndimage.gaussian_filter(rgb[:, :, c] * keep, sigma=5.0) / k_blur for c in range(3)
        ])
        rgb = rgb * (1.0 - lang_text[:, :, None]) + rgb_bg * lang_text[:, :, None]
    hue, sat, val = rgb_to_hsv_np(rgb)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    s_scale = target_size / 2048.0
    blur_small = ndimage.gaussian_filter(lum, sigma=max(0.8, 1.3 * s_scale))
    blur_mid = ndimage.gaussian_filter(lum, sigma=max(1.8, 3.8 * s_scale))
    blur_large = ndimage.gaussian_filter(lum, sigma=max(5.0, 11.0 * s_scale))
    # Also suppress dark printed ink strokes on light placards/buttons and all bilingual text zones
    bright_text = np.clip((lum - blur_mid - 0.13) * 5.0, 0.0, 1.0)
    dark_text = np.clip((blur_mid - lum - 0.16) * 4.0, 0.0, 1.0) * np.clip((blur_mid - 0.35) / 0.20, 0.0, 1.0)
    any_text = np.clip(np.maximum(np.maximum(bright_text, dark_text), lang_text), 0.0, 1.0)
    h_clean = np.where(any_text > 0.0, lum * (1.0 - any_text) + blur_mid * any_text, lum)
    h_smooth = ndimage.gaussian_filter(h_clean, sigma=max(0.6, 0.9 * s_scale))
    raw_relief = (h_smooth - blur_large) * 0.55 + (h_smooth - blur_mid) * 0.45
    gate_lo = 0.010 if profile == "floor" else 0.022
    gate_span = 0.018 if profile == "floor" else 0.030
    gate = np.clip((np.abs(raw_relief) - gate_lo) / gate_span, 0.0, 1.0)
    relief = raw_relief * gate
    nrm_strength = {
        "panel": 1.05,
        "gauges": 0.58,
        "details": 0.92,
        "lamps": 0.68,
        "placards": 0.62,
        "chairs": 0.72,
        "cabin_trim": 0.55,
        "floor": 1.35,
    }[profile]
    nx, ny = height_to_dx_normal(relief, strength=nrm_strength, wrap=False)
    is_teal = np.clip((sat - 0.12) / 0.14, 0.0, 1.0) * np.clip(1.0 - np.abs(hue - 0.48) / 0.14, 0.0, 1.0)
    is_sage = np.clip((sat - 0.08) / 0.12, 0.0, 1.0) * np.clip(1.0 - np.abs(hue - 0.29) / 0.11, 0.0, 1.0)
    is_dark = np.clip((0.24 - val) / 0.14, 0.0, 1.0) * np.clip((0.24 - sat) / 0.16, 0.0, 1.0)
    is_warm = np.clip((sat - 0.22) / 0.18, 0.0, 1.0) * np.clip(1.0 - np.abs(((hue + 0.05) % 1.0) - 0.10) / 0.10, 0.0, 1.0)
    is_blue = np.clip((sat - 0.22) / 0.18, 0.0, 1.0) * np.clip(1.0 - np.abs(hue - 0.61) / 0.10, 0.0, 1.0)
    is_neutral = np.clip((0.10 - sat) / 0.07, 0.0, 1.0)
    is_metal_val = np.clip((val - 0.34) / 0.16, 0.0, 1.0) * np.clip((0.78 - val) / 0.14, 0.0, 1.0)
    is_metal = is_neutral * is_metal_val * (1.0 - bright_text)
    edge_mag = np.hypot(ndimage.sobel(blur_small, axis=1), ndimage.sobel(blur_small, axis=0))
    edge_step = np.clip((edge_mag - 0.26) * 1.4, 0.0, 1.0) * (1.0 - bright_text)
    cavity = np.clip((blur_large - h_smooth - 0.035) * 2.0, 0.0, 1.0)
    ao = np.clip(1.0 - 0.22 * cavity, 0.76, 1.0)
    if profile == "panel":
        # Refined satin Soviet aviation enamel: crisp, realistic light roll-off without glare or blotches
        rough = np.full_like(lum, 0.60)
        metal = np.full_like(lum, 0.03)
        rough = rough * (1.0 - is_teal) + 0.55 * is_teal
        metal = metal * (1.0 - is_teal) + 0.05 * is_teal
        rough = rough * (1.0 - is_sage) + 0.58 * is_sage
        metal = metal * (1.0 - is_sage) + 0.04 * is_sage
        rough = rough * (1.0 - is_dark) + 0.45 * is_dark
        metal = metal * (1.0 - is_dark) + 0.08 * is_dark
        rough = rough * (1.0 - 0.55 * is_metal) + 0.42 * (0.55 * is_metal)
        metal = metal * (1.0 - 0.55 * is_metal) + 0.32 * (0.55 * is_metal)
        rough = rough - 0.05 * edge_step
        metal = metal + 0.05 * edge_step
        rough = rough * (1.0 - 0.65 * bright_text) + 0.74 * (0.65 * bright_text)
        metal = metal * (1.0 - 0.90 * bright_text)
    elif profile == "gauges":
        # Anti-glare matte black instrument dials + clean painted bezels + matte aluminum fasteners
        rough = np.full_like(lum, 0.64)
        metal = np.full_like(lum, 0.02)
        rough = rough * (1.0 - is_dark) + 0.60 * is_dark
        metal = metal * (1.0 - is_dark) + 0.04 * is_dark
        rough = rough * (1.0 - is_teal) + 0.55 * is_teal
        metal = metal * (1.0 - is_teal) + 0.05 * is_teal
        rough = rough * (1.0 - 0.45 * is_metal) + 0.46 * (0.45 * is_metal)
        metal = metal * (1.0 - 0.45 * is_metal) + 0.24 * (0.45 * is_metal)
        nx = nx * (1.0 - 0.55 * is_dark)
        ny = ny * (1.0 - 0.55 * is_dark)
        rough = rough * (1.0 - 0.70 * bright_text) + 0.76 * (0.70 * bright_text)
        metal = metal * (1.0 - 0.95 * bright_text)
    elif profile == "details":
        # Yoke grip, wood trim, blue bottle, wiring, matte metal levers (zero chrome glare)
        rough = np.full_like(lum, 0.56)
        metal = np.full_like(lum, 0.06)
        rough = rough * (1.0 - is_dark) + 0.48 * is_dark
        metal = metal * (1.0 - is_dark) + 0.08 * is_dark
        rough = rough * (1.0 - is_warm) + 0.42 * is_warm
        metal = metal * (1.0 - is_warm) + 0.00 * is_warm
        rough = rough * (1.0 - is_blue) + 0.38 * is_blue
        metal = metal * (1.0 - is_blue) + 0.08 * is_blue
        rough = rough * (1.0 - 0.60 * is_metal) + 0.40 * (0.60 * is_metal)
        metal = metal * (1.0 - 0.60 * is_metal) + 0.42 * (0.60 * is_metal)
        rough = rough - 0.04 * edge_step
        metal = metal + 0.05 * edge_step
    elif profile == "lamps":
        is_lens = np.clip((sat - 0.18) / 0.15, 0.0, 1.0) * np.clip((val - 0.16) / 0.15, 0.0, 1.0)
        is_white_lens = np.clip((val - 0.56) / 0.16, 0.0, 1.0) * (1.0 - is_lens)
        lens_raw = (np.clip(is_lens + is_white_lens, 0.0, 1.0) > 0.35)
        # Morphological closing fills any dark letter strokes printed inside glowing lamp caps
        lens_closed = ndimage.binary_closing(lens_raw, iterations=6).astype(np.float32)
        lens_mask = np.clip(ndimage.gaussian_filter(lens_closed, sigma=1.2) * 1.2, 0.0, 1.0)
        rough = np.full_like(lum, 0.52)
        metal = np.full_like(lum, 0.06)
        rough = rough * (1.0 - lens_mask) + 0.25 * lens_mask
        metal = metal * (1.0 - lens_mask) + 0.00 * lens_mask
        # Flat optical acrylic lens surface: zero embossed text normal, zero text AO darkening
        nx = nx * (1.0 - 0.95 * lens_mask)
        ny = ny * (1.0 - 0.95 * lens_mask)
        ao = ao * (1.0 - lens_mask) + 1.0 * lens_mask
    elif profile == "placards":
        is_paper = np.clip((val - 0.62) / 0.16, 0.0, 1.0) * np.clip((0.28 - sat) / 0.18, 0.0, 1.0)
        rough = np.full_like(lum, 0.60)
        metal = np.full_like(lum, 0.03)
        rough = rough * (1.0 - is_sage) + 0.58 * is_sage
        metal = metal * (1.0 - is_sage) + 0.04 * is_sage
        rough = rough * (1.0 - is_teal) + 0.55 * is_teal
        metal = metal * (1.0 - is_teal) + 0.04 * is_teal
        rough = rough * (1.0 - is_paper) + 0.76 * is_paper
        metal = metal * (1.0 - is_paper) + 0.00 * is_paper
        nx = nx * (1.0 - 0.85 * is_paper)
        ny = ny * (1.0 - 0.85 * is_paper)
    elif profile == "chairs":
        rough = np.full_like(lum, 0.72)
        metal = np.full_like(lum, 0.02)
        rough = rough * (1.0 - is_dark) + 0.80 * is_dark
        metal = metal * (1.0 - is_dark) + 0.00 * is_dark
        rough = rough * (1.0 - is_teal) + 0.56 * is_teal
        metal = metal * (1.0 - is_teal) + 0.04 * is_teal
        rough = rough * (1.0 - is_sage) + 0.62 * is_sage
        metal = metal * (1.0 - is_sage) + 0.03 * is_sage
        rough = rough * (1.0 - 0.50 * is_metal) + 0.45 * (0.50 * is_metal)
        metal = metal * (1.0 - 0.50 * is_metal) + 0.28 * (0.50 * is_metal)
    elif profile == "cabin_trim":
        # De-embossed cockpit_2 ceiling liner (soft matte vinyl) + plush blue seat cloth + teal trims
        rough = np.full_like(lum, 0.70)
        metal = np.full_like(lum, 0.01)
        rough = rough * (1.0 - is_blue) + 0.90 * is_blue
        metal = metal * (1.0 - is_blue) + 0.00 * is_blue
        # Ceiling/bulkhead leatherette liner: realistic matte-satin soft vinyl
        rough = rough * (1.0 - is_sage) + 0.73 * is_sage
        metal = metal * (1.0 - is_sage) + 0.00 * is_sage
        # Flatten macro normal on sage ceiling so UV-mirrored centerline and panel joins never crease
        nx = nx * (1.0 - 0.90 * is_sage)
        ny = ny * (1.0 - 0.90 * is_sage)
        ao = ao * (1.0 - 0.85 * is_sage) + 1.0 * (0.85 * is_sage)
        rough = rough * (1.0 - is_teal) + 0.56 * is_teal
        metal = metal * (1.0 - is_teal) + 0.04 * is_teal
        rough = rough * (1.0 - 0.45 * is_metal) + 0.46 * (0.45 * is_metal)
        metal = metal * (1.0 - 0.45 * is_metal) + 0.24 * (0.45 * is_metal)
    elif profile == "floor":
        rough = np.full_like(lum, 0.74)
        metal = np.full_like(lum, 0.02)
        rough = rough * (1.0 - is_blue) + 0.92 * is_blue
        metal = metal * (1.0 - is_blue) + 0.00 * is_blue
        nx = nx * (1.0 - 0.65 * is_blue)
        ny = ny * (1.0 - 0.65 * is_blue)
        rough = rough * (1.0 - 0.50 * is_metal) + 0.46 * (0.50 * is_metal)
        metal = metal * (1.0 - 0.50 * is_metal) + 0.28 * (0.50 * is_metal)
    # Strictly zero out normal & 2D text-stroke AO depression across all bilingual text regions
    if np.any(lang_text > 0.0):
        nx = nx * (1.0 - lang_text)
        ny = ny * (1.0 - lang_text)
        ao = ao * (1.0 - lang_text) + 1.0 * lang_text
    # Blend overlap-safe Blender Cycles 3D ray-traced contact AO if staged (natural contact depth without black crush)
    ao3d_path = OUT_DIR / "ao_baked" / f"{out_stem}_AO3D.png"
    if ao3d_path.exists():
        im_ao = Image.open(ao3d_path).convert("L")
        h_ao, w_ao = ao.shape
        if im_ao.size != (w_ao, h_ao):
            im_ao = im_ao.resize((w_ao, h_ao), Image.Resampling.LANCZOS)
        ao3d_raw = np.asarray(im_ao, dtype=np.float32) / 255.0
        # Gentle profile-tuned floor so crevices gain rich 3D depth while never crushing labels or panels black
        floor_map = {
            "panel": 0.56,
            "placards": 0.62,
            "chairs": 0.52,
            "details": 0.52,
            "cabin_trim": 0.58,
        }
        ao_floor = floor_map.get(profile, 0.58)
        ao3d_soft = ao_floor + (1.0 - ao_floor) * np.power(np.clip(ao3d_raw, 0.0, 1.0), 0.72)
        if profile == "cabin_trim":
            # Keep mirrored sage ceiling bright & strictly seam-free while letting glareshield/trim receive full 3D AO
            ao3d_sage = 0.90 + 0.10 * ao3d_soft
            ao3d_soft = ao3d_soft * (1.0 - is_sage) + ao3d_sage * is_sage
        ao = np.clip(ao * ao3d_soft, 0.45, 1.0)
    rough = np.clip(rough, 0.24, 0.94)
    metal = np.clip(metal, 0.0, 0.48)
    norm_name = f"{out_stem}_NORM"
    comp_name = f"{out_stem}_COMP"
    write_normal_raw(OUT_DIR / f"{norm_name}.raw", nx, ny)
    write_comp_raw(OUT_DIR / f"{comp_name}.raw", ao, rough, metal)
    return [(norm_name, "normal"), (comp_name, "comp")]
def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old in OUT_DIR.glob("*.raw"):
        old.unlink()
    specs = []
    overrides = []
    print("Generating ultra-fine enamel & vinyl micro-detail maps...")
    specs.extend(generate_detail_maps())
    # Clean baked coarse emboss from cockpit_2.png ceiling liner (replaces TU154_COCKPIT_2_ALBA at build time)
    print("Cleaning baked coarse emboss on cockpit_2.png ceiling liner...")
    c2_clean_rgb = build_clean_cockpit2_albedo(FELIS_OBJ / "cockpit_2.png")
    overrides.append({"name": "TU154_COCKPIT_2_ALBA", "role": "albedo_alpha", "raw": "TU154_COCKPIT_2_ALBA.raw"})
    jobs = [
        ("cockpit_1.png", "cockpit_1_RUS.png", "TU154_CK_PBR_COCKPIT_1", "gauges", 2048),
        ("cockpit_front_panel.png", "cockpit_front_panel_RUS.png", "TU154_CK_PBR_FRONT_PANEL", "panel", 2048),
        ("cockpit_center_panel.png", "cockpit_center_panel_RUS.png", "TU154_CK_PBR_CENTER_PANEL", "panel", 2048),
        ("cockpit_eng_panel.png", "cockpit_eng_panel_RUS.png", "TU154_CK_PBR_ENG_PANEL", "panel", 2048),
        ("cockpit_side_panel.png", "cockpit_side_panel_RUS.png", "TU154_CK_PBR_SIDE_PANEL", "panel", 1024),
        ("cockpit_details.png", None, "TU154_CK_PBR_DETAILS", "details", 1024),
        ("cockpit_lamps.png", "cockpit_lamps_RUS.png", "TU154_CK_PBR_LAMPS", "lamps", 1024),
        ("cockpit_windows.png", "cockpit_windows_RUS.png", "TU154_CK_PBR_WINDOWS", "placards", 1024),
        (c2_clean_rgb, None, "TU154_CK_PBR_COCKPIT_2", "cabin_trim", 1024),
        ("cockpit_chairs.png", None, "TU154_CK_PBR_CHAIRS", "chairs", 1024),
        ("azs_panel.png", None, "TU154_CK_PBR_AZS_PANEL", "panel", 1024),
        ("floor.png", None, "TU154_CK_PBR_FLOOR", "floor", 1024),
    ]
    for src_item, rus_name, stem, profile, sz in jobs:
        src = FELIS_OBJ / src_item if isinstance(src_item, str) else src_item
        rus = (FELIS_OBJ / rus_name) if rus_name else None
        label = src_item if isinstance(src_item, str) else "cockpit_2.png (de-embossed)"
        print(f"Generating {profile:10s} PBR ({sz}px, rus={'Y' if rus else 'N'}): {label} -> {stem}")
        specs.extend(build_pbr(src, stem, profile, sz, rus_path=rus))
    manifest = {
        "textures": [{"name": n, "role": r, "raw": f"{n}.raw"} for n, r in specs],
        "overrides": overrides,
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Done: {len(specs)} PBR/detail textures + {len(overrides)} clean albedo override staged in {OUT_DIR}")
if __name__ == "__main__":
    main()
