#!/usr/bin/env python3
# Render studio 3D PBR livery thumbnails for Tu-154M (MSFS 2024 Configure & Livery cards).
from __future__ import annotations
import argparse
import json
import math
import os
import struct
import time
from typing import Dict, List, Optional, Tuple
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
MODEL_DIR = os.path.join(ROOT, "port", "msfs", "package", "SimObjects", "Airplanes", "Tu154M", "common", "model")
GLTF_PATH = os.path.join(MODEL_DIR, "TU154_LOD0.gltf")
BIN_PATH = os.path.join(MODEL_DIR, "TU154_LOD0.bin")
STAGE_BASE = os.path.join(ROOT, "port", "msfs", "stage")
STAGE_LIV = os.path.join(ROOT, "port", "msfs", "stage_liveries")
LIV_JSON = os.path.join(ROOT, "port", "msfs", "liveries_src", "liveries.json")
WHITE_THUMB_OUT = os.path.join(ROOT, "port", "msfs", "thumbnails", "white")
SKIP_NODES = {
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b003",
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b004",
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b005",
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b008",
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b009",
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b010",
}
# Parked pose animation fractions (0..1 mapped over sampler t_min..t_max) matching parked_state.json
PARKED_ANIM_FRACS: Dict[str, float] = {
    "EX_anim_lg_front_pos": 1.0,
    "EX_anim_lg_front_defl": 0.5,
    "EX_anim_lg_front_turn": 70.0 / 130.0,
    "EX_anim_lg_main_pos_left": 2.5 / 6.0,
    "EX_anim_lg_main_pos_right": 2.5 / 6.0,
    "EX_anim_lg_main_rot_left": 1.0,
    "EX_anim_lg_main_rot_right": 1.0,
    "EX_anim_wing_flx_left": 1.0,
    "EX_anim_wing_flx_right": 1.0,
    "EX_anim_elev_anim_L": 0.5,
    "EX_anim_elev_anim_R": 0.5,
    "EX_anim_rudder_anim": 0.5,
    "EX_XP_flightmodel_controls_wing3l_ail1def": 0.5,
    "EX_XP_flightmodel_controls_wing3r_ail1def": 0.5,
}
# glTF accessor componentType -> numpy dtype
COMP_DTYPE = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
def read_accessor(gltf: dict, bin_bytes: bytes, acc_idx: int, attr_name: str = "") -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    comp = acc["componentType"]
    dtype = np.float16 if (comp == 5122 and attr_name == "TEXCOORD_0") else COMP_DTYPE[comp]
    nc = TYPE_NC[acc["type"]]
    count = acc["count"]
    byte_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride")
    item_bytes = np.dtype(dtype).itemsize * nc
    if not stride or stride == item_bytes:
        arr = np.frombuffer(bin_bytes, dtype=dtype, count=count * nc, offset=byte_off)
        arr = arr.reshape((count, nc)) if nc > 1 else arr.reshape((count,))
        res = np.array(arr)
    else:
        el_bytes = np.dtype(dtype).itemsize
        res = np.array(
            np.ndarray(
                shape=(count, nc) if nc > 1 else (count,),
                dtype=dtype,
                buffer=bin_bytes,
                offset=byte_off,
                strides=(stride, el_bytes) if nc > 1 else (stride,),
            )
        )
    if attr_name == "NORMAL" and comp == 5120:
        return res[:, :3].astype(np.float64) / 127.0
    if attr_name == "TEXCOORD_0" and dtype == np.float16:
        return res.astype(np.float32)
    return res
def quat_to_mat4(q: np.ndarray) -> np.ndarray:
    x, y, z, w = float(q[0]), float(q[1]), float(q[2]), float(q[3])
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n > 0:
        x, y, z, w = x / n, y / n, z / n, w / n
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    return np.array(
        [
            [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy), 0.0],
            [2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx), 0.0],
            [2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy), 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
def trs_to_mat4(t: np.ndarray, r: np.ndarray, s: np.ndarray) -> np.ndarray:
    m = quat_to_mat4(r)
    m[:3, 0] *= float(s[0])
    m[:3, 1] *= float(s[1])
    m[:3, 2] *= float(s[2])
    m[:3, 3] = [float(t[0]), float(t[1]), float(t[2])]
    return m
def eval_sampler(times: np.ndarray, vals: np.ndarray, frac: float, path: str) -> np.ndarray:
    if len(times) == 1:
        v = vals[0].astype(np.float64)
        if path == "rotation":
            v /= np.linalg.norm(v) + 1e-12
        return v
    t = float(times[0]) + float(frac) * float(times[-1] - times[0])
    if t <= times[0]:
        v = vals[0].astype(np.float64)
        return v / (np.linalg.norm(v) + 1e-12) if path == "rotation" else v
    if t >= times[-1]:
        v = vals[-1].astype(np.float64)
        return v / (np.linalg.norm(v) + 1e-12) if path == "rotation" else v
    i = int(np.searchsorted(times, t, side="right")) - 1
    i = max(0, min(i, len(times) - 2))
    dt = float(times[i + 1] - times[i])
    a = (t - float(times[i])) / dt if dt > 1e-9 else 0.0
    v0 = vals[i].astype(np.float64)
    v1 = vals[i + 1].astype(np.float64)
    if path == "rotation":
        if np.dot(v0, v1) < 0.0:
            v1 = -v1
        dot = float(np.clip(np.dot(v0, v1), -1.0, 1.0))
        if dot > 0.9995:
            v = (1.0 - a) * v0 + a * v1
        else:
            th0 = math.acos(dot)
            sin0 = math.sin(th0)
            v = (math.sin((1.0 - a) * th0) / sin0) * v0 + (math.sin(a * th0) / sin0) * v1
        return v / (np.linalg.norm(v) + 1e-12)
    return (1.0 - a) * v0 + a * v1
