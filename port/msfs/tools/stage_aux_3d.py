# Stages Felis' exterior protective covers & wheel chocks (aux_stuff.obj + aux_stuff.png) into port/msfs/stage/aux/ for clean-room injection into TU154_LOD0.gltf/.bin (GPL-3).
import json
import os
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
SRC_DIR = os.path.join(ROOT, "felis_ce", "objects")
OUT_DIR = os.path.join(ROOT, "port", "msfs", "stage", "aux")
VERT = np.dtype([
    ("p", "<f4", 3),
    ("t", "i1", 4),
    ("n", "i1", 4),
    ("uv0", "<u2", 2),
    ("uv1", "<u2", 2),
    ("c", "<u2", 4),
])
def parse_obj8(path):
    verts = []
    indices = []
    with open(path, "r", encoding="latin-1") as f:
        for line in f:
            s = line.strip()
            if not s:
                continue
            p = s.split()
            if p[0] == "VT":
                verts.append([float(x) for x in p[1:9]])
            elif p[0] in ("IDX10", "IDX"):
                indices.extend(int(x) for x in p[1:])
    assert len(verts) > 0 and len(indices) % 3 == 0, f"Invalid OBJ8 geometry in {path}"
    return np.asarray(verts, np.float32), np.asarray(indices, np.uint32)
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
def write_raw_rgb(src_png, dst_raw):
    im = Image.open(src_png).convert("RGB")
    w, h = im.size
    header = f"{w} {h} 3\n".encode("ascii")
    with open(dst_raw, "wb") as f:
        f.write(header)
        f.write(im.tobytes())
    return w, h
def split_tris_by_centroid(ov, idx_slice, xp_offset, pred):
    tris = idx_slice.reshape(-1, 3)
    p = ov[tris, 0:3] + np.asarray(xp_offset, dtype=np.float32)
    c = p.mean(axis=1)
    gx, gy, gz = -c[:, 0], c[:, 1], -c[:, 2]
    mask = pred(gx, gy, gz)
    return tris[mask].reshape(-1)
