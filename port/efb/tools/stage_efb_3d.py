# Tu-154M 3D Dual-Tablet EFB Stager (GPL-3).
import json
import math
import os
import struct
import numpy as np
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SRC = os.path.join(ROOT, "_b2ce_efb")
OUT = os.path.join(ROOT, "port", "efb", "stage")
VERT = np.dtype([
    ("p", "<f4", 3),
    ("t", "i1", 4),
    ("n", "i1", 4),
    ("uv0", "<u2", 2),
    ("uv1", "<u2", 2),
    ("c", "<u2", 4),
])
def half(a):
    return np.asarray(a, np.float32).astype(np.float16).view(np.uint16)
def m_id():
    return np.eye(4, dtype=np.float64)
def m_tr(x, y, z):
    M = np.eye(4, dtype=np.float64)
    M[0, 3], M[1, 3], M[2, 3] = x, y, z
    return M
def m_rot(ax, ay, az, deg):
    l = math.sqrt(ax * ax + ay * ay + az * az)
    x, y, z = ax / l, ay / l, az / l
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    t = 1.0 - c
    return np.array([
        [t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0.0],
        [t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0.0],
        [t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ], dtype=np.float64)
def build_window_M(is_right):
    # Exact closed-window transform chain from _b2ce_efb/ipad.obj.
    M = m_tr(1.63247, 0.0, 0.0) if is_right else m_id()
    M = M @ m_tr(-0.81623, -1.4926, -21.641899)
    M = M @ m_rot(0, 1, 0, 0.78323331)
    M = M @ m_rot(0, 0, -1, 0.78323331)
    M = M @ m_rot(1, 0, 0, 90.00021)
    M = M @ m_tr(-0.01366, -0.00019 if is_right else -0.00018, 0.00019000001)
    M = M @ m_rot(0, 1, 0, 0.78323331)
    M = M @ m_rot(0, 0, -1, -0.78323331)
    M = M @ m_rot(1, 0, 0, -90.00021)
    M = M @ m_tr(0.02733, 0.0, 0.0)
    M = M @ m_rot(0, 0, -1, 90.00021)
    return M
def parse_obj(path):
    verts, idxs = [], []
    with open(path, encoding="utf-8", errors="ignore") as f:
        for line in f:
            parts = line.split()
            if not parts:
                continue
            tag = parts[0]
            if tag == "VT":
                verts.append([float(x) for x in parts[1:9]])
            elif tag in ("IDX10", "IDX"):
                idxs.extend(int(x) for x in parts[1:])
    return np.asarray(verts, dtype=np.float64), np.asarray(idxs, dtype=np.int32)
def pack_vtx_mesh(P_gltf, N_gltf, UV_xp, tris_cw):
    # Pack a glTF mesh into MSFS 2024 VTX v2 (36 bytes/vert, CW u16 indices, DirectX tangents).
    n_verts = len(P_gltf)
    UV_g = np.c_[UV_xp[:, 0], 1.0 - UV_xp[:, 1]].astype(np.float32)
    # Accumulate smooth DirectX tangents & bitangents per vertex from triangle UV gradients
    tan1 = np.zeros((n_verts, 3), dtype=np.float64)
    tan2 = np.zeros((n_verts, 3), dtype=np.float64)
    for a, b, c in tris_cw:
        p0, p1, p2 = P_gltf[a], P_gltf[b], P_gltf[c]
        w0, w1, w2 = UV_g[a], UV_g[b], UV_g[c]
        e1 = p1 - p0
        e2 = p2 - p0
        du1, dv1 = float(w1[0] - w0[0]), float(w1[1] - w0[1])
        du2, dv2 = float(w2[0] - w0[0]), float(w2[1] - w0[1])
        det = du1 * dv2 - du2 * dv1
        if abs(det) > 1e-10:
            r = 1.0 / det
            sdir = (e1 * dv2 - e2 * dv1) * r
            tdir = (e2 * du1 - e1 * du2) * r
            tan1[a] += sdir; tan1[b] += sdir; tan1[c] += sdir
            tan2[a] += tdir; tan2[b] += tdir; tan2[c] += tdir
    N = N_gltf.astype(np.float64)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    T = np.zeros((n_verts, 3), dtype=np.float64)
    tw = np.full(n_verts, -127, dtype=np.int8)
    for i in range(n_verts):
        n = N[i]
        t = tan1[i] - n * np.dot(n, tan1[i])
        tl = np.linalg.norm(t)
        if tl < 1e-8:
            # Fallback orthonormal tangent
            ref = np.array([1.0, 0.0, 0.0]) if abs(n[0]) < 0.9 else np.array([0.0, 1.0, 0.0])
            t = np.cross(n, ref)
            t /= max(np.linalg.norm(t), 1e-9)
        else:
            t /= tl
        T[i] = t
        # DirectX bitangent runs along +v (glTF top-down): sign = dot(cross(n, t), tan2)
        hand = np.dot(np.cross(n, t), tan2[i])
        tw[i] = -127 if hand < 0 else 127
    v = np.zeros(n_verts, dtype=VERT)
    v["p"] = P_gltf.astype(np.float32)
    v["t"][:, :3] = np.clip(np.round(T * 127.0), -127, 127).astype(np.int8)
    v["t"][:, 3] = tw
    v["n"][:, :3] = np.clip(np.round(N * 127.0), -127, 127).astype(np.int8)
    v["n"][:, 3] = 127
    v["uv0"] = half(UV_g)
    v["uv1"] = half(UV_g)
    v["c"] = 0x3C00
    uvf = v["uv0"].view(np.float16).astype(np.float32)
    uvl = float(np.hypot(*(uvf.max(0) - uvf.min(0))) / 2.0) if n_verts > 0 else 0.0
    pmin = [round(float(x), 6) for x in P_gltf.min(0)]
    pmax = [round(float(x), 6) for x in P_gltf.max(0)]
    return v.tobytes(), tris_cw.astype("<u2").tobytes(), {
        "vertexCount": int(n_verts),
        "indexCount": int(tris_cw.size),
        "primitiveCount": int(len(tris_cw)),
        "uvLength": round(uvl, 6),
        "min": pmin,
        "max": pmax,
    }
def extract_obj_group(verts, idxs, start, count, M):
    # Extract a TRIS range from ipad.obj, transform to glTF axes, enforce CW winding.
    sub_idx = idxs[start:start + count]
    uniq, inv = np.unique(sub_idx, return_inverse=True)
    sv = verts[uniq]
    # Apply X-Plane 4x4 transform, then XP (x right, y up, z aft) -> glTF (-x left, y up, -z fwd)
    P_xp = (sv[:, :3] @ M[:3, :3].T) + M[:3, 3]
    N_xp = sv[:, 3:6] @ M[:3, :3].T
    P_g = np.c_[-P_xp[:, 0], P_xp[:, 1], -P_xp[:, 2]].astype(np.float64)
    N_g = np.c_[-N_xp[:, 0], N_xp[:, 1], -N_xp[:, 2]].astype(np.float64)
    N_g /= np.maximum(np.linalg.norm(N_g, axis=1, keepdims=True), 1e-9)
    UV_xp = sv[:, 6:8].astype(np.float32)
    tris = inv.reshape(-1, 3).copy()
    e1 = P_g[tris[:, 1]] - P_g[tris[:, 0]]
    e2 = P_g[tris[:, 2]] - P_g[tris[:, 0]]
    cr = np.cross(e1, e2)
    avg_n = N_g[tris[:, 0]] + N_g[tris[:, 1]] + N_g[tris[:, 2]]
    dots = (cr * avg_n).sum(axis=1)
    flip = dots > 0
    if np.any(flip):
        tris[flip] = tris[flip][:, [0, 2, 1]]
    return P_g, N_g, UV_xp, tris
def fit_bezel_uv_plane(P_g, N_g, UV_xp, is_right):
    # Fit exact flat bezel plane (u, v) -> 3D glTF point using only coplanar front bezel vertices.
    inward = (N_g[:, 0] > 0.7 if is_right else N_g[:, 0] < -0.7) & (N_g[:, 2] < -0.3)
    in_bezel = inward & (UV_xp[:, 0] >= 0.0) & (UV_xp[:, 0] <= 0.68) & (UV_xp[:, 1] >= 0.50) & (UV_xp[:, 1] <= 1.0)
    # Find dominant exact flat-face normal (excludes curved outer bezel bevels)
    nq = np.round(N_g[in_bezel], 4)
    un, uc = np.unique(nq, axis=0, return_counts=True)
    n0 = un[np.argmax(uc)]
    n0 /= np.linalg.norm(n0)
    flat_fb = in_bezel & ((N_g @ n0) > 0.999)
    P_b = P_g[flat_fb]
    UV_b = UV_xp[flat_fb]
    nrm = N_g[flat_fb].mean(axis=0)
    nrm /= np.linalg.norm(nrm)
    d_face = float(np.median(P_b @ nrm))
    # Least-squares affine fit on flat bezel vertices only: P = A * [u, v, 1]^T
    X = np.c_[UV_b[:, 0], UV_b[:, 1], np.ones(len(UV_b))]
    coef, _, _, _ = np.linalg.lstsq(X, P_b, rcond=None)
    def eval_uv(u, v, offset_m=0.0):
        pt = np.array([u, v, 1.0]) @ coef
        # Project cleanly onto exact flat bezel plane d_face + offset_m
        return pt + nrm * ((d_face + offset_m) - float(np.dot(pt, nrm)))
    pred = X @ coef
    rms_mm = float(np.sqrt(np.mean(np.sum((P_b - pred) ** 2, axis=1))) * 1000.0)
    return eval_uv, nrm, d_face, coef, rms_mm
def build_recessed_screen_corners(P_g, UV_xp, nrm, d_face, coef):
    d_rel = (P_g @ nrm) - d_face
    shelf = (
        (d_rel > -0.0053) & (d_rel < -0.0047) &
        (np.abs(UV_xp[:, 0] - 0.32) < 0.01) &
        (np.abs(UV_xp[:, 1] - 0.1887) < 0.01)
    )
    Psh = P_g[shelf]
    if len(Psh) < 16:
        raise RuntimeError(f"Expected >=16 recessed bezel shelf vertices, got {len(Psh)}")
    # Rough pilot-POV horizontal/vertical axes from bezel UV gradient
    au = coef[0] - nrm * np.dot(coef[0], nrm)
    au /= np.linalg.norm(au)
    av = coef[1] - nrm * np.dot(coef[1], nrm)
    av /= np.linalg.norm(av)
    if np.dot(np.cross(au, av), nrm) < 0:
        au = -au
    av = np.cross(nrm, au)
    av /= np.linalg.norm(av)
    if np.dot(av, coef[1]) < 0:
        av = -av
    c_sh = 0.5 * (Psh.min(axis=0) + Psh.max(axis=0))
    c_sh = c_sh + nrm * (d_face - float(np.dot(c_sh, nrm)))
    sx = (Psh - c_sh) @ au
    sy = (Psh - c_sh) @ av
    # Refine exact screen right/up axes directly from the 4 recessed shelf corners
    p_tl = Psh[(sx < 0) & (sy > 0)]; p_tl = p_tl[np.argmax((p_tl - c_sh) @ av)]
    p_tr = Psh[(sx > 0) & (sy > 0)]; p_tr = p_tr[np.argmax((p_tr - c_sh) @ av)]
    p_bl = Psh[(sx < 0) & (sy < 0)]; p_bl = p_bl[np.argmin((p_bl - c_sh) @ av)]
    p_br = Psh[(sx > 0) & (sy < 0)]; p_br = p_br[np.argmin((p_br - c_sh) @ av)]
    right = ((p_tr - p_tl) + (p_br - p_bl)) * 0.5
    right = right - nrm * np.dot(right, nrm)
    right /= np.linalg.norm(right)
    up = np.cross(nrm, right)
    up /= np.linalg.norm(up)
    if np.dot(up, p_tl - p_bl) < 0:
        up = -up
    # Enforce unmirrored pilot POV: dot(cross(right, up), nrm) > 0
    if np.dot(np.cross(right, up), nrm) < 0:
        right = -right
    ex = (Psh - c_sh) @ right
    ey = (Psh - c_sh) @ up
    tuck = 0.0010  # 1.0 mm behind the -5.0 mm recessed shelf rim (still inside outer front rim)
    z_scr = -0.00515  # 0.15 mm behind inner shelf, 0.45 mm in front of -5.60 mm interior backing
    x0, x1 = float(ex.min()) - tuck, float(ex.max()) + tuck
    y0, y1 = float(ey.min()) - tuck, float(ey.max()) + tuck
    def pt(x, y):
        return c_sh + right * x + up * y + nrm * z_scr
    tl, tr, br, bl = pt(x0, y1), pt(x1, y1), pt(x1, y0), pt(x0, y0)
    vis_w_mm = float((ex.max() - ex.min()) * 1000.0)
    vis_h_mm = float((ey.max() - ey.min()) * 1000.0)
    return tl, tr, br, bl, vis_w_mm, vis_h_mm
def build_planar_quad(tl, tr, br, bl, nrm):
    # Build a CW front-facing quad with glTF UV TL=(0,0), TR=(1,0), BR=(1,1), BL=(0,1).
    P = np.array([tl, tr, br, bl], dtype=np.float64)
    N = np.tile(nrm, (4, 1)).astype(np.float64)
    UV_xp = np.array([[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]], dtype=np.float32)
    # Check CW winding: dot(cross(tr-tl, br-tl), nrm) must be < 0
    cr = np.cross(tr - tl, br - tl)
    if np.dot(cr, nrm) < 0:
        tris = np.array([[0, 1, 2], [0, 2, 3]], dtype=np.uint16)
    else:
        tris = np.array([[0, 2, 1], [0, 3, 2]], dtype=np.uint16)
    return pack_vtx_mesh(P, N, UV_xp, tris)
def stage_textures():
    albd_src = os.path.join(SRC, "Ipad.png")
    nml_src = os.path.join(SRC, "Ipad_NML.png")
    im_a = Image.open(albd_src).convert("RGB")
    w, h = im_a.size
    with open(os.path.join(OUT, "TU154_EFB_ALBD.raw"), "wb") as f:
        f.write(f"{w} {h} 3\n".encode("ascii"))
        f.write(im_a.tobytes())
    im_n = Image.open(nml_src).convert("RGBA")
    wn, hn = im_n.size
    px = np.asarray(im_n, dtype=np.float32) / 255.0
    nx = px[:, :, 0] * 2.0 - 1.0
    ny = -(px[:, :, 1] * 2.0 - 1.0)
    norm_bytes = np.clip(np.round(np.dstack([nx, ny]) * 127.0), -127, 127).astype(np.int8).tobytes()
    with open(os.path.join(OUT, "TU154_EFB_NORM.raw"), "wb") as f:
        f.write(f"{wn} {hn} 2\n".encode("ascii"))
        f.write(norm_bytes)
    comp = np.clip(
        np.round(np.dstack([np.ones((hn, wn), np.float32), 1.0 - px[:, :, 3], np.zeros((hn, wn), np.float32)]) * 255.0),
        0, 255,
    ).astype(np.uint8)
    with open(os.path.join(OUT, "TU154_EFB_COMP.raw"), "wb") as f:
        f.write(f"{wn} {hn} 3\n".encode("ascii"))
        f.write(comp.tobytes())
    return {
        "TU154_EFB_ALBD": ["albedo", [w, h]],
        "TU154_EFB_NORM": ["normal", [wn, hn]],
        "TU154_EFB_COMP": ["comp", [wn, hn]],
    }
def main():
    os.makedirs(OUT, exist_ok=True)
    tex_spec = stage_textures()
    verts, idxs = parse_obj(os.path.join(SRC, "ipad.obj"))
    ML = build_window_M(False)
    MR = build_window_M(True)
    # Measured exact inner screen cutout in Ipad.png (x=[146..1252], y=[123..886] of 2048x2048)
    SCR_U0, SCR_U1 = 0.0713, 0.6113
    SCR_V0, SCR_V1 = 0.5674, 0.9399
    # Bezel Windows power button clickspot (bottom-left bezel badge)
    PWR_U0, PWR_U1 = 0.024, 0.066
    PWR_V0, PWR_V1 = 0.578, 0.632
    # Bezel Stow clickspot (top-left "ЦАИ ГА" logo on bezel)
    STW_U0, STW_U1 = 0.048, 0.175
    STW_V0, STW_V1 = 0.950, 0.996
    bin_chunks = []
    bin_off = 0
    meshes_meta = {}
    def add_mesh(name, vbytes, ibytes, meta, mat_key, parent_key):
        nonlocal bin_off
        # 4-byte align
        if bin_off % 4:
            pad = 4 - (bin_off % 4)
            bin_chunks.append(b"\x00" * pad)
            bin_off += pad
        v_off = bin_off
        bin_chunks.append(vbytes)
        bin_off += len(vbytes)
        if bin_off % 4:
            pad = 4 - (bin_off % 4)
            bin_chunks.append(b"\x00" * pad)
            bin_off += pad
        i_off = bin_off
        bin_chunks.append(ibytes)
        bin_off += len(ibytes)
        meshes_meta[name] = {
            **meta,
            "vByteOffset": v_off,
            "vByteLength": len(vbytes),
            "iByteOffset": i_off,
            "iByteLength": len(ibytes),
            "material": mat_key,
            "parent": parent_key,
        }
    fit_report = {}
    for side, is_r, M, grp_body, grp_cable, grp_stow in [
        ("L", False, ML, (5658, 8634), (1962, 1848), (0, 981)),
        ("R", True, MR, (14292, 8634), (3810, 1848), (981, 981)),
    ]:
        Pb, Nb, UVb, Tb = extract_obj_group(verts, idxs, grp_body[0], grp_body[1], M)
        vb, ib, mb = pack_vtx_mesh(Pb, Nb, UVb, Tb)
        add_mesh(f"TU154_EFB_BODY_{side}", vb, ib, mb, "TU154_EFB_SHELL", f"TU154_EFB_WIN_{side}")
        Pc, Nc, UVc, Tc = extract_obj_group(verts, idxs, grp_cable[0], grp_cable[1], M)
        vc, ic, mc = pack_vtx_mesh(Pc, Nc, UVc, Tc)
        add_mesh(f"TU154_EFB_CABLE_{side}", vc, ic, mc, "TU154_EFB_SHELL", f"TU154_EFB_WIN_{side}")
        Ps, Ns, UVs, Ts = extract_obj_group(verts, idxs, grp_stow[0], grp_stow[1], m_id())
        vs, is_, ms = pack_vtx_mesh(Ps, Ns, UVs, Ts)
        add_mesh(f"TU154_EFB_STOW_{side}", vs, is_, ms, "TU154_EFB_SHELL", None)
        eval_uv, nrm, d_face, coef, rms_mm = fit_bezel_uv_plane(Pb, Nb, UVb, is_r)
        tl, tr, br, bl, vis_w_mm, vis_h_mm = build_recessed_screen_corners(Pb, UVb, nrm, d_face, coef)
        sw_mm = float(np.linalg.norm(tr - tl) * 1000.0)
        sh_mm = float(np.linalg.norm(tl - bl) * 1000.0)
        fit_report[side] = {
            "bezel_fit_rms_mm": round(rms_mm, 3),
            "visible_w_mm": round(vis_w_mm, 2),
            "visible_h_mm": round(vis_h_mm, 2),
            "screen_w_mm": round(sw_mm, 2),
            "screen_h_mm": round(sh_mm, 2),
            "aspect": round(vis_w_mm / vis_h_mm, 4),
            "recess_mm": -5.15,
            "normal": [round(float(x), 4) for x in nrm],
        }
        vscr, iscr, mscr = build_planar_quad(tl, tr, br, bl, nrm)
        add_mesh(f"TU154_EFB_SCR_{side}", vscr, iscr, mscr, f"TU154_EFB_{side}", f"TU154_EFB_WIN_{side}")
        def mk_hit_quad(u0, u1, v0, v1):
            p_tl = eval_uv(u0, v1, 0.0018)
            p_tr = eval_uv(u1, v1, 0.0018)
            p_br = eval_uv(u1, v0, 0.0018)
            p_bl = eval_uv(u0, v0, 0.0018)
            return build_planar_quad(p_tl, p_tr, p_br, p_bl, nrm)
        vp, ip, mp = mk_hit_quad(PWR_U0, PWR_U1, PWR_V0, PWR_V1)
        add_mesh(f"TU154_EFB_PWR_{side}", vp, ip, mp, "TU154_CK_HIT", f"TU154_EFB_WIN_{side}")
        vw, iw, mw = mk_hit_quad(STW_U0, STW_U1, STW_V0, STW_V1)
        add_mesh(f"TU154_EFB_STOWBTN_{side}", vw, iw, mw, "TU154_CK_HIT", f"TU154_EFB_WIN_{side}")
    full_bin = b"".join(bin_chunks)
    with open(os.path.join(OUT, "efb_meshes.bin"), "wb") as f:
        f.write(full_bin)
    with open(os.path.join(OUT, "efb_meshes.json"), "w", encoding="utf-8") as f:
        json.dump({
            "textures": tex_spec,
            "binByteLength": len(full_bin),
            "fit": fit_report,
            "meshes": meshes_meta,
        }, f, indent=2)
    print(json.dumps({
        "staged_dir": os.path.relpath(OUT, ROOT).replace("\\", "/"),
        "meshes": len(meshes_meta),
        "bin_kb": round(len(full_bin) / 1024.0, 1),
        "fit": fit_report,
    }, indent=2))
if __name__ == "__main__":
    main()
