# OBJ8 parser for the Tu-154 cockpit animation table (Felis files are read, never written).
import math
import numpy as np
POST_Y, POST_Z, YS = 0.0, 0.0, 1.0
C = np.array([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], float)
def to_tu(p):
    p = np.asarray(p, float)
    return np.stack([-p[..., 0], YS * (p[..., 2] + POST_Y), p[..., 1] + POST_Z], -1)
def dir_tu(d):
    d = np.asarray(d, float)
    v = np.stack([-d[..., 0], YS * d[..., 2], d[..., 1]], -1)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v
def rotm(axis, ang):
    a = np.asarray(axis, float)
    n = np.linalg.norm(a)
    if n < 1e-12:
        return np.eye(4)
    x, y, z = a / n
    c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    k = 1 - c
    m = np.eye(4)
    m[:3, :3] = [[c + x * x * k, x * y * k - z * s, x * z * k + y * s],
                 [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
                 [z * x * k - y * s, z * y * k + x * s, c + z * z * k]]
    return m
def trans(v):
    m = np.eye(4)
    m[:3, 3] = v
    return m
def interp_clamp(keys, x):
    ks = sorted(keys, key=lambda k: k[0])
    if x <= ks[0][0]:
        return np.array(ks[0][1], float)
    if x >= ks[-1][0]:
        return np.array(ks[-1][1], float)
    for (a, va), (b, vb) in zip(ks, ks[1:]):
        if a <= x <= b:
            f = (x - a) / (b - a) if b > a else 1.0
            return np.array(va, float) + (np.array(vb, float) - np.array(va, float)) * f
    return np.array(ks[-1][1], float)
def interp_x(keys, x):
    ks = sorted(keys, key=lambda k: k[0])
    if len(ks) == 1:
        return np.array(ks[0][1], float)
    if x <= ks[0][0]:
        (a, va), (b, vb) = ks[0], ks[1]
    elif x >= ks[-1][0]:
        (a, va), (b, vb) = ks[-2], ks[-1]
    else:
        for (a, va), (b, vb) in zip(ks, ks[1:]):
            if a <= x <= b:
                break
    f = (x - a) / (b - a) if b != a else 0.0
    return np.array(va, float) + (np.array(vb, float) - np.array(va, float)) * f
MANIP_FIELDS = {
    "ATTR_manip_drag_xy": ["cursor", "dx", "dy", "v1min", "v1max", "v2min", "v2max", "dref1", "dref2"],
    "ATTR_manip_drag_axis": ["cursor", "dx", "dy", "dz", "v1", "v2", "dref1"],
    "ATTR_manip_drag_axis_pix": ["cursor", "dxpix", "step", "exp", "v1", "v2", "dref1"],
    "ATTR_manip_command": ["cursor", "cmd1"],
    "ATTR_manip_command_axis": ["cursor", "dx", "dy", "dz", "cmd1", "cmd2"],
    "ATTR_manip_push": ["cursor", "v1", "v2", "dref1"],
    "ATTR_manip_radio": ["cursor", "v1", "dref1"],
    "ATTR_manip_toggle": ["cursor", "v1", "v2", "dref1"],
    "ATTR_manip_delta": ["cursor", "down", "hold", "v1", "v2", "dref1"],
    "ATTR_manip_wrap": ["cursor", "down", "hold", "v1", "v2", "dref1"],
    "ATTR_manip_command_knob": ["cursor", "cmd1", "cmd2"],
    "ATTR_manip_command_switch_up_down": ["cursor", "cmd1", "cmd2"],
    "ATTR_manip_command_switch_left_right": ["cursor", "cmd1", "cmd2"],
    "ATTR_manip_command_knob2": ["cursor", "cmd1"],
    "ATTR_manip_command_switch_up_down2": ["cursor", "cmd1"],
    "ATTR_manip_command_switch_left_right2": ["cursor", "cmd1"],
    "ATTR_manip_axis_knob": ["cursor", "v1", "v2", "click", "hold", "dref1"],
    "ATTR_manip_axis_switch_up_down": ["cursor", "v1", "v2", "click", "hold", "dref1"],
    "ATTR_manip_axis_switch_left_right": ["cursor", "v1", "v2", "click", "hold", "dref1"],
    "ATTR_manip_drag_rotate": ["cursor", "px", "py", "pz", "ax", "ay", "az", "ang1", "ang2", "lift",
                               "v1min", "v1max", "v2min", "v2max", "dref1", "dref2"],
}
NUMERIC = {"dx", "dy", "dz", "v1", "v2", "v1min", "v1max", "v2min", "v2max", "click", "hold", "down", "px", "py", "pz",
           "ax", "ay", "az", "ang1", "ang2", "lift", "dxpix", "step", "exp"}
def fnum(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None
class Block:
    __slots__ = ("id", "parent", "depth", "line", "end", "items", "children", "pos")
    def __init__(self, i, parent, depth, line):
        self.id, self.parent, self.depth, self.line, self.end, self.pos = i, parent, depth, line, None, None
        self.items = []
        self.children = []
NO_REF = {"none", "no_ref"}
def fold(c):
    if c["k"] not in ("RK", "TK"):
        return c
    vals = [np.asarray(v, float) for _, v in c["keys"]]
    if c["dref"] in NO_REF or all(np.allclose(v, vals[0], atol=1e-9) for v in vals):
        v0 = interp_clamp(c["keys"], 0.0)
        return dict(k="T", v=[float(x) for x in v0], line=c["line"]) if c["k"] == "TK" else             dict(k="R", axis=c["axis"], deg=float(v0), line=c["line"])
    return c
def parse(path):
    # dict(VT (n,8) array, IDX array, blocks [Block], manips [dict], draws [dict])
    VT, IDX = [], []
    root = Block(0, None, 0, 0)
    blocks, stack = [root], [root]
    manips, draws = [], []
    pend = None
    st = dict(enabled=True, panel=False, manip=None, light=None, solid=False)
    with open(path, "r", errors="ignore") as fh:
        for ln, line in enumerate(fh, 1):
            t = line.split()
            if not t:
                continue
            k = t[0]
            if k == "VT":
                VT.append([float(v) for v in t[1:9]])
                continue
            if k in ("IDX10", "IDX"):
                IDX.extend(int(v) for v in t[1:])
                continue
            if k == "ANIM_begin":
                b = Block(len(blocks), stack[-1].id, len(stack), ln)
                blocks.append(b)
                b.pos = len(stack[-1].items)
                stack[-1].items.append(("child", b.id))
                stack[-1].children.append(b.id)
                stack.append(b)
            elif k == "ANIM_end":
                stack[-1].end = ln
                stack.pop()
            elif k == "ANIM_trans":
                v = [float(x) for x in t[1:7]]
                if len(t) >= 10:
                    stack[-1].items.append(("cmd", fold(dict(k="TK", dref=t[9], keys=[(float(t[7]), v[:3]), (float(t[8]), v[3:6])], line=ln))))
                else:
                    stack[-1].items.append(("cmd", dict(k="T", v=v[:3], line=ln)))
            elif k == "ANIM_rotate":
                ax = [float(x) for x in t[1:4]]
                r1, r2 = float(t[4]), float(t[5])
                if len(t) >= 9:
                    stack[-1].items.append(("cmd", fold(dict(k="RK", axis=ax, dref=t[8], keys=[(float(t[6]), r1), (float(t[7]), r2)], line=ln))))
                else:
                    stack[-1].items.append(("cmd", dict(k="R", axis=ax, deg=r1, line=ln)))
            elif k == "ANIM_rotate_begin":
                pend = dict(k="RK", axis=[float(x) for x in t[1:4]], dref=t[4], keys=[], line=ln)
            elif k == "ANIM_trans_begin":
                pend = dict(k="TK", dref=t[1], keys=[], line=ln)
            elif k == "ANIM_rotate_key":
                pend["keys"].append((float(t[1]), float(t[2])))
            elif k == "ANIM_trans_key":
                pend["keys"].append((float(t[1]), [float(t[2]), float(t[3]), float(t[4])]))
            elif k in ("ANIM_rotate_end", "ANIM_trans_end"):
                stack[-1].items.append(("cmd", fold(pend)))
                pend = None
            elif k in ("ANIM_hide", "ANIM_show"):
                stack[-1].items.append(("cmd", dict(k="H" if k == "ANIM_hide" else "S", v1=float(t[1]), v2=float(t[2]),
                                                    dref=t[3] if len(t) > 3 else "", line=ln)))
            elif k == "ATTR_draw_disable":
                st["enabled"] = False
            elif k == "ATTR_draw_enable":
                st["enabled"] = True
            elif k in ("ATTR_cockpit", "ATTR_cockpit_region", "ATTR_cockpit_device"):
                st["panel"] = True
                st["manip"] = None  # X-Plane: the panel click replaces any manipulator (KLN screen after the throttle-all slider)
            elif k == "ATTR_no_cockpit":
                st["panel"] = False
            elif k == "ATTR_solid_camera":
                st["solid"] = True
            elif k == "ATTR_no_solid_camera":
                st["solid"] = False
            elif k == "ATTR_light_level":
                rest = t[3:]
                dref = rest[0] if rest and fnum(rest[0]) is None else ""
                lum = next((fnum(v) for v in rest if fnum(v) is not None), None)
                st["light"] = (fnum(t[1]), fnum(t[2]), dref, lum)
            elif k == "ATTR_light_level_reset":
                st["light"] = None
            elif k in ("ATTR_manip_none", "ATTR_manip_noop"):
                st["manip"] = None
            elif k in MANIP_FIELDS:
                fields = MANIP_FIELDS[k]
                rec = dict(id=len(manips), line=ln, type=k[len("ATTR_manip_"):], wheel=None, keyframes=[], detents=[],
                           axis_detented=None, draws=[], block=stack[-1].id)
                vals = t[1:]
                for i, name in enumerate(fields):
                    v = vals[i] if i < len(vals) else ""
                    rec[name] = fnum(v) if name in NUMERIC else v
                # tooltip = the rest of the original line (tab separated in Felis' files)
                parts = line.rstrip("\r\n").split("\t")
                parts = [p for p in parts if p != ""]
                rec["tooltip"] = " ".join(parts[1 + len(fields):]).strip() if len(parts) > 1 + len(fields) else ""
                manips.append(rec)
                st["manip"] = rec["id"]
            elif k == "ATTR_manip_wheel":
                if st["manip"] is not None:
                    manips[st["manip"]]["wheel"] = fnum(t[1])
            elif k == "ATTR_manip_keyframe":
                if st["manip"] is not None:
                    manips[st["manip"]]["keyframes"].append((fnum(t[1]), fnum(t[2])))
            elif k == "ATTR_axis_detented":
                if st["manip"] is not None:
                    manips[st["manip"]]["axis_detented"] = t[1:]
            elif k == "ATTR_axis_detent_range":
                if st["manip"] is not None:
                    manips[st["manip"]]["detents"].append(tuple(fnum(v) for v in t[1:4]))
            elif k == "TRIS":
                d = dict(id=len(draws), off=int(t[1]), cnt=int(t[2]), line=ln, enabled=st["enabled"], panel=st["panel"],
                         manip=st["manip"], light=st["light"], solid=st["solid"], block=stack[-1].id)
                draws.append(d)
                stack[-1].items.append(("draw", d))
                if st["manip"] is not None:
                    manips[st["manip"]]["draws"].append(d["id"])
    return dict(VT=np.array(VT, float).reshape(-1, 8), IDX=np.array(IDX, np.int64), blocks=blocks, manips=manips, draws=draws)
def cmd_matrix(c, state, extrapolate):
    k = c["k"]
    if k == "T":
        return trans(c["v"])
    if k == "R":
        return rotm(c["axis"], c["deg"])
    f = interp_x if extrapolate else interp_clamp
    v = state.get(c["dref"], 0.0)
    if k == "RK":
        return rotm(c["axis"], float(f(c["keys"], v)))
    if k == "TK":
        return trans(f(c["keys"], v))
    return np.eye(4)
def walk(blocks, state=None, extrapolate=False):
    state = state or {}
    info = {}
    def rec(bid, M, vis):
        b = blocks[bid]
        F, V, pre = M.copy(), vis, []
        for kind, it in b.items:
            pre.append((F.copy(), V))
            if kind == "cmd":
                if it["k"] in ("H", "S"):
                    val = state.get(it["dref"], 0.0)
                    if it["v1"] <= val <= it["v2"]:
                        V = it["k"] == "S"
                else:
                    F = F @ cmd_matrix(it, state, extrapolate)
            elif kind == "child":
                rec(it, F, V)
        info[bid] = dict(start=M.copy(), pre=pre, end=F.copy(), vis_end=V)
    rec(0, np.eye(4), True)
    return info
def stage_list(b):
    # consecutive keyed commands of one dataref (static commands between them included) -> stages; a hide/show or a keyed command of another dataref starts a new stage
    stages, cur = [], None
    for i, (kind, c) in enumerate(b.items):
        if kind != "cmd":
            continue
        if c["k"] in ("RK", "TK"):
            if cur and cur["dref"] == c["dref"]:
                cur["idx"].extend(range(cur["idx"][-1] + 1, i + 1))
            else:
                cur = dict(dref=c["dref"], idx=[i])
                stages.append(cur)
        elif c["k"] in ("H", "S"):
            cur = None
    return stages
def quat(R):
    # rotation matrix -> unit quaternion (w, x, y, z), Shepperd's method (largest component first).
    t = R[0, 0] + R[1, 1] + R[2, 2]
    if t > 0:
        s = math.sqrt(t + 1.0) * 2
        q = [0.25 * s, (R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s]
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = math.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2
        q = [(R[2, 1] - R[1, 2]) / s, 0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s]
    elif R[1, 1] > R[2, 2]:
        s = math.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2
        q = [(R[0, 2] - R[2, 0]) / s, (R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s]
    else:
        s = math.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2
        q = [(R[1, 0] - R[0, 1]) / s, (R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s]
    q = np.array(q)
    q = q / np.linalg.norm(q)
    return q if q[0] >= 0 else -q
def qrot(q):
    w, x, y, z = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def slerp(q1, q2, f):
    d = float(np.dot(q1, q2))
    if d < 0:
        q2, d = -q2, -d
    if d > 0.9995:
        q = q1 + f * (q2 - q1)
        return q / np.linalg.norm(q)
    th = math.acos(d)
    return (math.sin((1 - f) * th) * q1 + math.sin(f * th) * q2) / math.sin(th)
def rigid_decompose(D, ref_axis=None):
    R, t = D[:3, :3], D[:3, 3]
    c = max(-1.0, min(1.0, (np.trace(R) - 1) / 2))
    ang = math.acos(c)
    if ang < 1e-7:
        return dict(rot=False, angle=0.0, axis=None, pivot=None, along=float(np.linalg.norm(t)), t=t)
    w = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]])
    if np.linalg.norm(w) < 1e-9:
        vals, vecs = np.linalg.eigh((R + np.eye(3)) / 2)
        a = vecs[:, np.argmax(vals)]
    else:
        a = w / np.linalg.norm(w)
    if ref_axis is not None and np.dot(a, ref_axis) < 0:
        a, ang = -a, -ang
    along = float(np.dot(t, a))
    p = np.linalg.lstsq(np.eye(3) - R, t - along * a, rcond=None)[0]
    return dict(rot=True, angle=math.degrees(ang), axis=a, pivot=p, along=along, t=t)
def stage_motion(b, inf, idx, dref):
    # D(v): world (Felis frame) motion of the stage from the IMPORT pose (dataref 0, clamped tables) to X-Plane's pose at v (extrapolated tables), other datarefs at the import pose.
    F0, _ = inf["pre"][idx[0]]
    Fi = np.linalg.inv(F0)
    def M(v, extrapolate):
        s = {dref: v}
        m = np.eye(4)
        for i in idx:
            kind, it = b.items[i]
            if kind == "cmd" and it["k"] not in ("H", "S"):
                m = m @ cmd_matrix(it, s, extrapolate)
        return m
    rest_inv = np.linalg.inv(M(0.0, False))
    return (lambda v: F0 @ M(v, True) @ rest_inv @ Fi), F0
def classify_stage(D, vals):
    # hinge (fixed axis + pivot) / slide (fixed direction) / general, from the motions at the key values
    decs = [rigid_decompose(D(v)) for v in vals]
    rots = [d for d in decs if d["rot"]]
    if not rots:
        ts = np.array([d["t"] for d in decs])
        nz = ts[np.linalg.norm(ts, axis=1) > 1e-9]
        if not len(nz):
            return dict(kind="static")
        u = nz[np.argmax(np.linalg.norm(nz, axis=1))]
        u = u / np.linalg.norm(u)
        perp = float(np.linalg.norm(nz - np.outer(nz @ u, u), axis=1).max())
        return dict(kind="slide" if perp < 1e-4 else "translate", direction=u)
    big = max(rots, key=lambda d: abs(d["angle"]))
    a0 = big["axis"]
    rots = [rigid_decompose(D(v), a0) for v in vals]
    rots = [d for d in rots if d["rot"]]
    A = np.array([d["axis"] for d in rots])
    Pv = np.array([d["pivot"] for d in rots])
    dev_axis = float(np.linalg.norm(A - a0, axis=1).max())
    dp = Pv - Pv[0]
    dev_piv = float(np.linalg.norm(dp - np.outer(dp @ a0, a0), axis=1).max())
    along = max(abs(d["along"]) for d in rots)
    trans_only = [d for d in decs if not d["rot"] and d["along"] > 1e-6]
    hinge = dev_axis < 1e-4 and dev_piv < 1e-3 and along < 1e-3 and not trans_only
    return dict(kind="hinge" if hinge else "general", axis=a0, pivot=Pv[0])
def stage_keys(D, p0, pts, vals, vmin, vmax, length=100.0, tol=0.002, rounds=5):
    pts = pts if pts is not None and len(pts) else p0[None, :]
    def node(v):
        Dv = D(v)
        return quat(Dv[:3, :3]), Dv[:3, :3] @ p0 + Dv[:3, 3] - p0
    def err(v1, v2):
        q1, d1 = node(v1)
        q2, d2 = node(v2)
        worst = 0.0
        for f in (0.25, 0.5, 0.75):
            Dv = D(v1 + (v2 - v1) * f)
            ex = (Dv[:3, :3] @ pts.T).T + Dv[:3, 3]
            ap = (qrot(slerp(q1, q2, f)) @ (pts - p0).T).T + p0 + d1 + (d2 - d1) * f
            worst = max(worst, float(np.abs(ex - ap).max()))
        return worst
    vals = sorted(set(round(v, 9) for v in vals))
    for _ in range(rounds):
        new = [0.5 * (a + b) for a, b in zip(vals, vals[1:]) if err(a, b) > tol]
        if not new:
            break
        vals = sorted(set(vals) | set(new))
    out = []
    span = (vmax - vmin) or 1.0
    prev = None
    for v in vals:
        q, d = node(v)
        qb = quat(C @ qrot(q) @ C.T)
        if prev is not None and float(np.dot(prev, qb)) < 0:  # sign-continuous keys (q and -q are the same rotation)
            qb = -qb
        prev = qb
        db = C @ d
        db[1] *= YS
        out.append(dict(v=round(float(v), 6), frame=round((v - vmin) / span * length, 4),
                        quat_wxyz=[round(float(x), 7) for x in qb], disp=[round(float(x), 5) for x in db]))
    maxerr = max((err(a, b) for a, b in zip(vals, vals[1:])), default=0.0)
    return out, maxerr
