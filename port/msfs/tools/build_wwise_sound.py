import json
import math
import os
import shutil
import struct
import subprocess
import uuid
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
STAGE_SND = os.path.join(ROOT, "port", "msfs", "stage", "sound")
MANIFEST_JSON = os.path.join(STAGE_SND, "sound_manifest.json")
WWISE_WORK = os.path.join(ROOT, "port", "msfs", "stage", "wwise")
PCK_OUT = os.path.join(ROOT, "port", "msfs", "stage", "sound_pck")
CFG_XML = os.path.join(ROOT, "port", "msfs", "cfg", "sound.xml")
SDK_WWISE = os.environ.get(
    "MSFS_WWISE_SAMPLE",
    r"C:\MSFS 2024 SDK\Samples\WWise\WwiseSampleProject_MFS2024",
)
WWISEROOT = os.environ.get("WWISEROOT", r"C:\Audiokinetic\Wwise_2022.1.13.8454")
WWISE_CONSOLE = os.path.join(WWISEROOT, "Authoring", "x64", "Release", "bin", "WwiseConsole.exe")
FILE_PACKAGER = os.path.join(WWISEROOT, "Authoring", "x64", "Release", "bin", "tools", "FilePackager.App.exe")
MAIN_PKG = "Tu154M_Main"
NS_UUID = uuid.UUID("6d3b2b90-4a8e-4c9f-9f0a-154000154001")
# MSFS 2024 SDK Master-Mixer Hierarchy WorkUnit & Bus GUIDs
BUS_WUID = "{D8341C40-AF31-4D5B-9D65-E60D709F4609}"
BUSES = {
    "instruments_inside": "{4D67557A-CB3C-4574-8DBC-4643E77C31BD}",
    "miscellaneous_inside": "{A94A7A7F-2F28-46C7-9158-EA25E9E42914}",
    "warning_inside": "{4BCCE09B-10CD-460C-9056-AC161C7B29DD}",
    "warning_voice": "{5038AD67-4F00-47B0-A727-6901006DEE35}",
    "winds_inside": "{1DDB48C8-576A-45A0-8C2A-FE34B0B8E71A}",
    "grounds_inside": "{412E04A9-C11E-4AD3-9266-46F4C1A1384B}",
    "jetwhine_inside": "{A61DDD3C-FC37-499F-97A6-22AEA5DB3942}",
    "grounds_outside": "{FFC8754E-EB0A-4125-996E-E2A03CDB7A80}",
    "jetwhine_outside": "{D1C94A1D-1265-49D9-8762-8100B4B40054}",
    "miscellaneous_outside": "{4A8B5323-F453-4DE8-BAF7-C4676658CB9F}",
}
ATTEN_WUID = "{60292DF5-73DF-4CD4-B755-61C8D02B90BD}"
CUST_ATTEN_WUID = "{14BA4669-1102-4E9C-B42D-B71CD5ABD65F}"
ATTENS = {
    "outside_jet": ("aircraft_player_outside_turbofan_airliner_10000m_jetwhine", "{9B7C91F2-7078-448C-814B-1EAA5D87F4E7}", ATTEN_WUID),
    "outside_comb": ("aircraft_player_outside_turbofan_airliner_10000m_combustion", "{BA363F22-61E2-479C-9307-89C68E72B24D}", ATTEN_WUID),
    "outside_500m": ("aircraft_player_outside_500m", "{E0A12C5A-64A0-4AB4-B7B1-2E71146E9FE2}", ATTEN_WUID),
    "outside_100m": ("aircraft_player_outside_100m", "{312D4560-28DA-42AA-9A25-2DCE88BD6C64}", ATTEN_WUID),
    # Custom 48 m Tu-154M cabin/cockpit & apron spatial attenuations (written into Attenuations/Default Work Unit.wwu)
    "inside_eng_cabin": ("tu154_inside_eng_cabin", "{2B7A1540-3101-4E54-9A01-154000154101}", CUST_ATTEN_WUID),
    "inside_apu_cabin": ("tu154_inside_apu_cabin", "{2B7A1540-3102-4E54-9A02-154000154102}", CUST_ATTEN_WUID),
    "inside_ckpt_local": ("tu154_inside_ckpt_local", "{2B7A1540-3103-4E54-9A03-154000154103}", CUST_ATTEN_WUID),
    "inside_fwd_zone": ("tu154_inside_fwd_zone", "{2B7A1540-3104-4E54-9A04-154000154104}", CUST_ATTEN_WUID),
    "outside_apu_250m": ("tu154_outside_apu_250m", "{2B7A1540-3105-4E54-9A05-154000154105}", CUST_ATTEN_WUID),
}
CONV_WUID = "{72C899CE-308C-4CA7-87C0-8E1504B1D757}"
CONV_ID = "{6D1B890C-9826-4384-BF07-C15223E9FB56}"  # Default Conversion Settings (Vorbis Q9)
GP_WUID = "{ECBE7ADC-F806-40E2-9F4D-4FCE0229E9B8}"
AM_WUID = "{A6ECAC60-1A67-4597-952B-AAD68287560B}"
EV_WUID = "{FFC8FAD6-3743-4A52-9514-56AC5ED75ADE}"
SB_WUID = "{4BAA25C3-325A-4005-9176-4CEABEC5A5CD}"
# Game Parameters written into Game Parameters/Default Work Unit.wwu
GAME_PARAMS = [
    ("TU154_ENG_N2", 0.0, 120.0, 0.0),
    ("TU154_ENG_N1", 0.0, 120.0, 0.0),
    ("TU154_TAS", 0.0, 700.0, 0.0),
    ("TU154_AGL", 0.0, 60000.0, 0.0),
    ("TU154_ALT", -2000.0, 60000.0, 0.0),
    ("TU154_ENG_REV", 0.0, 100.0, 0.0),
    ("TU154_GND_VEL", 0.0, 250.0, 0.0),
    ("TU154_IAS", 0.0, 500.0, 0.0),
    ("TU154_GEAR", 0.0, 100.0, 0.0),
    ("TU154_FLAPS", 0.0, 100.0, 0.0),
    ("TU154_BUS_VOLT", 0.0, 40.0, 0.0),
    ("TU154_INVERTER_GAIN", 0.0, 1.0, 0.0),
    ("TU154_SPEAKER_GAIN", 0.0, 1.0, 0.0),
    ("TU154_APU_N1", 0.0, 120.0, 0.0),
    ("TU154_CK_GAIN", 0.0, 1.0, 0.90),
    ("TU154_VO_GAIN", 0.0, 1.0, 0.95),
    ("TU154_WARN_GAIN", 0.0, 1.0, 1.00),
    ("TU154_ENG_GAIN", 0.0, 1.0, 1.00),
    ("TU154_WIND_GAIN", 0.0, 1.0, 0.85),
    ("TU154_SIREN_GAIN", 0.0, 1.0, 0.0),
    ("TU154_LIGHTS_NOISE_GAIN", 0.0, 1.0, 0.0),
    ("TU154_ACS_TICK_GAIN", 0.0, 1.0, 0.0),
    ("TU154_RV5_GAIN", 0.0, 1.0, 0.0),
    ("TU154_WIN_OPEN", 0.0, 1.0, 0.0),
]
# Cockpit one-shot channels matching efb_voice.lua / voice_manifest.lua
COCKPIT_CLICKS = [
    ("tu154_metal_switch", "TU_EFB_SW_METAL", "sw_metal", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_plastic_switch", "TU_EFB_SW_PLASTIC", "sw_plastic", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_plastic_btn", "TU_EFB_SW_BTN", "sw_btn", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_cap", "TU_EFB_SW_CAP", "sw_cap", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_rot_click", "TU_EFB_SW_ROT", "sw_rot", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_rot_click_big", "TU_EFB_SW_ROTB", "sw_rotb", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_acs_btn", "TU_EFB_SW_ACS", "sw_acs", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_com_rot", "TU_EFB_SW_COM", "sw_com", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_cursmp_rot", "TU_EFB_SW_CURS", "sw_curs", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_ark_inn_click", "TU_EFB_SW_ARKI", "sw_arki", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_ark_mid_click", "TU_EFB_SW_ARKM", "sw_arkm", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_ark_out_click", "TU_EFB_SW_ARKO", "sw_arko", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_rod_on", "TU_EFB_SW_RODON", "sw_rodon", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_rod_off", "TU_EFB_SW_RODOFF", "sw_rodoff", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_trim_up", "TU_EFB_SW_TRIMU", "sw_trimu", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_trim_dn", "TU_EFB_SW_TRIMD", "sw_trimd", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_trim_ctr", "TU_EFB_SW_TRIMC", "sw_trimc", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_win_open", "TU_EFB_SW_WINO", "sw_wino", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_win_close", "TU_EFB_SW_WINC", "sw_winc", "TU_EFB_CK_GAIN", "TU154_CK_GAIN"),
    ("tu154_short_speaker", "TU_EFB_WARN_ABSU", "warn_absu", "TU_EFB_WARN_VO_GAIN", "TU154_WARN_GAIN"),
    ("tu154_vbe_alarm", "TU_EFB_WARN_VBE", "warn_vbe", "TU_EFB_WARN_VO_GAIN", "TU154_WARN_GAIN"),
    ("tu154_mrp_bell", "TU_EFB_MRP_BELL", "mrp_bell", "TU_EFB_WARN_VO_GAIN", "TU154_WARN_GAIN"),
]
GPU_TRANSITION_CLICKS = [
    ("tu154_gpu_start_inn", "TU_EFB_GPU_STI", "gpu_start_inn", "Inside", ' PositionX="0.83" PositionY="-2.40" PositionZ="18.36"'),
    ("tu154_gpu_start_out", "TU_EFB_GPU_STO", "gpu_start_out", "Outside", ' FullScaleDistance="10" PositionX="0.83" PositionY="-3.70" PositionZ="18.36"'),
    ("tu154_gpu_stop_inn", "TU_EFB_GPU_SPI", "gpu_stop_inn", "Inside", ' PositionX="0.83" PositionY="-2.40" PositionZ="18.36"'),
    ("tu154_gpu_stop_out", "TU_EFB_GPU_SPO", "gpu_stop_out", "Outside", ' FullScaleDistance="10" PositionX="0.83" PositionY="-3.70" PositionZ="18.36"'),
]
def fnv1_32(text: str) -> int:
    h = 2166136261
    for b in text.lower().encode("ascii"):
        h = (h * 16777619) & 0xFFFFFFFF
        h ^= b
    return h
def ratio_to_db(r: float) -> float:
    return -96.0 if r <= 1e-4 else round(20.0 * math.log10(r), 2)
def ratio_to_cents(r: float) -> float:
    return 0.0 if r <= 0 else round(1200.0 * math.log2(r), 1)
def guid_for(key: str) -> str:
    return "{" + str(uuid.uuid5(NS_UUID, key)).upper() + "}"
def load_reserved_ids():
    reserved = set()
    for fn in ("structureIDs.txt", "mediaIDs.txt"):
        p = os.path.join(SDK_WWISE, fn)
        if os.path.isfile(p):
            with open(p, encoding="utf-8", errors="ignore") as f:
                for line in f:
                    s = line.strip()
                    if s.isdigit():
                        reserved.add(int(s))
    return reserved
