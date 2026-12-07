#!/usr/bin/env python3
# Blender 5.2 headless cockpit geometry upgrade + overlap-safe Cycles OptiX 3D contact AO baker (GPL-3).
import json
import math
import os
import pathlib
import struct
import sys
import time
from collections import defaultdict, deque
import bmesh
import bpy
import numpy as np
from mathutils import Vector
ROOT = pathlib.Path(__file__).resolve().parents[3]
STAGE = ROOT / "port" / "msfs" / "stage"
MESH_OUT = STAGE / "cockpit_mesh"
AO_OUT = STAGE / "cockpit_pbr" / "ao_baked"
# Group A: closed foreground ergonomic objects -> 1-level crease-protected Catmull-Clark subsurf + weighted normals
GROUP_A_SUBSURF = {
    "CKS_CH",
    "CK_CH_VIS_b0001",
    "CK_CH_anim_rise_chair_arm_L_b0004",
    "CK_CH_anim_rise_chair_arm_R_b0005",
    "CK_DT_controlls_yoke_roll_b0017",
    "CK_DT_controlls_yoke_roll_b0020",
    "CK_DT_controlls_yoke_pitch_b0016",
    "CK_DT_controlls_yoke_pitch_b0019",
    "CK_DT_anim_cockpit_vent_1_b0001",
    "CK_DT_anim_cockpit_vent_2_b0002",
    "CK_DT_anim_cockpit_vent_3_b0003",
    "CK_DT_controlls_brake_R_b0006",
    "CK_DT_controlls_brake_L_b0009",
    "CK_DT_controlls_brake_R_b0012",
    "CK_DT_controlls_brake_L_b0015",
}
# Group B: architectural shell & window frames -> zero-boundary-displacement interior sharp micro-bevel + weighted normals
GROUP_B_BEVEL = {
    "CKS_C2",
    "CKS_WI",
    "CKS_WIR",
    "CK_WI_anim_cockpit_window_left_b0001",
    "CK_WI_anim_cockpit_window_right_b0003",
    "CK_WIR_anim_cockpit_window_left_b0001",
    "CK_WIR_anim_cockpit_window_right_b0003",
    "CKS_DT",
}
OCCLUDER_STATIC_NODES = {
    "CKS_C2", "CKS_CH", "CKS_DT",
    "CKS_C1", "CKS_C1_M10", "CKS_C1_M11", "CKS_C1_M12", "CKS_C1_M13", "CKS_C1_M14", "CKS_C1_M15",
    "CKS_CP", "CKS_EP", "CKS_FP", "CKS_LA", "CKS_SP", "CKS_WI",
    "CK_WI_anim_cockpit_window_left_b0001", "CK_WI_anim_cockpit_window_right_b0003",
}
# Target material sheets for Cycles 3D AO baking: (material_name, out_stem, res, node_list)
AO_BAKE_JOBS = [
    ("TU_CK_COCKPIT_FRONT_PANEL", "TU154_CK_PBR_FRONT_PANEL", 1024, ["CKS_FP"]),
    ("TU_CK_COCKPIT_CENTER_PANEL", "TU154_CK_PBR_CENTER_PANEL", 1024, ["CKS_CP"]),
    ("TU_CK_COCKPIT_ENG_PANEL", "TU154_CK_PBR_ENG_PANEL", 1024, ["CKS_EP"]),
    ("TU_CK_COCKPIT_SIDE_PANEL", "TU154_CK_PBR_SIDE_PANEL", 1024, ["CKS_SP"]),
    ("TU_CK_COCKPIT_WINDOWS", "TU154_CK_PBR_WINDOWS", 1024, ["CKS_WI", "CK_WI_anim_cockpit_window_left_b0001", "CK_WI_anim_cockpit_window_right_b0003"]),
    ("TU_CK_COCKPIT_2", "TU154_CK_PBR_COCKPIT_2", 1024, ["CKS_C2"]),
    ("TU_CK_COCKPIT_CHAIRS", "TU154_CK_PBR_CHAIRS", 1024, ["CKS_CH", "CK_CH_VIS_b0001"]),
    ("TU_CK_COCKPIT_DETAILS", "TU154_CK_PBR_DETAILS", 1024, ["CKS_DT"]),
]
VERT_DTYPE = np.dtype([
    ("p", "<f4", 3),
    ("t", "i1", 4),
    ("n", "i1", 4),
    ("uv0", "<i2", 2),
    ("uv1", "<i2", 2),
    ("c", "<u2", 4),
])
assert VERT_DTYPE.itemsize == 36
def float_to_half_i16(arr_f32: np.ndarray) -> np.ndarray:
    return arr_f32.astype(np.float16).view(np.int16)
def build_parent_map(gl: dict) -> dict:
    pmap = {}
    for pi, nd in enumerate(gl["nodes"]):
        for ci in nd.get("children", []):
            pmap[ci] = pi
    return pmap
def node_world_translation(gl: dict, pmap: dict, ni: int) -> np.ndarray:
    tr = np.zeros(3, dtype=np.float64)
    cur = ni
    while cur is not None:
        nd = gl["nodes"][cur]
        if "translation" in nd:
            tr += np.array(nd["translation"], dtype=np.float64)
        cur = pmap.get(cur)
    return tr
def decode_node_prim(gl: dict, bn: bytes, pmap: dict, node_name: str):
    # Read node primitive in node-local glTF coordinates, float32 UVs (top-down), and CW uint16 indices.
    ni = next((i for i, n in enumerate(gl["nodes"]) if n.get("name") == node_name), -1)
    if ni < 0:
        raise RuntimeError(f"Missing node {node_name}")
    nd = gl["nodes"][ni]
    tr = node_world_translation(gl, pmap, ni)
    pr = gl["meshes"][nd["mesh"]]["primitives"][0]
    pa = gl["accessors"][pr["attributes"]["POSITION"]]
    pbv = gl["bufferViews"][pa["bufferView"]]
    po = pbv.get("byteOffset", 0) + pa.get("byteOffset", 0)
    st = pbv.get("byteStride", 36)
    n_v = pa["count"]
    raw = np.frombuffer(bn, dtype=np.uint8, count=n_v * st, offset=po).reshape(n_v, st)
    P = raw[:, 0:12].copy().view(np.float32).reshape(n_v, 3).astype(np.float64)
    N = raw[:, 16:19].copy().view(np.int8).astype(np.float64) / 127.0
    nlen = np.linalg.norm(N, axis=1, keepdims=True)
    N = np.where(nlen > 1e-6, N / np.maximum(nlen, 1e-6), np.array([0.0, 1.0, 0.0]))
    UV_gltf = raw[:, 20:24].copy().view(np.float16).astype(np.float32).reshape(n_v, 2)
    ia = gl["accessors"][pr["indices"]]
    ibv = gl["bufferViews"][ia["bufferView"]]
    io = ibv.get("byteOffset", 0) + ia.get("byteOffset", 0)
    T_cw = np.frombuffer(bn, dtype=np.uint16, count=ia["count"], offset=io).reshape(-1, 3).copy()
    mat_idx = pr["material"]
    return {
        "node_idx": ni,
        "name": node_name,
        "translation": tr,
        "material": mat_idx,
        "P": P,
        "N": N,
        "UV_gltf": UV_gltf,
        "T_cw": T_cw,
    }