def build_posed_geometry(gltf: dict, bin_bytes: bytes) -> Tuple[List[dict], Tuple[np.ndarray, np.ndarray]]:
    nodes = gltf["nodes"]
    n_nodes = len(nodes)
    local_t = [np.array(n.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64) for n in nodes]
    local_r = [np.array(n.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float64) for n in nodes]
    local_s = [np.array(n.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64) for n in nodes]
    has_mat = [("matrix" in n) for n in nodes]
    # Cache accessor arrays for animations
    acc_cache: Dict[Tuple[int, str], np.ndarray] = {}
    def get_acc(idx: int, attr: str = "") -> np.ndarray:
        k = (idx, attr)
        if k not in acc_cache:
            acc_cache[k] = read_accessor(gltf, bin_bytes, idx, attr)
        return acc_cache[k]
    for anim in gltf.get("animations", []):
        name = anim.get("name", "")
        # Default 0.0 for all non-parked animations; wrap/engine rotation 0.0 too
        frac = PARKED_ANIM_FRACS.get(name, 0.0)
        samplers = anim["samplers"]
        for ch in anim["channels"]:
            tgt = ch["target"]
            nidx = tgt["node"]
            path = tgt["path"]
            samp = samplers[ch["sampler"]]
            times = get_acc(samp["input"]).reshape(-1)
            vals = get_acc(samp["output"])
            v = eval_sampler(times, vals, frac, path)
            if path == "translation":
                local_t[nidx] = v
            elif path == "rotation":
                local_r[nidx] = v
            elif path == "scale":
                local_s[nidx] = v
    world = [np.eye(4, dtype=np.float64) for _ in range(n_nodes)]
    def walk(idx: int, parent_m: np.ndarray, skipped: bool) -> None:
        nd = nodes[idx]
        name = nd.get("name", "")
        is_skip = skipped or (name in SKIP_NODES)
        if has_mat[idx]:
            lm = np.array(nd["matrix"], dtype=np.float64).reshape(4, 4).T
        else:
            lm = trs_to_mat4(local_t[idx], local_r[idx], local_s[idx])
        wm = parent_m @ lm
        world[idx] = wm
        nd["_skip"] = is_skip
        for c in nd.get("children", []):
            walk(c, wm, is_skip)
    for root_idx in gltf["scenes"][gltf.get("scene", 0)]["nodes"]:
        walk(root_idx, np.eye(4, dtype=np.float64), False)
    # Extract transformed triangle batches grouped by material
    mat_batches: Dict[int, List[Tuple[np.ndarray, np.ndarray, np.ndarray]]] = {}
    bmin = np.array([1e9, 1e9, 1e9], dtype=np.float64)
    bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float64)
    for idx, nd in enumerate(nodes):
        if nd.get("_skip") or "mesh" not in nd:
            continue
        wm = world[idx]
        rm = wm[:3, :3]
        # Normal matrix = inverse transpose of upper-left 3x3
        try:
            nrm_mat = np.linalg.inv(rm).T
        except np.linalg.LinAlgError:
            nrm_mat = rm
        tr = wm[:3, 3]
        mesh = gltf["meshes"][nd["mesh"]]
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            pos = get_acc(attrs["POSITION"], "POSITION").astype(np.float64)
            nrm = get_acc(attrs["NORMAL"], "NORMAL").astype(np.float64)
            uv = get_acc(attrs["TEXCOORD_0"], "TEXCOORD_0").astype(np.float32) if "TEXCOORD_0" in attrs else np.zeros((len(pos), 2), dtype=np.float32)
            tri_idx = get_acc(prim["indices"], "INDEX").astype(np.int32).reshape(-1, 3)
            wpos = (pos @ rm.T) + tr
            wnrm = nrm @ nrm_mat.T
            nlen = np.linalg.norm(wnrm, axis=1, keepdims=True)
            wnrm = wnrm / np.maximum(nlen, 1e-8)
            bmin = np.minimum(bmin, wpos.min(axis=0))
            bmax = np.maximum(bmax, wpos.max(axis=0))
            v_pos = wpos[tri_idx].astype(np.float32)
            v_nrm = wnrm[tri_idx].astype(np.float32)
            v_uv = uv[tri_idx].astype(np.float32)
            mi = prim.get("material", 0)
            mat_batches.setdefault(mi, []).append((v_pos, v_nrm, v_uv))
    # Merge batches per material, separating opaque / mask / glass
    merged: List[dict] = []
    for mi, chunks in sorted(mat_batches.items()):
        mat = gltf["materials"][mi]
        mname = mat.get("name", f"mat_{mi}")
        pbr = mat.get("pbrMetallicRoughness", {})
        bc_tex_idx = pbr.get("baseColorTexture", {}).get("index")
        mr_tex_idx = pbr.get("metallicRoughnessTexture", {}).get("index")
        bc_uri = gltf["images"][bc_tex_idx]["uri"] if bc_tex_idx is not None else None
        mr_uri = gltf["images"][mr_tex_idx]["uri"] if mr_tex_idx is not None else None
        pos_all = np.concatenate([c[0] for c in chunks], axis=0)
        nrm_all = np.concatenate([c[1] for c in chunks], axis=0)
        uv_all = np.concatenate([c[2] for c in chunks], axis=0)
        merged.append(
            {
                "name": mname,
                "alphaMode": mat.get("alphaMode", "OPAQUE"),
                "alphaCutoff": float(mat.get("alphaCutoff", 0.5)),
                "bc_uri": bc_uri,
                "mr_uri": mr_uri,
                "pos": pos_all,
                "nrm": nrm_all,
                "uv": uv_all,
            }
        )
    return merged, (bmin, bmax)