class IdGen:
    def __init__(self, reserved: set):
        self.reserved = reserved
        self.used = set()
        self.gp_guids = {name: guid_for(f"gp:{name}") for name, *_ in GAME_PARAMS}
    def short_id(self, key: str) -> int:
        n = 0
        while True:
            h = fnv1_32(f"{key}#{n}") & 0x7FFFFFFF
            if h > 1000 and h not in self.reserved and h not in self.used:
                self.used.add(h)
                return h
            n += 1
def rtpc_xml(idgen: IdGen, prop_name: str, gp_name: str, pts: list, flags_val: int, key: str) -> str:
    gp_id = idgen.gp_guids[gp_name]
    rtpc_id = guid_for(f"rtpc:{key}:{prop_name}:{gp_name}")
    curve_id = guid_for(f"curve:{key}:{prop_name}:{gp_name}")
    sid = idgen.short_id(f"rtpc:{key}:{prop_name}:{gp_name}")
    # Wwise stretches a curve's own x-range [first, last] onto the game parameter's whole [min, max] when it builds the bank (seen by reading our .bnk back: N2 70/100 points landed at 84/120).
    rng = next(((lo, hi) for name, lo, hi, _ in GAME_PARAMS if name == gp_name), None)
    pts = sorted(pts)
    if rng:
        lo, hi = rng
        pts = [(x, y) for x, y in pts if lo <= x <= hi] or [(lo, pts[0][1])]
        if pts[0][0] > lo: pts.insert(0, (lo, pts[0][1]))
        if pts[-1][0] < hi: pts.append((hi, pts[-1][1]))
    plines = []
    for i, (x, y) in enumerate(pts):
        fl = 5 if i == 0 else (37 if i == len(pts) - 1 else 0)
        seg = "\n\t\t\t\t\t\t\t\t\t<SegmentShape>Linear</SegmentShape>" if i < len(pts) - 1 else ""
        plines.append(
            f"\t\t\t\t\t\t\t\t<Point>\n"
            f"\t\t\t\t\t\t\t\t\t<XPos>{x}</XPos>\n"
            f"\t\t\t\t\t\t\t\t\t<YPos>{y}</YPos>\n"
            f"\t\t\t\t\t\t\t\t\t<Flags>{fl}</Flags>{seg}\n"
            f"\t\t\t\t\t\t\t\t</Point>"
        )
    return (
        f'\t\t\t\t\t\t<Reference>\n'
        f'\t\t\t\t\t\t\t<Local>\n'
        f'\t\t\t\t\t\t\t\t<RTPC Name="" ID="{rtpc_id}" ShortID="{sid}">\n'
        f'\t\t\t\t\t\t\t\t\t<PropertyList>\n'
        f'\t\t\t\t\t\t\t\t\t\t<Property Name="PropertyName" Type="string" Value="{prop_name}"/>\n'
        f'\t\t\t\t\t\t\t\t\t</PropertyList>\n'
        f'\t\t\t\t\t\t\t\t\t<ReferenceList>\n'
        f'\t\t\t\t\t\t\t\t\t\t<Reference Name="ControlInput">\n'
        f'\t\t\t\t\t\t\t\t\t\t\t<ObjectRef Name="{gp_name}" ID="{gp_id}" WorkUnitID="{GP_WUID}"/>\n'
        f'\t\t\t\t\t\t\t\t\t\t</Reference>\n'
        f'\t\t\t\t\t\t\t\t\t\t<Reference Name="Curve">\n'
        f'\t\t\t\t\t\t\t\t\t\t\t<Custom>\n'
        f'\t\t\t\t\t\t\t\t\t\t\t\t<Curve Name="" ID="{curve_id}">\n'
        f'\t\t\t\t\t\t\t\t\t\t\t\t\t<PropertyList>\n'
        f'\t\t\t\t\t\t\t\t\t\t\t\t\t\t<Property Name="Flags" Type="int32" Value="{flags_val}"/>\n'
        f'\t\t\t\t\t\t\t\t\t\t\t\t\t</PropertyList>\n'
        f'\t\t\t\t\t\t\t\t\t\t\t\t\t<PointList>\n'
        + "\n".join(plines) + "\n"
        f'\t\t\t\t\t\t\t\t\t\t\t\t\t</PointList>\n'
        f'\t\t\t\t\t\t\t\t\t\t\t\t</Curve>\n'
        f'\t\t\t\t\t\t\t\t\t\t\t</Custom>\n'
        f'\t\t\t\t\t\t\t\t\t\t</Reference>\n'
        f'\t\t\t\t\t\t\t\t\t</ReferenceList>\n'
        f'\t\t\t\t\t\t\t\t</RTPC>\n'
        f'\t\t\t\t\t\t\t</Local>\n'
        f'\t\t\t\t\t\t</Reference>'
    )
def sound_sfx_xml(idgen: IdGen, name: str, wav_base: str, bus: str, loop: bool, atten: str = None, rtpcs: list = None, base_db: float = 0.0) -> tuple[str, str]:
    snd_id = guid_for(f"snd:{name}")
    snd_sid = idgen.short_id(f"snd:{name}")
    src_id = guid_for(f"src:{name}:{wav_base}")
    bus_id = BUSES[bus]
    props = [
        '\t\t\t\t\t<Property Name="OverrideConversion" Type="bool" Value="True"/>',
        '\t\t\t\t\t<Property Name="OverrideOutput" Type="bool" Value="True"/>',
    ]
    if atten:
        props.extend([
            '\t\t\t\t\t<Property Name="3DPosition" Type="int16" Value="1"/>',
            '\t\t\t\t\t<Property Name="3DSpatialization" Type="int16" Value="2"/>',
            '\t\t\t\t\t<Property Name="OverridePositioning" Type="bool" Value="True"/>',
            '\t\t\t\t\t<Property Name="UseGameAuxSends" Type="bool" Value="True"/>',
        ])
    else:
        props.extend([
            '\t\t\t\t\t<Property Name="3DSpatialization" Type="int16" Value="0"/>',
            '\t\t\t\t\t<Property Name="OverridePositioning" Type="bool" Value="True"/>',
        ])
    if loop:
        props.append('\t\t\t\t\t<Property Name="IsLoopingEnabled" Type="bool" Value="True"/>')
    if abs(base_db) > 0.01:
        props.append(f'\t\t\t\t\t<Property Name="Volume" Type="Real64"><ValueList><Value>{base_db:.2f}</Value></ValueList></Property>')
    refs = [
        f'\t\t\t\t\t<Reference Name="Conversion"><ObjectRef Name="Default Conversion Settings" ID="{CONV_ID}" WorkUnitID="{CONV_WUID}"/></Reference>',
        f'\t\t\t\t\t<Reference Name="OutputBus"><ObjectRef Name="{bus}" ID="{bus_id}" WorkUnitID="{BUS_WUID}"/></Reference>',
    ]
    if atten:
        aname, aid, awuid = ATTENS[atten]
        refs.append(f'\t\t\t\t\t<Reference Name="Attenuation"><ObjectRef Name="{aname}" ID="{aid}" WorkUnitID="{awuid}"/></Reference>')
    rtpc_block = ""
    if rtpcs:
        ritems = "\n".join(
            rtpc_xml(idgen, prop, gp, pts, 65537 if prop == "Pitch" else 3, f"{name}:{idx}")
            for idx, (prop, gp, pts) in enumerate(rtpcs)
        )
        rtpc_block = f'\n\t\t\t\t<ObjectLists>\n\t\t\t\t\t<ObjectList Name="RTPC">\n{ritems}\n\t\t\t\t\t</ObjectList>\n\t\t\t\t</ObjectLists>'
    xml = (
        f'\t\t\t<Sound Name="{escape(name)}" ID="{snd_id}" ShortID="{snd_sid}">\n'
        f'\t\t\t\t<PropertyList>\n' + "\n".join(props) + "\n\t\t\t\t</PropertyList>\n"
        f'\t\t\t\t<ReferenceList>\n' + "\n".join(refs) + "\n\t\t\t\t</ReferenceList>\n"
        f'\t\t\t\t<ChildrenList>\n'
        f'\t\t\t\t\t<AudioFileSource Name="{escape(wav_base)}" ID="{src_id}">\n'
        f'\t\t\t\t\t\t<Language>SFX</Language>\n'
        f'\t\t\t\t\t\t<AudioFile>{escape(wav_base)}.wav</AudioFile>\n'
        f'\t\t\t\t\t</AudioFileSource>\n'
        f'\t\t\t\t</ChildrenList>{rtpc_block}\n'
        f'\t\t\t\t<ActiveSourceList>\n'
        f'\t\t\t\t\t<ActiveSource Name="{escape(wav_base)}" ID="{src_id}" Platform="Linked"/>\n'
        f'\t\t\t\t</ActiveSourceList>\n'
        f'\t\t\t</Sound>'
    )
    return snd_id, xml
def random_container_xml(idgen: IdGen, name: str, wav_bases: list, bus: str, atten: str = None) -> tuple[str, str]:
    rc_id = guid_for(f"rc:{name}")
    rc_sid = idgen.short_id(f"rc:{name}")
    bus_id = BUSES[bus]
    props = [
        '\t\t\t\t\t<Property Name="OverrideConversion" Type="bool" Value="True"/>',
        '\t\t\t\t\t<Property Name="OverrideOutput" Type="bool" Value="True"/>',
        '\t\t\t\t\t<Property Name="OverridePositioning" Type="bool" Value="True"/>',
    ]
    if atten:
        props.extend([
            '\t\t\t\t\t<Property Name="3DPosition" Type="int16" Value="1"/>',
            '\t\t\t\t\t<Property Name="3DSpatialization" Type="int16" Value="2"/>',
            '\t\t\t\t\t<Property Name="UseGameAuxSends" Type="bool" Value="True"/>',
        ])
    else:
        props.append('\t\t\t\t\t<Property Name="3DSpatialization" Type="int16" Value="0"/>')
    refs = [
        f'\t\t\t\t\t<Reference Name="Conversion"><ObjectRef Name="Default Conversion Settings" ID="{CONV_ID}" WorkUnitID="{CONV_WUID}"/></Reference>',
        f'\t\t\t\t\t<Reference Name="OutputBus"><ObjectRef Name="{bus}" ID="{bus_id}" WorkUnitID="{BUS_WUID}"/></Reference>',
    ]
    if atten:
        aname, aid, awuid = ATTENS[atten]
        refs.append(f'\t\t\t\t\t<Reference Name="Attenuation"><ObjectRef Name="{aname}" ID="{aid}" WorkUnitID="{awuid}"/></Reference>')
    children = []
    for wb in wav_bases:
        cid = guid_for(f"rcsnd:{name}:{wb}")
        csid = idgen.short_id(f"rcsnd:{name}:{wb}")
        sid = guid_for(f"rcsrc:{name}:{wb}")
        children.append(
            f'\t\t\t\t\t<Sound Name="{escape(wb)}" ID="{cid}" ShortID="{csid}">\n'
            f'\t\t\t\t\t\t<ReferenceList>\n'
            f'\t\t\t\t\t\t\t<Reference Name="OutputBus"><ObjectRef Name="Master Audio Bus" ID="{{1514A4D8-1DA6-412A-A17E-75CA0C2149F3}}" WorkUnitID="{BUS_WUID}"/></Reference>\n'
            f'\t\t\t\t\t\t</ReferenceList>\n'
            f'\t\t\t\t\t\t<ChildrenList>\n'
            f'\t\t\t\t\t\t\t<AudioFileSource Name="{escape(wb)}" ID="{sid}">\n'
            f'\t\t\t\t\t\t\t\t<Language>SFX</Language>\n'
            f'\t\t\t\t\t\t\t\t<AudioFile>{escape(wb)}.wav</AudioFile>\n'
            f'\t\t\t\t\t\t\t</AudioFileSource>\n'
            f'\t\t\t\t\t\t</ChildrenList>\n'
            f'\t\t\t\t\t\t<ActiveSourceList>\n'
            f'\t\t\t\t\t\t\t<ActiveSource Name="{escape(wb)}" ID="{sid}" Platform="Linked"/>\n'
            f'\t\t\t\t\t\t</ActiveSourceList>\n'
            f'\t\t\t\t\t</Sound>'
        )
    xml = (
        f'\t\t\t<RandomSequenceContainer Name="{escape(name)}" ID="{rc_id}" ShortID="{rc_sid}">\n'
        f'\t\t\t\t<PropertyList>\n' + "\n".join(props) + "\n\t\t\t\t</PropertyList>\n"
        f'\t\t\t\t<ReferenceList>\n' + "\n".join(refs) + "\n\t\t\t\t</ReferenceList>\n"
        f'\t\t\t\t<ChildrenList>\n' + "\n".join(children) + "\n\t\t\t\t</ChildrenList>\n"
        f'\t\t\t</RandomSequenceContainer>'
    )
    return rc_id, xml