def build_submesh(name, ov, parts, extra=None):
    # Build a compact MSFS VTX v2 submesh with centered pivot from (indices, xp_offset) parts.
    sub_verts = []
    sub_indices = []
    vert_offset = 0
    for idx_slice, xp_offset in parts:
        assert len(idx_slice) > 0, f"{name}: empty triangle slice"
        uniq, inv = np.unique(idx_slice, return_inverse=True)
        v_part = ov[uniq].copy()
        v_part[:, 0:3] += np.asarray(xp_offset, dtype=np.float32)
        sub_verts.append(v_part)
        sub_indices.append(inv.astype(np.uint32) + vert_offset)
        vert_offset += len(v_part)
    sv = np.vstack(sub_verts)
    si = np.concatenate(sub_indices)
    assert len(sv) <= 65535, f"{name}: vertex count {len(sv)} exceeds uint16 range"
    assert int(si.max()) < len(sv), f"{name}: index out of range"
    xp, xn, xu = sv[:, 0:3], sv[:, 3:6], sv[:, 6:8]
    gp = np.c_[-xp[:, 0], xp[:, 1], -xp[:, 2]].astype(np.float32)
    gn = np.c_[-xn[:, 0], xn[:, 1], -xn[:, 2]].astype(np.float32)
    nlen = np.linalg.norm(gn, axis=1, keepdims=True)
    gn = gn / np.maximum(nlen, 1e-9)
    assert np.all(np.isfinite(gp)) and np.all(np.isfinite(gn)) and (nlen.min() > 0.5), f"{name}: invalid geometry"
    pivot = ((gp.min(0) + gp.max(0)) * 0.5).astype(np.float32)
    gp_local = (gp - pivot).astype(np.float32)
    guv = np.c_[xu[:, 0], 1.0 - xu[:, 1]].astype(np.float32)
    tris = si.reshape(-1, 3)
    fn = np.cross(gp_local[tris[:, 1]] - gp_local[tris[:, 0]], gp_local[tris[:, 2]] - gp_local[tris[:, 0]])
    na = gn[tris[:, 0]] + gn[tris[:, 1]] + gn[tris[:, 2]]
    cw_count = int(((fn * na).sum(1) < 0).sum())
    assert cw_count == len(tris), f"{name}: unexpected winding {cw_count}/{len(tris)} CW"
    gt, tsign = compute_tangents(gp_local, gn, guv, tris)
    assert np.all(np.isfinite(gt)), f"{name}: non-finite tangents"
    v = np.zeros(len(gp_local), VERT)
    v["p"] = gp_local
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
        "name": name,
        "vertexCount": int(len(v)),
        "indexCount": int(len(si)),
        "primitiveCount": int(len(si) // 3),
        "min": [float(x) for x in gp_local.min(0)],
        "max": [float(x) for x in gp_local.max(0)],
        "pivot": [float(x) for x in pivot],
        "uvLength": uvl,
    }
    if extra:
        meta.update(extra)
    return meta, vbytes, ibytes
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    ov, oi = parse_obj8(os.path.join(SRC_DIR, "aux_stuff.obj"))
    assert len(oi) == 32652, f"unexpected aux_stuff index count: {len(oi)}"
    # Groups & parked X-Plane coordinates from aux_stuff.obj, split by local position for MSFS 2024 walkaround
    eng_off = (0.2038, -1.4599, 6.5652)
    eng_slice = oi[4176:16848]
    sens_slice = oi[16848:32652]
    specs = [
        ("EX_GEAR_BLOCKS_L", [(oi[2088:4176], (-6.0610, -5.6640, 1.9735))],
         {"lvar": "TU_anim_gear_blocks", "partId": "Cover_Chocks", "tooltip": "Remove Wheel Chocks (Left)"}),
        ("EX_GEAR_BLOCKS_R", [(oi[0:2088], (6.0610, -5.6640, 1.9735))],
         {"lvar": "TU_anim_gear_blocks", "partId": "Cover_Chocks", "tooltip": "Remove Wheel Chocks (Right)"}),
        ("EX_ENGINE_CAPS_L", [(split_tris_by_centroid(ov, eng_slice, eng_off, lambda cx, cy, cz: cx > 1.0), eng_off)],
         {"lvar": "TU_anim_engine_caps", "partId": "Cover_Engine", "tooltip": "Remove Engine Covers (#1 Left)"}),
        ("EX_ENGINE_CAPS_C", [(split_tris_by_centroid(ov, eng_slice, eng_off, lambda cx, cy, cz: (cx >= -1.0) & (cx <= 1.0)), eng_off)],
         {"lvar": "TU_anim_engine_caps", "partId": "Cover_Engine", "tooltip": "Remove Engine Covers (#2 Center)"}),
        ("EX_ENGINE_CAPS_R", [(split_tris_by_centroid(ov, eng_slice, eng_off, lambda cx, cy, cz: cx < -1.0), eng_off)],
         {"lvar": "TU_anim_engine_caps", "partId": "Cover_Engine", "tooltip": "Remove Engine Covers (#3 Right)"}),
        ("EX_SENSORS_CAPS_NOSE_L", [(split_tris_by_centroid(ov, sens_slice, (0.0, 0.0, 0.0), lambda cx, cy, cz: (cz > 12.0) & (cx >= 0.0)), (0.0, 0.0, 0.0))],
         {"lvar": "TU_anim_sensors_caps", "partId": "Cover_Pitot", "tooltip": "Remove Pitot & Sensor Covers (Nose Left)"}),
        ("EX_SENSORS_CAPS_NOSE_R", [(split_tris_by_centroid(ov, sens_slice, (0.0, 0.0, 0.0), lambda cx, cy, cz: (cz > 12.0) & (cx < 0.0)), (0.0, 0.0, 0.0))],
         {"lvar": "TU_anim_sensors_caps", "partId": "Cover_Pitot", "tooltip": "Remove Pitot & Sensor Covers (Nose Right)"}),
        ("EX_SENSORS_CAPS_AFT_L", [(split_tris_by_centroid(ov, sens_slice, (0.0, 0.0, 0.0), lambda cx, cy, cz: (cz <= 12.0) & (cx >= 0.0)), (0.0, 0.0, 0.0))],
         {"lvar": "TU_anim_sensors_caps", "partId": "Cover_Pitot", "tooltip": "Remove Fuselage Sensor Covers (Left)"}),
        ("EX_SENSORS_CAPS_AFT_R", [(split_tris_by_centroid(ov, sens_slice, (0.0, 0.0, 0.0), lambda cx, cy, cz: (cz <= 12.0) & (cx < 0.0)), (0.0, 0.0, 0.0))],
         {"lvar": "TU_anim_sensors_caps", "partId": "Cover_Pitot", "tooltip": "Remove Fuselage Sensor Covers (Right)"}),
    ]
    total_split = sum(len(part[0]) for _, parts, _ in specs for part in parts)
    assert total_split == len(oi), f"split lost/duplicated indices: {total_split} != {len(oi)}"
    chunks = []
    metas = []
    cur_off = 0
    for name, parts, extra in specs:
        meta, vbytes, ibytes = build_submesh(name, ov, parts, extra=extra)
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
    with open(os.path.join(OUT_DIR, "aux_meshes.bin"), "wb") as f:
        for ch in chunks:
            f.write(ch)
    with open(os.path.join(OUT_DIR, "aux_meshes.json"), "w", encoding="utf-8") as f:
        json.dump(metas, f, indent=2)
    albd_sz = write_raw_rgb(os.path.join(SRC_DIR, "aux_stuff.png"), os.path.join(OUT_DIR, "TU154_AUX_STUFF_ALBD.raw"))
    summary = ", ".join(f"{m['name']}={m['vertexCount']}v/{m['primitiveCount']}t" for m in metas)
    print(f"staged aux_stuff: {summary}, albd {albd_sz}")
if __name__ == "__main__":
    main()
