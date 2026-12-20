#!/usr/bin/env python3
# Generate exterior bare-metal PBR OMR COMP maps (R=AO, G=Roughness, B=Metallic) for the Tu-154M exterior airframe sheets.
import json
import pathlib
import numpy as np
from scipy import ndimage
ROOT = pathlib.Path(__file__).resolve().parents[3]
STAGE = ROOT / "port" / "msfs" / "stage"
OUT_DIR = STAGE / "exterior_pbr"
VERT_DT = np.dtype([
    ("p", "<f4", (3,)),
    ("t", "i1", (4,)),
    ("n", "i1", (4,)),
    ("uv0", "<f2", (2,)),
    ("uv1", "<f2", (2,)),
    ("c", "<u2", (4,)),
])
def read_raw(path: pathlib.Path, signed: bool = False) -> np.ndarray:
    buf = path.read_bytes()
    nl = buf.index(10)
    w, h, ch = map(int, buf[:nl].decode("ascii").split())
    dtype = np.int8 if signed else np.uint8
    return np.frombuffer(buf, dtype=dtype, offset=nl + 1).reshape(h, w, ch)
def write_comp_raw(path: pathlib.Path, ao: np.ndarray, rough: np.ndarray, metal: np.ndarray):
    h, w = ao.shape
    rgb = np.dstack([
        np.clip(np.round(ao * 255.0), 0, 255),
        np.clip(np.round(rough * 255.0), 0, 255),
        np.clip(np.round(metal * 255.0), 0, 255),
    ]).astype(np.uint8)
    with open(path, "wb") as f:
        f.write(f"{w} {h} 3\n".encode("ascii"))
        f.write(np.ascontiguousarray(rgb).tobytes())
def normal_cavity_ao(norm_raw: np.ndarray, strength: float = 0.14) -> np.ndarray:
    nx = norm_raw[:, :, 0].astype(np.float32) / 127.0
    ny = norm_raw[:, :, 1].astype(np.float32) / 127.0
    grad = np.hypot(nx, ny)
    return np.clip(1.0 - strength * np.clip(grad - 0.08, 0.0, 0.85), 0.84, 1.0)
def rasterize_uv_tris(uv_tris: np.ndarray, w: int, h: int, pad_px: int = 1, allow_mask: np.ndarray = None) -> np.ndarray:
    mask = np.zeros((h, w), dtype=bool)
    scale = np.array([w, h], dtype=np.float32)
    for tri in uv_tris:
        pts = tri * scale
        x0 = max(0, int(np.floor(pts[:, 0].min())))
        x1 = min(w - 1, int(np.ceil(pts[:, 0].max())))
        y0 = max(0, int(np.floor(pts[:, 1].min())))
        y1 = min(h - 1, int(np.ceil(pts[:, 1].max())))
        if x1 < x0 or y1 < y0:
            continue
        p0, p1, p2 = pts[0], pts[1], pts[2]
        v0 = p1 - p0
        v1 = p2 - p0
        den = float(v0[0] * v1[1] - v1[0] * v0[1])
        if abs(den) < 1e-6:
            continue
        yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        dx = xx + 0.5 - p0[0]
        dy = yy + 0.5 - p0[1]
        u = (dx * v1[1] - v1[0] * dy) / den
        v = (v0[0] * dy - dx * v0[1]) / den
        ins = (u >= -0.01) & (v >= -0.01) & (u + v <= 1.01)
        mask[y0:y1 + 1, x0:x1 + 1] |= ins
    if pad_px > 0 and mask.any():
        dil = ndimage.binary_dilation(mask, iterations=pad_px)
        if allow_mask is not None:
            mask |= (dil & allow_mask)
        else:
            mask = dil
    return mask
def load_gltf_geometry():
    gl = json.loads((STAGE / "TU154_LOD0.gltf").read_text(encoding="utf-8"))
    bin_buf = (STAGE / "TU154_LOD0.bin").read_bytes()
    nodes = gl["nodes"]
    parent = {}
    for pi, nd in enumerate(nodes):
        for ci in nd.get("children", []):
            parent[ci] = pi
    def world_pos(ni: int) -> np.ndarray:
        tx = ty = tz = 0.0
        cur = ni
        while cur is not None:
            t = nodes[cur].get("translation", [0.0, 0.0, 0.0])
            tx += t[0]
            ty += t[1]
            tz += t[2]
            cur = parent.get(cur)
        return np.array([tx, ty, tz], dtype=np.float32)
    return gl, bin_buf, world_pos
