# Tu-154M Under-Mounted Compact Airliner MCP-154 3D Mesh & 2K PBR/Emissive Stager (GPL-3).
import json
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT = os.path.join(ROOT, "port", "msfs", "stage", "mcp")
# Placement: centered under glareshield trim box (CKS_SP X[-0.169..+0.223], underside Y=-1.3710)
CX = 0.0210
CY = -1.3941
CZ = 21.4560
TILT_DEG = 6.0
TILT_RAD = math.radians(TILT_DEG)
CA = math.cos(TILT_RAD)
SA = math.sin(TILT_RAD)
# Unit overall dimensions (m)
W = 0.2320
H = 0.0460
D = 0.0540
# Tex atlas size
TW, TH = 2048, 1024
FACE_H_PX = 460  # y in [0..460] maps uy in [+0.023..-0.023]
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
def to_world(ux, uy, uz):
    # MCP local (ux left->right, uy bot->top, uz front->rear) -> glTF world (X left, Y up, Z fwd).
    return np.array([
        CX - ux,
        CY + uy * CA - uz * SA,
        CZ + uy * SA + uz * CA,
    ], dtype=np.float64)
def nrm_world(nx, ny, nz):
    v = np.array([
        -nx,
        ny * CA - nz * SA,
        ny * SA + nz * CA,
    ], dtype=np.float64)
    l = np.linalg.norm(v)
    return v / l if l > 1e-9 else np.array([0.0, 0.0, -1.0], dtype=np.float64)
def face_uv(ux, uy):
    u = (ux + W * 0.5) / W
    v = ((H * 0.5 - uy) / H) * (FACE_H_PX / TH)
    return (u, v)
def load_font(size, condensed=True):
    if condensed:
        cands = [
            r"C:\Windows\Fonts\ARIALNB.TTF",
            r"C:\Windows\Fonts\bahnschrift.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\segoeuib.ttf",
        ]
    else:
        cands = [
            r"C:\Windows\Fonts\bahnschrift.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\segoeuib.ttf",
        ]
    for p in cands:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()