def build_blender_object(name: str, P: np.ndarray, UV_gltf: np.ndarray, T_cw: np.ndarray, world_offset=None):
    # Create a Blender mesh object in glTF axes (CCW winding flipped from MSFS CW, bottom-up UVs).
    me = bpy.data.meshes.new(name)
    P_use = P if world_offset is None else (P + world_offset)
    # Flip CW -> CCW so Blender outward face normals match MSFS front-facing orientation
    T_ccw = T_cw[:, [0, 2, 1]]
    # Filter degenerate triangles before building Blender mesh
    valid = (T_ccw[:, 0] != T_ccw[:, 1]) & (T_ccw[:, 1] != T_ccw[:, 2]) & (T_ccw[:, 0] != T_ccw[:, 2])
    T_ccw = T_ccw[valid]
    me.from_pydata(P_use.tolist(), [], T_ccw.tolist())
    uv_layer = me.uv_layers.new(name="UVMap")
    uv_bl = np.c_[UV_gltf[:, 0], 1.0 - UV_gltf[:, 1]].astype(np.float32)
    loops_v = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get("vertex_index", loops_v)
    uv_layer.data.foreach_set("uv", uv_bl[loops_v].ravel())
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj
def is_uv_seam_edge(edge, uv_layer) -> bool:
    if len(edge.link_faces) != 2:
        return True
    f0, f1 = edge.link_faces[0], edge.link_faces[1]
    v0, v1 = edge.verts[0], edge.verts[1]
    uv0 = {}
    uv1 = {}
    for l in f0.loops:
        if l.vert in (v0, v1):
            uv0[l.vert] = l[uv_layer].uv
    for l in f1.loops:
        if l.vert in (v0, v1):
            uv1[l.vert] = l[uv_layer].uv
    for v in (v0, v1):
        if v in uv0 and v in uv1:
            if (uv0[v] - uv1[v]).length > 1e-3:
                return True
    return False
def boundary_positions(me: bpy.types.Mesh) -> np.ndarray:
    bm = bmesh.new()
    bm.from_mesh(me)
    pts = [v.co[:] for v in bm.verts if v.is_boundary]
    bm.free()
    return np.array(pts, dtype=np.float64) if pts else np.zeros((0, 3), dtype=np.float64)
