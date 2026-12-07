# Stages Felis' 4 exterior ground servicing vehicles (ground.obj + ground.png + ground_lit.png) in their docked parked pose into port/msfs/stage/ground/ for injection into TU154_LOD0.gltf/.bin (GPL-3).
import json
import math
import os
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
SRC_DIR = os.path.join(ROOT, "felis_ce", "objects")
OUT_DIR = os.path.join(ROOT, "port", "msfs", "stage", "ground")
# Parked docked animation state (main gear compressed 0.15 m -> main_pos = -2.5)
DOCKED_REFS = {
    "sim/custom/anim/fuel_tanker": 0.0,
    "sim/custom/anim/catering": 0.0,
    "sim/custom/anim/ladder_1": 0.0,
    "sim/custom/anim/ladder_2": 0.0,
    "sim/custom/anim/lg/main_pos_right": -2.5,
    "sim/custom/anim/lg/main_pos_left": -2.5,
    "sim/custom/anim/ground_stuff_angle": 0.0,
    "sim/custom/xap/groundserv/stair/conect_stair": 1.0,
    "sim/custom/xap/groundserv/stair/conect_stair2": 0.0,
    "sim/custom/xap/groundserv/cater/move_to_cater": 0.0,
    "sim/time/total_running_time_sec": 0.0,
    "none": 0.0,
    "no_ref": 0.0,
}
VEHICLES = [
    ("fuel_tanker", "EX_FUEL_TANKER"),
    ("catering", "EX_CATERING"),
    ("ladder_1", "EX_LADDER_1"),
    ("ladder_2", "EX_LADDER_2"),
]
VERT = np.dtype([
    ("p", "<f4", 3),
    ("t", "i1", 4),
    ("n", "i1", 4),
    ("uv0", "<u2", 2),
    ("uv1", "<u2", 2),
    ("c", "<u2", 4),
])
def interp_keys(keys, val):
    keys = sorted(keys, key=lambda x: x[0])
    if val <= keys[0][0]:
        return keys[0][1]
    if val >= keys[-1][0]:
        return keys[-1][1]
    for i in range(len(keys) - 1):
        v0, k0 = keys[i]
        v1, k1 = keys[i + 1]
        if v0 <= val <= v1:
            t = 0.0 if v1 == v0 else (val - v0) / (v1 - v0)
            return k0 + (k1 - k0) * t
    return keys[-1][1]
def rot_mat(axis, deg):
    ax = np.asarray(axis, dtype=np.float64)
    n = float(np.linalg.norm(ax))
    if n < 1e-12 or abs(deg) < 1e-12:
        return np.eye(4)
    x, y, z = ax / n
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    one_c = 1.0 - c
    m = np.eye(4)
    m[0, 0] = x * x * one_c + c
    m[0, 1] = x * y * one_c - z * s
    m[0, 2] = x * z * one_c + y * s
    m[1, 0] = y * x * one_c + z * s
    m[1, 1] = y * y * one_c + c
    m[1, 2] = y * z * one_c - x * s
    m[2, 0] = z * x * one_c - y * s
    m[2, 1] = z * y * one_c + x * s
    m[2, 2] = z * z * one_c + c
    return m
def trans_mat(t):
    m = np.eye(4)
    m[0, 3], m[1, 3], m[2, 3] = t[0], t[1], t[2]
    return m