def draw_centered(draw, cx, cy, text, font, fill):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    draw.text((cx - tw * 0.5 - bb[0], cy - th * 0.5 - bb[1]), text, font=font, fill=fill)
class MeshBuilder:
    def __init__(self, pivot_world=None):
        self.pivot = np.zeros(3, dtype=np.float64) if pivot_world is None else np.asarray(pivot_world, dtype=np.float64)
        self.P = []
        self.N = []
        self.UV = []
        self.I = []
    def add_quad_world(self, pts_w, nrm_w, uvs, nrms_w=None):
        base = len(self.P)
        wp = [np.asarray(p, dtype=np.float64) - self.pivot for p in pts_w]
        if nrms_w is not None:
            wn = []
            for n in nrms_w:
                v = np.asarray(n, dtype=np.float64)
                l = np.linalg.norm(v)
                wn.append(v / l if l > 1e-9 else np.array([0.0, 0.0, -1.0]))
            nw = wn[0] + wn[1] + wn[2] + wn[3]
            nl = np.linalg.norm(nw)
            nw = nw / nl if nl > 1e-9 else np.array([0.0, 0.0, -1.0])
        else:
            nw = np.asarray(nrm_w, dtype=np.float64)
            nl = np.linalg.norm(nw)
            nw = nw / nl if nl > 1e-9 else np.array([0.0, 0.0, -1.0])
            wn = [nw, nw, nw, nw]
        for k in range(4):
            self.P.append(wp[k])
            self.N.append(wn[k])
            self.UV.append(uvs[k])
        e1 = wp[1] - wp[0]
        e2 = wp[2] - wp[0]
        if np.dot(np.cross(e1, e2), nw) < 0:
            self.I.extend([base, base + 1, base + 2, base, base + 2, base + 3])
        else:
            self.I.extend([base, base + 2, base + 1, base, base + 3, base + 2])
    def add_tri_world(self, pts_w, nrms_w, uvs):
        base = len(self.P)
        wp = [np.asarray(p, dtype=np.float64) - self.pivot for p in pts_w]
        wn = []
        for n in nrms_w:
            v = np.asarray(n, dtype=np.float64)
            l = np.linalg.norm(v)
            wn.append(v / l if l > 1e-9 else np.array([0.0, 0.0, -1.0]))
        for k in range(3):
            self.P.append(wp[k])
            self.N.append(wn[k])
            self.UV.append(uvs[k])
        avg_n = wn[0] + wn[1] + wn[2]
        if np.dot(np.cross(wp[1] - wp[0], wp[2] - wp[0]), avg_n) < 0:
            self.I.extend([base, base + 1, base + 2])
        else:
            self.I.extend([base, base + 2, base + 1])
    def add_quad_local(self, pts_l, nrm_l, uvs, nrms_l=None):
        pw = [to_world(p[0], p[1], p[2]) for p in pts_l]
        if nrms_l is not None:
            nw_list = [nrm_world(n[0], n[1], n[2]) for n in nrms_l]
            self.add_quad_world(pw, None, uvs, nrms_w=nw_list)
        else:
            nw = nrm_world(nrm_l[0], nrm_l[1], nrm_l[2])
            self.add_quad_world(pw, nw, uvs)
    def add_box_local(self, x0, x1, y0, y1, z0, z1, uv_front, uv_side, include_front=True, include_back=True):
        u0, v0, u1, v1 = uv_front
        su0, sv0, su1, sv1 = uv_side
        if include_front:
            self.add_quad_local(
                [(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)],
                (0, 0, -1), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            )
        if include_back:
            self.add_quad_local(
                [(x1, y1, z1), (x0, y1, z1), (x0, y0, z1), (x1, y0, z1)],
                (0, 0, 1), [(su0, sv0), (su1, sv0), (su1, sv1), (su0, sv1)]
            )
        self.add_quad_local(
            [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)],
            (0, 1, 0), [(su0, sv0), (su1, sv0), (su1, sv1), (su0, sv1)]
        )
        self.add_quad_local(
            [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
            (0, -1, 0), [(su0, sv0), (su1, sv0), (su1, sv1), (su0, sv1)]
        )
        self.add_quad_local(
            [(x0, y1, z1), (x0, y1, z0), (x0, y0, z0), (x0, y0, z1)],
            (-1, 0, 0), [(su0, sv0), (su1, sv0), (su1, sv1), (su0, sv1)]
        )
        self.add_quad_local(
            [(x1, y1, z0), (x1, y1, z1), (x1, y0, z1), (x1, y0, z0)],
            (1, 0, 0), [(su0, sv0), (su1, sv0), (su1, sv1), (su0, sv1)]
        )
    def add_beveled_cap_local(self, x0, x1, y0, y1, z_front, z_back, ch, uv_front, uv_rim, uv_side):
        # Chamfered rectangular prism (Korry pushbutton cap or recessed LED lens).
        u0, v0, u1, v1 = uv_front
        ru0, rv0, ru1, rv1 = uv_rim
        ix0, ix1 = x0 + ch, x1 - ch
        iy0, iy1 = y0 + ch, y1 - ch
        z_rim = z_front + ch
        du = (u1 - u0) * (ch / max(1e-6, x1 - x0))
        dv = (v1 - v0) * (ch / max(1e-6, y1 - y0))
        iu0, iv0, iu1, iv1 = u0 + du, v0 + dv, u1 - du, v1 - dv
        self.add_quad_local(
            [(ix0, iy1, z_front), (ix1, iy1, z_front), (ix1, iy0, z_front), (ix0, iy0, z_front)],
            (0, 0, -1), [(iu0, iv0), (iu1, iv0), (iu1, iv1), (iu0, iv1)],
        )
        r_uv = [(ru0, rv0), (ru1, rv0), (ru1, rv1), (ru0, rv1)]
        self.add_quad_local([(x0, y1, z_rim), (x1, y1, z_rim), (ix1, iy1, z_front), (ix0, iy1, z_front)], (0, 0.707, -0.707), r_uv)
        self.add_quad_local([(ix0, iy0, z_front), (ix1, iy0, z_front), (x1, y0, z_rim), (x0, y0, z_rim)], (0, -0.707, -0.707), r_uv)
        self.add_quad_local([(x0, y1, z_rim), (ix0, iy1, z_front), (ix0, iy0, z_front), (x0, y0, z_rim)], (-0.707, 0, -0.707), r_uv)
        self.add_quad_local([(ix1, iy1, z_front), (x1, y1, z_rim), (x1, y0, z_rim), (ix1, iy0, z_front)], (0.707, 0, -0.707), r_uv)
        if z_back > z_rim + 1e-6:
            self.add_box_local(x0, x1, y0, y1, z_rim, z_back, uv_side, uv_side, include_front=False, include_back=False)
    def add_recessed_pocket_local(self, x0, x1, y0, y1, wall_t, lip_h, z_face, z_depth, uv_pocket, uv_wall):
        # Flush machined pushbutton bezel cutout with subtle dark shadow gap.
        z_lip = z_face - lip_h
        self.add_box_local(x0 - wall_t, x1 + wall_t, y1, y1 + wall_t, z_lip, z_face, uv_pocket, uv_pocket, include_back=False)
        self.add_box_local(x0 - wall_t, x1 + wall_t, y0 - wall_t, y0, z_lip, z_face, uv_pocket, uv_pocket, include_back=False)
        self.add_box_local(x0 - wall_t, x0, y0, y1, z_lip, z_face, uv_pocket, uv_pocket, include_back=False)
        self.add_box_local(x1, x1 + wall_t, y0, y1, z_lip, z_face, uv_pocket, uv_pocket, include_back=False)
        u0, v0, u1, v1 = uv_wall
        c_uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        self.add_quad_local([(x0, y1, z_lip), (x1, y1, z_lip), (x1, y1, z_depth), (x0, y1, z_depth)], (0, -1, 0), c_uvs)
        self.add_quad_local([(x0, y0, z_depth), (x1, y0, z_depth), (x1, y0, z_lip), (x0, y0, z_lip)], (0, 1, 0), c_uvs)
        self.add_quad_local([(x0, y1, z_depth), (x0, y1, z_lip), (x0, y0, z_lip), (x0, y0, z_depth)], (1, 0, 0), c_uvs)
        self.add_quad_local([(x1, y1, z_lip), (x1, y1, z_depth), (x1, y0, z_depth), (x1, y0, z_lip)], (-1, 0, 0), c_uvs)
    def add_box_world(self, x0, x1, y0, y1, z0, z1, uv_box):
        u0, v0, u1, v1 = uv_box
        uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        self.add_quad_world([(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)], (0, 0, -1), uvs)
        self.add_quad_world([(x1, y1, z1), (x0, y1, z1), (x0, y0, z1), (x1, y0, z1)], (0, 0, 1), uvs)
        self.add_quad_world([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0), uvs)
        self.add_quad_world([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0), uvs)
        self.add_quad_world([(x0, y1, z1), (x0, y1, z0), (x0, y0, z0), (x0, y0, z1)], (-1, 0, 0), uvs)
        self.add_quad_world([(x1, y1, z0), (x1, y1, z1), (x1, y0, z1), (x1, y0, z0)], (1, 0, 0), uvs)
    def add_ring_local(self, cx, cy, z0, z1, r0, r1, nr, nz, segs, uv_rect):
        u0, v0, u1, v1 = uv_rect
        for i in range(segs):
            a0 = 2.0 * math.pi * i / segs
            a1 = 2.0 * math.pi * (i + 1) / segs
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            p00 = (cx + r0 * c0, cy + r0 * s0, z0)
            p01 = (cx + r0 * c1, cy + r0 * s1, z0)
            p10 = (cx + r1 * c0, cy + r1 * s0, z1)
            p11 = (cx + r1 * c1, cy + r1 * s1, z1)
            n_0 = (c0 * nr, s0 * nr, nz)
            n_1 = (c1 * nr, s1 * nr, nz)
            ua = u0 + (u1 - u0) * (i / segs)
            ub = u0 + (u1 - u0) * ((i + 1) / segs)
            self.add_quad_local([p00, p01, p11, p10], None, [(ua, v0), (ub, v0), (ub, v1), (ua, v1)], nrms_l=[n_0, n_1, n_1, n_0])
    def add_3d_slotted_screw(self, cx, cy, angle_deg, uv_oxide, uv_slot):
        # Flush countersunk black-oxide aviation slotted screw (hand-torqued angle).
        r_out = 0.00205
        r_head = 0.00155
        z_head = -0.00045
        z_bot = -0.00005
        slot_hw = 0.00022
        # Outer dark countersink bevel ring
        self.add_ring_local(cx, cy, z_head, 0.0000, r_head, r_out, 0.50, -0.866, 18, uv_oxide)
        # Screw head side skirt back to bevel
        self.add_ring_local(cx, cy, z_head, z_head + 0.0002, r_head, r_head, 0.90, -0.44, 18, uv_oxide)
        # Two half-moon domed head caps split by the rotated diagonal screwdriver slot
        ang = math.radians(angle_deg)
        ca, sa = math.cos(ang), math.sin(ang)
        def rot_pt(lx, ly, lz):
            return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)
        n_segs = 10
        u0, v0, u1, v1 = uv_oxide
        du0, dv0, du1, dv1 = uv_slot
        # Slot axis is +lx (length span [-x_s, +x_s]), half-width in ly is slot_hw
        x_s = math.sqrt(max(0.0, r_head * r_head - slot_hw * slot_hw))
        for side in (1.0, -1.0):
            # Fan along the half-arc on `side` of slot (+ly or -ly)
            a_start = math.asin(slot_hw / r_head)
            a_end = math.pi - a_start
            prev = rot_pt(x_s, side * slot_hw, z_head)
            for k in range(1, n_segs + 1):
                a = a_start + (a_end - a_start) * (k / n_segs)
                cur = rot_pt(r_head * math.cos(a), side * r_head * math.sin(a), z_head)
                # Anchor triangle fan from midpoint of inner slot lip
                anch = rot_pt(0.0, side * slot_hw, z_head)
                n_f = nrm_world(0, 0, -1)
                if side > 0:
                    self.add_tri_world([to_world(*anch), to_world(*prev), to_world(*cur)], [n_f, n_f, n_f], [(u0, v0), (u1, v0), (u1, v1)])
                else:
                    self.add_tri_world([to_world(*anch), to_world(*cur), to_world(*prev)], [n_f, n_f, n_f], [(u0, v0), (u1, v0), (u1, v1)])
                prev = cur
        # Recessed slot trough walls & dark bottom
        s_uv = [(du0, dv0), (du1, dv0), (du1, dv1), (du0, dv1)]
        p_tl = rot_pt(-x_s,  slot_hw, z_head)
        p_tr = rot_pt( x_s,  slot_hw, z_head)
        p_bl = rot_pt(-x_s, -slot_hw, z_head)
        p_br = rot_pt( x_s, -slot_hw, z_head)
        b_tl = rot_pt(-x_s,  slot_hw, z_bot)
        b_tr = rot_pt( x_s,  slot_hw, z_bot)
        b_bl = rot_pt(-x_s, -slot_hw, z_bot)
        b_br = rot_pt( x_s, -slot_hw, z_bot)
        self.add_quad_local([b_tl, b_tr, b_br, b_bl], (0, 0, -1), s_uv)
        self.add_quad_local([p_tl, p_tr, b_tr, b_tl], (sa, -ca, 0), s_uv)
        self.add_quad_local([b_bl, b_br, p_br, p_bl], (-sa, ca, 0), s_uv)
    def add_3d_knob_collar(self, cx, cy, uv_anod, uv_dark):
        # Low-profile matte black-anodized mounting collar flush under rotary knob.
        self.add_ring_local(cx, cy, -0.0005, 0.0000, 0.0061, 0.0067, 0.55, -0.83, 32, uv_anod)
        self.add_ring_local(cx, cy, -0.0006, -0.0005, 0.0056, 0.0061, 0.15, -0.99, 32, uv_anod)
        self.add_ring_local(cx, cy, -0.0001, -0.0006, 0.0044, 0.0056, -0.50, -0.87, 32, uv_dark)
    def add_micro_knurl_knob(self, cx_l, cy_l, has_push_hole, uv_flute, uv_bevel, uv_cap, uv_dark):
        # Single-layer 48-micro-knurl matte black-anodized aviation rotary knob.
        n_flutes = 48
        segs = n_flutes * 2
        r_ridge = 0.00620
        r_valley = 0.00603
        r_skirt_bot = 0.00605
        r_bevel_in = 0.00505
        r_pocket = 0.00415
        z_rear = -0.0005
        z_skirt = -0.0018
        z_flute_f = -0.0094
        z_chamf = -0.0104
        su0, sv0, su1, sv1 = uv_flute
        mu0, mv0, mu1, mv1 = uv_bevel
        du0, dv0, du1, dv1 = uv_dark
        for i in range(segs):
            a0 = 2.0 * math.pi * i / segs
            a1 = 2.0 * math.pi * (i + 1) / segs
            r0_f = r_ridge if (i % 2 == 0) else r_valley
            r1_f = r_ridge if ((i + 1) % 2 == 0) else r_valley
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            q0 = (cx_l + r0_f * c0, cy_l + r0_f * s0, z_skirt)
            q1 = (cx_l + r1_f * c1, cy_l + r1_f * s1, z_skirt)
            b0 = (cx_l + r_skirt_bot * c0, cy_l + r_skirt_bot * s0, z_rear)
            b1 = (cx_l + r_skirt_bot * c1, cy_l + r_skirt_bot * s1, z_rear)
            am = (a0 + a1) * 0.5
            ns = (math.cos(am), math.sin(am), 0.35)
            ua = su0 + (su1 - su0) * (i / segs)
            ub = su0 + (su1 - su0) * ((i + 1) / segs)
            self.add_quad_local([q0, q1, b1, b0], ns, [(ua, sv0), (ub, sv0), (ub, sv1), (ua, sv1)])
            # 48 micro-knurl ribs
            f0 = (cx_l + r0_f * c0, cy_l + r0_f * s0, z_flute_f)
            f1 = (cx_l + r1_f * c1, cy_l + r1_f * s1, z_flute_f)
            e_rad = np.array([r1_f * c1 - r0_f * c0, r1_f * s1 - r0_f * s0, 0.0])
            e_ax = np.array([0.0, 0.0, z_skirt - z_flute_f])
            nf = np.cross(e_ax, e_rad)
            if np.dot(nf, np.array([math.cos(am), math.sin(am), 0.0])) < 0:
                nf = -nf
            self.add_quad_local([f0, f1, q1, q0], tuple(nf), [(ua, sv0), (ub, sv0), (ub, sv1), (ua, sv1)])
            # Subtly worn dark-gunmetal 45-deg bevel rim (NOT shiny chrome!)
            m0 = (cx_l + r_bevel_in * c0, cy_l + r_bevel_in * s0, z_chamf)
            m1 = (cx_l + r_bevel_in * c1, cy_l + r_bevel_in * s1, z_chamf)
            u_m0 = mu0 + (mu1 - mu0) * (i / segs)
            u_m1 = mu0 + (mu1 - mu0) * ((i + 1) / segs)
            nb0 = (c0 * 0.68, s0 * 0.68, -0.73)
            nb1 = (c1 * 0.68, s1 * 0.68, -0.73)
            self.add_quad_local([m0, m1, f1, f0], None, [(u_m0, mv0), (u_m1, mv0), (u_m1, mv1), (u_m0, mv1)], nrms_l=[nb0, nb1, nb1, nb0])
            if has_push_hole:
                pk0 = (cx_l + r_pocket * c0, cy_l + r_pocket * s0, z_chamf + 0.0009)
                pk1 = (cx_l + r_pocket * c1, cy_l + r_pocket * s1, z_chamf + 0.0009)
                self.add_quad_local([pk0, pk1, m1, m0], (-math.cos(am) * 0.4, -math.sin(am) * 0.4, -0.9), [(du0, dv0), (du1, dv0), (du1, dv1), (du0, dv1)])
            else:
                cu0, cv0, cu1, cv1 = uv_cap
                cu_c, cv_c = (cu0 + cu1) * 0.5, (cv0 + cv1) * 0.5
                cu_r, cv_r = (cu1 - cu0) * 0.46, (cv1 - cv0) * 0.46
                dish_z = z_chamf + 0.00045
                p_ctr_w = to_world(cx_l, cy_l, dish_z)
                n_f_w = nrm_world(0, 0, -1)
                self.add_tri_world(
                    [p_ctr_w, to_world(*m0), to_world(*m1)],
                    [n_f_w, n_f_w, n_f_w],
                    [(cu_c, cv_c), (cu_c + cu_r * c0, cv_c - cv_r * s0), (cu_c + cu_r * c1, cv_c - cv_r * s1)],
                )
    def add_push_cap_disc(self, cx_l, cy_l, z_front, z_back, r_outer, ch, segs, uv_cap, uv_rim):
        # Flush matte-anodized circular push-button cap inside SPD / HDG knob.
        cu0, cv0, cu1, cv1 = uv_cap
        cu_c, cv_c = (cu0 + cu1) * 0.5, (cv0 + cv1) * 0.5
        cu_r, cv_r = (cu1 - cu0) * 0.45, (cv1 - cv0) * 0.45
        ru0, rv0, ru1, rv1 = uv_rim
        r_face = r_outer - ch
        z_ch = z_front + ch
        p_ctr_w = to_world(cx_l, cy_l, z_front)
        n_fw = nrm_world(0, 0, -1)
        for i in range(segs):
            a0 = 2.0 * math.pi * i / segs
            a1 = 2.0 * math.pi * (i + 1) / segs
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            p0 = to_world(cx_l + r_face * c0, cy_l + r_face * s0, z_front)
            p1 = to_world(cx_l + r_face * c1, cy_l + r_face * s1, z_front)
            self.add_tri_world(
                [p_ctr_w, p0, p1],
                [n_fw, n_fw, n_fw],
                [(cu_c, cv_c), (cu_c + cu_r * c0, cv_c - cv_r * s0), (cu_c + cu_r * c1, cv_c - cv_r * s1)],
            )
            q0 = (cx_l + r_outer * c0, cy_l + r_outer * s0, z_ch)
            q1 = (cx_l + r_outer * c1, cy_l + r_outer * s1, z_ch)
            nb0 = (c0 * 0.7, s0 * 0.7, -0.71)
            nb1 = (c1 * 0.7, s1 * 0.7, -0.71)
            ua = ru0 + (ru1 - ru0) * (i / segs)
            ub = ru0 + (ru1 - ru0) * ((i + 1) / segs)
            self.add_quad_local([(cx_l + r_face * c0, cy_l + r_face * s0, z_front), (cx_l + r_face * c1, cy_l + r_face * s1, z_front), q1, q0],
                                None, [(ua, rv0), (ub, rv0), (ub, rv1), (ua, rv1)], nrms_l=[nb0, nb1, nb1, nb0])
            b0 = (cx_l + r_outer * c0, cy_l + r_outer * s0, z_back)
            b1 = (cx_l + r_outer * c1, cy_l + r_outer * s1, z_back)
            ns0 = (c0, s0, 0.0)
            ns1 = (c1, s1, 0.0)
            self.add_quad_local([q0, q1, b1, b0], None, [(ua, rv0), (ub, rv0), (ub, rv1), (ua, rv1)], nrms_l=[ns0, ns1, ns1, ns0])
    def add_toothed_wheel(self, cx_l, cy_l, cz_l, half_w, r_tip, r_root, n_teeth, uv_tread, uv_side):
        # Sleek narrow 36-tooth vertical V/S thumbwheel.
        segs = n_teeth * 2
        tu0, tv0, tu1, tv1 = uv_tread
        su0, sv0, su1, sv1 = uv_side
        sc_u, sc_v = (su0 + su1) * 0.5, (sv0 + sv1) * 0.5
        sr_u, sr_v = (su1 - su0) * 0.45, (sv1 - sv0) * 0.45
        p_l_ctr = to_world(cx_l - half_w, cy_l, cz_l)
        p_r_ctr = to_world(cx_l + half_w, cy_l, cz_l)
        n_l = nrm_world(-1, 0, 0)
        n_r = nrm_world(1, 0, 0)
        for i in range(segs):
            a0 = 2.0 * math.pi * i / segs
            a1 = 2.0 * math.pi * (i + 1) / segs
            r0 = r_tip if (i % 2 == 0) else r_root
            r1 = r_tip if ((i + 1) % 2 == 0) else r_root
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            l0_p = (cx_l - half_w, cy_l + r0 * s0, cz_l + r0 * c0)
            l1_p = (cx_l - half_w, cy_l + r1 * s1, cz_l + r1 * c1)
            r0_p = (cx_l + half_w, cy_l + r0 * s0, cz_l + r0 * c0)
            r1_p = (cx_l + half_w, cy_l + r1 * s1, cz_l + r1 * c1)
            l0, l1 = to_world(*l0_p), to_world(*l1_p)
            r0w, r1w = to_world(*r0_p), to_world(*r1_p)
            dy = r1 * s1 - r0 * s0
            dz = r1 * c1 - r0 * c0
            nt_y, nt_z = dz, -dy
            am = (a0 + a1) * 0.5
            if nt_y * math.sin(am) + nt_z * math.cos(am) < 0:
                nt_y, nt_z = -nt_y, -nt_z
            nt = nrm_world(0, nt_y, nt_z)
            v_a = tv0 + (tv1 - tv0) * (i / segs)
            v_b = tv0 + (tv1 - tv0) * ((i + 1) / segs)
            self.add_quad_world([l0, r0w, r1w, l1], nt, [(tu0, v_a), (tu1, v_a), (tu1, v_b), (tu0, v_b)])
            self.add_tri_world([p_l_ctr, l0, l1], [n_l, n_l, n_l], [(sc_u, sc_v), (sc_u + sr_u * c0, sc_v + sr_v * s0), (sc_u + sr_u * c1, sc_v + sr_v * s1)])
            self.add_tri_world([p_r_ctr, r1w, r0w], [n_r, n_r, n_r], [(sc_u, sc_v), (sc_u + sr_u * c1, sc_v + sr_v * s1), (sc_u + sr_u * c0, sc_v + sr_v * s0)])
    def pack(self):
        P = np.asarray(self.P, dtype=np.float32)
        N = np.asarray(self.N, dtype=np.float32)
        UV = np.asarray(self.UV, dtype=np.float32)
        I = np.asarray(self.I, dtype=np.uint16)
        nV = len(P)
        v = np.zeros(nV, dtype=VERT)
        v["p"] = P
        tan_acc = np.zeros((nV, 3), dtype=np.float64)
        bitan_acc = np.zeros((nV, 3), dtype=np.float64)
        tris = I.reshape(-1, 3)
        for i0, i1, i2 in tris:
            e1 = P[i1] - P[i0]
            e2 = P[i2] - P[i0]
            duv1 = UV[i1] - UV[i0]
            duv2 = UV[i2] - UV[i0]
            det = float(duv1[0] * duv2[1] - duv2[0] * duv1[1])
            if abs(det) > 1e-10:
                inv = 1.0 / det
                tx = (e1 * duv2[1] - e2 * duv1[1]) * inv
                bx = (e2 * duv1[0] - e1 * duv2[0]) * inv
                for idx in (i0, i1, i2):
                    tan_acc[idx] += tx
                    bitan_acc[idx] += bx
        T = np.zeros((nV, 4), dtype=np.float32)
        for i in range(nV):
            n = N[i].astype(np.float64)
            nl = float(np.linalg.norm(n))
            if nl > 1e-6:
                n = n / nl
            t = tan_acc[i] - n * np.dot(n, tan_acc[i])
            tl = float(np.linalg.norm(t))
            if tl > 1e-6:
                t = t / tl
                w = -1.0 if np.dot(np.cross(n, t), bitan_acc[i]) < 0.0 else 1.0
            else:
                ref = np.array([0.0, 1.0, 0.0], dtype=np.float64) if abs(n[1]) < 0.9 else np.array([1.0, 0.0, 0.0], dtype=np.float64)
                t = np.cross(ref, n)
                t /= max(1e-6, float(np.linalg.norm(t)))
                w = 1.0
            T[i, :3] = t.astype(np.float32)
            T[i, 3] = w
        v["t"] = np.clip(np.round(T * 127.0), -127, 127).astype(np.int8)
        n4 = np.ones((nV, 4), dtype=np.float32)
        n4[:, :3] = N
        v["n"] = np.clip(np.round(n4 * 127.0), -127, 127).astype(np.int8)
        uv_h = half(UV)
        v["uv0"] = uv_h
        v["uv1"] = uv_h
        v["c"] = 0x3C00
        meta = {
            "vertexCount": nV,
            "indexCount": int(len(I)),
            "primitiveCount": int(len(I) // 3),
            "min": [float(P[:, c].min()) for c in range(3)],
            "max": [float(P[:, c].max()) for c in range(3)],
            "uvLength": 0.707107,
            "pivot": [float(self.pivot[c]) for c in range(3)],
        }
        return v.tobytes(), I.tobytes(), meta
def generate_textures(btn_specs, win_specs):
    # Generate deep matte instrument-black 2K PBR textures matching Tu-154M cockpit hardware.
    albd_arr = np.zeros((TH, TW, 3), dtype=np.float32)
    albd_arr[:, :] = (18.0, 19.0, 21.0)
    emis = Image.new("RGB", (TW, TH), (0, 0, 0))
    hmap = np.full((TH, TW), 128.0, dtype=np.float32)
    ao = np.full((TH, TW), 246, dtype=np.uint8)
    rough = np.full((TH, TW), 182, dtype=np.uint8)  # authentic matte anodized aircraft black
    metal = np.full((TH, TW), 32, dtype=np.uint8)  # satin black powder-coat / Nextel
    # Region A (y: 0..460): Ultra-Fine Neutral Matte Instrument Black (0 blue tint!)
    rng = np.random.default_rng(154)
    # Very subtle fine anodized grain (amplitude ~ 0.18 in hmap so zero bumpy toy orange-peel)
    fine = rng.normal(0.0, 0.9, (FACE_H_PX, TW))
    soft_q = rng.normal(0.0, 1.0, (FACE_H_PX // 16, TW // 16))
    soft = np.asarray(
        Image.fromarray(np.clip(soft_q * 16.0 + 128.0, 0, 255).astype(np.uint8)).resize((TW, FACE_H_PX), Image.BICUBIC),
        dtype=np.float32,
    ) - 128.0
    delta_f = fine * 0.45 + soft * 0.08
    albd_arr[:FACE_H_PX, :, 0] = np.clip(19.0 + delta_f, 13, 27)
    albd_arr[:FACE_H_PX, :, 1] = np.clip(19.5 + delta_f, 13, 27)
    albd_arr[:FACE_H_PX, :, 2] = np.clip(21.0 + delta_f, 14, 29)
    hmap[:FACE_H_PX, :] = 128.0 + fine * 0.18
    albd = Image.fromarray(albd_arr.astype(np.uint8), "RGB")
    da = ImageDraw.Draw(albd)
    de = ImageDraw.Draw(emis)
    def ux_px(ux): return int(round((ux + W * 0.5) / W * TW))
    def uy_px(uy): return int(round((H * 0.5 - uy) / H * FACE_H_PX))
    # Restrained realistic edge micro-patina along perimeter chamfer (matches STABILIZER trim box above!)
    da.rectangle([2, 2, TW - 3, FACE_H_PX - 3], outline=(48, 50, 54), width=2)
    for _ in range(18):
        ex = int(rng.integers(24, TW - 24))
        elen = int(rng.integers(6, 22))
        ey = 3 if rng.random() < 0.5 else FACE_H_PX - 4
        da.line([(ex, ey), (min(TW - 4, ex + elen), ey)], fill=(78, 82, 88), width=2)
        metal[max(0, ey - 3):min(FACE_H_PX, ey + 4), ex:min(TW, ex + elen)] = 150
        rough[max(0, ey - 3):min(FACE_H_PX, ey + 4), ex:min(TW, ex + elen)] = 105
    metal[:8, :] = 82; metal[FACE_H_PX - 8:FACE_H_PX, :] = 82
    metal[:FACE_H_PX, :8] = 82; metal[:FACE_H_PX, TW - 8:TW] = 82
    # Subtle contact AO around every recessed cutout
    def paint_ao_rect(x0_m, x1_m, y0_m, y1_m, pad_px, min_ao=125):
        x0, x1 = max(0, ux_px(x0_m) - pad_px), min(TW, ux_px(x1_m) + pad_px)
        y0, y1 = max(0, uy_px(y1_m) - pad_px), min(FACE_H_PX, uy_px(y0_m) + pad_px)
        ao[y0:y1, x0:x1] = np.minimum(ao[y0:y1, x0:x1], min_ao)
        arr = np.asarray(albd, dtype=np.float32)
        arr[y0:y1, x0:x1] *= (0.78 + 0.22 * (min_ao / 255.0))
        return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")
    yy_f, xx_f = np.ogrid[:FACE_H_PX, :TW]
    for kx, ky in ((-0.0680, -0.0038), (-0.0190, -0.0038), (0.0360, -0.0038)):
        px, py = ux_px(kx), uy_px(ky)
        rr = np.sqrt((xx_f - px) ** 2 + ((yy_f - py) * 0.88) ** 2)
        mask = np.clip((rr - 54.0) / 28.0, 0.0, 1.0)
        ao[:FACE_H_PX, :] = np.minimum(ao[:FACE_H_PX, :], (122 + 124 * mask).astype(np.uint8))
    for sx in (-0.1105, 0.1105):
        for sy in (-0.0185, 0.0185):
            px, py = ux_px(sx), uy_px(sy)
            rr = np.sqrt((xx_f - px) ** 2 + ((yy_f - py) * 0.88) ** 2)
            mask = np.clip((rr - 16.0) / 12.0, 0.0, 1.0)
            ao[:FACE_H_PX, :] = np.minimum(ao[:FACE_H_PX, :], (128 + 118 * mask).astype(np.uint8))
    for wx0, wx1 in win_specs:
        albd = paint_ao_rect(wx0 - 0.0009, wx1 + 0.0009, 0.0045, 0.0188, 7, min_ao=135)
    albd = paint_ao_rect(0.0684, 0.0736, -0.0112, 0.0022, 6, min_ao=120)
    for b in btn_specs:
        hw, hh = b["w"] * 0.5, b["h"] * 0.5
        albd = paint_ao_rect(b["ux"] - hw, b["ux"] + hw, b["uy"] - hh, b["uy"] + hh, 5, min_ao=125)
    da = ImageDraw.Draw(albd)
    # Thin warm-grey (#b5b1a6) aviation hairline panel dividers aligned directly under mullions
    ink_line_a = (168, 164, 154)
    ink_line_e = (224, 192, 140)
    for dx in (-0.05225, 0.01375, 0.05825):
        px = ux_px(dx)
        y_top, y_bot = uy_px(0.0040), uy_px(-0.0206)
        da.line([(px, y_top), (px, y_bot)], fill=ink_line_a, width=2)
        de.line([(px, y_top), (px, y_bot)], fill=ink_line_e, width=2)
    # Crisp Condensed Aviation Silkscreen Headers above each display window + controls
    f_hdr = load_font(18, condensed=True)
    f_lbl = load_font(19, condensed=True)
    f_sm = load_font(15, condensed=True)
    f_tiny = load_font(14, condensed=True)
    ink_a = (218, 214, 202)
    ink_e = (255, 214, 152)
    labels = [
        (-0.07725, 0.0205, "IAS / MACH", f_hdr),
        (-0.01925, 0.0205, "HEADING", f_hdr),
        ( 0.03600, 0.0205, "ALTITUDE", f_hdr),
        ( 0.08025, 0.0205, "VERT SPEED", f_hdr),
        (-0.0680, -0.0170, "SPEED", f_lbl),
        ( 0.0628, -0.0045, "V/S", f_sm),
        ( 0.0792, -0.0005, "UP", f_tiny),
        ( 0.0792, -0.0085, "DN", f_tiny),
    ]
    for lx, ly, txt, fnt in labels:
        px, py = ux_px(lx), uy_px(ly)
        draw_centered(da, px, py, txt, fnt, ink_a)
        draw_centered(de, px, py, txt, fnt, ink_e)
    ax = ux_px(0.0792)
    ay_u = uy_px(0.0020)
    ay_d = uy_px(-0.0110)
    tri_u = [(ax, ay_u - 4), (ax - 4, ay_u + 3), (ax + 4, ay_u + 3)]
    tri_d = [(ax, ay_d + 4), (ax - 4, ay_d - 3), (ax + 4, ay_d - 3)]
    da.polygon(tri_u, fill=ink_a); de.polygon(tri_u, fill=ink_e)
    da.polygon(tri_d, fill=ink_a); de.polygon(tri_d, fill=ink_e)
    # Region B1 (y: 486..618): 9 Authentic Korry Polycarbonate Keycap Faces
    btn_uvs = {}
    f_btn = load_font(31, condensed=True)
    f_btn_lg = load_font(36, condensed=True)
    tile_w, tile_h = 208, 132
    yy_b, xx_b = np.ogrid[:tile_h, :tile_w]
    cap_dist = np.sqrt(((xx_b - tile_w * 0.5) / (tile_w * 0.5)) ** 2 + ((yy_b - tile_h * 0.5) / (tile_h * 0.5)) ** 2)
    wear_rough = np.clip(112.0 + 38.0 * np.clip(cap_dist, 0.0, 1.0), 108, 152).astype(np.uint8)
    for idx, b in enumerate(btn_specs):
        x0 = 20 + idx * 224
        y0 = 486
        x1 = x0 + tile_w
        y1 = y0 + tile_h
        is_rst = (b["id"] == "rst")
        is_ap = (b["id"] == "ap")
        border_col = (146, 38, 36) if is_rst else (36, 38, 42)
        fill_col = (25, 19, 20) if is_rst else (22, 23, 25)
        da.rounded_rectangle([x0, y0, x1, y1], radius=10, fill=fill_col, outline=border_col, width=5 if is_rst else 2)
        if is_rst:
            de.rounded_rectangle([x0 + 3, y0 + 3, x1 - 3, y1 - 3], radius=8, outline=(195, 50, 48), width=3)
        if b["led"]:
            # Subtle dark recessed channel border around the thin LED slit near top
            da.rectangle([x0 + 34, y0 + 18, x1 - 34, y0 + 34], fill=(10, 11, 13), outline=(42, 44, 48), width=1)
        ty = (y0 + y1) * 0.5 + (0 if is_rst else 14)
        fnt = f_btn_lg if is_ap else f_btn
        draw_centered(da, (x0 + x1) * 0.5, ty, b["label"], fnt, (216, 196, 192) if is_rst else (214, 210, 198))
        draw_centered(de, (x0 + x1) * 0.5, ty, b["label"], fnt, (240, 108, 102) if is_rst else (255, 218, 158))
        rough[y0:y1, x0:x1] = wear_rough
        metal[y0:y1, x0:x1] = 14
        ao[y0:y0 + 8, x0:x1] = 195
        ao[y1 - 8:y1, x0:x1] = 195
        btn_uvs[b["id"]] = (x0 / TW, y0 / TH, x1 / TW, y1 / TH)
    # Region B2 (y: 632..768): Push-Caps (C/O, SYNC), ALT Dish Cap, Skirt, Gunmetal, Cavity
    f_cap = load_font(27, condensed=True)
    for cap_idx, (cid, clbl) in enumerate([("co", "C/O"), ("sync", "SYNC")]):
        cx0 = 20 + cap_idx * 156
        cy0 = 632
        cx1, cy1 = cx0 + 136, cy0 + 136
        da.rectangle([cx0, cy0, cx1, cy1], fill=(22, 23, 25))
        da.ellipse([cx0 + 6, cy0 + 6, cx1 - 6, cy1 - 6], fill=(20, 21, 23), outline=(58, 60, 65), width=2)
        draw_centered(da, (cx0 + cx1) * 0.5, (cy0 + cy1) * 0.5, clbl, f_cap, (214, 210, 198))
        draw_centered(de, (cx0 + cx1) * 0.5, (cy0 + cy1) * 0.5, clbl, f_cap, (255, 218, 158))
        rough[cy0:cy1, cx0:cx1] = 135
        metal[cy0:cy1, cx0:cx1] = 35
        btn_uvs[cid] = (cx0 / TW, cy0 / TH, cx1 / TW, cy1 / TH)
    albd_arr = np.asarray(albd).copy()
    yy, xx = np.ogrid[632:768, 332:468]
    rr = np.sqrt((xx - 400.0) ** 2 + (yy - 700.0) ** 2)
    dish = 20.0 + 7.0 * np.clip(rr / 64.0, 0.0, 1.0)
    albd_arr[632:768, 332:468, 0] = np.clip(dish, 16, 30).astype(np.uint8)
    albd_arr[632:768, 332:468, 1] = np.clip(dish + 1, 17, 31).astype(np.uint8)
    albd_arr[632:768, 332:468, 2] = np.clip(dish + 2, 18, 33).astype(np.uint8)
    rough[632:768, 332:468] = 128
    metal[632:768, 332:468] = 115
    albd_arr[632:768, 490:760] = (14, 15, 17)
    rough[632:768, 490:760] = 165
    metal[632:768, 490:760] = 16
    ao[632:768, 490:760] = 155
    bs_grain = rng.normal(0.0, 1.8, (136, 1)).repeat(300, axis=1)
    albd_arr[632:768, 780:1080, 0] = np.clip(46.0 + bs_grain, 36, 58).astype(np.uint8)
    albd_arr[632:768, 780:1080, 1] = np.clip(48.0 + bs_grain, 38, 60).astype(np.uint8)
    albd_arr[632:768, 780:1080, 2] = np.clip(52.0 + bs_grain, 41, 64).astype(np.uint8)
    rough[632:768, 780:1080] = 104
    metal[632:768, 780:1080] = 192
    albd_arr[632:768, 1100:1400] = (7, 8, 9)
    rough[632:768, 1100:1400] = 222
    metal[632:768, 1100:1400] = 10
    ao[632:768, 1100:1400] = 75
    albd_arr[632:768, 1420:2020] = (17, 18, 20)
    rough[632:768, 1420:2020] = 175
    metal[632:768, 1420:2020] = 52
    # Region C (y: 780..1024): 48-Micro-Knurl Knob, V/S Wheel, Window Bevel, Muted LED
    albd_arr[780:1024, 0:256] = (46, 48, 52)
    rough[780:1024, 0:256] = 108
    metal[780:1024, 0:256] = 185
    kx = np.arange(500, dtype=np.float32)
    flute_wave = np.cos(kx * (2.0 * math.pi * 48.0 / 500.0))
    kn_col = np.clip(27.0 + 7.5 * flute_wave, 16, 38).astype(np.uint8)
    albd_arr[780:1024, 260:760, 0] = kn_col[None, :]
    albd_arr[780:1024, 260:760, 1] = kn_col[None, :]
    albd_arr[780:1024, 260:760, 2] = np.clip(kn_col.astype(np.int32) + 2, 0, 255).astype(np.uint8)[None, :]
    ao[780:1024, 260:760] = np.clip(212 + 32 * flute_wave, 165, 250).astype(np.uint8)[None, :]
    rough[780:1024, 260:760] = np.clip(134 - 16 * flute_wave, 108, 158).astype(np.uint8)[None, :]
    metal[780:1024, 260:760] = 135
    ky = np.arange(244, dtype=np.float32)
    teeth = np.cos(ky * (2.0 * math.pi * 36.0 / 244.0))
    wh_col = np.clip(22.0 + 7.0 * teeth, 12, 32).astype(np.uint8)
    albd_arr[780:1024, 770:1024, 0] = wh_col[:, None]
    albd_arr[780:1024, 770:1024, 1] = wh_col[:, None]
    albd_arr[780:1024, 770:1024, 2] = np.clip(wh_col.astype(np.int32) + 2, 0, 255).astype(np.uint8)[:, None]
    ao[780:1024, 770:1024] = np.clip(200 + 38 * teeth, 145, 246).astype(np.uint8)[:, None]
    rough[780:1024, 770:1024] = 160
    metal[780:1024, 770:1024] = 40
    albd_arr[780:1024, 1040:1540] = (12, 13, 15)
    rough[780:1024, 1040:1540] = 152
    metal[780:1024, 1040:1540] = 35
    ao[780:1024, 1040:1540] = 148
    albd_arr[780:1024, 1560:2048] = (9, 24, 14)
    rough[780:1024, 1560:2048] = 36
    metal[780:1024, 1560:2048] = 10
    albd = Image.fromarray(albd_arr, "RGB")
    de.rectangle([1560, 780, 2048, 1024], fill=(42, 224, 96))
    gx = np.gradient(hmap, axis=1) * 0.036
    gy = np.gradient(hmap, axis=0) * 0.036
    nx = np.clip(-gx, -1.0, 1.0)
    ny = np.clip(gy, -1.0, 1.0)
    norm_bytes = np.clip(np.round(np.dstack([nx, ny]) * 127.0), -127, 127).astype(np.int8).tobytes()
    comp = np.dstack([ao, rough, metal]).astype(np.uint8)
    def write_raw(name, ch, raw_bytes):
        with open(os.path.join(OUT, f"{name}.raw"), "wb") as f:
            f.write(f"{TW} {TH} {ch}\n".encode("ascii"))
            f.write(raw_bytes)
    write_raw("TU154_MCP_ALBD", 3, albd.tobytes())
    write_raw("TU154_MCP_NORM", 2, norm_bytes)
    write_raw("TU154_MCP_COMP", 3, comp.tobytes())
    write_raw("TU154_MCP_EMIS", 3, emis.tobytes())
    albd.save(os.path.join(OUT, "TU154_MCP_ALBD_preview.png"))
    emis.save(os.path.join(OUT, "TU154_MCP_EMIS_preview.png"))
    return {
        "TU154_MCP_ALBD": ["albedo", [TW, TH]],
        "TU154_MCP_NORM": ["normal", [TW, TH]],
        "TU154_MCP_COMP": ["comp", [TW, TH]],
        "TU154_MCP_EMIS": ["emissive", [TW, TH]],
    }, btn_uvs
def main():
    os.makedirs(OUT, exist_ok=True)
    btn_specs = [
        {"id": "at",  "label": "A/T", "ux": -0.0920, "uy": -0.0038, "w": 0.0152, "h": 0.0102, "led": True},
        {"id": "spd", "label": "SPD", "ux": -0.0920, "uy": -0.0169, "w": 0.0156, "h": 0.0082, "led": True},
        {"id": "hdg", "label": "HDG", "ux": -0.0390, "uy": -0.0169, "w": 0.0160, "h": 0.0082, "led": True},
        {"id": "nav", "label": "NAV", "ux": -0.0190, "uy": -0.0169, "w": 0.0160, "h": 0.0082, "led": True},
        {"id": "apr", "label": "APR", "ux":  0.0010, "uy": -0.0169, "w": 0.0160, "h": 0.0082, "led": True},
        {"id": "alt", "label": "ALT", "ux":  0.0360, "uy": -0.0169, "w": 0.0166, "h": 0.0082, "led": True},
        {"id": "vs",  "label": "V/S", "ux":  0.0710, "uy": -0.0169, "w": 0.0160, "h": 0.0082, "led": True},
        {"id": "ap",  "label": "AP",  "ux":  0.0940, "uy": -0.0038, "w": 0.0168, "h": 0.0108, "led": True},
        {"id": "rst", "label": "RST", "ux":  0.0940, "uy": -0.0169, "w": 0.0168, "h": 0.0082, "led": False},
    ]
    # 4 separate physical window inner apertures at z = sz_rec (behind individual faceplate cutouts)
    win_specs = [
        (-0.1000, -0.0545),  # IAS / MACH
        (-0.0500,  0.0115),  # HEADING
        ( 0.0160,  0.0560),  # ALTITUDE
        ( 0.0605,  0.1000),  # VERT SPEED
    ]
    tex_spec, btn_uvs = generate_textures(btn_specs, win_specs)
    uv_cap_alt = (332 / TW, 632 / TH, 468 / TW, 768 / TH)
    uv_skirt   = (500 / TW, 640 / TH, 750 / TW, 760 / TH)
    uv_gunmtl  = (790 / TW, 640 / TH, 1070 / TW, 760 / TH)
    uv_dark    = (1110 / TW, 640 / TH, 1390 / TW, 760 / TH)
    uv_rear    = (1430 / TW, 640 / TH, 2010 / TW, 760 / TH)
    uv_knurl   = (260 / TW, 780 / TH, 760 / TW, 1024 / TH)
    uv_wheel   = (770 / TW, 780 / TH, 1024 / TW, 1024 / TH)
    uv_bevel   = (1050 / TW, 790 / TH, 1530 / TW, 1010 / TH)
    uv_led     = (1600 / TW, 820 / TH, 2000 / TW, 980 / TH)
    bin_chunks = []
    bin_off = 0
    meshes_meta = {}
    def add_mesh(name, vbytes, ibytes, meta, mat_key, parent_key=None, anim_kind=None, extra=None):
        nonlocal bin_off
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
        entry = {
            **meta,
            "vByteOffset": v_off,
            "vByteLength": len(vbytes),
            "iByteOffset": i_off,
            "iByteLength": len(ibytes),
            "material": mat_key,
            "parent": parent_key,
            "animKind": anim_kind,
        }
        if extra:
            entry.update(extra)
        meshes_meta[name] = entry
    body = MeshBuilder()
    hx, hy = W * 0.5, H * 0.5
    ch_out = 0.0009
    ix, iy = hx - ch_out, hy - ch_out
    # Continuous screen backing quad spans [-0.1000..+0.1000, +0.0054..+0.0179] = exact 1024x64 (16:1)
    sx0, sx1 = -0.1000, 0.1000
    sy0, sy1 = 0.0054, 0.0179
    win_in = 0.0009
    scr_ry0, scr_ry1 = sy0 - win_in, sy1 + win_in
    sz_rec = 0.0028
    # V/S wheel flush vertical slot
    vsx0, vsx1 = 0.0684, 0.0736
    vsy0, vsy1 = -0.0112, 0.0022
    vs_depth = 0.0050
    def add_face_rect(x0, x1, y0, y1, z=0.0):
        body.add_quad_local(
            [(x0, y1, z), (x1, y1, z), (x1, y0, z), (x0, y0, z)],
            (0, 0, -1),
            [face_uv(x0, y1), face_uv(x1, y1), face_uv(x1, y0), face_uv(x0, y0)],
        )
    # Top header band above 4 windows
    add_face_rect(-ix, ix, scr_ry1, iy)
    # 4 individually windowed cutouts with 3 physical faceplate mullions (y: scr_ry0 .. scr_ry1)
    open_x = [(wx0 - win_in, wx1 + win_in) for wx0, wx1 in win_specs]
    add_face_rect(-ix, open_x[0][0], scr_ry0, scr_ry1)
    add_face_rect(open_x[0][1], open_x[1][0], scr_ry0, scr_ry1)  # Mullion 1
    add_face_rect(open_x[1][1], open_x[2][0], scr_ry0, scr_ry1)  # Mullion 2
    add_face_rect(open_x[2][1], open_x[3][0], scr_ry0, scr_ry1)  # Mullion 3
    add_face_rect(open_x[3][1], ix, scr_ry0, scr_ry1)
    # Lower faceplate & V/S slot partitions
    add_face_rect(-ix, ix, vsy1, scr_ry0)
    add_face_rect(-ix, vsx0, vsy0, vsy1)
    add_face_rect(vsx1, ix, vsy0, vsy1)
    add_face_rect(-ix, ix, -iy, vsy0)
    # 45-deg Outer Perimeter Lightplate Chamfers (uz: 0.0 -> +0.0009)
    def add_rim_quad(pts, nrm):
        body.add_quad_local(pts, nrm, [face_uv(p[0], p[1]) for p in pts])
    add_rim_quad([(-hx, hy, ch_out), (hx, hy, ch_out), (ix, iy, 0.0), (-ix, iy, 0.0)], (0, 0.707, -0.707))
    add_rim_quad([(-ix, -iy, 0.0), (ix, -iy, 0.0), (hx, -hy, ch_out), (-hx, -hy, ch_out)], (0, -0.707, -0.707))
    add_rim_quad([(-hx, hy, ch_out), (-ix, iy, 0.0), (-ix, -iy, 0.0), (-hx, -hy, ch_out)], (-0.707, 0, -0.707))
    add_rim_quad([(ix, iy, 0.0), (hx, hy, ch_out), (hx, -hy, ch_out), (ix, -iy, 0.0)], (0.707, 0, -0.707))
    # Sloped dark anodized inner bezel walls for each of the 4 separate display windows
    bu0, bv0, bu1, bv1 = uv_bevel
    b_uv = [(bu0, bv0), (bu1, bv0), (bu1, bv1), (bu0, bv1)]
    for (wx0, wx1), (rx0, rx1) in zip(win_specs, open_x):
        body.add_quad_local([(rx0, scr_ry1, 0.0), (rx1, scr_ry1, 0.0), (wx1, sy1, sz_rec), (wx0, sy1, sz_rec)], (0, -0.80, -0.60), b_uv)
        body.add_quad_local([(wx0, sy0, sz_rec), (wx1, sy0, sz_rec), (rx1, scr_ry0, 0.0), (rx0, scr_ry0, 0.0)], (0, 0.80, -0.60), b_uv)
        body.add_quad_local([(wx0, sy1, sz_rec), (rx0, scr_ry1, 0.0), (rx0, scr_ry0, 0.0), (wx0, sy0, sz_rec)], (0.80, 0, -0.60), b_uv)
        body.add_quad_local([(rx1, scr_ry1, 0.0), (wx1, sy1, sz_rec), (wx1, sy0, sz_rec), (rx1, scr_ry0, 0.0)], (-0.80, 0, -0.60), b_uv)
    # Flush V/S Vertical Trough interior (zero protruding bulky blocks)
    du0, dv0, du1, dv1 = uv_dark
    d_uv = [(du0, dv0), (du1, dv0), (du1, dv1), (du0, dv1)]
    body.add_quad_local([(vsx0, vsy1, 0.0), (vsx1, vsy1, 0.0), (vsx1, vsy1, vs_depth), (vsx0, vsy1, vs_depth)], (0, -1, 0), d_uv)
    body.add_quad_local([(vsx0, vsy0, vs_depth), (vsx1, vsy0, vs_depth), (vsx1, vsy0, 0.0), (vsx0, vsy0, 0.0)], (0, 1, 0), d_uv)
    body.add_quad_local([(vsx0, vsy1, vs_depth), (vsx0, vsy1, 0.0), (vsx0, vsy0, 0.0), (vsx0, vsy0, vs_depth)], (1, 0, 0), d_uv)
    body.add_quad_local([(vsx1, vsy1, 0.0), (vsx1, vsy1, vs_depth), (vsx1, vsy0, vs_depth), (vsx1, vsy0, 0.0)], (-1, 0, 0), d_uv)
    body.add_quad_local([(vsx0, vsy1, vs_depth), (vsx1, vsy1, vs_depth), (vsx1, vsy0, vs_depth), (vsx0, vsy0, vs_depth)], (0, 0, -1), d_uv)
    # Two-piece stepped LRU chassis: front lightplate rim (uz: 0.0009..0.0028) + inset rear anodized housing
    body.add_box_local(-hx, hx, -hy, hy, ch_out, 0.0028, uv_rear, uv_rear, include_front=False, include_back=True)
    body.add_box_local(-hx + 0.0014, hx - 0.0014, -hy + 0.0012, hy - 0.0012, 0.0028, 0.0115, uv_rear, uv_rear, include_front=False, include_back=False)
    body.add_box_local(-hx + 0.0045, hx - 0.0045, -hy + 0.0025, hy - 0.0020, 0.0115, D, uv_rear, uv_rear, include_front=False, include_back=True)
    # Top L-bracket mounting rail + 2 structural side gussets kissing CKS_SP underside (starts behind front chamfer Z >= 21.4620!)
    body.add_box_world(CX - 0.084, CX + 0.084, -1.3730, -1.3706, 21.4620, 21.5120, uv_rear)
    body.add_box_world(CX - 0.084, CX - 0.080, -1.3775, -1.3710, 21.4640, 21.5060, uv_rear)
    body.add_box_world(CX + 0.080, CX + 0.084, -1.3775, -1.3710, 21.4640, 21.5060, uv_rear)
    # 4 Real 3D Countersunk Black-Oxide Slotted Aviation Screws at corners (natural varied torque angles)
    screws = [(-0.1105, 0.0185, 26.0), (0.1105, 0.0185, -38.0), (-0.1105, -0.0185, 64.0), (0.1105, -0.0185, -14.0)]
    for sx, sy, sang in screws:
        body.add_3d_slotted_screw(sx, sy, sang, uv_rear, uv_dark)
    # 3 Low-Profile Matte-Anodized Knob Bushings + 9 Flush Machined Korry Cutouts
    knob_specs = [
        {"id": "spd", "ux": -0.0680, "uy": -0.0038, "push": "co"},
        {"id": "hdg", "ux": -0.0190, "uy": -0.0038, "push": "sync"},
        {"id": "alt", "ux":  0.0360, "uy": -0.0038, "push": None},
    ]
    for ks in knob_specs:
        body.add_3d_knob_collar(ks["ux"], ks["uy"], uv_bevel, uv_dark)
    for b in btn_specs:
        hw, hh = b["w"] * 0.5, b["h"] * 0.5
        body.add_recessed_pocket_local(
            b["ux"] - hw - 0.00045, b["ux"] + hw + 0.00045,
            b["uy"] - hh - 0.00045, b["uy"] + hh + 0.00045,
            0.00055, 0.00025, 0.0, 0.0012, uv_bevel, uv_dark,
        )
    vb, ib, mb = body.pack()
    add_mesh("TU154_MCP_BODY", vb, ib, mb, "TU154_MCP_BODY_MAT")
    scr = MeshBuilder()
    scr.add_quad_local(
        [(sx0, sy1, sz_rec), (sx1, sy1, sz_rec), (sx1, sy0, sz_rec), (sx0, sy0, sz_rec)],
        (0, 0, -1),
        [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)],
    )
    vs, is_, ms = scr.pack()
    add_mesh("TU154_MCP_SCREEN", vs, is_, ms, "$TU154_MCP_SCR")
    for ks in knob_specs:
        piv = to_world(ks["ux"], ks["uy"], -0.0055)
        kb = MeshBuilder(pivot_world=piv)
        kb.add_micro_knurl_knob(ks["ux"], ks["uy"], ks["push"] is not None, uv_knurl, uv_gunmtl, uv_cap_alt, uv_dark)
        vk, ik, mk = kb.pack()
        add_mesh(
            f"TU154_MCP_KNOB_{ks['id'].upper()}",
            vk, ik, mk,
            "TU154_MCP_BODY_MAT",
            anim_kind="knob",
            extra={"ctrlId": ks["id"], "axis": [0.0, float(SA), float(-CA)]},
        )
        if ks["push"]:
            ppiv = to_world(ks["ux"], ks["uy"], -0.0102)
            pb = MeshBuilder(pivot_world=ppiv)
            pb.add_push_cap_disc(ks["ux"], ks["uy"], -0.0110, -0.0094, 0.00405, 0.00035, 24, btn_uvs[ks["push"]], uv_gunmtl)
            vp, ip, mp = pb.pack()
            add_mesh(
                f"TU154_MCP_BTN_{ks['push'].upper()}",
                vp, ip, mp,
                "TU154_MCP_BODY_MAT",
                anim_kind="btn",
                extra={"ctrlId": ks["push"], "knobId": ks["id"]},
            )
    wpiv = to_world(0.0710, -0.0045, 0.0026)
    wb = MeshBuilder(pivot_world=wpiv)
    wb.add_toothed_wheel(0.0710, -0.0045, 0.0026, 0.0021, 0.0069, 0.00665, 36, uv_wheel, uv_skirt)
    vw, iw, mw = wb.pack()
    add_mesh(
        "TU154_MCP_WHEEL_VS",
        vw, iw, mw,
        "TU154_MCP_BODY_MAT",
        anim_kind="wheel",
        extra={"ctrlId": "vs", "axis": [1.0, 0.0, 0.0]},
    )
    for b in btn_specs:
        bid = b["id"]
        bname = f"TU154_MCP_BTN_{bid.upper()}"
        bpiv = to_world(b["ux"], b["uy"], -0.0010)
        bb = MeshBuilder(pivot_world=bpiv)
        hw, hh = b["w"] * 0.5, b["h"] * 0.5
        bb.add_beveled_cap_local(
            b["ux"] - hw, b["ux"] + hw,
            b["uy"] - hh, b["uy"] + hh,
            -0.0022, 0.0006, 0.00045,
            btn_uvs[bid], uv_skirt, uv_skirt,
        )
        vbt, ibt, mbt = bb.pack()
        add_mesh(bname, vbt, ibt, mbt, "TU154_MCP_BODY_MAT", anim_kind="btn", extra={"ctrlId": bid})
        if b["led"]:
            lb = MeshBuilder(pivot_world=bpiv)
            lw = b["w"] * 0.30
            lh = 0.00045  # 0.9 mm crisp horizontal LED slit
            ly_c = b["uy"] + hh - 0.00145
            lb.add_beveled_cap_local(
                b["ux"] - lw, b["ux"] + lw,
                ly_c - lh, ly_c + lh,
                -0.00242, -0.00205, 0.00015,
                uv_led, uv_led, uv_led,
            )
            vl, il, ml = lb.pack()
            add_mesh(
                f"TU154_MCP_LED_{bid.upper()}",
                vl, il, ml,
                "TU154_MCP_LED_MAT",
                parent_key=bname,
                anim_kind="led",
                extra={"ctrlId": bid},
            )
    full_bin = b"".join(bin_chunks)
    with open(os.path.join(OUT, "mcp_meshes.bin"), "wb") as f:
        f.write(full_bin)
    with open(os.path.join(OUT, "mcp_meshes.json"), "w", encoding="utf-8") as f:
        json.dump({
            "textures": tex_spec,
            "binByteLength": len(full_bin),
            "placement": {"cx": CX, "cy": CY, "cz": CZ, "tiltDeg": TILT_DEG, "w": W, "h": H, "d": D},
            "meshes": meshes_meta,
        }, f, indent=2)
    print(json.dumps({
        "staged_dir": os.path.relpath(OUT, ROOT).replace("\\", "/"),
        "meshes": len(meshes_meta),
        "bin_kb": round(len(full_bin) / 1024.0, 1),
        "textures": list(tex_spec.keys()),
    }, indent=2))
if __name__ == "__main__":
    main()