class LiveryTextures:
    def __init__(self, liv_id: str) -> None:
        self.liv_id = liv_id
        self.cache: Dict[str, Tuple[np.ndarray, int, int, int]] = {}
        self.liv_dir = None if liv_id == "white" else os.path.join(STAGE_LIV, liv_id)
    def load_raw(self, uri: Optional[str], max_dim: int = 2048) -> Optional[np.ndarray]:
        if not uri:
            return None
        stem = uri.replace(".PNG.KTX2", "")
        if stem in self.cache:
            return self.cache[stem][0]
        p = None
        if self.liv_dir:
            cand = os.path.join(self.liv_dir, f"{stem}.raw")
            if os.path.isfile(cand):
                p = cand
        if p is None:
            cand = os.path.join(STAGE_BASE, f"{stem}.raw")
            if os.path.isfile(cand):
                p = cand
        if p is None:
            return None
        with open(p, "rb") as f:
            hdr = f.readline().decode("ascii").strip().split()
            w, h, ch = int(hdr[0]), int(hdr[1]), int(hdr[2])
            raw = np.frombuffer(f.read(), dtype=np.uint8).reshape((h, w, ch))
        # Downsample 4K textures cleanly to 2K for crisp + super fast sampling
        if w > max_dim or h > max_dim:
            img = Image.fromarray(raw, mode="RGBA" if ch == 4 else "RGB")
            img = img.resize((max_dim, max_dim), Image.Resampling.LANCZOS)
            arr = np.asarray(img, dtype=np.uint8)
        else:
            arr = raw
        if arr.shape[2] == 3:
            alpha = np.full((arr.shape[0], arr.shape[1], 1), 255, dtype=np.uint8)
            arr = np.concatenate([arr, alpha], axis=2)
        self.cache[stem] = (arr, arr.shape[1], arr.shape[0], 4)
        return arr
def sample_tex_bilinear(tex: np.ndarray, u: np.ndarray, v: np.ndarray, is_srgb: bool = True) -> Tuple[np.ndarray, np.ndarray]:
    # Bilinear sample RGBA texture in normalized glTF UV space (wrap repeat).
    h, w, _ = tex.shape
    uf = np.mod(u, 1.0) * (w - 1)
    vf = np.mod(v, 1.0) * (h - 1)
    x0 = np.floor(uf).astype(np.int32)
    y0 = np.floor(vf).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    fx = (uf - x0)[:, None].astype(np.float32)
    fy = (vf - y0)[:, None].astype(np.float32)
    c00 = tex[y0, x0].astype(np.float32) * (1.0 / 255.0)
    c10 = tex[y0, x1].astype(np.float32) * (1.0 / 255.0)
    c01 = tex[y1, x0].astype(np.float32) * (1.0 / 255.0)
    c11 = tex[y1, x1].astype(np.float32) * (1.0 / 255.0)
    c = (c00 * (1.0 - fx) + c10 * fx) * (1.0 - fy) + (c01 * (1.0 - fx) + c11 * fx) * fy
    rgb = c[:, :3]
    if is_srgb:
        rgb = np.power(np.maximum(rgb, 0.0), 2.2)
    return rgb, c[:, 3]
def look_at_matrix(eye: np.ndarray, target: np.ndarray, up: np.ndarray = np.array([0.0, 1.0, 0.0])) -> np.ndarray:
    f = target - eye
    f = f / np.linalg.norm(f)
    s = np.cross(f, up)
    s = s / np.linalg.norm(s)
    u = np.cross(s, f)
    m = np.eye(4, dtype=np.float64)
    m[0, :3] = s
    m[1, :3] = u
    m[2, :3] = -f
    m[:3, 3] = -(m[:3, :3] @ eye)
    return m