def run_single_part(obj: bpy.types.Object, mode: str, is_c2: bool = False):
    # Run crease-protected subsurf (manifold closed shell) or zero-gap bevel + weighted normals on one object.
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.active
    crease_layer = bm.edges.layers.float.get("crease_edge")
    if crease_layer is None:
        crease_layer = bm.edges.layers.float.new("crease_edge")
    bevel_layer = bm.edges.layers.float.get("bevel_weight_edge")
    if bevel_layer is None:
        bevel_layer = bm.edges.layers.float.new("bevel_weight_edge")
    bnd_before = np.array([v.co[:] for v in bm.verts if v.is_boundary], dtype=np.float64)
    pinned_verts = set(v.index for v in bm.verts if v.is_boundary or (not v.is_manifold))
    if is_c2:
        for v in bm.verts:
            if abs(v.co.x) < 0.005:
                pinned_verts.add(v.index)
    sharp_angle = math.radians(42.0 if mode == "subsurf" else 36.0)
    bevel_max_angle = math.radians(118.0)
    n_sharp = 0
    n_bevel = 0
    for e in bm.edges:
        e[crease_layer] = 0.0
        e[bevel_layer] = 0.0
        if e.is_boundary or len(e.link_faces) != 2:
            e.smooth = False
            e[crease_layer] = 1.0
            n_sharp += 1
            continue
        ang = e.calc_face_angle(0.0)
        uv_seam = is_uv_seam_edge(e, uv_layer) if uv_layer else False
        on_center_c2 = is_c2 and (abs(e.verts[0].co.x) < 0.005 or abs(e.verts[1].co.x) < 0.005)
        if on_center_c2:
            e.smooth = (ang < math.radians(55.0))
            e[crease_layer] = 1.0
            continue
        if ang >= sharp_angle:
            e.smooth = False
            e[crease_layer] = 1.0
            n_sharp += 1
            if mode == "bevel":
                touches_pinned = (e.verts[0].index in pinned_verts) or (e.verts[1].index in pinned_verts)
                elen = e.calc_length()
                if (not uv_seam) and (not touches_pinned) and (ang <= bevel_max_angle) and (elen >= 0.014):
                    e[bevel_layer] = 1.0
                    n_bevel += 1
        else:
            e.smooth = True
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    me.update()
    if mode == "subsurf":
        mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
        mod.subdivision_type = "CATMULL_CLARK"
        mod.levels = 1
        mod.render_levels = 1
        mod.boundary_smooth = "PRESERVE_CORNERS"
        mod.uv_smooth = "PRESERVE_BOUNDARIES"
        mod.use_creases = True
    elif mode == "bevel" and n_bevel > 0:
        mod = obj.modifiers.new(name="MicroBevel", type="BEVEL")
        mod.affect = "EDGES"
        mod.limit_method = "WEIGHT"
        mod.edge_weight = "bevel_weight_edge"
        mod.width = 0.0014
        mod.segments = 2
        mod.profile = 0.5
        mod.harden_normals = False
        mod.use_clamp_overlap = True
    wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"
    wn.weight = 50
    wn.keep_sharp = True
    tri = obj.modifiers.new(name="Triangulate", type="TRIANGULATE")
    tri.quad_method = "BEAUTY"
    tri.ngon_method = "BEAUTY"
    tri.keep_custom_normals = True
    deps = bpy.context.evaluated_depsgraph_get()
    obj_eval = obj.evaluated_get(deps)
    me_eval = bpy.data.meshes.new_from_object(obj_eval, preserve_all_data_layers=True, depsgraph=deps)
    max_bnd_mm = 0.0
    if mode == "bevel" and len(bnd_before) > 0:
        bnd_after = boundary_positions(me_eval)
        if len(bnd_after) > 0:
            step = max(1, len(bnd_before) // 600)
            samp = bnd_before[::step]
            d2 = ((samp[:, None, :] - bnd_after[None, :, :]) ** 2).sum(axis=2)
            max_bnd_mm = float(np.sqrt(d2.min(axis=1)).max() * 1000.0)
    P_out, N_out, UV_out, T_cw = extract_evaluated_mesh(me_eval, flatten_x0=is_c2)
    bpy.data.meshes.remove(me_eval)
    return P_out, N_out, UV_out, T_cw, n_sharp, n_bevel, max_bnd_mm
def upgrade_mesh_object(obj: bpy.types.Object, mode: str, is_c2: bool = False):
    # Apply safe Group A (manifold-only subsurf + bevel fallback on open/non-manifold brackets) or Group B (bevel).
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    if mode != "subsurf":
        bm.to_mesh(me)
        bm.free()
        me.update()
        P_out, N_out, UV_out, T_cw, n_sh, n_bv, bnd_mm = run_single_part(obj, mode, is_c2=is_c2)
        return P_out, N_out, UV_out, T_cw, {"n_sharp": n_sh, "n_bevel": n_bv, "max_bnd_mm": round(bnd_mm, 4)}
    # For Group A (subsurf): split connected shells into clean manifold shells (subsurf) vs open/non-manifold thin sheet brackets (safe zero-gap bevel + weighted normals) so zero pinching occurs!
    vis = set()
    subsurf_faces = set()
    bevel_faces = set()
    for f in bm.faces:
        if f.index in vis:
            continue
        q = deque([f])
        vis.add(f.index)
        comp = []
        edges_in = set()
        while q:
            u = q.popleft()
            comp.append(u)
            for e in u.edges:
                edges_in.add(e)
                for nf in e.link_faces:
                    if nf.index not in vis:
                        vis.add(nf.index)
                        q.append(nf)
        n_nonm = sum(1 for e in edges_in if len(e.link_faces) > 2)
        n_bnd = sum(1 for e in edges_in if len(e.link_faces) == 1)
        bnd_ratio = n_bnd / max(1, len(edges_in))
        # Only Catmull-Clark subdivide strictly manifold shells with low open-edge ratio (cushions, grips, tubes)
        if n_nonm == 0 and bnd_ratio <= 0.08 and len(comp) >= 8:
            for cf in comp:
                subsurf_faces.add(cf.index)
        else:
            for cf in comp:
                bevel_faces.add(cf.index)
    bm.to_mesh(me)
    bm.free()
    me.update()
    if not bevel_faces:
        P_out, N_out, UV_out, T_cw, n_sh, n_bv, bnd_mm = run_single_part(obj, "subsurf", is_c2=False)
        return P_out, N_out, UV_out, T_cw, {"n_sharp": n_sh, "n_bevel": n_bv, "max_bnd_mm": round(bnd_mm, 4)}
    if not subsurf_faces:
        P_out, N_out, UV_out, T_cw, n_sh, n_bv, bnd_mm = run_single_part(obj, "bevel", is_c2=False)
        return P_out, N_out, UV_out, T_cw, {"n_sharp": n_sh, "n_bevel": n_bv, "max_bnd_mm": round(bnd_mm, 4)}
    # Process both subsets separately and recombine seamlessly
    parts = []
    tot_sh = 0
    tot_bv = 0
    max_bnd = 0.0
    for sub_mode, keep_set in (("subsurf", subsurf_faces), ("bevel", bevel_faces)):
        me_sub = me.copy()
        bm_s = bmesh.new()
        bm_s.from_mesh(me_sub)
        bm_s.faces.ensure_lookup_table()
        del_faces = [f for f in bm_s.faces if f.index not in keep_set]
        bmesh.ops.delete(bm_s, geom=del_faces, context="FACES")
        bm_s.to_mesh(me_sub)
        bm_s.free()
        me_sub.update()
        o_sub = bpy.data.objects.new(f"{obj.name}_{sub_mode}", me_sub)
        bpy.context.collection.objects.link(o_sub)
        P_s, N_s, UV_s, T_s, n_sh, n_bv, bnd_mm = run_single_part(o_sub, sub_mode, is_c2=False)
        bpy.data.objects.remove(o_sub, do_unlink=True)
        bpy.data.meshes.remove(me_sub)
        parts.append((P_s, N_s, UV_s, T_s))
        tot_sh += n_sh
        tot_bv += n_bv
        max_bnd = max(max_bnd, bnd_mm)
    Ps, Ns, UVs, Ts = [], [], [], []
    v_off = 0
    for P_s, N_s, UV_s, T_s in parts:
        Ps.append(P_s)
        Ns.append(N_s)
        UVs.append(UV_s)
        Ts.append(T_s + v_off)
        v_off += len(P_s)
    return np.vstack(Ps), np.vstack(Ns), np.vstack(UVs), np.vstack(Ts), {
        "n_sharp": tot_sh,
        "n_bevel": tot_bv,
        "max_bnd_mm": round(max_bnd, 4),
    }
def extract_evaluated_mesh(me: bpy.types.Mesh, flatten_x0: bool = False):
    # Extract split-normal/split-UV vertices + CW triangles from an evaluated Blender 5.2 mesh.
    me.calc_loop_triangles()
    uv_layer = me.uv_layers.active
    corner_normals = me.corner_normals
    # Read vertex coordinates & loop data
    v_cos = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get("co", v_cos)
    v_cos = v_cos.reshape(-1, 3)
    n_loops = len(me.loops)
    loop_vi = np.empty(n_loops, dtype=np.int32)
    me.loops.foreach_get("vertex_index", loop_vi)
    loop_uv = np.empty(n_loops * 2, dtype=np.float32)
    uv_layer.data.foreach_get("uv", loop_uv)
    loop_uv = loop_uv.reshape(-1, 2)
    loop_nrm = np.empty(n_loops * 3, dtype=np.float64)
    corner_normals.foreach_get("vector", loop_nrm)
    loop_nrm = loop_nrm.reshape(-1, 3)
    # Deduplicate vertices by (vertex_index, quantized normal, quantized uv)
    vmap = {}
    P_list = []
    N_list = []
    UV_list = []
    tris = []
    for lt in me.loop_triangles:
        tri_idx = []
        # Flip Blender CCW (l0, l1, l2) back to MSFS 2024 CW (l0, l2, l1)
        for li in (lt.loops[0], lt.loops[2], lt.loops[1]):
            vi = int(loop_vi[li])
            nx, ny, nz = loop_nrm[li]
            if flatten_x0 and abs(v_cos[vi, 0]) < 0.004 and ny < -0.25:
                nx = 0.0
                nl = math.hypot(ny, nz)
                if nl > 1e-6:
                    ny /= nl
                    nz /= nl
            u, v_bl = float(loop_uv[li, 0]), float(loop_uv[li, 1])
            v_g = 1.0 - v_bl
            key = (vi, int(round(nx * 127)), int(round(ny * 127)), int(round(nz * 127)),
                   int(round(u * 4096)), int(round(v_g * 4096)))
            out_i = vmap.get(key)
            if out_i is None:
                out_i = len(P_list)
                vmap[key] = out_i
                P_list.append(v_cos[vi])
                N_list.append((nx, ny, nz))
                UV_list.append((u, v_g))
            tri_idx.append(out_i)
        if tri_idx[0] != tri_idx[1] and tri_idx[1] != tri_idx[2] and tri_idx[0] != tri_idx[2]:
            tris.append(tri_idx)
    P = np.asarray(P_list, dtype=np.float64)
    N = np.asarray(N_list, dtype=np.float64)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    UV_gltf = np.asarray(UV_list, dtype=np.float32)
    T_cw = np.asarray(tris, dtype=np.uint32)
    # Strictly enforce MSFS 2024 CW front-facing winding: dot(cross(p1-p0, p2-p0), avg_n) < 0
    e1 = P[T_cw[:, 1]] - P[T_cw[:, 0]]
    e2 = P[T_cw[:, 2]] - P[T_cw[:, 0]]
    cr = np.cross(e1, e2)
    avg_n = N[T_cw[:, 0]] + N[T_cw[:, 1]] + N[T_cw[:, 2]]
    dots = (cr * avg_n).sum(axis=1)
    flip = dots > 0.0
    if np.any(flip):
        T_cw[flip] = T_cw[flip][:, [0, 2, 1]]
    return P, N, UV_gltf, T_cw
def pack_vtx_v2(P: np.ndarray, N: np.ndarray, UV_gltf: np.ndarray, T_cw: np.ndarray):
    # Pack mesh natively into MSFS 2024 VTX-v2 (36 B/vert, CW u16 indices, DirectX tangents).
    n_verts = len(P)
    if n_verts >= 65535:
        raise RuntimeError(f"pack_vtx_v2: vertex count {n_verts} exceeds uint16 limit")
    # Vectorized DirectX tangent & bitangent accumulation
    a, b, c = T_cw[:, 0], T_cw[:, 1], T_cw[:, 2]
    e1 = P[b] - P[a]
    e2 = P[c] - P[a]
    du1 = (UV_gltf[b, 0] - UV_gltf[a, 0]).astype(np.float64)
    dv1 = (UV_gltf[b, 1] - UV_gltf[a, 1]).astype(np.float64)
    du2 = (UV_gltf[c, 0] - UV_gltf[a, 0]).astype(np.float64)
    dv2 = (UV_gltf[c, 1] - UV_gltf[a, 1]).astype(np.float64)
    det = du1 * dv2 - du2 * dv1
    good = np.abs(det) > 1e-10
    inv_det = np.where(good, 1.0 / np.where(good, det, 1.0), 0.0)
    sdir = (e1 * dv2[:, None] - e2 * dv1[:, None]) * inv_det[:, None]
    tdir = (e2 * du1[:, None] - e1 * du2[:, None]) * inv_det[:, None]
    tan1 = np.zeros((n_verts, 3), dtype=np.float64)
    tan2 = np.zeros((n_verts, 3), dtype=np.float64)
    for idx in (a, b, c):
        np.add.at(tan1, idx, sdir)
        np.add.at(tan2, idx, tdir)
    Nn = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    # Gram-Schmidt orthogonalize tangent
    dot_nt = (Nn * tan1).sum(axis=1, keepdims=True)
    T = tan1 - Nn * dot_nt
    tl = np.linalg.norm(T, axis=1, keepdims=True)
    bad_t = (tl[:, 0] < 1e-8)
    if np.any(bad_t):
        ref = np.where(np.abs(Nn[bad_t, 0:1]) < 0.9, np.array([1.0, 0.0, 0.0]), np.array([0.0, 1.0, 0.0]))
        fb = np.cross(Nn[bad_t], ref)
        fb /= np.maximum(np.linalg.norm(fb, axis=1, keepdims=True), 1e-9)
        T[bad_t] = fb
        tl[bad_t] = 1.0
    T /= tl
    hand = (np.cross(Nn, T) * tan2).sum(axis=1)
    tw = np.where(hand < 0.0, -127, 127).astype(np.int8)
    v = np.zeros(n_verts, dtype=VERT_DTYPE)
    v["p"] = P.astype(np.float32)
    v["t"][:, :3] = np.clip(np.round(T * 127.0), -127, 127).astype(np.int8)
    v["t"][:, 3] = tw
    v["n"][:, :3] = np.clip(np.round(Nn * 127.0), -127, 127).astype(np.int8)
    v["n"][:, 3] = 127
    v["uv0"] = float_to_half_i16(UV_gltf)
    v["uv1"] = v["uv0"]
    v["c"] = 0x3C00
    uvf = v["uv0"].view(np.float16).astype(np.float32)
    uvl = float(np.hypot(*(uvf.max(0) - uvf.min(0))) / 2.0) if n_verts > 0 else 0.0
    return v.tobytes(), T_cw.astype("<u2").tobytes(), {
        "vertexCount": int(n_verts),
        "indexCount": int(T_cw.size),
        "primitiveCount": int(len(T_cw)),
        "uvLength": round(uvl, 6),
        "min": [round(float(x), 6) for x in P.min(0)],
        "max": [round(float(x), 6) for x in P.max(0)],
    }
def compute_nonsym_overlap_mask(P: np.ndarray, UV_gltf: np.ndarray, T_cw: np.ndarray, res: int, grid: int = 256, dist_thresh: float = 0.08) -> np.ndarray:
    # Detect UV pixels shared by unrelated 3D surfaces using exact per-pixel interpolated 3D position in (|x|,y,z).
    P_sym = np.c_[np.abs(P[:, 0]), P[:, 1], P[:, 2]].astype(np.float32)
    mn = np.full((grid, grid, 3), 1e9, dtype=np.float32)
    mx = np.full((grid, grid, 3), -1e9, dtype=np.float32)
    cnt = np.zeros((grid, grid), dtype=np.int32)
    uv_t = UV_gltf[T_cw]
    u0 = np.clip(np.floor(uv_t[:, :, 0].min(axis=1) * grid).astype(np.int32), 0, grid - 1)
    u1 = np.clip(np.floor(uv_t[:, :, 0].max(axis=1) * grid).astype(np.int32), 0, grid - 1)
    v0 = np.clip(np.floor(uv_t[:, :, 1].min(axis=1) * grid).astype(np.int32), 0, grid - 1)
    v1 = np.clip(np.floor(uv_t[:, :, 1].max(axis=1) * grid).astype(np.int32), 0, grid - 1)
    for i in range(len(T_cw)):
        x0, x1, y0, y1 = int(u0[i]), int(u1[i]), int(v0[i]), int(v1[i])
        ax, ay = float(uv_t[i, 0, 0] * grid), float(uv_t[i, 0, 1] * grid)
        bx, by = float(uv_t[i, 1, 0] * grid), float(uv_t[i, 1, 1] * grid)
        cx_, cy_ = float(uv_t[i, 2, 0] * grid), float(uv_t[i, 2, 1] * grid)
        denom = (by - cy_) * (ax - cx_) + (cx_ - bx) * (ay - cy_)
        if abs(denom) < 1e-6:
            continue
        inv_d = 1.0 / denom
        xs = np.arange(x0, x1 + 1, dtype=np.float32) + 0.5
        ys = np.arange(y0, y1 + 1, dtype=np.float32) + 0.5
        gx, gy = np.meshgrid(xs, ys)
        l1 = ((by - cy_) * (gx - cx_) + (cx_ - bx) * (gy - cy_)) * inv_d
        l2 = ((cy_ - ay) * (gx - cx_) + (ax - cx_) * (gy - cy_)) * inv_d
        l3 = 1.0 - l1 - l2
        inside = (l1 >= 0.0) & (l2 >= 0.0) & (l3 >= 0.0)
        if not np.any(inside):
            continue
        p0, p1, p2 = P_sym[T_cw[i, 0]], P_sym[T_cw[i, 1]], P_sym[T_cw[i, 2]]
        # Interpolated 3D mirror-canonical position at every pixel inside this triangle
        pi = (
            l1[inside, None] * p0[None, :]
            + l2[inside, None] * p1[None, :]
            + l3[inside, None] * p2[None, :]
        )
        sl_mn = mn[y0:y1 + 1, x0:x1 + 1]
        sl_mx = mx[y0:y1 + 1, x0:x1 + 1]
        sl_cnt = cnt[y0:y1 + 1, x0:x1 + 1]
        sl_mn[inside] = np.minimum(sl_mn[inside], pi)
        sl_mx[inside] = np.maximum(sl_mx[inside], pi)
        sl_cnt[inside] += 1
    span = np.where(cnt >= 2, np.linalg.norm(mx - mn, axis=2), 0.0)
    shared = (span > dist_thresh).astype(np.float32)
    # Dilate 1 cell (@256 -> 4px @1024) + smooth 2-pass blur so transitions are invisible
    p = np.pad(shared, 1, mode="edge")
    shared = np.maximum.reduce([p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:], p[1:-1, :-2], p[1:-1, 1:-1], p[1:-1, 2:], p[2:, :-2], p[2:, 1:-1], p[2:, 2:]])
    for _ in range(2):
        p = np.pad(shared, 1, mode="edge")
        shared = (p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:] + p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:] + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]) / 9.0
    scale = res // grid
    if scale * grid == res:
        up = np.repeat(np.repeat(shared, scale, axis=0), scale, axis=1)
    else:
        ys_i = np.clip((np.arange(res) * grid) // res, 0, grid - 1)
        xs_i = np.clip((np.arange(res) * grid) // res, 0, grid - 1)
        up = shared[np.ix_(ys_i, xs_i)]
    return np.clip(up, 0.0, 1.0)
def filter_stretched_uv_tris(P: np.ndarray, UV_gltf: np.ndarray, T_cw: np.ndarray):
    # Exclude degenerate/unwrapped sliver triangles whose UV covers huge texture area relative to 3D area.
    a, b, c = T_cw[:, 0], T_cw[:, 1], T_cw[:, 2]
    e1 = P[b] - P[a]
    e2 = P[c] - P[a]
    area3d = 0.5 * np.linalg.norm(np.cross(e1, e2), axis=1)
    u0, u1, u2 = UV_gltf[a, 0], UV_gltf[b, 0], UV_gltf[c, 0]
    v0, v1, v2 = UV_gltf[a, 1], UV_gltf[b, 1], UV_gltf[c, 1]
    uv_area = 0.5 * np.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0))
    valid3d = area3d > 1e-8
    ratio = np.where(valid3d, uv_area / np.maximum(area3d, 1e-8), 0.0)
    med = float(np.median(ratio[valid3d & (uv_area > 1e-7)])) if np.any(valid3d & (uv_area > 1e-7)) else 1.0
    # Drop giant stretched default-UV slivers (e.g. 10 cm^2 hidden strip covering 50% of UV space -> ratio > 10x median)
    stretched = ((uv_area > 0.015) & (ratio > max(8.0 * med, 12.0))) | ((uv_area > 0.12) & (area3d < 0.02))
    keep = np.where(~stretched)[0]
    return T_cw[keep], int(np.sum(stretched))