def extract_engine_masks(gl, bin_buf, world_pos, albd: np.ndarray, comp: np.ndarray):
    h, w, _ = comp.shape
    g = comp[:, :, 1]
    lum = albd[:, :, :3].astype(np.float32).mean(axis=2)
    allow = (g < 180) & (lum <= 178.0)
    bv_v = gl["bufferViews"][0]
    bv_i = gl["bufferViews"][1]
    accs = gl["accessors"]
    nodes = gl["nodes"]
    meshes = gl["meshes"]
    rev_tris = []
    fan_tris = []
    noz_tris = []
    for ni, nd in enumerate(nodes):
        mi = nd.get("mesh")
        if mi is None:
            continue
        name = nd.get("name", "")
        is_rev = "thrust_reverser_deploy_ratio" in name
        is_fan = "engine_rotation_angle_deg" in name
        is_exs = name == "EXS_EN"
        if not (is_rev or is_fan or is_exs):
            continue
        wpos = world_pos(ni)
        for p in meshes[mi]["primitives"]:
            if p.get("material") != 2:
                continue
            ap = accs[p["attributes"]["POSITION"]]
            ai = accs[p["indices"]]
            verts = np.frombuffer(bin_buf, dtype=VERT_DT, count=ap["count"], offset=bv_v["byteOffset"] + ap["byteOffset"])
            idx = np.frombuffer(bin_buf, dtype="<u2", count=ai["count"], offset=bv_i["byteOffset"] + ai["byteOffset"]).reshape(-1, 3)
            uv_tris = np.mod(verts["uv0"].astype(np.float32), 1.0)[idx]
            tuv = uv_tris.mean(axis=1)
            px = np.clip((tuv[:, 0] * w).astype(np.int32), 0, w - 1)
            py = np.clip((tuv[:, 1] * h).astype(np.int32), 0, h - 1)
            rg_tri = g[py, px]
            if is_rev:
                sel = rg_tri < 128
                if sel.any():
                    rev_tris.append(uv_tris[sel])
            elif is_fan:
                sel = rg_tri < 128
                if sel.any():
                    fan_tris.append(uv_tris[sel])
            elif is_exs:
                tpos = (verts["p"] + wpos)[idx].mean(axis=1)
                lum_tri = lum[py, px]
                aft_side = (tpos[:, 2] < -11.8) & (np.abs(tpos[:, 0]) > 1.2)
                aft_ctr = (tpos[:, 2] < -15.2) & (np.abs(tpos[:, 0]) <= 1.2)
                sel = (aft_side | aft_ctr) & (rg_tri < 120) & (lum_tri < 165.0)
                if sel.any():
                    noz_tris.append(uv_tris[sel])
    m_rev = rasterize_uv_tris(np.concatenate(rev_tris, axis=0), w, h, pad_px=1, allow_mask=allow) if rev_tris else np.zeros((h, w), dtype=bool)
    m_fan = rasterize_uv_tris(np.concatenate(fan_tris, axis=0), w, h, pad_px=1, allow_mask=allow) if fan_tris else np.zeros((h, w), dtype=bool)
    m_noz = rasterize_uv_tris(np.concatenate(noz_tris, axis=0), w, h, pad_px=1, allow_mask=allow) if noz_tris else np.zeros((h, w), dtype=bool)
    return m_rev, m_fan, m_noz
def report_sheet(name: str, ao: np.ndarray, rough: np.ndarray, metal: np.ndarray):
    m_px = int((metal > 0.1).sum())
    pct = m_px * 100.0 / metal.size
    if m_px > 0:
        ms = metal > 0.1
        print(f"  {name:30s} {metal.shape[1]}x{metal.shape[0]} metal_px={m_px:7d} ({pct:5.2f}%) "
              f"metal_med={float(np.median(metal[ms])):.2f} rough_med={float(np.median(rough[ms])):.2f} "
              f"ao_min={float(ao.min()):.2f}")
    else:
        print(f"  {name:30s} {metal.shape[1]}x{metal.shape[0]} metal_px=0")