def project_vertices(
    pos: np.ndarray, view_m: np.ndarray, width: int, height: int, fov_y_deg: float
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    flat = pos.reshape(-1, 3)
    rc = view_m[:3, :3]
    tc = view_m[:3, 3]
    cam = (flat @ rc.T) + tc  # Z is negative in front
    depth = -cam[:, 2]
    f = 1.0 / math.tan(math.radians(fov_y_deg) * 0.5)
    aspect = width / float(height)
    inv_z = 1.0 / np.maximum(depth, 0.05)
    ndc_x = cam[:, 0] * (f / aspect) * inv_z
    ndc_y = cam[:, 1] * f * inv_z
    sx = (ndc_x * 0.5 + 0.5) * width
    sy = (0.5 - ndc_y * 0.5) * height
    T = pos.shape[0]
    return (
        sx.reshape(T, 3),
        sy.reshape(T, 3),
        inv_z.reshape(T, 3),
        depth.reshape(T, 3),
    )
def shade_pbr_studio(
    albedo: np.ndarray,
    nrm: np.ndarray,
    wpos: np.ndarray,
    eye: np.ndarray,
    ao: np.ndarray,
    rough: np.ndarray,
    metal: np.ndarray,
    is_glass: bool = False,
) -> np.ndarray:
    # Crisp Cook-Torrance GGX studio hangar shader with overhead softbox + warm/cool fill + rim.
    v = eye[None, :] - wpos
    v = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6)
    n = nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-6)
    ndotv = np.clip(np.sum(n * v, axis=1, keepdims=True), 0.02, 1.0)
    if is_glass:
        # Deep smoked cockpit/cabin glass with crisp studio overhead reflection
        rvec = 2.0 * ndotv * n - v
        fres = 0.06 + 0.90 * np.power(1.0 - ndotv, 4.5)
        env = np.clip(rvec[:, 1:2] * 0.5 + 0.5, 0.0, 1.0)
        softbox = np.clip((rvec[:, 1:2] - 0.35) * 2.5, 0.0, 1.0) ** 2
        refl = np.array([[0.09, 0.13, 0.19]], dtype=np.float32) * (0.45 + 0.75 * env)
        refl += np.array([[0.85, 0.90, 0.98]], dtype=np.float32) * (1.25 * softbox)
        base = np.array([[0.015, 0.022, 0.032]], dtype=np.float32)
        return base * (1.0 - fres) + refl * fres
    r = np.clip(rough[:, None], 0.14, 0.96)
    m = np.clip(metal[:, None], 0.0, 1.0)
    occ = np.clip(ao[:, None], 0.25, 1.0)
    f0 = 0.04 * (1.0 - m) + albedo * m
    diff_col = albedo * (1.0 - m)
    # Hemisphere studio IBL + subtle softbox reflection
    up_w = np.clip(n[:, 1:2] * 0.5 + 0.5, 0.0, 1.0)
    sky = np.array([[0.36, 0.42, 0.52]], dtype=np.float32)
    gnd = np.array([[0.12, 0.14, 0.18]], dtype=np.float32)
    ambient = diff_col * (gnd * (1.0 - up_w) + sky * up_w) * occ * 0.92
    # Environment specular bounce (overhead softbox strip + horizon band)
    rvec = 2.0 * ndotv * n - v
    soft_band = np.clip((rvec[:, 1:2] - 0.15) * 1.9, 0.0, 1.0) ** (2.0 / np.maximum(r, 0.25))
    horiz_band = np.exp(-((rvec[:, 1:2] + 0.02) * 5.0) ** 2) * 0.28
    env_spec = f0 * (1.0 - 0.65 * r) * (
        np.array([[0.70, 0.77, 0.88]], dtype=np.float32) * soft_band * 0.65
        + np.array([[0.32, 0.36, 0.42]], dtype=np.float32) * horiz_band
    ) * occ
    lights = [
        # Main front-upper studio key softbox (warm neutral)
        (np.array([0.48, 0.72, 0.50], dtype=np.float32), np.array([2.15, 2.08, 1.98], dtype=np.float32)),
        # Cool port/front-left fill so left cheatline & lower belly read clearly
        (np.array([-0.55, 0.22, 0.80], dtype=np.float32), np.array([0.78, 0.88, 1.04], dtype=np.float32)),
        # Rear-top crisp rim highlight along fuselage spine & T-tail leading edge
        (np.array([-0.35, 0.62, -0.70], dtype=np.float32), np.array([1.25, 1.32, 1.45], dtype=np.float32)),
        # Soft floor bounce upward so undercarriage bays and belly aren't crushed black
        (np.array([0.10, -0.95, 0.30], dtype=np.float32), np.array([0.34, 0.37, 0.42], dtype=np.float32)),
    ]
    total = ambient + env_spec
    a2 = (r * r) ** 2
    for ldir, lcol in lights:
        ld = ldir / np.linalg.norm(ldir)
        ndotl = np.clip(np.sum(n * ld[None, :], axis=1, keepdims=True), 0.0, 1.0)
        mask = ndotl[:, 0] > 0.0
        if not np.any(mask):
            continue
        h = ld[None, :] + v[mask]
        h = h / np.maximum(np.linalg.norm(h, axis=1, keepdims=True), 1e-6)
        ndoth = np.clip(np.sum(n[mask] * h, axis=1, keepdims=True), 0.0, 1.0)
        vdoth = np.clip(np.sum(v[mask] * h, axis=1, keepdims=True), 0.0, 1.0)
        # GGX NDF
        denom = (ndoth * ndoth) * (a2[mask] - 1.0) + 1.0
        D = a2[mask] / (math.pi * denom * denom + 1e-6)
        F = f0[mask] + (1.0 - f0[mask]) * np.power(1.0 - vdoth, 5.0)
        k = ((r[mask] + 1.0) ** 2) / 8.0
        G_v = ndotv[mask] / (ndotv[mask] * (1.0 - k) + k)
        G_l = ndotl[mask] / (ndotl[mask] * (1.0 - k) + k)
        spec = (D * F * G_v * G_l) / (4.0 * ndotv[mask] * ndotl[mask] + 1e-4)
        kD = (1.0 - F) * (1.0 - m[mask])
        total[mask] += (kD * diff_col[mask] / math.pi + spec) * lcol[None, :] * ndotl[mask]
    return total