def partition_uv_islands_non_overlapping(P: np.ndarray, UV_gltf: np.ndarray, T_cw: np.ndarray, grid: int = 128, max_layers: int = 18):
    # Group triangles by UV-connected islands and pack into non-overlapping layers using full triangle UV coverage.
    n_t = len(T_cw)
    uv_q = np.round(UV_gltf * 2048.0).astype(np.int32)
    v2t = defaultdict(list)
    for ti in range(n_t):
        a, b, c = int(T_cw[ti, 0]), int(T_cw[ti, 1]), int(T_cw[ti, 2])
        if a == b or b == c or a == c:
            continue
        for vi in (a, b, c):
            v2t[(int(uv_q[vi, 0]), int(uv_q[vi, 1]))].append(ti)
    vis = np.zeros(n_t, dtype=bool)
    islands = []
    for i in range(n_t):
        if vis[i]:
            continue
        a, b, c = int(T_cw[i, 0]), int(T_cw[i, 1]), int(T_cw[i, 2])
        if a == b or b == c or a == c:
            vis[i] = True
            continue
        q = deque([i])
        vis[i] = True
        grp = []
        while q:
            u = q.popleft()
            grp.append(u)
            for vi in (int(T_cw[u, 0]), int(T_cw[u, 1]), int(T_cw[u, 2])):
                for nb in v2t[(int(uv_q[vi, 0]), int(uv_q[vi, 1]))]:
                    if not vis[nb]:
                        vis[nb] = True
                        q.append(nb)
        # Rasterize FULL triangle UV bounding boxes onto occupancy grid (catches big triangles spanning over small ones!)
        cells = set()
        for ti in grp:
            t_u = UV_gltf[T_cw[ti], 0]
            t_v = UV_gltf[T_cw[ti], 1]
            x0 = max(0, min(grid - 1, int(math.floor(float(t_u.min()) * grid))))
            x1 = max(0, min(grid - 1, int(math.floor(float(t_u.max()) * grid))))
            y0 = max(0, min(grid - 1, int(math.floor(float(t_v.min()) * grid))))
            y1 = max(0, min(grid - 1, int(math.floor(float(t_v.max()) * grid))))
            for gx in range(x0, x1 + 1):
                for gy in range(y0, y1 + 1):
                    cells.add((gx, gy))
        islands.append((grp, cells))
    # Largest islands first -> greedy strictly non-overlapping layer assignment
    islands.sort(key=lambda x: -len(x[1]))
    layer_tris = []
    layer_cells = []
    for grp, cells in islands:
        placed = False
        best_li = 0
        best_ov = 10**9
        for li in range(len(layer_cells)):
            ov = len(cells & layer_cells[li])
            if ov == 0:
                layer_tris[li].extend(grp)
                layer_cells[li].update(cells)
                placed = True
                break
            if ov < best_ov:
                best_ov = ov
                best_li = li
        if not placed:
            if len(layer_cells) < max_layers:
                layer_tris.append(list(grp))
                layer_cells.append(set(cells))
            else:
                layer_tris[best_li].extend(grp)
                layer_cells[best_li].update(cells)
    return [np.asarray(lt, dtype=np.int32) for lt in layer_tris if lt]