def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    gl, bin_buf, world_pos = load_gltf_geometry()
    manifest = {"textures": []}
    def save_comp(name: str, ao: np.ndarray, rough: np.ndarray, metal: np.ndarray):
        fn = f"{name}.raw"
        write_comp_raw(OUT_DIR / fn, ao, rough, metal)
        manifest["textures"].append({"name": name, "role": "comp", "raw": fn})
        report_sheet(name, ao, rough, metal)
    fu_albd = read_raw(STAGE / "TU154_FUSELAGE_ALBA.raw")
    fu_comp = read_raw(STAGE / "TU154_FUSELAGE_NML_COMP.raw")
    fu_norm = read_raw(STAGE / "TU154_FUSELAGE_NML_NORM.raw", signed=True)
    fu_g = fu_comp[:, :, 1].astype(np.float32)
    fu_rough = fu_g / 255.0
    fu_w = np.clip((45.0 - fu_g) / 35.0, 0.0, 1.0)
    red_paint = (fu_albd[:, :, 0].astype(np.float32) - np.maximum(fu_albd[:, :, 1], fu_albd[:, :, 2]).astype(np.float32)) > 40.0
    fu_w = np.where(red_paint, 0.0, fu_w)
    fu_w = ndimage.gaussian_filter(fu_w, sigma=0.65)
    fu_metal = 0.90 * fu_w
    fu_rough = fu_rough * (1.0 - fu_w) + 0.20 * fu_w
    fu_ao = normal_cavity_ao(fu_norm, strength=0.12)
    save_comp("TU154_EXT_PBR_FUSELAGE_COMP", fu_ao, fu_rough, fu_metal)
    wi_comp = read_raw(STAGE / "TU154_WINGS_NML_COMP.raw")
    wi_norm = read_raw(STAGE / "TU154_WINGS_NML_NORM.raw", signed=True)
    wi_g = wi_comp[:, :, 1].astype(np.float32)
    wi_rough = wi_g / 255.0
    wi_w = np.clip((45.0 - wi_g) / 35.0, 0.0, 1.0)
    wi_w = ndimage.gaussian_filter(wi_w, sigma=0.65)
    wi_metal = 0.90 * wi_w
    wi_rough = wi_rough * (1.0 - wi_w) + 0.21 * wi_w
    wi_ao = normal_cavity_ao(wi_norm, strength=0.13)
    save_comp("TU154_EXT_PBR_WINGS_COMP", wi_ao, wi_rough, wi_metal)
    en_albd = read_raw(STAGE / "TU154_ENGINES_ALBA.raw")
    en_comp = read_raw(STAGE / "TU154_ENGINES_NML_COMP.raw")
    en_norm = read_raw(STAGE / "TU154_ENGINES_NML_NORM.raw", signed=True)
    en_g = en_comp[:, :, 1].astype(np.float32)
    en_rough = en_g / 255.0
    en_lum = en_albd[:, :, :3].astype(np.float32).mean(axis=2)
    soot = en_g >= 180.0
    white_cowl = en_lum > 178.0
    m_rev, m_fan, m_noz = extract_engine_masks(gl, bin_buf, world_pos, en_albd, en_comp)
    non_paint = (~soot) & (~white_cowl)
    w_lip = np.clip((45.0 - en_g) / 35.0, 0.0, 1.0)
    w_noz = ndimage.gaussian_filter((m_noz & non_paint).astype(np.float32), sigma=0.55)
    w_fan = ndimage.gaussian_filter((m_fan & non_paint).astype(np.float32), sigma=0.55)
    w_rev_arm = ndimage.gaussian_filter((m_rev & non_paint & (en_lum < 75.0)).astype(np.float32), sigma=0.55)
    w_rev_skin = ndimage.gaussian_filter((m_rev & non_paint & (en_lum >= 75.0)).astype(np.float32), sigma=0.55)
    en_metal = np.zeros_like(en_rough)
    # Apply from lowest to highest visual priority; soot and white cowl remain strictly dielectric
    for w_z, m_tgt, r_tgt, keep_lip in (
        (w_noz,      0.55, 0.34, False),
        (w_fan,      0.58, 0.30, False),
        (w_rev_arm,  0.55, 0.32, False),
        (w_rev_skin, 0.82, 0.27, False),
        (w_lip,      0.92, 0.18, True),
    ):
        wz = w_z if keep_lip else np.where(non_paint, w_z, 0.0)
        en_metal = en_metal * (1.0 - wz) + m_tgt * wz
        en_rough = en_rough * (1.0 - wz) + r_tgt * wz
    en_metal = np.where(soot, 0.0, en_metal)
    en_rough = np.where(soot, np.maximum(en_rough, 0.90), en_rough)
    en_ao = normal_cavity_ao(en_norm, strength=0.14)
    print(f"  engine masks px: lip={int((w_lip > 0.1).sum())} rev_skin={int((m_rev & non_paint & (en_lum >= 75)).sum())} "
          f"rev_arm={int((m_rev & non_paint & (en_lum < 75)).sum())} fan={int((m_fan & non_paint).sum())} "
          f"nozzle={int((m_noz & non_paint).sum())}")
    save_comp("TU154_EXT_PBR_ENGINES_COMP", en_ao, en_rough, en_metal)
    ge_comp = read_raw(STAGE / "TU154_GEARS_NML_COMP.raw")
    ge_norm = read_raw(STAGE / "TU154_GEARS_NML_NORM.raw", signed=True)
    ge_g = ge_comp[:, :, 1].astype(np.float32)
    ge_rough = ge_g / 255.0
    ge_w = np.clip((45.0 - ge_g) / 35.0, 0.0, 1.0)
    ge_w = ndimage.gaussian_filter(ge_w, sigma=0.55)
    ge_metal = 0.96 * ge_w
    ge_rough = ge_rough * (1.0 - ge_w) + 0.08 * ge_w
    ge_ao = normal_cavity_ao(ge_norm, strength=0.15)
    save_comp("TU154_EXT_PBR_GEARS_COMP", ge_ao, ge_rough, ge_metal)
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(manifest['textures'])} exterior PBR COMP maps to {OUT_DIR}")
if __name__ == "__main__":
    main()