def rasterize_scene(
    batches: List[dict],
    tex_loader: LiveryTextures,
    eye: np.ndarray,
    target: np.ndarray,
    fov_y_deg: float,
    width: int,
    height: int,
) -> Tuple[np.ndarray, np.ndarray]:
    # Render aircraft into linear HDR buffer (H, W, 3) + coverage alpha (H, W).
    view_m = look_at_matrix(eye, target)
    fb = np.zeros((height, width, 3), dtype=np.float32)
    zbuf = np.full((height, width), 1e9, dtype=np.float32)
    cov = np.zeros((height, width), dtype=np.uint8)
    # Render opaque/mask batches first, then glass last
    ordered = sorted(batches, key=lambda b: 1 if b["alphaMode"] == "BLEND" else 0)
    for b in ordered:
        is_glass = b["name"] == "TU_GLASS"
        bc_tex = None if is_glass else tex_loader.load_raw(b["bc_uri"])
        mr_tex = None if is_glass else tex_loader.load_raw(b["mr_uri"])
        use_alpha_mask = (b["alphaMode"] == "MASK") and (bc_tex is not None)
        cutoff = b["alphaCutoff"]
        pos = b["pos"]
        nrm = b["nrm"]
        uv = b["uv"]
        sx, sy, inv_z, depth = project_vertices(pos, view_m, width, height, fov_y_deg)
        # Keep triangles in front of camera
        valid = np.all(depth > 0.5, axis=1)
        # Signed 2x screen area; TU154_LOD0.gltf triangles have inward winding ((v1-v0)x(v2-v0) . nrm < 0), so front-facing triangles have area2 > 0 in (sx-right, sy-down) screen space.
        x0, y0 = sx[:, 0], sy[:, 0]
        x1, y1 = sx[:, 1], sy[:, 1]
        x2, y2 = sx[:, 2], sy[:, 2]
        area2 = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
        valid &= (area2 > 1e-3)
        # Compute clamped pixel bounding boxes
        xmin = np.maximum(0, np.floor(np.minimum(x0, np.minimum(x1, x2))).astype(np.int32))
        xmax = np.minimum(width - 1, np.ceil(np.maximum(x0, np.maximum(x1, x2))).astype(np.int32))
        ymin = np.maximum(0, np.floor(np.minimum(y0, np.minimum(y1, y2))).astype(np.int32))
        ymax = np.minimum(height - 1, np.ceil(np.maximum(y0, np.maximum(y1, y2))).astype(np.int32))
        valid &= (xmin <= xmax) & (ymin <= ymax)
        idxs = np.nonzero(valid)[0]
        for ti in idxs:
            bx0, bx1, by0, by1 = int(xmin[ti]), int(xmax[ti]), int(ymin[ti]), int(ymax[ti])
            a2 = float(area2[ti])
            inv_a2 = 1.0 / a2
            px = np.arange(bx0, bx1 + 1, dtype=np.float32) + 0.5
            py = np.arange(by0, by1 + 1, dtype=np.float32) + 0.5
            gx, gy = np.meshgrid(px, py)
            # Edge functions normalized by area2 (note area2 < 0, so negative edge / area2 >= 0)
            w0 = ((x1[ti] - gx) * (y2[ti] - gy) - (y1[ti] - gy) * (x2[ti] - gx)) * inv_a2
            w1 = ((x2[ti] - gx) * (y0[ti] - gy) - (y2[ti] - gy) * (x0[ti] - gx)) * inv_a2
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
            if not np.any(inside):
                continue
            ry, rx = np.nonzero(inside)
            py_i = by0 + ry
            px_i = bx0 + rx
            bw0 = w0[ry, rx]
            bw1 = w1[ry, rx]
            bw2 = w2[ry, rx]
            iz0, iz1, iz2 = inv_z[ti, 0], inv_z[ti, 1], inv_z[ti, 2]
            iz = bw0 * iz0 + bw1 * iz1 + bw2 * iz2
            z = 1.0 / iz
            zpass = z < zbuf[py_i, px_i]
            if not np.any(zpass):
                continue
            py_i = py_i[zpass]
            px_i = px_i[zpass]
            bw0 = (bw0[zpass] * iz0) * z[zpass]
            bw1 = (bw1[zpass] * iz1) * z[zpass]
            bw2 = (bw2[zpass] * iz2) * z[zpass]
            pz = z[zpass]
            # UV interpolation
            puv = bw0[:, None] * uv[ti, 0] + bw1[:, None] * uv[ti, 1] + bw2[:, None] * uv[ti, 2]
            if bc_tex is not None:
                albedo, alpha = sample_tex_bilinear(bc_tex, puv[:, 0], puv[:, 1], is_srgb=True)
                if use_alpha_mask:
                    amask = alpha >= cutoff
                    if not np.any(amask):
                        continue
                    py_i = py_i[amask]
                    px_i = px_i[amask]
                    bw0 = bw0[amask]
                    bw1 = bw1[amask]
                    bw2 = bw2[amask]
                    pz = pz[amask]
                    puv = puv[amask]
                    albedo = albedo[amask]
            else:
                albedo = np.full((len(pz), 3), 0.85, dtype=np.float32)
            pnrm = bw0[:, None] * nrm[ti, 0] + bw1[:, None] * nrm[ti, 1] + bw2[:, None] * nrm[ti, 2]
            pwpos = bw0[:, None] * pos[ti, 0] + bw1[:, None] * pos[ti, 1] + bw2[:, None] * pos[ti, 2]
            if mr_tex is not None:
                comp, _ = sample_tex_bilinear(mr_tex, puv[:, 0], puv[:, 1], is_srgb=False)
                ao = comp[:, 0]
                rough = np.maximum(comp[:, 1], 0.16)
                metal = comp[:, 2]
            else:
                ao = np.ones(len(pz), dtype=np.float32)
                rough = np.full(len(pz), 0.35, dtype=np.float32)
                metal = np.zeros(len(pz), dtype=np.float32)
            col = shade_pbr_studio(albedo, pnrm, pwpos, eye, ao, rough, metal, is_glass=is_glass)
            if is_glass:
                # Blend glass semi-opaquely over whatever interior or dark backing exists
                fb[py_i, px_i] = fb[py_i, px_i] * 0.18 + col * 0.82
                zbuf[py_i, px_i] = np.minimum(zbuf[py_i, px_i], pz)
                cov[py_i, px_i] = 1
            else:
                fb[py_i, px_i] = col
                zbuf[py_i, px_i] = pz
                cov[py_i, px_i] = 1
    return fb, cov