def setup_cycles_optix():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.refresh_devices()
    used_gpu = False
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            devs = [d for d in prefs.devices if d.type == backend]
            if devs:
                for d in prefs.devices:
                    d.use = (d.type == backend)
                scene.cycles.device = "GPU"
                used_gpu = True
                print(f"Cycles backend: {backend} ({[d.name for d in devs]})")
                break
        except Exception:
            pass
    if not used_gpu:
        scene.cycles.device = "CPU"
        print("Cycles backend: CPU fallback")
    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = False  # AO emission bake is ultra-clean at 64 samples; avoids denoise smear
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 0
    scene.cycles.transmission_bounces = 0
    scene.cycles.volume_bounces = 0
    scene.cycles.transparent_max_bounces = 0
def make_ao_bake_material(img: bpy.types.Image, distance: float = 0.36):
    mat = bpy.data.materials.new("AO_BAKE_MAT")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    n_out = nt.nodes.new("ShaderNodeOutputMaterial")
    n_emit = nt.nodes.new("ShaderNodeEmission")
    n_comb = nt.nodes.new("ShaderNodeCombineColor")
    n_ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    n_ao.samples = 16
    n_ao.only_local = False
    n_ao.inputs["Distance"].default_value = distance
    n_ao.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    # R = AO value [0..1], G = 1.0 exact coverage mask (cleared background is G=0.0!)
    n_comb.inputs["Green"].default_value = 1.0
    n_comb.inputs["Blue"].default_value = 0.0
    nt.links.new(n_ao.outputs["AO"], n_comb.inputs["Red"])
    nt.links.new(n_comb.outputs["Color"], n_emit.inputs["Color"])
    nt.links.new(n_emit.outputs["Emission"], n_out.inputs["Surface"])
    n_tex = nt.nodes.new("ShaderNodeTexImage")
    n_tex.image = img
    nt.nodes.active = n_tex
    return mat
