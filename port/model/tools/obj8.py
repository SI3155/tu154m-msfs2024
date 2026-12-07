import os
_REL_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
# X-Plane OBJ8 reader and Blender builder for the Tu-154 model import.
import bpy, json, math, os
import numpy as np
HERE = os.path.join(_REL_ROOT, "port", "model")
SRC = os.path.join(_REL_ROOT, "felis_ce", "objects") + os.sep
STATE = json.load(open(os.path.join(HERE, "state", "parked_state.json")))
# X-Plane OBJ frame (x right, y up, z aft) -> Blender (x port, y aft, z up); origin = the acf attachment point
XP2B = np.array([[-1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)
def _rotm(axis, ang):
    a = np.asarray(axis, float); nrm = np.linalg.norm(a)
    if nrm < 1e-12: return np.eye(4)
    x, y, z = a / nrm; c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang)); C = 1 - c
    m = np.eye(4); m[:3, :3] = [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]]
    return m
def _key_interp(keys, x):
    # piecewise-linear key table (X-Plane clamps outside the table)
    ks = sorted(keys, key=lambda k: k[0])
    if x <= ks[0][0]: return np.array(ks[0][1], float)
    if x >= ks[-1][0]: return np.array(ks[-1][1], float)
    for (a, va), (b, vb) in zip(ks, ks[1:]):
        if a <= x <= b:
            f = (x - a) / (b - a) if b > a else 1.0
            return np.array(va, float) + (np.array(vb, float) - np.array(va, float)) * f
def _val(name):
    return float(STATE.get(name, 0.0))
def load_obj8(path, lights=None, keep_hidden=False, rules=None):
    # Vertex table, index table and draws (offset, count or 0 if hidden, matrix, lod) at STATE.
    VT = []; IDX = []; draws = []; stack = [np.eye(4)]; vis = [True]; lod = 0; lods = 0; pend = None; hides = [[]]
    with open(path, "r", errors="ignore") as fh:
        for line in fh:
            t = line.split()
            if not t: continue
            k = t[0]
            if k == "VT": VT.append([float(v) for v in t[1:9]])
            elif k in ("IDX10", "IDX"): IDX.extend(int(v) for v in t[1:])
            elif k == "ATTR_LOD": lods += 1; lod = lods
            elif k == "ANIM_begin": stack.append(stack[-1].copy()); vis.append(vis[-1]); hides.append(list(hides[-1]))
            elif k == "ANIM_end": stack.pop(); vis.pop(); hides.pop()
            elif k in ("ANIM_hide", "ANIM_show") and len(t) >= 4:
                if float(t[1]) <= _val(t[3]) <= float(t[2]): vis[-1] = (k == "ANIM_show")
                hides[-1].append(" ".join(t[:4]))
            elif k in ("LIGHT_NAMED", "LIGHT_PARAM", "LIGHT_CUSTOM", "LIGHT_SPILL_CUSTOM") and lights is not None:
                lights.append((k, t[1:], stack[-1].copy(), list(hides[-1])))
            elif k == "ANIM_trans" and len(t) >= 7:
                p = [float(v) for v in t[1:4]]
                if len(t) >= 10: p = _key_interp([(float(t[7]), p), (float(t[8]), [float(v) for v in t[4:7]])], _val(t[9]))
                m = np.eye(4); m[:3, 3] = p; stack[-1] = stack[-1] @ m
            elif k == "ANIM_rotate" and len(t) >= 6:
                a = float(t[4])
                if len(t) >= 9: a = float(_key_interp([(float(t[6]), [a]), (float(t[7]), [float(t[5])])], _val(t[8]))[0])
                stack[-1] = stack[-1] @ _rotm([float(t[1]), float(t[2]), float(t[3])], a)
            elif k == "ANIM_trans_begin": pend = ("t", None, t[-1], [])
            elif k == "ANIM_rotate_begin": pend = ("r", [float(t[1]), float(t[2]), float(t[3])], t[-1], [])
            elif k == "ANIM_trans_key" and pend and pend[0] == "t": pend[3].append((float(t[1]), [float(t[2]), float(t[3]), float(t[4])]))
            elif k == "ANIM_rotate_key" and pend and pend[0] == "r": pend[3].append((float(t[1]), [float(t[2])]))
            elif k in ("ANIM_trans_end", "ANIM_rotate_end") and pend:
                if pend[3]:
                    v = _key_interp(pend[3], _val(pend[2]))
                    if pend[0] == "t": m = np.eye(4); m[:3, 3] = v; stack[-1] = stack[-1] @ m
                    else: stack[-1] = stack[-1] @ _rotm(pend[1], float(v[0]))
                pend = None
            elif k == "TRIS":
                draws.append((int(t[1]), int(t[2]) if (vis[-1] or keep_hidden) else 0, stack[-1].copy(), lod))
                if rules is not None: rules.append((vis[-1], "; ".join(hides[-1])))
    return np.array(VT, float), np.array(IDX, np.int64), draws, lods
def obj8_textures(path):
    tex = {}
    with open(path, "r", errors="ignore") as fh:
        for line in fh:
            t = line.split()
            if t and t[0] in ("TEXTURE", "TEXTURE_NORMAL", "TEXTURE_LIT"): tex[t[0]] = " ".join(t[1:])
            if t and t[0] in ("VT", "IDX10", "IDX", "TRIS"): break
    return tex