def aces_tonemap_srgb(hdr: np.ndarray) -> np.ndarray:
    x = np.maximum(hdr * 1.05, 0.0)
    a, b, c, d, e = 2.51, 0.03, 2.43, 0.59, 0.14
    mapped = np.clip((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0)
    return np.power(mapped, 1.0 / 2.2)
def make_studio_backdrop(w: int, h: int, floor_y_frac: float) -> Image.Image:
    # Create MSFS 2024 dark slate hangar studio background with floor horizon & radial spotlight.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx / w - 0.5) * 2.0
    ny = (yy / h - floor_y_frac)
    # Upper studio backdrop: deep slate navy-charcoal with soft centered radial glow
    cx, cy = (xx / w - 0.50), (yy / h - 0.42)
    spot = np.exp(-(cx * cx * 2.4 + cy * cy * 5.2))
    vign = 1.0 - 0.36 * (nx * nx * 0.45 + ((yy / h - 0.5) * 2.0) ** 2 * 0.35)
    vign = np.clip(vign, 0.55, 1.0)
    wall = np.zeros((h, w, 3), dtype=np.float32)
    wall[..., 0] = (0.075 + 0.135 * spot) * vign
    wall[..., 1] = (0.094 + 0.165 * spot) * vign
    wall[..., 2] = (0.125 + 0.215 * spot) * vign
    # Subtle polished hangar floor below horizon
    horizon = np.clip(1.0 - np.abs(ny) * 28.0, 0.0, 1.0) * 0.045
    is_floor = np.clip(ny * 45.0, 0.0, 1.0)
    floor_spot = np.exp(-((xx / w - 0.50) ** 2 * 2.8 + (ny - 0.08) ** 2 * 18.0))
    floor_col = np.zeros((h, w, 3), dtype=np.float32)
    floor_col[..., 0] = (0.068 + 0.145 * floor_spot) * vign
    floor_col[..., 1] = (0.080 + 0.165 * floor_spot) * vign
    floor_col[..., 2] = (0.102 + 0.195 * floor_spot) * vign
    bg = wall * (1.0 - is_floor[..., None]) + floor_col * is_floor[..., None]
    bg += np.array([0.55, 0.65, 0.80], dtype=np.float32)[None, None, :] * horizon[..., None]
    return Image.fromarray((np.clip(bg, 0.0, 1.0) * 255.0).astype(np.uint8), mode="RGB")
def project_floor_shadow(
    w: int,
    h: int,
    eye: np.ndarray,
    target: np.ndarray,
    fov_y_deg: float,
    ground_y: float,
    alpha_scale: float = 1.0,
) -> Image.Image:
    # Soft contact shadow ellipses projected from 3D aircraft ground footprint onto studio floor.
    view_m = look_at_matrix(eye, target)
    f = 1.0 / math.tan(math.radians(fov_y_deg) * 0.5)
    aspect = w / float(h)
    def world_to_px(pt: np.ndarray) -> Tuple[float, float]:
        c = view_m[:3, :3] @ pt + view_m[:3, 3]
        d = max(-c[2], 0.1)
        sx = (c[0] * (f / aspect) / d * 0.5 + 0.5) * w
        sy = (0.5 - c[1] * f / d * 0.5) * h
        return sx, sy
    # Approximate 3D gear & fuselage ground contact projections in world space (Y=ground_y) Coordinates derived from Tu-154M gear stance: nose +17m, mains -2.2m +/-5.7m, wings +/-18m
    blobs = [
        (np.array([0.0, ground_y, 1.5]), 20.5, 4.5, 0.28),  # Soft fuselage ambient under-shadow
        (np.array([0.0, ground_y, 16.9]), 1.6, 1.2, 0.55),  # Nose gear contact shadow
        (np.array([5.75, ground_y, -2.2]), 2.4, 1.6, 0.62),  # Left 6-wheel main bogie
        (np.array([-5.75, ground_y, -2.2]), 2.4, 1.6, 0.62),  # Right 6-wheel main bogie
    ]
    sh = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(sh)
    for center, r_z, r_x, strength in blobs:
        cx, cy = world_to_px(center)
        px_fwd, py_fwd = world_to_px(center + np.array([0.0, 0.0, r_z]))
        px_side, py_side = world_to_px(center + np.array([r_x, 0.0, 0.0]))
        rx = max(abs(px_fwd - cx), abs(px_side - cx), 10.0)
        ry = max(abs(py_fwd - cy), abs(py_side - cy) * 0.65, 4.0)
        val = int(np.clip(strength * alpha_scale * 255.0, 0, 255))
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=val)
    return sh.filter(ImageFilter.GaussianBlur(radius=max(w * 0.009, 5)))