def save_gray_png_blender(arr_01: np.ndarray, out_png: pathlib.Path):
    # Save top-down float32 [0..1] grayscale array as PNG using Blender's native image I/O.
    h, w = arr_01.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    flip = arr_01[::-1, :]
    rgba[:, :, 0] = flip
    rgba[:, :, 1] = flip
    rgba[:, :, 2] = flip
    im = bpy.data.images.new("_SAVE_TMP", width=w, height=h, alpha=False, float_buffer=False)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(rgba.ravel())
    im.filepath_raw = str(out_png)
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
def bake_cockpit_ao(world_meshes: dict):
    # Bake overlap-safe Cycles 3D contact AO maps for all target cockpit sheets.
    AO_OUT.mkdir(parents=True, exist_ok=True)
    # Clear scene completely and build pure static EN occluder scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_cycles_optix()
    occ_mat = bpy.data.materials.new("OCC_MAT")
    occ_mat.use_nodes = True
    occ_objs = {}
    for nm in sorted(OCCLUDER_STATIC_NODES):
        if nm not in world_meshes:
            continue
        m = world_meshes[nm]
        obj = build_blender_object(f"OCC_{nm}", m["P"], m["UV_gltf"], m["T_cw"], world_offset=m["translation"])
        obj.data.materials.append(occ_mat)
        occ_objs[nm] = obj
    print(f"AO occluder scene built: {len(occ_objs)} static EN meshes")
    baked_summary = {}
    for mat_name, out_stem, res, node_names in AO_BAKE_JOBS:
        t0 = time.time()
        # Concatenate target nodes in world space
        Ps, UVs, Ts = [], [], []
        v_off = 0
        for nm in node_names:
            if nm not in world_meshes:
                continue
            m = world_meshes[nm]
            Ps.append(m["P"] + m["translation"])
            UVs.append(m["UV_gltf"])
            Ts.append(m["T_cw"].astype(np.int32) + v_off)
            v_off += len(m["P"])
        if not Ps:
            continue
        P_all = np.vstack(Ps)
        UV_all = np.vstack(UVs)
        T_all_raw = np.vstack(Ts)
        T_all, n_dropped = filter_stretched_uv_tris(P_all, UV_all, T_all_raw)
        layers = partition_uv_islands_non_overlapping(P_all, UV_all, T_all, grid=128, max_layers=18)
        # Keep full original occluder copies hidden ONLY for the current layer being baked so all other geometry (including stretched sliver faces and other layers) stays intact as occluders!
        for nm in node_names:
            if nm in occ_objs:
                occ_objs[nm].hide_render = True
        # Build temporary layer objects (plus dropped stretched faces as occluder-only so 3D enclosure stays intact)
        layer_objs = []
        for li, lt in enumerate(layers):
            sub_T = T_all[lt]
            uniq, inv = np.unique(sub_T, return_inverse=True)
            sub_P = P_all[uniq]
            sub_UV = UV_all[uniq]
            sub_T_local = inv.reshape(-1, 3).astype(np.uint32)
            lo = build_blender_object(f"BAKE_{out_stem}_L{li}", sub_P, sub_UV, sub_T_local)
            lo.data.materials.append(occ_mat)
            layer_objs.append(lo)
        sum_ao = np.zeros((res, res), dtype=np.float32)
        max_ao = np.zeros((res, res), dtype=np.float32)
        min_ao = np.full((res, res), 2.0, dtype=np.float32)
        cnt_ao = np.zeros((res, res), dtype=np.float32)
        img = bpy.data.images.new(f"IMG_{out_stem}", width=res, height=res, alpha=True, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        bake_mat = make_ao_bake_material(img, distance=0.36)
        for li, lo in enumerate(layer_objs):
            lo.data.materials[0] = bake_mat
            bpy.ops.object.select_all(action="DESELECT")
            lo.select_set(True)
            bpy.context.view_layer.objects.active = lo
            bpy.ops.object.bake(
                type="EMIT",
                margin=10,
                margin_type="ADJACENT_FACES",
                use_clear=True,
                use_selected_to_active=False,
            )
            px = np.empty(res * res * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(res, res, 4)[::-1, :, :]
            ao_val = np.clip(px[:, :, 0], 0.0, 1.0)
            cov_m = (px[:, :, 1] > 0.5)
            sum_ao += np.where(cov_m, ao_val, 0.0)
            max_ao = np.where(cov_m, np.maximum(max_ao, ao_val), max_ao)
            min_ao = np.where(cov_m, np.minimum(min_ao, ao_val), min_ao)
            cnt_ao += cov_m.astype(np.float32)
            lo.data.materials[0] = occ_mat
        for lo in layer_objs:
            bpy.data.objects.remove(lo, do_unlink=True)
        bpy.data.images.remove(img)
        bpy.data.materials.remove(bake_mat)
        for nm in node_names:
            if nm in occ_objs:
                occ_objs[nm].hide_render = False
        covered = cnt_ao > 0.5
        mean_ao = np.where(covered, sum_ao / np.maximum(cnt_ao, 1.0), 1.0)
        spread = np.where(covered & (cnt_ao > 1.5), max_ao - min_ao, 0.0)
        # Smooth transition from mean (spread <= 0.08) to pure max (spread >= 0.18)
        w_max = np.clip((spread - 0.08) / 0.10, 0.0, 1.0)
        merged = np.where(covered, w_max * max_ao + (1.0 - w_max) * mean_ao, 1.0)
        # Neutralize non-symmetric shared paint swatches (>8 cm apart in exact interpolated mirror-canonical space) -> 1.0
        shared_mask = compute_nonsym_overlap_mask(P_all, UV_all, T_all, res=res, grid=256, dist_thresh=0.08)
        merged = merged * (1.0 - shared_mask) + 1.0 * shared_mask
        out_png = AO_OUT / f"{out_stem}_AO3D.png"
        save_gray_png_blender(merged, out_png)
        cov_pct = 100.0 * float(covered.mean())
        sh_pct = 100.0 * float((shared_mask > 0.5).mean())
        p05, p50, p95 = np.percentile(merged[covered], [5, 50, 95]) if np.any(covered) else (1.0, 1.0, 1.0)
        print(f"  Baked {out_stem:28s} ({len(layers):2d} layers, drop={n_dropped:2d}, sh={sh_pct:4.1f}%, {res}px, {time.time()-t0:.1f}s) cov={cov_pct:4.1f}% p05={p05:.2f} p50={p50:.2f} p95={p95:.2f}")
        baked_summary[out_stem] = {
            "layers": len(layers),
            "res": res,
            "cov_pct": round(cov_pct, 1),
            "p05": round(float(p05), 3),
            "p50": round(float(p50), 3),
            "p95": round(float(p95), 3),
        }
    return baked_summary
def render_before_after_preview(orig_meshes: dict, upg_meshes: dict, preview_dir: pathlib.Path):
    # Render raw Before/After shaded clay frames for Yoke, Chair, and Glareshield (composited via Pillow outside Blender).
    shots = [
        ("yoke", "Captain Yoke (Subsurf+WN)", ["CK_DT_controlls_yoke_roll_b0020", "CK_DT_controlls_yoke_pitch_b0019"],
         (0.74, -1.48, 20.82), (0.49, -1.66, 21.31)),
        ("chair", "Captain Chair (Subsurf+WN)", ["CKS_CH", "CK_CH_VIS_b0001"],
         (-0.08, -1.18, 21.25), (0.48, -1.65, 20.52)),
        ("glare", "Glareshield & Pillars (Bevel+WN)", ["CKS_C2", "CKS_WI"],
         (0.32, -1.32, 20.85), (0.05, -1.40, 21.65)),
    ]
    tmp_dir = preview_dir / "_tmp_mesh_prev"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    meta = []
    for slug, title, nms, cam_pos, tgt_pos in shots:
        tri_pair = {}
        for tag, src_dict in (("BEFORE", orig_meshes), ("AFTER", upg_meshes)):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            setup_cycles_optix()
            scene = bpy.context.scene
            scene.cycles.samples = 24
            scene.render.resolution_x = 560
            scene.render.resolution_y = 380
            scene.render.image_settings.file_format = "PNG"
            mat = bpy.data.materials.new("CLAY")
            mat.use_nodes = True
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            bsdf.inputs["Base Color"].default_value = (0.34, 0.42, 0.44, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.32
            bsdf.inputs["Metallic"].default_value = 0.15
            for nm in nms:
                if nm not in src_dict:
                    continue
                m = src_dict[nm]
                obj = build_blender_object(f"{tag}_{nm}", m["P"], m["UV_gltf"], m["T_cw"], world_offset=m["translation"])
                obj.data.materials.append(mat)
                me = obj.data
                loops_v = np.empty(len(me.loops), dtype=np.int32)
                me.loops.foreach_get("vertex_index", loops_v)
                me.normals_split_custom_set(m["N"][loops_v].tolist())
            world = bpy.data.worlds.new("W")
            scene.world = world
            world.use_nodes = True
            world.node_tree.nodes["Background"].inputs[0].default_value = (0.14, 0.15, 0.17, 1.0)
            for lpos, energy in [
                ((cam_pos[0] + 0.6, cam_pos[1] + 0.9, cam_pos[2] - 0.3), 120.0),
                ((cam_pos[0] - 0.8, cam_pos[1] + 0.4, cam_pos[2] + 0.4), 70.0),
            ]:
                ld = bpy.data.lights.new("L", type="AREA")
                ld.energy = energy
                ld.size = 0.8
                lo = bpy.data.objects.new("L", ld)
                lo.location = lpos
                lo.rotation_euler = (Vector(tgt_pos) - Vector(lpos)).to_track_quat("-Z", "Y").to_euler()
                bpy.context.collection.objects.link(lo)
            cd = bpy.data.cameras.new("C")
            cd.lens = 38.0
            co = bpy.data.objects.new("C", cd)
            co.location = cam_pos
            co.rotation_euler = (Vector(tgt_pos) - Vector(cam_pos)).to_track_quat("-Z", "Y").to_euler()
            bpy.context.collection.objects.link(co)
            scene.camera = co
            out_f = tmp_dir / f"{tag}_{slug}.png"
            scene.render.filepath = str(out_f)
            bpy.ops.render.render(write_still=True)
            tri_pair[tag] = sum(len(src_dict[nm]["T_cw"]) for nm in nms if nm in src_dict)
        meta.append({"slug": slug, "title": title, "BEFORE": tri_pair["BEFORE"], "AFTER": tri_pair["AFTER"]})
    (tmp_dir / "shots.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Rendered {len(meta)*2} raw preview frames in {tmp_dir}")
def main():
    t_all = time.time()
    gl = json.load(open(STAGE / "TU154_INTERIOR.gltf", "r", encoding="utf-8"))
    bn = (STAGE / "TU154_INTERIOR.bin").read_bytes()
    # Decode all needed nodes (upgraded targets + static AO occluders)
    pmap = build_parent_map(gl)
    all_needed = GROUP_A_SUBSURF | GROUP_B_BEVEL | OCCLUDER_STATIC_NODES
    orig_meshes = {}
    for nm in sorted(all_needed):
        if any(n.get("name") == nm for n in gl["nodes"]):
            orig_meshes[nm] = decode_node_prim(gl, bn, pmap, nm)
    MESH_OUT.mkdir(parents=True, exist_ok=True)
    upg_meshes = dict(orig_meshes)
    bin_chunks = []
    bin_off = 0
    manifest_meshes = {}
    def append_bin(b: bytes) -> int:
        nonlocal bin_off
        pad = (4 - (len(b) % 4)) % 4
        off = bin_off
        bin_chunks.append(b)
        if pad:
            bin_chunks.append(b"\x00" * pad)
        bin_off += len(b) + pad
        return off
    ao_only = "--ao-only" in sys.argv
    if ao_only and (MESH_OUT / "cockpit_mesh.json").exists():
        # Reuse already-verified staged meshes for instant AO-only rebake
        m_meta = json.loads((MESH_OUT / "cockpit_mesh.json").read_text(encoding="utf-8"))["meshes"]
        m_bin = (MESH_OUT / "cockpit_mesh.bin").read_bytes()
        for nm, mm in m_meta.items():
            if nm not in orig_meshes:
                continue
            nv = mm["vertexCount"]
            raw = np.frombuffer(m_bin, dtype=np.uint8, count=nv * 36, offset=mm["vByteOffset"]).reshape(nv, 36)
            P_new = raw[:, 0:12].copy().view(np.float32).reshape(nv, 3).astype(np.float64)
            N_new = raw[:, 16:19].copy().view(np.int8).astype(np.float64) / 127.0
            UV_new = raw[:, 20:24].copy().view(np.float16).astype(np.float32).reshape(nv, 2)
            T_new = np.frombuffer(m_bin, dtype=np.uint16, count=mm["indexCount"], offset=mm["iByteOffset"]).reshape(-1, 3).copy()
            upg_meshes[nm] = {**orig_meshes[nm], "P": P_new, "N": N_new, "UV_gltf": UV_new, "T_cw": T_new}
        print(f"Loaded {len(m_meta)} staged upgraded meshes (--ao-only)")
    else:
        print("=== STEP 1: SELECTIVE LOW-POLY COCKPIT MESH UPGRADE ===")
        bpy.ops.wm.read_factory_settings(use_empty=True)
        for nm in sorted(GROUP_A_SUBSURF | GROUP_B_BEVEL):
            if nm not in orig_meshes:
                continue
            m = orig_meshes[nm]
            mode = "subsurf" if nm in GROUP_A_SUBSURF else "bevel"
            is_c2 = (nm == "CKS_C2")
            obj = build_blender_object(nm, m["P"], m["UV_gltf"], m["T_cw"])
            P_new, N_new, UV_new, T_new, stats = upgrade_mesh_object(obj, mode, is_c2=is_c2)
            bpy.data.objects.remove(obj, do_unlink=True)
            if mode == "bevel" and stats["max_bnd_mm"] > 0.15:
                raise RuntimeError(f"SAFETY ABORT: {nm} open boundary moved {stats['max_bnd_mm']} mm (> 0.15 mm)!")
            if len(P_new) >= 58000:
                raise RuntimeError(f"SAFETY ABORT: {nm} vertex count {len(P_new)} too close to uint16 limit!")
            vb, ib, meta = pack_vtx_v2(P_new, N_new, UV_new, T_new)
            v_off = append_bin(vb)
            i_off = append_bin(ib)
            manifest_meshes[nm] = {
                "mode": mode,
                "origTris": len(m["T_cw"]),
                "origVerts": len(m["P"]),
                "vByteOffset": v_off,
                "vByteLength": len(vb),
                "iByteOffset": i_off,
                "iByteLength": len(ib),
                **meta,
                **stats,
            }
            upg_meshes[nm] = {
                **m,
                "P": P_new,
                "N": N_new,
                "UV_gltf": UV_new,
                "T_cw": T_new,
            }
            print(
                f"  {nm:42s} [{mode:7s}] tris {len(m['T_cw']):5d} -> {len(T_new):5d} | "
                f"verts {len(m['P']):5d} -> {len(P_new):5d} | bevel={stats['n_bevel']:4d} bndErr={stats['max_bnd_mm']:.3f}mm"
            )
        for en_nm, ru_nm in [
            ("CKS_WI", "CKS_WIR"),
            ("CK_WI_anim_cockpit_window_left_b0001", "CK_WIR_anim_cockpit_window_left_b0001"),
            ("CK_WI_anim_cockpit_window_right_b0003", "CK_WIR_anim_cockpit_window_right_b0003"),
        ]:
            if en_nm in manifest_meshes and ru_nm in manifest_meshes:
                assert manifest_meshes[en_nm]["primitiveCount"] == manifest_meshes[ru_nm]["primitiveCount"], f"EN/RUS mismatch {en_nm}/{ru_nm}"
        (MESH_OUT / "cockpit_mesh.bin").write_bytes(b"".join(bin_chunks))
        (MESH_OUT / "cockpit_mesh.json").write_text(json.dumps({"meshes": manifest_meshes}, indent=2), encoding="utf-8")
        print(f"Staged {len(manifest_meshes)} upgraded cockpit meshes ({bin_off/1048576:.2f} MB)")
    print("\n=== STEP 2: OVERLAP-SAFE CYCLES OPTIX 3D COCKPIT AO BAKE ===")
    ao_summary = bake_cockpit_ao(upg_meshes)
    if not ao_only:
        prev_dir = pathlib.Path(os.environ.get("TU154_PREVIEW_DIR", str(ROOT / "port" / "msfs" / "stage" / "cockpit_mesh")))
        prev_dir.mkdir(parents=True, exist_ok=True)
        render_before_after_preview(orig_meshes, upg_meshes, prev_dir)
    print(f"\nALL DONE in {time.time() - t_all:.1f}s")
if __name__ == "__main__":
    main()
