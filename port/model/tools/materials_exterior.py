import os
_REL_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
# Exterior materials for the Tu-154 (collection TU_EXT).
import bpy, json, os
import numpy as np
SRC = os.path.join(_REL_ROOT, "felis_ce", "objects") + os.sep
PANEL = os.path.join(_REL_ROOT, "felis_ce", "cockpit", "-PANELS-", "Panel.png")
GLASS_WIDTH = 0.003  # ASOBO glass extension glassWidth (3 mm)
MASK_SETS = {"fuselage", "engines"}
LIT_SETS = {"lamps"}  # sets whose LIT is emissive now (glass_LIT = ice, later)
CK_MASK = {"cockpit_2", "cockpit_center_panel", "cockpit_details", "cockpit_front_panel", "cockpit_lamps",
           "cockpit_side_panel", "cockpit_windows"}
def _base(stem):
    return stem[:-4] if stem.endswith("_RUS") else stem
def spec_for(stem, light, cockpit=False):
    # MSFS material spec (exporter input): name, textures {role: (kind, file)}, alpha mode, extras
    if stem == "PANEL":  # tu154_cockpit.obj ATTR_cockpit faces: Felis' 2D panel (our gauge draws on it later)
        return dict(name="TU_CK_PANEL", tex={"albedo_alpha": ("file_rgba", PANEL)}, metal=0.0, rough=0.6, alpha="MASK",
                    cutoff=0.5, panel=True)
    tex = {"albedo": ("file", stem + ".png")}
    nml = stem + "_NML.png"
    if not os.path.exists(SRC + nml) and stem.endswith("_RUS"): nml = _base(stem) + "_NML.png"  # srd / tks: shared NML
    if os.path.exists(SRC + nml):
        tex["normal"] = ("nml_normal", nml)
        tex["comp"] = ("nml_gloss", nml)  # AO 1, roughness 1 - A, metal 0
    sp = dict(name=("TU_CK_" if cockpit else "TU_") + stem.upper(), tex=tex, metal=0.0 if "comp" not in tex else 1.0,
              rough=0.5 if "comp" not in tex else 1.0, alpha="OPAQUE")
    if cockpit and "comp" not in tex:
        # the cockpit OBJs name <stem>_NML.png but Felis ships only cockpit_glass_NML.png, and none has GLOBAL_specular
        sp["rough"] = 1.0
    if stem in MASK_SETS or (cockpit and _base(stem) in CK_MASK): sp.update(alpha="MASK", cutoff=0.5)
    if stem == "glass":
        sp.update(alpha="BLEND", glass={"glassWidth": GLASS_WIDTH})
        tex["albedo"] = ("file_rgba", stem + ".png")
    if cockpit and stem == "cockpit_glass":
        sp.update(alpha="BLEND"); tex["albedo"] = ("file_rgba", stem + ".png")
    if cockpit and os.path.exists(SRC + stem + "_LIT.png"):
        tex["emissive"] = ("file", stem + "_LIT.png"); sp.update(emissive_factor=0.0, emissive_per_node=True)
    elif stem in LIT_SETS and light:
        tex["emissive"] = ("file", stem + "_LIT.png")
        sp.update(name=sp["name"] + "_" + light.split("/")[-1].upper().replace("[", "").replace("]", ""), emissive_driver=light)
    return sp
def _img(f, color):
    im = bpy.data.images.load(f if os.path.isabs(f) else SRC + f, check_existing=True)
    im.colorspace_settings.name = "sRGB" if color else "Non-Color"
    return im
def build_material(stem, light, cockpit=False):
    sp = spec_for(stem, light, cockpit); nm = "M_" + sp["name"]
    m = bpy.data.materials.get(nm)
    if m: return m
    m = bpy.data.materials.new(nm); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    b = N.get("Principled BSDF"); uv = N.new("ShaderNodeUVMap"); uv.uv_map = "UV0"
    alb = (sp["tex"].get("albedo") or sp["tex"]["albedo_alpha"])[1]
    a = N.new("ShaderNodeTexImage"); a.image = _img(alb, True); L.new(uv.outputs["UV"], a.inputs["Vector"])
    L.new(a.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Metallic"].default_value = 0.0
    if "normal" in sp["tex"]:
        n = N.new("ShaderNodeTexImage"); n.image = _img(sp["tex"]["normal"][1], False); L.new(uv.outputs["UV"], n.inputs["Vector"])
        nm_ = N.new("ShaderNodeNormalMap"); nm_.uv_map = "UV0"; L.new(n.outputs["Color"], nm_.inputs["Color"])  # OpenGL, as Blender
        L.new(nm_.outputs["Normal"], b.inputs["Normal"])
        inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
        L.new(n.outputs["Alpha"], inv.inputs[1]); L.new(inv.outputs["Value"], b.inputs["Roughness"])
    else:
        b.inputs["Roughness"].default_value = sp["rough"]
    if sp["alpha"] != "OPAQUE":
        L.new(a.outputs["Alpha"], b.inputs["Alpha"])
        if hasattr(m, "surface_render_method"): m.surface_render_method = "BLENDED" if sp["alpha"] == "BLEND" else "DITHERED"
        if sp["alpha"] == "MASK" and hasattr(m, "alpha_threshold"): m.blend_method = "CLIP"; m.alpha_threshold = sp["cutoff"]
    if "emissive" in sp["tex"]:
        e = N.new("ShaderNodeTexImage"); e.image = _img(sp["tex"]["emissive"][1], True); L.new(uv.outputs["UV"], e.inputs["Vector"])
        L.new(e.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = 0.0  # preview: lights off (parked, cold and dark)
    m["tu_spec"] = json.dumps(sp)
    return m
def assign(o, cockpit=False):
    stem = os.path.splitext(o["fe_tex"])[0] if o.get("fe_tex") else ""
    if cockpit and not stem and o.get("fe_src") == "tu154_cockpit": stem = "PANEL"
    if not stem: return []
    if cockpit:  # one material per texture set; lit parts are their own nodes
        m = build_material(stem, "", True); o.data.materials.clear(); o.data.materials.append(m); return [m.name]
    me = o.data; refs = list(o.get("fe_light_refs", [""]))
    fl = np.zeros(len(me.polygons), np.int32)
    if "fe_light" in me.attributes: me.attributes["fe_light"].data.foreach_get("value", fl)
    keys = [refs[i] if stem in LIT_SETS else "" for i in range(len(refs))]
    mats = []; slot_of = {}
    for k in (keys[i] for i in sorted(set(fl.tolist()))):
        if k not in slot_of: slot_of[k] = len(mats); mats.append(build_material(stem, k))
    me.materials.clear()
    for m in mats: me.materials.append(m)
    me.polygons.foreach_set("material_index", np.array([slot_of[keys[i]] for i in fl], np.int32)); me.update()
    return [m.name for m in mats]
def assign_all(coll="TU_EXT"):
    out = {}
    for o in bpy.data.collections[coll].objects:
        for n in assign(o): out[n] = out.get(n, 0) + 1
    for m in list(bpy.data.materials):
        if m.users == 0 and m.name.startswith("M_TU_"): bpy.data.materials.remove(m)
    return out