def event_xml(idgen: IdGen, wwise_event_short: str, target_name: str, target_id: str, am_wuid: str = AM_WUID) -> str:
    full_ev = f"Play_{MAIN_PKG}_{wwise_event_short}"
    ev_id = guid_for(f"ev:{full_ev}")
    act_id = guid_for(f"act:{full_ev}")
    act_sid = idgen.short_id(f"act:{full_ev}")
    return (
        f'\t\t\t<Event Name="{escape(full_ev)}" ID="{ev_id}">\n'
        f'\t\t\t\t<ChildrenList>\n'
        f'\t\t\t\t\t<Action Name="" ID="{act_id}" ShortID="{act_sid}">\n'
        f'\t\t\t\t\t\t<PropertyList>\n'
        f'\t\t\t\t\t\t\t<Property Name="ActionType" Type="int16" Value="1"/>\n'
        f'\t\t\t\t\t\t</PropertyList>\n'
        f'\t\t\t\t\t\t<ReferenceList>\n'
        f'\t\t\t\t\t\t\t<Reference Name="Target">\n'
        f'\t\t\t\t\t\t\t\t<ObjectRef Name="{escape(target_name)}" ID="{target_id}" WorkUnitID="{am_wuid}"/>\n'
        f'\t\t\t\t\t\t\t</Reference>\n'
        f'\t\t\t\t\t\t</ReferenceList>\n'
        f'\t\t\t\t\t</Action>\n'
        f'\t\t\t\t</ChildrenList>\n'
        f'\t\t\t</Event>'
    )
WIND_INN_DB = -7.0  # base level of the cockpit airflow bed; set from the bank re-read
def slider_curve(pts_01: list) -> list:
    return [(x, ratio_to_db(y)) for x, y in pts_01]