def obj8_groups(path, keep_hidden=False):
    # Draws grouped by the innermost animation dataref -> {label: [(offset, count, matrix, lod, block, light, (visible at STATE, hide/show rules))]}.
    R = []; VT, IDX, draws, nl = load_obj8(path, keep_hidden=keep_hidden, rules=R)
    with open(path, "r", errors="ignore") as fh:
        lines = fh.readlines()
    labels = []; lab = ["static"]; blocks = []; bstack = [0]; nb = 0; lights = []; light = ""
    for line in lines:
        t = line.split()
        if not t: continue
        # ATTR_light_level is draw state (not scoped by ANIM blocks): it holds until the next one or ATTR_reset
        if t[0] == "ATTR_light_level" and len(t) >= 4: light = t[3]
        elif t[0] in ("ATTR_reset", "ATTR_light_level_reset"): light = ""
        if t[0] == "ANIM_begin": lab.append(lab[-1]); nb += 1; bstack.append(nb)
        elif t[0] == "ANIM_end": lab.pop(); bstack.pop()
        elif t[0] in ("ANIM_rotate", "ANIM_trans", "ANIM_hide", "ANIM_show") and len(t) > 1:
            if t[-1] != "none": lab[-1] = t[-1]
        elif t[0] in ("ANIM_rotate_begin", "ANIM_trans_begin") and len(t) > 1:
            lab[-1] = t[-1]
        elif t[0] == "TRIS": labels.append(lab[-1]); blocks.append(bstack[-1]); lights.append(light)
    out = {}
    for (o, c, M, lod), L, B, LL, RR in zip(draws, labels, blocks, lights, R):
        out.setdefault(L, []).append((o, c, M, lod, B, LL, RR))
    return VT, IDX, out, nl
def build_obj8_split(path, coll, prefix, post=np.eye(4), lod_keep=(0, 1), split_light=False, keep_hidden=False):
    # One Blender object per animation group.
    VT, IDX, groups, nl = obj8_groups(path, keep_hidden); tex = obj8_textures(path); stem = os.path.splitext(os.path.basename(path))[0]
    sg = {}
    for label, ds in groups.items():
        for d in ds:
            key = (label, d[5] if split_light else None, d[6][1] if keep_hidden else None)
            sg.setdefault(key, []).append(d)
    out = []
    for (label, light, vrules), ds in sg.items():
        V = []; F = []; UV = []; NR = []; BLK = []; LIT = []; refs = [""]; off = 0; parked = []
        for o, c, M, lod, blk, lit, (vis, _r) in ds:
            parked.append(vis)
            if c == 0 or lod not in lod_keep: continue
            ids = IDX[o:o + c]; uniq, inv = np.unique(ids, return_inverse=True)
            p = VT[uniq, :3]; W = post @ XP2B @ M
            V.append((W @ np.c_[p, np.ones(len(p))].T).T[:, :3]); UV.append(VT[uniq, 6:8])
            nrm = (W[:3, :3] @ VT[uniq, 3:6].T).T; NR.append(nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9))
            F.append(inv.reshape(-1, 3) + off); off += len(uniq); BLK.append(np.full(c // 3, blk, np.int32))
            if lit not in refs: refs.append(lit)
            LIT.append(np.full(c // 3, refs.index(lit), np.int32))
        if not V: continue
        V = np.vstack(V); F = np.vstack(F)[:, [0, 2, 1]]; UV = np.vstack(UV); NR = np.vstack(NR); BLK = np.concatenate(BLK)
        LIT = np.concatenate(LIT)
        name = f"{prefix}__{label.replace('/', '.')[-40:]}" if label != "static" else prefix
        if light: name += "__L." + light.split("/")[-1][-18:]
        if keep_hidden and ds and not any(d[6][0] for d in ds): name += "__hid"
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
        me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
        me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", (np.arange(len(F)) * 3).astype(np.int32))
        fl = F.ravel()
        me.uv_layers.new(name="UV0").data.foreach_set("uv", UV[fl].astype(np.float32).ravel())
        me.attributes.new("NXP", "FLOAT_VECTOR", "CORNER").data.foreach_set("vector", NR[fl].astype(np.float32).ravel())
        me.attributes.new("fe_block", "INT", "FACE").data.foreach_set("value", BLK)
        me.attributes.new("fe_light", "INT", "FACE").data.foreach_set("value", LIT)
        me.update(); me.polygons.foreach_set("use_smooth", np.ones(len(F), bool)); me.update()
        ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
        ob["fe_src"] = stem; ob["fe_group"] = label
        ob["fe_tex"] = tex.get("TEXTURE", ""); ob["fe_nml"] = tex.get("TEXTURE_NORMAL", ""); ob["fe_lit"] = tex.get("TEXTURE_LIT", "")
        ob["fe_light_refs"] = refs
        if keep_hidden:
            ob["fe_vis_rules"] = vrules or ""
            ob["fe_vis_parked"] = bool(any(parked))
            if any(parked) != all(parked): ob["fe_vis_mixed"] = True  # same rules, different result: should not happen
            if not any(parked): ob.hide_render = True; ob.hide_set(True)
        out.append(ob)
    return out
def apply_nxp(o):
    # use Felis' own vertex normals as custom split normals
    me = o.data; a = me.attributes.get("NXP")
    if a is None: return False
    n = np.zeros(len(me.loops) * 3, np.float32); a.data.foreach_get("vector", n); n = n.reshape(-1, 3)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    me.normals_split_custom_set(n.tolist()); me.update(); return True
EXPORTS = {"OBJ8_STATE": STATE, "load_obj8": load_obj8, "obj8_textures": obj8_textures, "obj8_groups": obj8_groups,
           "build_obj8_split": build_obj8_split, "apply_nxp": apply_nxp, "XP2B": XP2B, "SRC": SRC}
