# Stages Felis' exterior Hobart 60 kVA GPU cart (gpu_hobart.obj + gpu_hobart.png + gpu_hobart_LIT.png) into port/msfs/stage/gpu/ for clean-room injection into TU154_LOD0.gltf/.bin (GPL-3).
import json
import os
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
SRC_DIR = os.path.join(ROOT, "felis_ce", "objects")
OUT_DIR = os.path.join(ROOT, "port", "msfs", "stage", "gpu")
# Parked NoseGear vertical compression in flight_model.cfg / tu154_export is +0.15 m relative to gears.obj unloaded
CART_DY = 0.15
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
            if s.startswith("VT "):
                p = s.split()
                verts.append([float(x) for x in p[1:9]])
            elif s.startswith("IDX10 ") or s.startswith("IDX "):
                indices.extend(int(x) for x in s.split()[1:])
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
    inv = np.where(np.abs(det) > 1e-10, 1.0 / det, 0.0)
    t_tri = (e1 * dv2[:, None] - e2 * dv1[:, None]) * inv[:, None]
    b_tri = (e2 * du1[:, None] - e1 * du2[:, None]) * inv[:, None]
    for k in range(3):
        np.add.at(tan, tris[:, k], t_tri)
        np.add.at(bit, tris[:, k], b_tri)
    # Orthonormalize tangent per vertex against normal and pick DirectX bitangent handedness (+1 / -1)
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
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    ov, oi = parse_obj8(os.path.join(SRC_DIR, "gpu_hobart.obj"))
    # Keep power cable (TRIS 0..942) at dy=0 on the belly; duplicate any shared vertices if needed so cart chassis/wheels/exhaust (TRIS 942..) receive CART_DY lift without pulling the belly cable.
    cable_set = set(int(x) for x in oi[:942])
    body_set = set(int(x) for x in oi[942:])
    shared = cable_set & body_set
    if shared:
        remap = {}
        extra = []
        for idx_old in sorted(shared):
            remap[idx_old] = len(ov) + len(extra)
            extra.append(ov[idx_old].copy())
        ov = np.vstack([ov, np.asarray(extra, np.float32)])
        for k in range(942, len(oi)):
            if int(oi[k]) in remap:
                oi[k] = remap[int(oi[k])]
    body_only = sorted(set(int(x) for x in oi[942:]))
    ov[body_only, 1] += CART_DY
    assert len(ov) <= 65535, f"vertex count {len(ov)} exceeds uint16 index range"
    assert int(oi.max()) < len(ov), "index out of range"
    xp, xn, xu = ov[:, 0:3], ov[:, 3:6], ov[:, 6:8]
    gp = np.c_[-xp[:, 0], xp[:, 1], -xp[:, 2]].astype(np.float32)
    gn = np.c_[-xn[:, 0], xn[:, 1], -xn[:, 2]].astype(np.float32)
    nlen = np.linalg.norm(gn, axis=1, keepdims=True)
    gn = gn / np.maximum(nlen, 1e-9)
    assert np.all(np.isfinite(gp)) and np.all(np.isfinite(gn)) and (nlen.min() > 0.5), "invalid positions or normals"
    guv = np.c_[xu[:, 0], 1.0 - xu[:, 1]].astype(np.float32)
    tris = oi.reshape(-1, 3)
    # Verify clockwise winding matches TU154_LOD0.gltf
    fn = np.cross(gp[tris[:, 1]] - gp[tris[:, 0]], gp[tris[:, 2]] - gp[tris[:, 0]])
    na = gn[tris[:, 0]] + gn[tris[:, 1]] + gn[tris[:, 2]]
    cw_count = int(((fn * na).sum(1) < 0).sum())
    assert cw_count == len(tris), f"unexpected winding: {cw_count}/{len(tris)} CW"
    gt, tsign = compute_tangents(gp, gn, guv, tris)
    assert np.all(np.isfinite(gt)), "non-finite tangents"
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
    ibytes = oi.astype("<u2").tobytes()
    pad = b"\x00" * ((4 - (len(vbytes) % 4)) % 4)
    i_off = len(vbytes) + len(pad)
    with open(os.path.join(OUT_DIR, "gpu_mesh.bin"), "wb") as f:
        f.write(vbytes)
        f.write(pad)
        f.write(ibytes)
    uvl = float(np.hypot(*(guv.max(0) - guv.min(0))) / 2.0)
    meta = {
        "vertexCount": int(len(v)),
        "indexCount": int(len(oi)),
        "primitiveCount": int(len(oi) // 3),
        "vByteOffset": 0,
        "vByteLength": int(len(vbytes)),
        "iByteOffset": int(i_off),
        "iByteLength": int(len(ibytes)),
        "min": [float(x) for x in gp.min(0)],
        "max": [float(x) for x in gp.max(0)],
        "uvLength": uvl,
    }
    with open(os.path.join(OUT_DIR, "gpu_mesh.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    albd_sz = write_raw_rgb(os.path.join(SRC_DIR, "gpu_hobart.png"), os.path.join(OUT_DIR, "TU154_GPU_HOBART_ALBD.raw"))
    emis_sz = write_raw_rgb(os.path.join(SRC_DIR, "gpu_hobart_LIT.png"), os.path.join(OUT_DIR, "TU154_GPU_HOBART_EMIS.raw"))
    print(f"staged gpu_hobart: {meta['vertexCount']} verts, {meta['primitiveCount']} tris, albd {albd_sz}, emis {emis_sz}")
if __name__ == "__main__":
    main()