def parse_ground_obj(path):
    lines = open(path, "r", encoding="latin-1").read().splitlines()
    verts, idx = [], []
    for line in lines:
        s = line.strip()
        if not s:
            continue
        p = s.split()
        if p[0] == "VT":
            verts.append([float(x) for x in p[1:9]])
        elif p[0] in ("IDX", "IDX10"):
            idx.extend(int(x) for x in p[1:])
    ov = np.asarray(verts, np.float32)
    oi = np.asarray(idx, np.uint32)
    stack = []
    cur_m = np.eye(4)
    hidden = False
    veh = None
    groups = {tag: [] for tag, _ in VEHICLES}
    def tag_from_ref(ref):
        for tag, _ in VEHICLES:
            if ref.endswith("/" + tag):
                return tag
        return None
    i = 0
    nlines = len(lines)
    while i < nlines:
        s = lines[i].strip()
        i += 1
        if not s:
            continue
        p = s.split()
        k = p[0]
        if k == "ANIM_begin":
            stack.append((cur_m.copy(), hidden, veh))
        elif k == "ANIM_end":
            cur_m, hidden, veh = stack.pop()
        elif k in ("ANIM_hide", "ANIM_show"):
            v1, v2, ref = float(p[1]), float(p[2]), p[3]
            if veh is None:
                veh = tag_from_ref(ref)
            val = DOCKED_REFS.get(ref, 0.0)
            lo, hi = min(v1, v2), max(v1, v2)
            in_rng = lo <= val <= hi
            if k == "ANIM_hide" and in_rng:
                hidden = True
            elif k == "ANIM_show" and in_rng:
                hidden = False
        elif k == "ANIM_trans":
            t0 = np.array([float(p[1]), float(p[2]), float(p[3])])
            t1 = np.array([float(p[4]), float(p[5]), float(p[6])])
            v0, v1, ref = float(p[7]), float(p[8]), p[9]
            if veh is None:
                veh = tag_from_ref(ref)
            t = interp_keys([(v0, t0), (v1, t1)], DOCKED_REFS.get(ref, 0.0))
            cur_m = cur_m @ trans_mat(t)
        elif k == "ANIM_trans_begin":
            ref = p[1]
            if veh is None:
                veh = tag_from_ref(ref)
            keys = []
            while i < nlines:
                q = lines[i].strip().split()
                i += 1
                if not q:
                    continue
                if q[0] == "ANIM_trans_key":
                    keys.append((float(q[1]), np.array([float(q[2]), float(q[3]), float(q[4])])))
                elif q[0] == "ANIM_trans_end":
                    break
            if keys:
                cur_m = cur_m @ trans_mat(interp_keys(keys, DOCKED_REFS.get(ref, 0.0)))
        elif k == "ANIM_rotate":
            ax = [float(p[1]), float(p[2]), float(p[3])]
            a0, a1, v0, v1, ref = float(p[4]), float(p[5]), float(p[6]), float(p[7]), p[8]
            if veh is None:
                veh = tag_from_ref(ref)
            ang = interp_keys([(v0, a0), (v1, a1)], DOCKED_REFS.get(ref, 0.0))
            cur_m = cur_m @ rot_mat(ax, ang)
        elif k == "ANIM_rotate_begin":
            ax = [float(p[1]), float(p[2]), float(p[3])]
            ref = p[4]
            if veh is None:
                veh = tag_from_ref(ref)
            keys = []
            while i < nlines:
                q = lines[i].strip().split()
                i += 1
                if not q:
                    continue
                if q[0] == "ANIM_rotate_key":
                    keys.append((float(q[1]), float(q[2])))
                elif q[0] == "ANIM_rotate_end":
                    break
            if keys:
                cur_m = cur_m @ rot_mat(ax, interp_keys(keys, DOCKED_REFS.get(ref, 0.0)))
        elif k == "TRIS":
            if not hidden and veh in groups:
                groups[veh].append((int(p[1]), int(p[2]), cur_m.copy()))
    return ov, oi, groups