def render_view(
    batches: List[dict],
    tex_loader: LiveryTextures,
    eye: np.ndarray,
    target: np.ndarray,
    fov_y_deg: float,
    out_w: int,
    out_h: int,
    ground_y: float,
    transparent: bool,
    floor_reflection: bool = False,
) -> Image.Image:
    ss = 2
    rw, rh = out_w * ss, out_h * ss
    hdr, cov = rasterize_scene(batches, tex_loader, eye, target, fov_y_deg, rw, rh)
    rgb = (aces_tonemap_srgb(hdr) * 255.0).astype(np.uint8)
    alpha = (cov * 255).astype(np.uint8)
    fg_rgba = Image.fromarray(np.dstack([rgb, alpha]), mode="RGBA").resize((out_w, out_h), Image.Resampling.LANCZOS)
    # Subtle contact shadow projected at target studio floor
    sh_alpha = project_floor_shadow(
        out_w, out_h, eye, target, fov_y_deg, ground_y, alpha_scale=0.82 if not transparent else 0.55
    )
    sh_layer = Image.new("RGBA", (out_w, out_h), (6, 8, 12, 0))
    sh_layer.putalpha(sh_alpha)
    if transparent:
        canvas = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
        canvas = Image.alpha_composite(canvas, sh_layer)
        canvas = Image.alpha_composite(canvas, fg_rgba)
        return canvas
    # Opaque studio card: compute floor horizon slightly below main gear height
    view_m = look_at_matrix(eye, target)
    f = 1.0 / math.tan(math.radians(fov_y_deg) * 0.5)
    c = view_m[:3, :3] @ np.array([0.0, ground_y, -2.2]) + view_m[:3, 3]
    floor_y_frac = float(np.clip(0.5 - (c[1] * f / max(-c[2], 0.1)) * 0.5 - 0.04, 0.55, 0.78))
    bg = make_studio_backdrop(out_w, out_h, floor_y_frac).convert("RGBA")
    if floor_reflection:
        # Soft upside-down studio floor reflection beneath lowest tires Find bottom-most opaque pixel row in fg_rgba
        arr_a = np.asarray(fg_rgba)[..., 3]
        ys = np.nonzero(arr_a > 20)[0]
        if len(ys) > 0:
            tire_y = int(ys.max())
            refl = fg_rgba.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            refl_h = out_h
            # Shift flipped image so reflection meets tire bottom cleanly
            dy = (2 * tire_y) - out_h
            shifted = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
            shifted.paste(refl, (0, dy))
            shifted = shifted.filter(ImageFilter.GaussianBlur(radius=3.2))
            r_arr = np.asarray(shifted).astype(np.float32)
            # Fade reflection rapidly with distance below tire_y
            gy = np.arange(out_h, dtype=np.float32)[:, None]
            fade = np.clip(1.0 - (gy - tire_y) / 62.0, 0.0, 1.0) * (gy >= tire_y - 2)
            r_arr[..., 3] *= fade * 0.22
            bg = Image.alpha_composite(bg, Image.fromarray(r_arr.astype(np.uint8), mode="RGBA"))
    bg = Image.alpha_composite(bg, sh_layer)
    bg = Image.alpha_composite(bg, fg_rgba)
    return bg.convert("RGB")