SLIDER_STD = slider_curve([(0.0, 0.0), (0.05, 0.05), (0.5, 0.5), (1.0, 1.0)])
def build_definitions(manifest: dict):
    # Build SoundSpecs for Main bank and 3 Voice banks, returning bank plans + sound.xml lines.
    crew = manifest["crew_voices"]
    warn = manifest["warn_voices"]
    def make_gain_rtpc(gp_name, scale=1.0):
        return ("Volume", gp_name, slider_curve([(0.0, 0.0), (0.05, 0.05 * scale), (0.5, 0.5 * scale), (1.0, 1.0 * scale)]))
    specs_main = []  # each: dict(event, target_name, wavs, bus, loop, atten, rtpcs, base_db)
    xml_ground = []
    xml_misc = []
    xml_simvar = []
    def add_sfx(event, wav, bus, loop=False, atten=None, rtpcs=None, base_db=0.0):
        specs_main.append({
            "kind": "sfx",
            "event": event,
            "name": event,
            "wavs": [wav],
            "bus": bus,
            "loop": loop,
            "atten": atten,
            "rtpcs": rtpcs or [],
            "base_db": base_db,
        })
    def add_rc(event, wavs, bus, atten=None):
        specs_main.append({
            "kind": "rc",
            "event": event,
            "name": event,
            "wavs": wavs,
            "bus": bus,
            "loop": False,
            "atten": atten,
            "rtpcs": [],
            "base_db": 0.0,
        })
    add_sfx(
        "GROUND_ROLL_OUT", "tu154_roll_out", "grounds_outside", loop=True, atten="outside_100m",
        rtpcs=[
            ("Pitch", "TU154_GND_VEL", [(0, ratio_to_cents(0.60)), (20, ratio_to_cents(0.80)), (80, 0.0), (160, ratio_to_cents(1.35))]),
            ("Volume", "TU154_GND_VEL", slider_curve([(0, 0.0), (5, 0.20), (40, 0.65), (120, 1.0)])),
        ],
    )
    add_sfx(
        "GROUND_ROLL_INN", "tu154_roll_inn", "grounds_inside", loop=True,
        rtpcs=[
            ("Pitch", "TU154_GND_VEL", [(0, ratio_to_cents(0.70)), (40, ratio_to_cents(0.90)), (100, ratio_to_cents(1.05)), (160, ratio_to_cents(1.30))]),
            ("Volume", "TU154_GND_VEL", slider_curve([(0, 0.0), (8, 0.15), (50, 0.60), (130, 1.0)])),
        ],
    )
    add_rc("CENTER_TOUCHDOWN", ["tu154_td_nose", "tu154_td_1", "tu154_td_2"], "grounds_outside", atten="outside_100m")
    add_rc("LEFT_TOUCHDOWN", ["tu154_td_main", "tu154_td_3", "tu154_skid_dry"], "grounds_outside", atten="outside_100m")
    add_rc("RIGHT_TOUCHDOWN", ["tu154_td_main", "tu154_td_4", "tu154_skid_dry"], "grounds_outside", atten="outside_100m")
    add_sfx("FUSELAGE_SCRAPE", "tu154_scrape", "grounds_outside", loop=True, atten="outside_100m")
    xml_ground.extend([
        '    <Sound WwiseData="true" WwiseEvent="GROUND_ROLL_OUT" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" FullScaleDistance="25" SimVar="SIM ON GROUND" Units="Bool">',
        '      <Range LowerBound="0.5"/>',
        '      <Requires SimVar="GROUND VELOCITY" Units="knots"><Range LowerBound="1.5"/></Requires>',
        '      <WwiseRTPC SimVar="GROUND VELOCITY" Units="knots" RTPCName="TU154_GND_VEL"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="GROUND_ROLL_INN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" SimVar="SIM ON GROUND" Units="Bool">',
        '      <Range LowerBound="0.5"/>',
        '      <Requires SimVar="GROUND VELOCITY" Units="knots"><Range LowerBound="1.5"/></Requires>',
        '      <WwiseRTPC SimVar="GROUND VELOCITY" Units="knots" RTPCName="TU154_GND_VEL"/>',
        '    </Sound>',
    ])
    xml_simvar.extend(xml_ground)
    xml_ground_tags = [
        '    <Sound WwiseData="true" WwiseEvent="CENTER_TOUCHDOWN" ViewPoint="All" Continuous="false"/>',
        '    <Sound WwiseData="true" WwiseEvent="LEFT_TOUCHDOWN" ViewPoint="All" Continuous="false"/>',
        '    <Sound WwiseData="true" WwiseEvent="RIGHT_TOUCHDOWN" ViewPoint="All" Continuous="false"/>',
        '    <Sound WwiseData="true" WwiseEvent="FUSELAGE_SCRAPE" ViewPoint="All" ContinuousStopDelay="0.5" FadeOutType="1" FadeOutTime="0.10"/>',
    ]
    add_sfx("GEAR_UP", "tu154_gear_lock", "miscellaneous_inside", loop=False)
    add_sfx("GEAR_DOWN", "tu154_gear_lock", "miscellaneous_inside", loop=False)
    add_sfx("SPEAKER_LONG", "tu154_speaker_long", "warning_inside", loop=True, rtpcs=[make_gain_rtpc("TU154_SPEAKER_GAIN")])
    xml_misc = [
        '    <Sound WwiseData="true" WwiseEvent="GEAR_UP" ViewPoint="Inside" Continuous="false"/>',
        '    <Sound WwiseData="true" WwiseEvent="GEAR_DOWN" ViewPoint="Inside" Continuous="false"/>',
    ]
    xml_simvar.extend([
        '    <Sound WwiseData="true" WwiseEvent="SPEAKER_LONG" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.10" LocalVarEX1="TU_EFB_SPEAKER">',
        '      <Range LowerBound="0.01"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_SPEAKER" RTPCName="TU154_SPEAKER_GAIN"/>',
        '    </Sound>',
    ])
    eng_pos = {
        1: (-3.22, -1.50, -12.95),
        2: (0.00, -1.16, -15.39),
        3: (3.22, -1.50, -12.95),
    }
    # Cockpit engine level vs flight state (AGL, TAS, altitude): ground reflection drops after lift-off, engine noise recedes behind cabin airflow as TAS rises, and air density drops at altitude.
    INN_FLIGHT = [
        # max about -4.5 dB combined so flight-idle cockpit stays audible without sounding muted.
        ("Volume", "TU154_AGL", [(0, 0.0), (30, -0.3), (300, -1.0), (60000, -1.0)]),
        ("Volume", "TU154_TAS", [(0, 0.0), (100, -0.3), (200, -0.8), (300, -1.3), (400, -1.7), (500, -2.0), (700, -2.0)]),
        ("Volume", "TU154_ALT", [(-2000, 0.0), (0, 0.0), (10000, -0.4), (20000, -0.8), (30000, -1.1), (40000, -1.4), (60000, -1.5)]),
    ]
    INN_FLIGHT_XML = [
        '      <WwiseRTPC SimVar="AIRSPEED TRUE" Units="Knots" RTPCName="TU154_TAS"/>',
        '      <WwiseRTPC SimVar="PLANE ALT ABOVE GROUND" Units="Feet" RTPCName="TU154_AGL"/>',
        '      <WwiseRTPC SimVar="PLANE ALTITUDE" Units="Feet" RTPCName="TU154_ALT"/>',
    ]
    add_sfx(
        "ENG_INN_MID", "tu154_eng_inn_mid", "jetwhine_inside", loop=True, atten="inside_eng_cabin", base_db=4.5,
        rtpcs=[
            # pitch top kept at 2.3x; the 700 Hz low-pass in build_sound.py keeps the cockpit low-led
            ("Pitch", "TU154_ENG_N2", [(0, ratio_to_cents(0.20)), (5, ratio_to_cents(0.40)), (70, 0.0), (100, ratio_to_cents(2.30))]),
            ("Volume", "TU154_ENG_N2", [(0, -96.0), (5, -25.0), (15, -17.0), (35, -10.0), (55, -5.5), (72, -3.0), (88, -0.8), (100, 1.5)]),
            make_gain_rtpc("TU154_ENG_GAIN"), *INN_FLIGHT,
        ],
    )
    add_sfx(
        "ENG_INN_HOWL", "tu154_eng_howl", "jetwhine_inside", loop=True, atten="inside_eng_cabin", base_db=-1.0,
        rtpcs=[
            ("Pitch", "TU154_TAS", [(0, ratio_to_cents(0.60)), (40, ratio_to_cents(0.65)), (180, 0.0), (340, ratio_to_cents(1.20))]),
            ("Volume", "TU154_ENG_N1", [(0, -96.0), (40, -40.0), (60, -16.0), (78, -6.0), (95, 0.0), (110, 1.0)]),
            make_gain_rtpc("TU154_ENG_GAIN"), *INN_FLIGHT,
        ],
    )
    # Low roar 3D-positioned at rear nacelles with inside_eng_cabin (+4.8 dB base gives exact -6.0 dB net in cockpit at 34 m while swelling +10 dB naturally in rear cabin with L/R stereo spread)
    add_sfx(
        "ENG_INN_ROAR", "tu154_eng_inn_roar", "jetwhine_inside", loop=True, atten="inside_eng_cabin", base_db=4.8,
        rtpcs=[
            ("Pitch", "TU154_ENG_N1", [(20, ratio_to_cents(0.80)), (34.5, ratio_to_cents(0.88)), (100, ratio_to_cents(1.08))]),
            ("Volume", "TU154_ENG_N1", [(0, -96.0), (10, -48.0), (20, -40.0), (34.5, -34.0), (60, -17.0), (75, -10.0), (85, -4.5), (95, -1.0), (100, 0.0), (110, 1.0)]),
            make_gain_rtpc("TU154_ENG_GAIN"), *INN_FLIGHT,
        ],
    )
    add_sfx(
        "ENG_INN_WIN", "tu154_eng_out_idle", "jetwhine_inside", loop=True, atten="inside_ckpt_local", base_db=-1.5,
        rtpcs=[
            ("Pitch", "TU154_ENG_N2", [(0, ratio_to_cents(0.20)), (5, ratio_to_cents(0.40)), (71, 0.0), (100, ratio_to_cents(2.00))]),
            ("Volume", "TU154_ENG_N2", [(0, -96.0), (5, -24.0), (15, -14.0), (45, -6.0), (75, -2.0), (100, 1.0)]),
            ("Volume", "TU154_WIN_OPEN", slider_curve([(0.0, 0.0), (0.05, 0.08), (0.35, 0.55), (1.0, 1.0)])),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_OUT_IDLE", "tu154_eng_out_idle", "jetwhine_outside", loop=True, atten="outside_jet", base_db=0.0,
        rtpcs=[
            ("Pitch", "TU154_ENG_N2", [(0, ratio_to_cents(0.20)), (5, ratio_to_cents(0.40)), (71, 0.0), (100, ratio_to_cents(2.00))]),
            ("Volume", "TU154_ENG_N2", [(0, -96.0), (5, -24.0), (12, -15.0), (35, -7.0), (55, -3.5), (75, -1.5), (100, 1.5)]),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_OUT_JET", "tu154_eng_out_jet", "jetwhine_outside", loop=True, atten="outside_comb", base_db=2.5,
        rtpcs=[
            ("Pitch", "TU154_ENG_N2", [(0, ratio_to_cents(0.68)), (5, ratio_to_cents(0.76)), (71, 0.0), (100, ratio_to_cents(1.40))]),
            ("Volume", "TU154_ENG_N2", [(0, -96.0), (20, -34.0), (40, -18.0), (60, -10.0), (76, -4.5), (88, -0.5), (100, 3.5)]),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_START_INN", "tu154_eng_inn_start", "jetwhine_inside", loop=False, atten="inside_eng_cabin", base_db=5.5,
        rtpcs=[
            ("Volume", "TU154_ENG_N2", [(0, 0.0), (36, 0.0), (45, -12.0), (50, -96.0)]),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_START_OUT", "tu154_eng_out_start", "jetwhine_outside", loop=False, atten="outside_jet", base_db=-5.0,
        rtpcs=[
            ("Volume", "TU154_ENG_N2", [(0, 0.0), (36, 0.0), (45, -12.0), (50, -96.0)]),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_REV_INN", "tu154_eng_inn_rev", "jetwhine_inside", loop=True, atten="inside_eng_cabin", base_db=8.5,
        rtpcs=[
            ("Pitch", "TU154_ENG_N2", [(50, ratio_to_cents(0.72)), (78, 0.0), (98, ratio_to_cents(1.18))]),
            ("Volume", "TU154_ENG_REV", slider_curve([(10, 0.15), (100, 0.90)])),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_REV_OUT", "tu154_eng_out_rev", "jetwhine_outside", loop=True, atten="outside_comb", base_db=1.0,
        rtpcs=[
            ("Pitch", "TU154_ENG_N2", [(50, ratio_to_cents(0.75)), (78, 0.0), (98, ratio_to_cents(1.15))]),
            ("Volume", "TU154_ENG_REV", slider_curve([(10, 0.20), (100, 1.00)])),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "ENG_SURGE_INN", "tu154_surge_inn", "jetwhine_inside", loop=False, atten="inside_eng_cabin", base_db=10.5,
        rtpcs=[make_gain_rtpc("TU154_ENG_GAIN")],
    )
    add_sfx(
        "ENG_SURGE_OUT", "tu154_surge_out", "jetwhine_outside", loop=False, atten="outside_comb", base_db=5.0,
        rtpcs=[make_gain_rtpc("TU154_ENG_GAIN")],
    )
    for idx in (1, 2, 3):
        px, py, pz = eng_pos[idx]
        pos_attr = f'PositionX="{px:.2f}" PositionY="{py:.2f}" PositionZ="{pz:.2f}"'
        xml_simvar.extend([
            f'    <Sound WwiseData="true" WwiseEvent="ENG_INN_MID" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" {pos_attr} SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="2.0" UpperBound="115.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_INN_ROAR" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" {pos_attr} SimVar="TURB ENG N1" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="8.0" UpperBound="120.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N1" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N1"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_INN_HOWL" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" {pos_attr} SimVar="TURB ENG N1" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="40.0" UpperBound="120.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N1" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N1"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_OUT_IDLE" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" FullScaleDistance="75" ConeHeading="0" CancelConeHeadingWhenInside="true" {pos_attr} SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="2.0" UpperBound="115.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_OUT_JET" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" FullScaleDistance="135" ConeHeading="180" CancelConeHeadingWhenInside="true" {pos_attr} SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="18.0" UpperBound="115.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_START_INN" ViewPoint="Inside" Continuous="false" FadeOutType="1" FadeOutTime="0.30" {pos_attr} SimVar="GENERAL ENG STARTER ACTIVE" Units="Bool" Index="{idx}">',
            '      <Range LowerBound="0.5"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_START_OUT" ViewPoint="Outside" Continuous="false" FadeOutType="1" FadeOutTime="0.30" FullScaleDistance="55" ConeHeading="0" CancelConeHeadingWhenInside="true" {pos_attr} SimVar="GENERAL ENG STARTER ACTIVE" Units="Bool" Index="{idx}">',
            '      <Range LowerBound="0.5"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_SURGE_INN" ViewPoint="Inside" Continuous="false" {pos_attr} LocalVarEX1="TU_EFB_SURGE_{idx}">',
            '      <Range LowerBound="0.5"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_SURGE_OUT" ViewPoint="Outside" Continuous="false" FullScaleDistance="140" ConeHeading="180" CancelConeHeadingWhenInside="true" {pos_attr} LocalVarEX1="TU_EFB_SURGE_{idx}">',
            '      <Range LowerBound="0.5"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
        ])
    for win_lv, eng_i, wx in (("TU_anim_cockpit_window_left", 1, -0.88), ("TU_anim_cockpit_window_right", 3, 0.88)):
        xml_simvar.extend([
            f'    <Sound WwiseData="true" WwiseEvent="ENG_INN_WIN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" PositionX="{wx:.2f}" PositionY="-1.15" PositionZ="20.95" LocalVarEX1="{win_lv}">',
            '      <Range LowerBound="0.05"/>',
            f'      <WwiseRTPC LocalVarEX1="{win_lv}" RTPCName="TU154_WIN_OPEN"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{eng_i}" RTPCName="TU154_ENG_N2"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
        ])
    # flight-state RTPCs on the cockpit engine loops
    _inn_ev = ('"ENG_INN_MID"', '"ENG_INN_ROAR"', '"ENG_INN_HOWL"')
    _out, _in_inn = [], False
    for _ln in xml_simvar:
        if _ln.lstrip().startswith("<Sound ") and "WwiseEvent=" in _ln:
            _in_inn = any(f"WwiseEvent={e}" in _ln for e in _inn_ev)
        if _in_inn and _ln.strip() == "</Sound>":
            _out.extend(INN_FLIGHT_XML)
            _in_inn = False
        _out.append(_ln)
    xml_simvar[:] = _out
    for idx in (1, 3):
        px, py, pz = eng_pos[idx]
        pos_attr = f'PositionX="{px:.2f}" PositionY="{py:.2f}" PositionZ="{pz:.2f}"'
        xml_simvar.extend([
            f'    <Sound WwiseData="true" WwiseEvent="ENG_REV_INN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" {pos_attr} SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="10.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            f'      <WwiseRTPC SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_REV"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
            f'    <Sound WwiseData="true" WwiseEvent="ENG_REV_OUT" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" FullScaleDistance="110" ConeHeading="0" CancelConeHeadingWhenInside="true" {pos_attr} SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="10.0"/>',
            f'      <WwiseRTPC SimVar="TURB ENG N2" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_N2"/>',
            f'      <WwiseRTPC SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}" RTPCName="TU154_ENG_REV"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
            '    </Sound>',
        ])
    add_sfx(
        "APU_INN", "tu154_apu_inn", "miscellaneous_inside", loop=True, atten="inside_apu_cabin", base_db=4.0,
        rtpcs=[
            ("Pitch", "TU154_APU_N1", [(5, ratio_to_cents(0.55)), (20, ratio_to_cents(0.80)), (50, ratio_to_cents(0.96)), (100, ratio_to_cents(1.10))]),
            ("Volume", "TU154_APU_N1", slider_curve([(4, 0.05), (40, 0.45), (100, 0.85)])),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx(
        "APU_OUT", "tu154_apu_out", "jetwhine_outside", loop=True, atten="outside_apu_250m", base_db=-7.5,
        rtpcs=[
            ("Pitch", "TU154_APU_N1", [(5, ratio_to_cents(0.55)), (20, ratio_to_cents(0.80)), (50, ratio_to_cents(0.96)), (100, ratio_to_cents(1.10))]),
            ("Volume", "TU154_APU_N1", slider_curve([(4, 0.08), (40, 0.55), (100, 0.90)])),
            make_gain_rtpc("TU154_ENG_GAIN"),
        ],
    )
    add_sfx("GPU_INN", "tu154_gpu_inn", "miscellaneous_inside", loop=True, atten="inside_fwd_zone", base_db=-5.5, rtpcs=[make_gain_rtpc("TU154_CK_GAIN")])
    add_sfx("GPU_OUT", "tu154_gpu_out", "miscellaneous_outside", loop=True, atten="outside_100m", base_db=-9.5)
    add_sfx("INVERTERS", "tu154_inverters", "miscellaneous_inside", loop=True, atten="inside_fwd_zone", base_db=-17.0, rtpcs=[make_gain_rtpc("TU154_INVERTER_GAIN")])
    # Nose windshield boundary-layer rush (WIND_INN at Z=+21.90 m, fades toward rear cabin) + even cabin conditioning (AIR_NOISE)
    add_sfx("WIND_INN", "tu154_wind_inn", "winds_inside", loop=True, atten="inside_fwd_zone", base_db=WIND_INN_DB, rtpcs=[
        ("Volume", "TU154_IAS", [(0, -96.0), (20, -45.0), (40, -30.0), (80, -21.0), (120, -16.0), (160, -12.0), (200, -8.5), (250, -4.0), (300, 0.0), (350, 2.0), (450, 4.0)]),
        ("Volume", "TU154_GEAR", [(0, 0.0), (100, 3.0)]),
        ("Volume", "TU154_FLAPS", [(0, 0.0), (100, 2.0)]),
        make_gain_rtpc("TU154_WIND_GAIN")])
    add_sfx("AIR_NOISE", "tu154_air_noise", "winds_inside", loop=True, base_db=-5.0, rtpcs=[("Volume", "TU154_IAS", slider_curve([(40, 0.02), (160, 0.25), (280, 0.55), (350, 0.75)])), make_gain_rtpc("TU154_WIND_GAIN")])
    xml_simvar.extend([
        '    <Sound WwiseData="true" WwiseEvent="APU_INN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" PositionX="0.00" PositionY="-1.20" PositionZ="-16.20" LocalVarEX1="TU_eng_apu_n1">',
        '      <Range LowerBound="4.0" UpperBound="115.0"/>',
        '      <WwiseRTPC LocalVarEX1="TU_eng_apu_n1" RTPCName="TU154_APU_N1"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="APU_OUT" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" FullScaleDistance="14" ConeHeading="180" CancelConeHeadingWhenInside="true" PositionX="0.00" PositionY="-1.20" PositionZ="-16.20" LocalVarEX1="TU_eng_apu_n1">',
        '      <Range LowerBound="4.0" UpperBound="115.0"/>',
        '      <WwiseRTPC LocalVarEX1="TU_eng_apu_n1" RTPCName="TU154_APU_N1"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_ENG_GAIN" RTPCName="TU154_ENG_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="GPU_INN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" PositionX="0.83" PositionY="-2.40" PositionZ="18.36" LocalVarEX1="TU_anim_gpu_work">',
        '      <Range LowerBound="0.95"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="GPU_OUT" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" FullScaleDistance="10" PositionX="0.83" PositionY="-3.70" PositionZ="18.36" LocalVarEX1="TU_anim_gpu_work">',
        '      <Range LowerBound="0.95"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="INVERTERS" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.35" PositionX="0.00" PositionY="-2.20" PositionZ="18.20" LocalVarEX1="TU_EFB_INVERTER">',
        '      <Range LowerBound="0.01"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_INVERTER" RTPCName="TU154_INVERTER_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="WIND_INN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.5" PositionX="0.00" PositionY="-1.10" PositionZ="21.90" SimVar="AIRSPEED INDICATED" Units="knots">',
        '      <Range LowerBound="15.0"/>',
        '      <WwiseRTPC SimVar="AIRSPEED INDICATED" Units="knots" RTPCName="TU154_IAS"/>',
        '      <WwiseRTPC SimVar="GEAR TOTAL PCT EXTENDED" Units="Percent" RTPCName="TU154_GEAR"/>',
        '      <WwiseRTPC SimVar="TRAILING EDGE FLAPS LEFT PERCENT" Units="Percent" RTPCName="TU154_FLAPS"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_WIND_GAIN" RTPCName="TU154_WIND_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="AIR_NOISE" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" SimVar="AIRSPEED INDICATED" Units="knots">',
        '      <Range LowerBound="40.0"/>',
        '      <WwiseRTPC SimVar="AIRSPEED INDICATED" Units="knots" RTPCName="TU154_IAS"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_WIND_GAIN" RTPCName="TU154_WIND_GAIN"/>',
        '    </Sound>',
    ])
    add_sfx("FLAPS_HND", "tu154_flaps_hnd", "instruments_inside", loop=False, rtpcs=[make_gain_rtpc("TU154_CK_GAIN")])
    add_sfx("GEAR_LVR", "tu154_gear_lvr", "instruments_inside", loop=False, rtpcs=[make_gain_rtpc("TU154_CK_GAIN")])
    add_sfx("PARK_ON", "tu154_park_on", "instruments_inside", loop=False, rtpcs=[make_gain_rtpc("TU154_CK_GAIN")])
    add_sfx("PARK_OFF", "tu154_park_off", "instruments_inside", loop=False, rtpcs=[make_gain_rtpc("TU154_CK_GAIN")])
    for _lo, _hi in [(None, 1), (14, 16), (27, 29), (35, 37), (44, None)]:
        rng = "".join([f' LowerBound="{_lo}"' if _lo is not None else "", f' UpperBound="{_hi}"' if _hi is not None else ""])
        xml_simvar.extend([
            '    <Sound WwiseData="true" WwiseEvent="FLAPS_HND" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_flaps_lever">',
            f'      <Range{rng}/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>',
            '    </Sound>',
        ])
    for rng in (' UpperBound="-0.5"', ' LowerBound="-0.5" UpperBound="0.5"', ' LowerBound="0.5"'):
        xml_simvar.extend([
            '    <Sound WwiseData="true" WwiseEvent="GEAR_LVR" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_gear_lever">',
            f'      <Range{rng}/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>',
            '    </Sound>',
        ])
    xml_simvar.extend([
        '    <Sound WwiseData="true" WwiseEvent="PARK_ON" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_parking_brake">',
        '      <Range LowerBound="0.5"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="PARK_OFF" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_parking_brake">',
        '      <Range UpperBound="0.5"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>',
        '    </Sound>',
    ])
    # GPU start/stop transition one-shots (ping-pong 1 <-> 2 with Continuous="false" so each plays once)
    for out_wav, lv, tag, vp, extra in GPU_TRANSITION_CLICKS:
        is_out = vp == "Outside"
        add_sfx(
            tag.upper(),
            out_wav,
            "miscellaneous_outside" if is_out else "miscellaneous_inside",
            loop=False,
            atten="outside_100m" if is_out else "inside_fwd_zone",
            rtpcs=None if is_out else [make_gain_rtpc("TU154_CK_GAIN")],
            base_db=-9.5 if is_out else -4.0,
        )
        for lo, hi in (("0.5", "1.5"), ("1.5", "2.5")):
            xml_simvar.extend([
                f'    <Sound WwiseData="true" WwiseEvent="{tag.upper()}" ViewPoint="{vp}" Continuous="false"{extra} LocalVarEX1="{lv}">',
                f'      <Range LowerBound="{lo}" UpperBound="{hi}"/>',
            ] + ([] if is_out else ['      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>']) + [
                '    </Sound>',
            ])
    add_sfx("SIREN_LONG", "tu154_siren_long", "warning_inside", loop=True, rtpcs=[make_gain_rtpc("TU154_SIREN_GAIN")])
    add_sfx("LIGHTS_NOISE", "tu154_lights_noise", "winds_inside", loop=True, atten="inside_fwd_zone", base_db=ratio_to_db(0.35), rtpcs=[make_gain_rtpc("TU154_LIGHTS_NOISE_GAIN")])
    add_sfx("ACS_TICK", "tu154_acs_tick", "miscellaneous_inside", loop=True, atten="inside_ckpt_local", base_db=-18.0, rtpcs=[make_gain_rtpc("TU154_ACS_TICK_GAIN")])
    add_sfx("COCKPIT_FAN", "tu154_cockpit_fan", "miscellaneous_inside", loop=True, atten="inside_ckpt_local", base_db=-11.5, rtpcs=[make_gain_rtpc("TU154_CK_GAIN")])
    xml_simvar.extend([
        '    <Sound WwiseData="true" WwiseEvent="SIREN_LONG" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.08" LocalVarEX1="TU_EFB_SIREN">',
        '      <Range LowerBound="0.01"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_SIREN" RTPCName="TU154_SIREN_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="LIGHTS_NOISE" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" PositionX="0.00" PositionY="-2.60" PositionZ="18.00" LocalVarEX1="TU_EFB_LIGHTS_NOISE">',
        '      <Range LowerBound="0.01"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_LIGHTS_NOISE" RTPCName="TU154_LIGHTS_NOISE_GAIN"/>',
        '    </Sound>',
        '    <Sound WwiseData="true" WwiseEvent="ACS_TICK" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" PositionX="0.00" PositionY="-1.35" PositionZ="21.55" LocalVarEX1="TU_EFB_ACS_TICK">',
        '      <Range LowerBound="0.02"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_ACS_TICK" RTPCName="TU154_ACS_TICK_GAIN"/>',
        '    </Sound>',
    ])
    fan_pos = {
        1: (-0.52, -0.78, 21.05),
        2: (0.52, -0.78, 21.05),
        3: (0.55, -0.78, 19.85),
    }
    for idx in (1, 2, 3):
        fx, fy, fz = fan_pos[idx]
        xml_simvar.extend([
            f'    <Sound WwiseData="true" WwiseEvent="COCKPIT_FAN" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.40" PositionX="{fx:.2f}" PositionY="{fy:.2f}" PositionZ="{fz:.2f}" LocalVarEX1="TU_switchers_ovhd_vent_{idx}">',
            '      <Range LowerBound="0.5"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_CK_GAIN" RTPCName="TU154_CK_GAIN"/>',
            '    </Sound>',
        ])
    for out_wav, lv, tag, gain_lv, gp_name in COCKPIT_CLICKS:
        ev = tag.upper()
        bus = "warning_inside" if gp_name == "TU154_WARN_GAIN" else "instruments_inside"
        add_sfx(ev, out_wav, bus, loop=False, rtpcs=[make_gain_rtpc(gp_name)])
        for lo, hi in (("0.5", "1.5"), ("1.5", "2.5")):
            xml_simvar.extend([
                f'    <Sound WwiseData="true" WwiseEvent="{ev}" ViewPoint="Inside" Continuous="false" LocalVarEX1="{lv}">',
                f'      <Range LowerBound="{lo}" UpperBound="{hi}"/>',
                f'      <WwiseRTPC LocalVarEX1="{gain_lv}" RTPCName="{gp_name}"/>',
                '    </Sound>',
            ])
    add_sfx("RV5_TONE", "tu154_rv5_tone", "warning_inside", loop=True, rtpcs=[make_gain_rtpc("TU154_RV5_GAIN")])
    xml_simvar.extend([
        '    <Sound WwiseData="true" WwiseEvent="RV5_TONE" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.10" LocalVarEX1="TU_EFB_RV5_TONE">',
        '      <Range LowerBound="0.01"/>',
        '      <WwiseRTPC LocalVarEX1="TU_EFB_RV5_TONE" RTPCName="TU154_RV5_GAIN"/>',
        '    </Sound>',
    ])
    for e in warn:
        wid = e["id"]
        ev = f"WV_{wid:03d}"
        wbucket = ((wid - 1) // 25) + 1
        wlv = f"TU_EFB_WV_B{wbucket:02d}"
        add_sfx(ev, e["out_name"], "warning_inside", loop=False, rtpcs=[make_gain_rtpc("TU154_WARN_GAIN")], base_db=1.5)
        xml_simvar.extend([
            f'    <Sound WwiseData="true" WwiseEvent="{ev}" ViewPoint="Inside" Continuous="false" BreakOnStop="true" LocalVarEX1="{wlv}">',
            f'      <Range LowerBound="{wid - 0.5:.1f}" UpperBound="{wid + 0.5:.1f}"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_WARN_VO_GAIN" RTPCName="TU154_WARN_GAIN"/>',
            '    </Sound>',
        ])
    fe_chk_core = {
        "chk_on.wav", "ready.wav", "pumps_on.wav", "auto.wav", "closed_tablo_off.wav",
        "press_650_set.wav", "on_board.wav", "tonns.wav", "turned_off_2.wav", "off.wav",
        "turned_on_2.wav", "on_data_set.wav", "on.wav", "210.wav", "180.wav",
    }
    cpt_core = {"checklist.wav", "turn_on_users.wav", "engies_go_goodbye.wav", "approcah.wav"}
    cop_core = {"ready_to_taxi.wav", "120.wav"}
    nav_core = {
        "befor_eng_run.wav", "before_taxiing.wav", "takeoff_start.wav", "tod.wav",
        "elektro_system.wav", "plugs_keys_rod.wav", "doors.wav", "msrp_ssos_rv1.wav",
        "fuel_pumps.wav", "fuel_quantity.wav", "pressure_hydraulic_systems.wav",
        "booster.wav", "srd.wav", "deicing.wav", "vsu_fuel_sis.wav",
        "pressure_of_the_airfield.wav", "gear.wav", "checklist_completed.wav",
    }
    used_main_media = {w for sp in specs_main for w in sp["wavs"]}
    main_budget = 198 - len(used_main_media)
    def voice_priority(entry: dict) -> int:
        rel = entry["rel"].lower().replace("\\", "/")
        bn = os.path.basename(rel)
        if "/crew/rus/engineer/" in rel or "/crew/eng/engineer/" in rel:
            return 1
        if "/crew/rus/ground/" in rel or "/crew/eng/ground/" in rel:
            return 1
        if ("/chklist/rus/eng/" in rel or "/chklist/eng/eng/" in rel) and bn in fe_chk_core:
            return 2
        if ("/crew/rus/cpt/" in rel or "/crew/eng/cpt/" in rel) and bn in cpt_core:
            return 3
        if ("/chklist/rus/nav/" in rel or "/chklist/eng/nav/" in rel) and bn in nav_core:
            return 4
        if ("/crew/rus/copilot/" in rel or "/crew/eng/copilot/" in rel or "/chklist/rus/cop/" in rel or "/chklist/eng/cop/" in rel) and bn in cop_core:
            return 5
        return 99
    priority_ids = {
        e["id"]
        for e in sorted([x for x in crew if voice_priority(x) < 99], key=lambda x: (voice_priority(x), x["id"]))[:main_budget]
    }
    vo_banks = []
    for e in crew:
        vid = e["id"]
        ev = f"VO_{vid:03d}"
        vbucket = ((vid - 1) // 25) + 1
        vlv = f"TU_EFB_VO_B{vbucket:02d}"
        spec = {
            "kind": "sfx",
            "event": ev,
            "name": ev,
            "wavs": [e["out_name"]],
            "bus": "warning_inside",
            "loop": False,
            "atten": None,
            "rtpcs": [make_gain_rtpc("TU154_VO_GAIN")],
            "base_db": 1.5,
        }
        if vid in priority_ids:
            specs_main.append(spec)
        else:
            if not vo_banks or len(vo_banks[-1][1]) >= 175:
                vo_banks.append((f"Tu154M_Main_Vo{len(vo_banks) + 1}", []))
            vo_banks[-1][1].append(spec)
        xml_simvar.extend([
            f'    <Sound WwiseData="true" WwiseEvent="{ev}" ViewPoint="Inside" Continuous="false" BreakOnStop="true" LocalVarEX1="{vlv}">',
            f'      <Range LowerBound="{vid - 0.5:.1f}" UpperBound="{vid + 0.5:.1f}"/>',
            '      <WwiseRTPC LocalVarEX1="TU_EFB_VO_GAIN" RTPCName="TU154_VO_GAIN"/>',
            '    </Sound>',
        ])
    # Build final sound.xml — single unified MainPackage (all 666 events merged into Tu154M_Main.PC.PCK!)
    pkg_names = [MAIN_PKG]
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<SoundInfo Version="0.1">',
        "  <WwisePackages>",
        f'    <MainPackage Name="{MAIN_PKG}"/>',
        "  </WwisePackages>",
        "  <AcousticParameters>",
        '    <Parameter Name="ReverberationPreset" ShareSetInside="rev_inside_generic_airliner"/>',
        '    <Parameter Name="Insulation_ExitClosed" Value="-24"/>',
        '    <Parameter Name="Insulation_ExitOpen" Value="-8"/>',
        "  </AcousticParameters>",
        "",
        "  <GroundSounds>",
    ] + xml_ground_tags + [
        "  </GroundSounds>",
        "",
        "  <MiscellaneousSounds>",
    ] + xml_misc + [
        "  </MiscellaneousSounds>",
        "",
        "  <SimVarSounds>",
    ] + xml_simvar + [
        "  </SimVarSounds>",
        "</SoundInfo>",
        "",
    ]
    banks = [(MAIN_PKG, specs_main)] + vo_banks
    return banks, "\n".join(lines), pkg_names
def write_custom_attenuations_wwu(proj_dir: str, idgen: IdGen):
    # Write Tu-154M 48 m cabin/cockpit & apron 3D spatial Attenuation ShareSets into Attenuations/Default Work Unit.wwu.
    def curve_block(cname: str, key: str, flags: int, pts: list) -> str:
        cid = guid_for(f"attcurve:{key}:{cname}")
        pl = []
        for i, (x, y) in enumerate(pts):
            fl = 5 if i == 0 else (37 if i == len(pts) - 1 else 0)
            seg = "\n\t\t\t\t\t\t\t\t\t\t\t\t<SegmentShape>Linear</SegmentShape>" if i < len(pts) - 1 else ""
            pl.append(
                f"\t\t\t\t\t\t\t\t\t\t\t<Point>\n"
                f"\t\t\t\t\t\t\t\t\t\t\t\t<XPos>{x}</XPos>\n"
                f"\t\t\t\t\t\t\t\t\t\t\t\t<YPos>{y}</YPos>\n"
                f"\t\t\t\t\t\t\t\t\t\t\t\t<Flags>{fl}</Flags>{seg}\n"
                f"\t\t\t\t\t\t\t\t\t\t\t</Point>"
            )
        return (
            f'\t\t\t\t\t\t\t\t<CurveUsageInfo Platform="Linked" CurveToUse="Custom">\n'
            f'\t\t\t\t\t\t\t\t\t<Curve Name="{cname}" ID="{cid}">\n'
            f'\t\t\t\t\t\t\t\t\t\t<PropertyList>\n'
            f'\t\t\t\t\t\t\t\t\t\t\t<Property Name="Flags" Type="int32" Value="{flags}"/>\n'
            f'\t\t\t\t\t\t\t\t\t\t</PropertyList>\n'
            f'\t\t\t\t\t\t\t\t\t\t<PointList>\n' + "\n".join(pl) + "\n\t\t\t\t\t\t\t\t\t\t</PointList>\n"
            f'\t\t\t\t\t\t\t\t\t</Curve>\n'
            f'\t\t\t\t\t\t\t\t</CurveUsageInfo>'
        )
    use_proj_tags = [
        "ObstructionVolumeUsage", "ObstructionLPFUsage", "ObstructionHPFUsage",
        "OcclusionVolumeUsage", "OcclusionLPFUsage", "OcclusionHPFUsage",
        "DiffractionVolumeUsage", "DiffractionLPFUsage", "DiffractionHPFUsage",
        "TransmissionVolumeUsage", "TransmissionLPFUsage", "TransmissionHPFUsage",
    ]
    use_proj_xml = "\n".join(
        f'\t\t\t\t\t\t\t<{t}><CurveUsageInfo Platform="Linked" CurveToUse="UseProject"/></{t}>'
        for t in use_proj_tags
    )
    defs = [
        (
            "inside_eng_cabin", 48, None,
            [(0, 0.0), (5, -1.0), (14, -5.0), (24, -8.5), (35, -11.0), (48, -13.0)],
            [(0, 0), (6, 0), (16, 12), (26, 22), (36, 28), (48, 32)],
            [(0, 75), (4, 55), (15, 35), (36, 28), (48, 25)],
        ),
        (
            "inside_apu_cabin", 48, None,
            [(0, 0.0), (5, -1.0), (14, -8.0), (25, -15.0), (37, -21.0), (48, -24.0)],
            [(0, 0), (8, 10), (22, 30), (37, 46), (48, 50)],
            [(0, 70), (6, 45), (20, 25), (48, 20)],
        ),
        (
            "inside_ckpt_local", 12, None,
            [(0, 0.0), (2.2, 0.0), (4.2, -8.5), (8.0, -24.0), (12.0, -200.0)],
            [(0, 0), (2.5, 0), (6.0, 30), (12.0, 55)],
            [(0, 65), (1.5, 45), (4.0, 25), (12.0, 10)],
        ),
        (
            "inside_fwd_zone", 45, None,
            [(0, 0.0), (4.0, 0.0), (12.0, -5.0), (24.0, -9.5), (38.0, -14.0), (45.0, -16.0)],
            [(0, 0), (6.0, 0), (20.0, 18), (38.0, 32), (45.0, 36)],
            [(0, 60), (4.0, 45), (18.0, 25), (45.0, 20)],
        ),
        (
            "outside_apu_250m", 250, (130, 250, -8.0, 30),
            [(0, 0.0), (10, -1.5), (30, -8.0), (80, -18.0), (160, -32.0), (250, -200.0)],
            [(0, 0), (15, 0), (60, 25), (150, 45), (250, 55)],
            [(0, 55), (10, 25), (50, 10), (250, 0)],
        ),
    ]
    att_nodes = []
    for key, rmax, cone, vol_pts, lpf_pts, spr_pts in defs:
        aname, aid, _ = ATTENS[key]
        asid = idgen.short_id(f"atten:{aname}")
        plist = [f'\t\t\t\t\t\t<Property Name="RadiusMax" Type="Real64" Value="{rmax}"/>']
        if cone:
            c_in, c_out, c_db, c_lpf = cone
            plist.extend([
                '\t\t\t\t\t\t<Property Name="ConeUse" Type="bool"><ValueList><Value>True</Value></ValueList></Property>',
                f'\t\t\t\t\t\t<Property Name="ConeInnerAngle" Type="int32" Value="{c_in}"/>',
                f'\t\t\t\t\t\t<Property Name="ConeOuterAngle" Type="int32" Value="{c_out}"/>',
                f'\t\t\t\t\t\t<Property Name="ConeAttenuation" Type="Real64"><ValueList><Value>{c_db}</Value></ValueList></Property>',
                f'\t\t\t\t\t\t<Property Name="ConeLowPassFilterValue" Type="int32"><ValueList><Value>{c_lpf}</Value></ValueList></Property>',
            ])
        att_nodes.append(
            f'\t\t\t\t<Attenuation Name="{aname}" ID="{aid}" ShortID="{asid}">\n'
            f'\t\t\t\t\t<PropertyList>\n' + "\n".join(plist) + "\n\t\t\t\t\t</PropertyList>\n"
            f'\t\t\t\t\t<CurveUsageInfoList>\n'
            f'\t\t\t\t\t\t<VolumeDryUsage>\n{curve_block("VolumeDry", key, 3, vol_pts)}\n\t\t\t\t\t\t</VolumeDryUsage>\n'
            f'\t\t\t\t\t\t<VolumeWetGameUsage>\n{curve_block("VolumeWetGame", key, 3, vol_pts)}\n\t\t\t\t\t\t</VolumeWetGameUsage>\n'
            f'\t\t\t\t\t\t<VolumeWetUserUsage><CurveUsageInfo Platform="Linked" CurveToUse="None"/></VolumeWetUserUsage>\n'
            f'\t\t\t\t\t\t<LowPassFilterUsage>\n{curve_block("LowPassFilter", key, 65537, lpf_pts)}\n\t\t\t\t\t\t</LowPassFilterUsage>\n'
            f'\t\t\t\t\t\t<HighPassFilterUsage><CurveUsageInfo Platform="Linked" CurveToUse="None"/></HighPassFilterUsage>\n'
            f'\t\t\t\t\t\t<SpreadUsage>\n{curve_block("Spread", key, 1, spr_pts)}\n\t\t\t\t\t\t</SpreadUsage>\n'
            f'\t\t\t\t\t\t<FocusUsage><CurveUsageInfo Platform="Linked" CurveToUse="None"/></FocusUsage>\n'
            f'{use_proj_xml}\n'
            f'\t\t\t\t\t</CurveUsageInfoList>\n'
            f'\t\t\t\t</Attenuation>'
        )
    with open(os.path.join(proj_dir, "Attenuations", "Default Work Unit.wwu"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            f'<?xml version="1.0" encoding="utf-8"?>\n'
            f'<WwiseDocument Type="WorkUnit" ID="{CUST_ATTEN_WUID}" SchemaVersion="110">\n'
            f'\t<Attenuations>\n'
            f'\t\t<WorkUnit Name="Default Work Unit" ID="{CUST_ATTEN_WUID}" PersistMode="Standalone">\n'
            f'\t\t\t<ChildrenList>\n' + "\n".join(att_nodes) + "\n\t\t\t</ChildrenList>\n"
            f'\t\t</WorkUnit>\n'
            f'\t</Attenuations>\n'
            f'</WwiseDocument>\n'
        )
def stage_stripped_wwise_project(proj_dir: str, bank_name: str, specs: list, reserved: set, shared_idgen: IdGen = None):
    if os.path.isdir(proj_dir):
        shutil.rmtree(proj_dir)
    os.makedirs(proj_dir, exist_ok=True)
    # Copy minimal SDK Wwise sample project structure (excluding Originals\SFX, GeneratedSoundBanks, .cache)
    for item in os.listdir(SDK_WWISE):
        src = os.path.join(SDK_WWISE, item)
        dst = os.path.join(proj_dir, item)
        low = item.lower()
        if low in (".cache", "generatedsoundbanks", "mediaids.txt", "structureids.txt"):
            continue
        if low == "originals":
            os.makedirs(os.path.join(dst, "SFX"), exist_ok=True)
            continue
        if os.path.isdir(src):
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)
    # Empty ALL sample Actor-Mixer, Events, SoundBanks WWUs (including Default Work Unit) so each bank owns its own dedicated WorkUnit file & GUID (no duplicate WorkUnit IDs across Main and Vo1..3).
    def empty_sub_wwus(folder_rel: str, tag: str):
        base = os.path.join(proj_dir, folder_rel)
        for dp, _, fns in os.walk(base):
            for fn in fns:
                if not fn.endswith(".wwu"):
                    continue
                fp = os.path.join(dp, fn)
                txt = open(fp, encoding="utf-8", errors="replace").read()
                et = ET.fromstring(txt)
                wuid = et.attrib.get("ID", guid_for(f"empty:{folder_rel}:{fn}"))
                wname = os.path.splitext(fn)[0]
                with open(fp, "w", encoding="utf-8", newline="\n") as out:
                    out.write(
                        f'<?xml version="1.0" encoding="utf-8"?>\n'
                        f'<WwiseDocument Type="WorkUnit" ID="{wuid}" SchemaVersion="110">\n'
                        f'\t<{tag}>\n'
                        f'\t\t<WorkUnit Name="{escape(wname)}" ID="{wuid}" PersistMode="Standalone"/>\n'
                        f'\t</{tag}>\n'
                        f'</WwiseDocument>\n'
                    )
    empty_sub_wwus("Actor-Mixer Hierarchy", "AudioObjects")
    empty_sub_wwus("Events", "Events")
    empty_sub_wwus("SoundBanks", "SoundBanks")
    # Empty FlightSim.mediaid cleanly
    with open(os.path.join(proj_dir, "FlightSim.mediaid"), "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<WwiseDocument Type="MediaIDs" SchemaVersion="110">\n\t<MediaIDInfo>\n\t\t<MediaIDs/>\n\t</MediaIDInfo>\n</WwiseDocument>\n')
    # Copy needed WAV files into Originals/SFX
    used_wavs = sorted({w for sp in specs for w in sp["wavs"]})
    assert len(used_wavs) <= 200, f"{bank_name} exceeds Wwise trial 200-media cap ({len(used_wavs)})"
    sfx_dst = os.path.join(proj_dir, "Originals", "SFX")
    for w in used_wavs:
        shutil.copy2(os.path.join(STAGE_SND, f"{w}.wav"), os.path.join(sfx_dst, f"{w}.wav"))
    idgen = shared_idgen if shared_idgen is not None else IdGen(reserved)
    if any(sp.get("atten") and ATTENS[sp["atten"]][2] == CUST_ATTEN_WUID for sp in specs):
        write_custom_attenuations_wwu(proj_dir, idgen)
    am_wuid = guid_for(f"am_wu:{bank_name}")
    ev_wuid = guid_for(f"ev_wu:{bank_name}")
    sb_wuid = guid_for(f"sb_wu:{bank_name}")
    gp_items = []
    for name, lo, hi, init in GAME_PARAMS:
        gid = idgen.gp_guids[name]
        gp_items.append(
            f'\t\t\t\t<GameParameter Name="{name}" ID="{gid}">\n'
            f'\t\t\t\t\t<PropertyList>\n'
            f'\t\t\t\t\t\t<Property Name="InitialValue" Type="Real64" Value="{init}"/>\n'
            f'\t\t\t\t\t\t<Property Name="Max" Type="Real64" Value="{hi}"/>\n'
            f'\t\t\t\t\t\t<Property Name="Min" Type="Real64" Value="{lo}"/>\n'
            f'\t\t\t\t\t</PropertyList>\n'
            f'\t\t\t\t</GameParameter>'
        )
    with open(os.path.join(proj_dir, "Game Parameters", "Default Work Unit.wwu"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            f'<?xml version="1.0" encoding="utf-8"?>\n'
            f'<WwiseDocument Type="WorkUnit" ID="{GP_WUID}" SchemaVersion="110">\n'
            f'\t<GameParameters>\n'
            f'\t\t<WorkUnit Name="Default Work Unit" ID="{GP_WUID}" PersistMode="Standalone">\n'
            f'\t\t\t<ChildrenList>\n' + "\n".join(gp_items) + "\n\t\t\t</ChildrenList>\n"
            f'\t\t</WorkUnit>\n'
            f'\t</GameParameters>\n'
            f'</WwiseDocument>\n'
        )
    am_nodes = []
    ev_nodes = []
    ev_hashes = {}
    for sp in specs:
        if sp["kind"] == "rc":
            tid, node_xml = random_container_xml(idgen, sp["name"], sp["wavs"], sp["bus"], sp["atten"])
        else:
            tid, node_xml = sound_sfx_xml(
                idgen, sp["name"], sp["wavs"][0], sp["bus"], sp["loop"], sp["atten"], sp["rtpcs"], sp["base_db"]
            )
        am_nodes.append(node_xml)
        ev_nodes.append(event_xml(idgen, sp["event"], sp["name"], tid, am_wuid))
        full_ev = f"Play_{MAIN_PKG}_{sp['event']}"
        ev_hashes[full_ev] = fnv1_32(full_ev)
    with open(os.path.join(proj_dir, "Actor-Mixer Hierarchy", f"{bank_name}.wwu"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            f'<?xml version="1.0" encoding="utf-8"?>\n'
            f'<WwiseDocument Type="WorkUnit" ID="{am_wuid}" SchemaVersion="110">\n'
            f'\t<AudioObjects>\n'
            f'\t\t<WorkUnit Name="{bank_name}" ID="{am_wuid}" PersistMode="Standalone">\n'
            f'\t\t\t<ChildrenList>\n' + "\n".join(am_nodes) + "\n\t\t\t</ChildrenList>\n"
            f'\t\t</WorkUnit>\n'
            f'\t</AudioObjects>\n'
            f'</WwiseDocument>\n'
        )
    with open(os.path.join(proj_dir, "Events", f"{bank_name}.wwu"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            f'<?xml version="1.0" encoding="utf-8"?>\n'
            f'<WwiseDocument Type="WorkUnit" ID="{ev_wuid}" SchemaVersion="110">\n'
            f'\t<Events>\n'
            f'\t\t<WorkUnit Name="{bank_name}" ID="{ev_wuid}" PersistMode="Standalone">\n'
            f'\t\t\t<ChildrenList>\n' + "\n".join(ev_nodes) + "\n\t\t\t</ChildrenList>\n"
            f'\t\t</WorkUnit>\n'
            f'\t</Events>\n'
            f'</WwiseDocument>\n'
        )
    sb_id = guid_for(f"sb:{bank_name}")
    with open(os.path.join(proj_dir, "SoundBanks", f"{bank_name}.wwu"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            f'<?xml version="1.0" encoding="utf-8"?>\n'
            f'<WwiseDocument Type="WorkUnit" ID="{sb_wuid}" SchemaVersion="110">\n'
            f'\t<SoundBanks>\n'
            f'\t\t<WorkUnit Name="{bank_name}" ID="{sb_wuid}" PersistMode="Standalone">\n'
            f'\t\t\t<ChildrenList>\n'
            f'\t\t\t\t<SoundBank Name="{bank_name}" ID="{sb_id}">\n'
            f'\t\t\t\t\t<ObjectInclusionList>\n'
            f'\t\t\t\t\t\t<ObjectRef Name="{bank_name}" ID="{ev_wuid}" WorkUnitID="{ev_wuid}" Origin="Manual" Filter="7"/>\n'
            f'\t\t\t\t\t</ObjectInclusionList>\n'
            f'\t\t\t\t\t<ObjectExclusionList/>\n'
            f'\t\t\t\t\t<GameSyncExclusionList/>\n'
            f'\t\t\t\t</SoundBank>\n'
            f'\t\t\t</ChildrenList>\n'
            f'\t\t</WorkUnit>\n'
            f'\t</SoundBanks>\n'
            f'</WwiseDocument>\n'
        )
    wfp_path = os.path.join(proj_dir, f"{bank_name}_PC.wfpproj")
    pkg_guid = str(uuid.uuid5(NS_UUID, f"wfp:{bank_name}"))
    bank_fnv = fnv1_32(bank_name)
    with open(wfp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n'
            '<Project Version="7" InfoFilePath="GeneratedSoundBanks\\Windows\\SoundbanksInfo.xml" OutputDirectory="..\\">\n'
            '  <ManualPackagingInfo BlockSize="1" UnassignedBanksPackageId="00000000-0000-0000-0000-000000000000" UnassignedStreamsPackageId="00000000-0000-0000-0000-000000000000" UnassignedExternalsPackageId="00000000-0000-0000-0000-000000000000" UnassignedLooseMediaPackageId="00000000-0000-0000-0000-000000000000">\n'
            '    <Packages>\n'
            f'      <Package Id="{pkg_guid}" Name="{bank_name}.PC.PCK">\n'
            '        <Items>\n'
            f'          <PackageContentItem Id="{bank_fnv}" Language="SFX" FileName="{bank_name}" InclusionMode="BankAndStreamsAndLooseMedia" />\n'
            '        </Items>\n'
            '        <LayoutItems>\n'
            '          <ContentItemBase Id="0" Language="" FileName="" />\n'
            '        </LayoutItems>\n'
            '      </Package>\n'
            '    </Packages>\n'
            '    <DefaultLanguagePackageIds>\n'
            '      <LanguagePackageIds Language="SFX" BankPackageId="00000000-0000-0000-0000-000000000000" StreamPackageId="00000000-0000-0000-0000-000000000000" LooseMediaPackageId="00000000-0000-0000-0000-000000000000" />\n'
            '    </DefaultLanguagePackageIds>\n'
            '  </ManualPackagingInfo>\n'
            '</Project>\n'
        )
    return len(used_wavs), ev_hashes, wfp_path
def parse_bnk_chunks(bnk_bytes: bytes) -> list:
    chunks = []
    off = 0
    n = len(bnk_bytes)
    while off + 8 <= n:
        tag = bnk_bytes[off : off + 4]
        clen = struct.unpack_from("<I", bnk_bytes, off + 4)[0]
        chunks.append((tag, bnk_bytes[off + 8 : off + 8 + clen]))
        off += 8 + clen
    if off != n:
        raise RuntimeError(f"Corrupt .bnk chunk boundary ({off} != {n})")
    return chunks
def merge_bnks_into_main(main_bnk_path: str, extra_bnk_paths: list) -> dict:
    # Merge Vorbis media (DIDX+DATA) and hierarchy objects (HIRC) from extra .bnk files into Tu154M_Main.bnk.
    all_paths = [main_bnk_path] + list(extra_bnk_paths)
    parsed = [dict(parse_bnk_chunks(open(p, "rb").read())) for p in all_paths]
    media_map = {}
    for idx, ch in enumerate(parsed):
        didx = ch.get(b"DIDX", b"")
        data = ch.get(b"DATA", b"")
        for i in range(0, len(didx), 12):
            mid, moff, msz = struct.unpack_from("<III", didx, i)
            wem = data[moff : moff + msz]
            if len(wem) != msz:
                raise RuntimeError(f"Truncated media {mid} in bank #{idx}")
            if mid in media_map and media_map[mid] != wem:
                raise RuntimeError(f"Media ID collision on {mid} across sub-banks")
            media_map[mid] = wem
    sorted_media = sorted(media_map.items(), key=lambda kv: kv[0])
    didx_parts = []
    data_buf = bytearray()
    for i, (mid, wem) in enumerate(sorted_media):
        moff = len(data_buf)
        didx_parts.append(struct.pack("<III", mid, moff, len(wem)))
        data_buf.extend(wem)
        if i + 1 < len(sorted_media):
            pad = (16 - (len(data_buf) % 16)) % 16
            if pad:
                data_buf.extend(b"\x00" * pad)
    didx_bytes = b"".join(didx_parts)
    base_bkhd = parsed[0][b"BKHD"][:40]
    pre_data = 8 + len(base_bkhd) + 8 + len(didx_bytes) + 8
    bkhd_pad = (16 - (pre_data % 16)) % 16
    bkhd_bytes = base_bkhd + (b"\x00" * bkhd_pad)
    assert (8 + len(bkhd_bytes) + 8 + len(didx_bytes) + 8) % 16 == 0
    pre_items = []
    ae_pairs = []
    seen_oids = set()
    for ch in parsed:
        h = ch.get(b"HIRC", b"")
        if not h:
            continue
        cnt = struct.unpack_from("<I", h, 0)[0]
        p = 4
        raw_list = []
        for _ in range(cnt):
            otype = h[p]
            olen = struct.unpack_from("<I", h, p + 1)[0]
            oid = struct.unpack_from("<I", h, p + 5)[0]
            raw_item = h[p : p + 5 + olen]
            if oid in seen_oids:
                raise RuntimeError(f"Duplicate HIRC object ID {oid} (type {otype}) across sub-banks")
            seen_oids.add(oid)
            raw_list.append((otype, oid, raw_item))
            p += 5 + olen
        i = 0
        while i < len(raw_list):
            otype, oid, raw_item = raw_list[i]
            if otype == 3 and i + 1 < len(raw_list) and raw_list[i + 1][0] == 4:
                ev_oid = raw_list[i + 1][1]
                ae_pairs.append((ev_oid, raw_item, raw_list[i + 1][2]))
                i += 2
            else:
                pre_items.append(raw_item)
                i += 1
    ae_pairs.sort(key=lambda x: x[0])
    total_hirc_cnt = len(pre_items) + 2 * len(ae_pairs)
    hirc_body = bytearray(struct.pack("<I", total_hirc_cnt))
    for it in pre_items:
        hirc_body.extend(it)
    for _, act_it, ev_it in ae_pairs:
        hirc_body.extend(act_it)
        hirc_body.extend(ev_it)
    out_bnk = bytearray()
    for tag, payload in ((b"BKHD", bkhd_bytes), (b"DIDX", didx_bytes), (b"DATA", bytes(data_buf)), (b"HIRC", bytes(hirc_body))):
        out_bnk.extend(tag)
        out_bnk.extend(struct.pack("<I", len(payload)))
        out_bnk.extend(payload)
    with open(main_bnk_path, "wb") as f:
        f.write(out_bnk)
    return {
        "merged_media": len(sorted_media),
        "merged_hirc": total_hirc_cnt,
        "merged_events": len(ae_pairs),
        "merged_bnk_bytes": len(out_bnk),
    }
def generate_bnk_only(proj_dir: str, bank_name: str) -> str:
    wproj = os.path.join(proj_dir, "FlightSim.wproj")
    gen = subprocess.run(
        [
            WWISE_CONSOLE,
            "generate-soundbank",
            wproj,
            "--platform",
            "Windows",
            "--bank",
            bank_name,
        ],
        cwd=proj_dir,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    bnk_path = os.path.join(proj_dir, "GeneratedSoundBanks", "Windows", f"{bank_name}.bnk")
    if not os.path.isfile(bnk_path):
        raise RuntimeError(f"Wwise failed to produce {bnk_path} (rc={gen.returncode}):\n{gen.stdout}\n{gen.stderr}")
    if "Maximum number of media items exceeded" in (gen.stdout or ""):
        raise RuntimeError(f"Wwise hit media limit on {bank_name}:\n{gen.stdout}")
    return bnk_path
def package_single_main_pck(proj_dir: str, bank_name: str, wfp_path: str, all_ev_hashes: dict) -> dict:
    fp = subprocess.run(
        [FILE_PACKAGER, "-generate", wfp_path],
        cwd=proj_dir,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    pck_src = os.path.join(proj_dir, "GeneratedSoundBanks", f"{bank_name}.PC.PCK")
    if fp.returncode != 0 or not os.path.isfile(pck_src):
        raise RuntimeError(f"FilePackager failed for {bank_name} (rc={fp.returncode}):\n{fp.stdout}\n{fp.stderr}")
    pck_bytes = open(pck_src, "rb").read()
    missing = [ev for ev, h in all_ev_hashes.items() if struct.pack("<I", h) not in pck_bytes]
    if missing:
        raise RuntimeError(f"{bank_name}.PC.PCK missing {len(missing)} FNV-1 event IDs (e.g. {missing[:5]})")
    pck_dst = os.path.join(PCK_OUT, f"{bank_name}.PC.PCK")
    shutil.copy2(pck_src, pck_dst)
    bnk_path = os.path.join(proj_dir, "GeneratedSoundBanks", "Windows", f"{bank_name}.bnk")
    return {
        "bank": bank_name,
        "pck_bytes": len(pck_bytes),
        "events_verified": len(all_ev_hashes),
        "bnk_bytes": os.path.getsize(bnk_path),
    }
def main():
    if not os.path.isfile(MANIFEST_JSON):
        raise FileNotFoundError(f"Missing {MANIFEST_JSON}: run build_sound.py first")
    if not os.path.isdir(SDK_WWISE):
        raise FileNotFoundError(f"Missing MSFS 2024 SDK Wwise sample project at {SDK_WWISE}")
    if not os.path.isfile(WWISE_CONSOLE) or not os.path.isfile(FILE_PACKAGER):
        raise FileNotFoundError(f"Missing WwiseConsole/FilePackager under {WWISEROOT}")
    manifest = json.load(open(MANIFEST_JSON, encoding="utf-8"))
    reserved = load_reserved_ids()
    banks, xml_text, pkg_names = build_definitions(manifest)
    os.makedirs(WWISE_WORK, exist_ok=True)
    os.makedirs(PCK_OUT, exist_ok=True)
    for fn in os.listdir(PCK_OUT):
        if fn.lower().endswith(".pck"):
            os.remove(os.path.join(PCK_OUT, fn))
    shared_idgen = IdGen(reserved)
    bnk_paths = []
    all_ev_hashes = {}
    main_pdir = None
    main_wfp = None
    total_wavs = 0
    for idx, (bank_name, specs) in enumerate(banks):
        pdir = os.path.join(WWISE_WORK, bank_name)
        n_wavs, ev_hashes, wfp_path = stage_stripped_wwise_project(pdir, bank_name, specs, reserved, shared_idgen)
        bnk_path = generate_bnk_only(pdir, bank_name)
        bnk_paths.append(bnk_path)
        all_ev_hashes.update(ev_hashes)
        total_wavs += n_wavs
        if idx == 0:
            main_pdir = pdir
            main_wfp = wfp_path
        print(f"Compiled sub-bank {bank_name}.bnk: {n_wavs} WAVs, {len(ev_hashes)} events")
    mstats = merge_bnks_into_main(bnk_paths[0], bnk_paths[1:])
    res = package_single_main_pck(main_pdir, MAIN_PKG, main_wfp, all_ev_hashes)
    res["media_wavs"] = mstats["merged_media"]
    res["merged_hirc"] = mstats["merged_hirc"]
    print(f"Built unified {MAIN_PKG}.PC.PCK: {res['media_wavs']} media, {res['events_verified']} events, {res['pck_bytes'] / 1e6:.2f} MB")
    with open(CFG_XML, "w", encoding="utf-8", newline="\n") as f:
        f.write(xml_text)
    print(json.dumps({
        "packages": pkg_names,
        "total_pck_mb": round(res["pck_bytes"] / 1e6, 2),
        "total_events_verified": res["events_verified"],
        "banks": [res],
    }, indent=2))
if __name__ == "__main__":
    main()