def compute_tangents(pos, nrm, uv, tris):
    tan = np.zeros_like(pos)
    bit = np.zeros_like(pos)
    p0, p1, p2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    u0, u1, u2 = uv[tris[:, 0]], uv[tris[:, 1]], uv[tris[:, 2]]
    e1 = p1 - p0
    e2 = p2 - p0
    du1 = u1[:, 0] - u0[:, 0]
    dv1 = u1[:, 1] - u0[:, 1]
    du2 = u2[:, 0] - u0[:, 0]
    dv2 = u2[:, 1] - u0[:, 1]
    det = du1 * dv2 - du2 * dv1
    inv = np.divide(1.0, det, out=np.zeros_like(det), where=np.abs(det) > 1e-10)
    t_tri = (e1 * dv2[:, None] - e2 * dv1[:, None]) * inv[:, None]
    b_tri = (e2 * du1[:, None] - e1 * du2[:, None]) * inv[:, None]
    for k in range(3):
        np.add.at(tan, tris[:, k], t_tri)
        np.add.at(bit, tris[:, k], b_tri)
    tan = tan - nrm * (tan * nrm).sum(1, keepdims=True)
    tlen = np.linalg.norm(tan, axis=1, keepdims=True)
    fallback = np.tile(np.array([1.0, 0.0, 0.0], np.float32), (len(pos), 1))
    alt = np.tile(np.array([0.0, 0.0, 1.0], np.float32), (len(pos), 1))
    fb = np.where(np.abs(nrm[:, 0:1]) < 0.9, fallback, alt)
    fb = fb - nrm * (fb * nrm).sum(1, keepdims=True)
    fb /= np.maximum(np.linalg.norm(fb, axis=1, keepdims=True), 1e-9)
    tan = np.where(tlen > 1e-8, tan / np.maximum(tlen, 1e-9), fb)
    sign = np.where((np.cross(nrm, tan) * bit).sum(1) < 0.0, -1.0, 1.0)
    return tan, sign