def auto_frame_view(
    batches: List[dict],
    eye: np.ndarray,
    target: np.ndarray,
    fov_y_deg: float,
    out_w: int,
    out_h: int,
    margin_l: float,
    margin_r: float,
    margin_t: float,
    margin_b: float,
) -> Tuple[np.ndarray, np.ndarray, float]:
    # Solve exact perspective camera distance & target so projected 3D vertices fit exact pixel margins.
    pts = np.concatenate([b["pos"].reshape(-1, 3) for b in batches], axis=0)
    if len(pts) > 30000:
        pts = pts[:: len(pts) // 30000]
    dir_v = eye - target
    dir_v = dir_v / np.linalg.norm(dir_v)
    up = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    f_vec = -dir_v
    right = np.cross(f_vec, up)
    right = right / np.linalg.norm(right)
    cam_up = np.cross(right, f_vec)
    tan_y = math.tan(math.radians(fov_y_deg) * 0.5)
    aspect = out_w / float(out_h)
    tan_x = tan_y * aspect
    # Desired NDC spans: x in [-1 + 2*ml, 1 - 2*mr], y in [-1 + 2*mb, 1 - 2*mt]
    ndc_xmin, ndc_xmax = -1.0 + 2.0 * margin_l, 1.0 - 2.0 * margin_r
    ndc_ymin, ndc_ymax = -1.0 + 2.0 * margin_b, 1.0 - 2.0 * margin_t
    ndc_cx = 0.5 * (ndc_xmin + ndc_xmax)
    ndc_cy = 0.5 * (ndc_ymin + ndc_ymax)
    half_ndc_x = 0.5 * (ndc_xmax - ndc_xmin)
    half_ndc_y = 0.5 * (ndc_ymax - ndc_ymin)
    cur_tgt = pts.mean(axis=0).astype(np.float64)
    pc = pts - cur_tgt[None, :]
    span_x = 0.5 * ((pc @ right).max() - (pc @ right).min())
    span_y = 0.5 * ((pc @ cam_up).max() - (pc @ cam_up).min())
    dist = max(span_x / (tan_x * half_ndc_x), span_y / (tan_y * half_ndc_y))
    # Iterative perspective fit so near/far perspective vertices land inside exact margins
    for _ in range(5):
        cur_eye = cur_tgt + dir_v * dist
        pc = pts - cur_eye[None, :]
        rx = pc @ right
        ry = pc @ cam_up
        rz = pc @ f_vec  # depth ahead of camera along view ray (>0)
        rz = np.maximum(rz, 1.0)
        nx = rx / (rz * tan_x)
        ny = ry / (rz * tan_y)
        cur_cx = 0.5 * (nx.min() + nx.max())
        cur_cy = 0.5 * (ny.min() + ny.max())
        cur_hx = 0.5 * (nx.max() - nx.min())
        cur_hy = 0.5 * (ny.max() - ny.min())
        scale = max(cur_hx / half_ndc_x, cur_hy / half_ndc_y)
        cur_tgt = cur_tgt + right * ((cur_cx - ndc_cx) * dist * tan_x) + cam_up * ((cur_cy - ndc_cy) * dist * tan_y)
        dist = max(dist * scale, 10.0)
    cur_eye = cur_tgt + dir_v * dist
    return cur_eye, cur_tgt, fov_y_deg
def build_contact_sheet(card_paths: List[Tuple[str, str, str]], out_path: str) -> None:
    cols, rows = 3, 2
    cw, ch = 720, 344
    pad = 24
    hdr = 74
    sheet = Image.new("RGB", (cols * cw + (cols + 1) * pad, hdr + rows * (ch + 44) + pad), (16, 20, 28))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    draw.text((pad, 24), "Tu-154M MSFS 2024 Studio Livery Thumbnails (720x344 preview)", fill=(228, 234, 244), font=font)
    for idx, (liv_id, label, img_path) in enumerate(card_paths):
        r, c = divmod(idx, cols)
        x = pad + c * (cw + pad)
        y = hdr + r * (ch + 44)
        im = Image.open(img_path)
        sheet.paste(im, (x, y))
        # Simulate MSFS bottom blue label strip indicator in contact sheet?
        draw.rectangle([x, y + ch, x + cw, y + ch + 32], fill=(32, 82, 165))
        draw.text((x + 12, y + ch + 10), f"{label} ({liv_id})", fill=(245, 248, 255), font=font)
    sheet.save(out_path)
def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="Comma-separated livery ids (white,poland,...)")
    ap.add_argument("--preview-dir", default="", help="Optional dir for contact sheet preview")
    args = ap.parse_args()
    t0 = time.time()
    gltf = json.load(open(GLTF_PATH, "r", encoding="utf-8"))
    with open(BIN_PATH, "rb") as f:
        bin_bytes = f.read()
    batches, (bmin, bmax) = build_posed_geometry(gltf, bin_bytes)
    print(f"Posed geometry: {len(batches)} material batches, bounds min={np.round(bmin, 3)}, max={np.round(bmax, 3)}")
    ground_y = float(bmin[1])
    # Load all liveries
    livs: List[Tuple[str, str, str]] = [("white", "Factory White (RA-85600)", WHITE_THUMB_OUT)]
    extra = json.load(open(LIV_JSON, "r", encoding="utf-8"))
    for entry in extra:
        lid = entry["id"]
        livs.append((lid, entry["name"], os.path.join(ROOT, "port", "msfs", "liveries_src", lid, "thumbnail_msfs")))
    only_set = {s.strip() for s in args.only.split(",") if s.strip()} if args.only else None
    if only_set:
        livs = [x for x in livs if x[0] in only_set]
    # Calibrate camera rigs cleanly on posed aircraft geometry Hero 3/4 direction: front-left (+X, +Z), slightly elevated studio eye-level
    hero_dir = np.array([34.0, 6.8, 39.0], dtype=np.float64)
    hero_dir /= np.linalg.norm(hero_dir)
    base_center = 0.5 * (bmin + bmax)
    card_eye, card_tgt, card_fov = auto_frame_view(
        batches, base_center + hero_dir * 60.0, base_center, 31.0, 720, 344,
        margin_l=0.045, margin_r=0.045, margin_t=0.075, margin_b=0.18,
    )
    btn_eye, btn_tgt, btn_fov = auto_frame_view(
        batches, base_center + hero_dir * 60.0, base_center, 27.0, 830, 260,
        margin_l=0.04, margin_r=0.04, margin_t=0.05, margin_b=0.08,
    )
    side_dir = np.array([1.0, 0.025, 0.0], dtype=np.float64)
    side_dir /= np.linalg.norm(side_dir)
    side_eye, side_tgt, side_fov = auto_frame_view(
        batches, base_center + side_dir * 120.0, base_center, 15.0, 930, 340,
        margin_l=0.035, margin_r=0.035, margin_t=0.06, margin_b=0.10,
    )
    rendered_cards: List[Tuple[str, str, str]] = []
    for lid, label, out_dir in livs:
        tl0 = time.time()
        os.makedirs(out_dir, exist_ok=True)
        loader = LiveryTextures(lid)
        p_card = os.path.join(out_dir, "thumbnail.png")
        p_btn = os.path.join(out_dir, "thumbnail_button.png")
        p_side = os.path.join(out_dir, "thumbnail_side.png")
        render_view(batches, loader, card_eye, card_tgt, card_fov, 720, 344, ground_y, transparent=False, floor_reflection=True).save(p_card)
        render_view(batches, loader, btn_eye, btn_tgt, btn_fov, 830, 260, ground_y, transparent=True, floor_reflection=False).save(p_btn)
        render_view(batches, loader, side_eye, side_tgt, side_fov, 930, 340, ground_y, transparent=True, floor_reflection=False).save(p_side)
        rendered_cards.append((lid, label, p_card))
        print(f"  [{lid}] rendered 3 thumbnails in {time.time() - tl0:.1f}s -> {out_dir}")
    if args.preview_dir and len(rendered_cards) > 1:
        os.makedirs(args.preview_dir, exist_ok=True)
        cs_path = os.path.join(args.preview_dir, "tu154_thumbnails_contact.png")
        build_contact_sheet(rendered_cards, cs_path)
        print(f"Contact sheet saved -> {cs_path}")
    print(f"Done in {time.time() - t0:.1f}s")
if __name__ == "__main__":
    main()