def build_vehicle_mesh(node_name, ov, oi, blocks):
    pos_parts, nrm_parts, uv_parts, idx_parts = [], [], [], []
    v_off = 0
    for st, cnt, mat in blocks:
        raw_i = oi[st:st + cnt]
        uniq, inv = np.unique(raw_i, return_inverse=True)
        sub = ov[uniq]
        rot = mat[:3, :3]
        p_xp = (sub[:, 0:3] @ rot.T) + mat[:3, 3]
        n_xp = sub[:, 3:6] @ rot.T
        nlen = np.linalg.norm(n_xp, axis=1, keepdims=True)
        n_xp = n_xp / np.maximum(nlen, 1e-9)
        pos_parts.append(p_xp.astype(np.float32))
        nrm_parts.append(n_xp.astype(np.float32))
        uv_parts.append(sub[:, 6:8].astype(np.float32))
        idx_parts.append(inv.astype(np.uint32) + v_off)
        v_off += len(uniq)
    xp = np.vstack(pos_parts)
    xn = np.vstack(nrm_parts)
    xu = np.vstack(uv_parts)
    si = np.concatenate(idx_parts)
    assert len(xp) <= 65535, f"{node_name}: vertex count {len(xp)} exceeds uint16 range"
    assert len(si) % 3 == 0 and int(si.max()) < len(xp), f"{node_name}: invalid index buffer"
    gp = np.c_[-xp[:, 0], xp[:, 1], -xp[:, 2]].astype(np.float32)
    gn = np.c_[-xn[:, 0], xn[:, 1], -xn[:, 2]].astype(np.float32)
    nlen = np.linalg.norm(gn, axis=1, keepdims=True)
    gn = gn / np.maximum(nlen, 1e-9)
    assert np.all(np.isfinite(gp)) and np.all(np.isfinite(gn)) and (nlen.min() > 0.5), f"{node_name}: bad normals/pos"
    guv = np.c_[xu[:, 0], 1.0 - xu[:, 1]].astype(np.float32)
    tris = si.reshape(-1, 3)
    # Fix any inverted-winding triangle so 100% of triangles are CW relative to vertex normals
    fn = np.cross(gp[tris[:, 1]] - gp[tris[:, 0]], gp[tris[:, 2]] - gp[tris[:, 0]])
    na = gn[tris[:, 0]] + gn[tris[:, 1]] + gn[tris[:, 2]]
    flipped = (fn * na).sum(1) > 0
    if flipped.any():
        tris[flipped, 1], tris[flipped, 2] = tris[flipped, 2].copy(), tris[flipped, 1].copy()
        si = tris.reshape(-1)
    fn2 = np.cross(gp[tris[:, 1]] - gp[tris[:, 0]], gp[tris[:, 2]] - gp[tris[:, 0]])
    cw_count = int(((fn2 * na).sum(1) <= 0).sum())
    assert cw_count == len(tris), f"{node_name}: unexpected winding {cw_count}/{len(tris)} CW"
    gt, tsign = compute_tangents(gp, gn, guv, tris)
    assert np.all(np.isfinite(gt)), f"{node_name}: non-finite tangents"
    v = np.zeros(len(gp), VERT)
    v["p"] = gp
    v["t"][:, :3] = np.clip(np.round(gt * 127.0), -127, 127).astype(np.int8)
    v["t"][:, 3] = np.where(tsign < 0.0, 127, -127).astype(np.int8)
    v["n"][:, :3] = np.clip(np.round(gn * 127.0), -127, 127).astype(np.int8)
    v["n"][:, 3] = 127
    uv16 = guv.astype(np.float16).view(np.uint16)
    v["uv0"] = uv16
    v["uv1"] = uv16
    v["c"] = 0x3C00
    vbytes = v.tobytes()
    ibytes = si.astype("<u2").tobytes()
    uvl = float(np.hypot(*(guv.max(0) - guv.min(0))) / 2.0)
    meta = {
        "name": node_name,
        "vertexCount": int(len(v)),
        "indexCount": int(len(si)),
        "primitiveCount": int(len(si) // 3),
        "min": [float(x) for x in gp.min(0)],
        "max": [float(x) for x in gp.max(0)],
        "uvLength": uvl,
    }
    return meta, vbytes, ibytes
def write_raw_rgb(src_png, dst_raw):
    im = Image.open(src_png).convert("RGB")
    w, h = im.size
    with open(dst_raw, "wb") as f:
        f.write(f"{w} {h} 3\n".encode("ascii"))
        f.write(im.tobytes())
    return w, h
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    ov, oi, groups = parse_ground_obj(os.path.join(SRC_DIR, "ground.obj"))
    chunks, metas = [], []
    cur_off = 0
    for tag, node_name in VEHICLES:
        blocks = groups[tag]
        assert len(blocks) > 0, f"No visible geometry found for {tag}"
        meta, vbytes, ibytes = build_vehicle_mesh(node_name, ov, oi, blocks)
        v_pad = b"\x00" * ((4 - (len(vbytes) % 4)) % 4)
        i_off_local = len(vbytes) + len(v_pad)
        block = vbytes + v_pad + ibytes
        blk_pad = b"\x00" * ((4 - (len(block) % 4)) % 4)
        meta["vByteOffset"] = cur_off
        meta["vByteLength"] = len(vbytes)
        meta["iByteOffset"] = cur_off + i_off_local
        meta["iByteLength"] = len(ibytes)
        metas.append(meta)
        chunks.append(block + blk_pad)
        cur_off += len(block) + len(blk_pad)
    with open(os.path.join(OUT_DIR, "ground_meshes.bin"), "wb") as f:
        for ch in chunks:
            f.write(ch)
    with open(os.path.join(OUT_DIR, "ground_meshes.json"), "w", encoding="utf-8") as f:
        json.dump(metas, f, indent=2)
    albd_sz = write_raw_rgb(os.path.join(SRC_DIR, "ground.png"), os.path.join(OUT_DIR, "TU154_GROUND_VEH_ALBD.raw"))
    emis_sz = write_raw_rgb(os.path.join(SRC_DIR, "ground_lit.png"), os.path.join(OUT_DIR, "TU154_GROUND_VEH_EMIS.raw"))
    summary = ", ".join(f"{m['name']}={m['vertexCount']}v/{m['primitiveCount']}t" for m in metas)
    print(f"staged ground_vehicles: {summary}, albd {albd_sz}, emis {emis_sz}")
if __name__ == "__main__":
    main()
