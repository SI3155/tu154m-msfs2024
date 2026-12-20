# Offline validator for Tu-154M MSFS 2024 sound.xml, normalized WAVs, and Ground Service EFB (GPL-3).
import csv
import json
import os
import re
import subprocess
import sys
import wave
import xml.etree.ElementTree as ET
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
CFG_XML = os.path.join(ROOT, "port", "msfs", "cfg", "sound.xml")
STAGE_SND = os.path.join(ROOT, "port", "msfs", "stage", "sound")
STAGE_PCK = os.path.join(ROOT, "port", "msfs", "stage", "sound_pck")
EFB_DIR = os.path.join(ROOT, "port", "msfs", "efb")
EXP_CSV = os.path.join(ROOT, "port", "systems", "runtime", "exports.csv")
def fnv1_32(s: str) -> int:
    h = 2166136261
    for b in s.lower().encode("ascii"):
        h = (h * 16777619) & 0xFFFFFFFF
        h ^= b
    return h
FORBIDDEN = [
    re.compile(r"TODO"),
    re.compile(r"[A-Za-z]:\\Users\\", re.I),
]
def load_exports():
    exports = {}
    with open(EXP_CSV, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            exports[row["lvar"]] = row["dir"]
    return exports
def main():
    errs = []
    exports = load_exports()
    if not os.path.isfile(CFG_XML):
        errs.append("Missing port/msfs/cfg/sound.xml")
        print(json.dumps({"errors": errs}, indent=2))
        sys.exit(1)
    snd_root = ET.parse(CFG_XML).getroot()
    if snd_root.tag != "SoundInfo":
        errs.append(f"sound.xml root != SoundInfo ({snd_root.tag})")
    sounds = snd_root.findall(".//Sound")
    if len(sounds) < 30:
        errs.append(f"Expected >= 30 <Sound> entries, found {len(sounds)}")
    mpkg = snd_root.find(".//WwisePackages/MainPackage")
    if mpkg is None or not mpkg.attrib.get("Name"):
        errs.append("sound.xml missing <WwisePackages>/<MainPackage Name=.../>")
        main_name = ""
        pkg_names = []
    else:
        main_name = mpkg.attrib["Name"]
        pkg_names = [main_name] + [el.attrib.get("Name", "") for el in snd_root.findall(".//WwisePackages/AdditionalPackage") if el.attrib.get("Name")]
    pck_blob = bytearray()
    for pn in pkg_names:
        pp = os.path.join(STAGE_PCK, f"{pn}.PC.PCK")
        if not os.path.isfile(pp):
            errs.append(f"Missing staged Wwise PCK: {pp}")
        else:
            pck_blob.extend(open(pp, "rb").read())
    events_seen = set()
    lvar_refs = set()
    for el in sounds:
        if el.attrib.get("WwiseData", "").lower() != "true":
            errs.append(f"Sound {el.attrib.get('WwiseEvent')} missing WwiseData='true'")
        we = el.attrib.get("WwiseEvent", "")
        if not we:
            errs.append("Sound missing mandatory WwiseEvent attribute")
        else:
            events_seen.add(we)
            if main_name and pck_blob:
                hid = fnv1_32(f"Play_{main_name}_{we}")
                if hid.to_bytes(4, "little") not in pck_blob:
                    errs.append(f"Wwise event Play_{main_name}_{we} missing in {pkg_names} PCKs")
        if "LocalVar" in el.attrib:
            errs.append(f"Sound {we} uses legacy LocalVar instead of LocalVarEX1")
        lv = el.attrib.get("LocalVarEX1")
        if lv:
            lvar_refs.add(lv)
        looping_evs = {
            "GROUND_ROLL_OUT", "GROUND_ROLL_INN", "OVERSPEED_WARNING_SOUND", "STALL_WARNING", "SPEAKER_LONG",
            "ENG_INN_MID", "ENG_OUT_IDLE", "ENG_OUT_JET", "ENG_INN_ROAR", "ENG_OUT_ROAR", "ENG_INN_RASP", "ENG_OUT_RASP", "ENG_OUT_FAN", "ENG_INN_FAN", "ENG_OUT_BUZZ", "WIND_INN", "ENG_REV_INN", "ENG_REV_OUT",
            "APU_INN", "APU_OUT", "GPU_INN", "GPU_OUT", "INVERTERS", "AIR_NOISE", "SIREN_LONG", "LIGHTS_NOISE",
            "ACS_TICK", "COCKPIT_FAN", "RV5_TONE", "MARKER_OUT", "MARKER_MID", "MARKER_INN",
        }
        oneshot_lv_prefixes = ("SW_", "WARN_", "VO_", "WV_", "FLAPS_HND", "GEAR_LVR", "PARK_", "GPU_START_", "GPU_STOP_", "MRP_BELL", "ENG_START_", "ENG_SURGE_")
        cont = el.attrib.get("Continuous", "").lower()
        if we in looping_evs and cont != "true":
            errs.append(f"Looping sound {we} must set Continuous='true'")
        elif we.startswith(oneshot_lv_prefixes) and cont != "false":
            errs.append(f"One-shot sound {we} must set Continuous='false' (otherwise it loops while in range)")
    for rtpc in snd_root.findall(".//WwiseRTPC"):
        if "LocalVar" in rtpc.attrib:
            errs.append("WwiseRTPC uses legacy LocalVar instead of LocalVarEX1")
        lv = rtpc.attrib.get("LocalVarEX1")
        if lv:
            lvar_refs.add(lv)
    for lv in sorted(lvar_refs):
        if lv not in exports and not lv.startswith("TU_EFB_"):
            errs.append(f"sound.xml LocalVarEX1 '{lv}' not in exports.csv")
    wav_checked = 0
    if os.path.isdir(STAGE_SND):
        for fn in sorted(os.listdir(STAGE_SND)):
            if not fn.lower().endswith(".wav"):
                continue
            wp = os.path.join(STAGE_SND, fn)
            with wave.open(wp, "rb") as w:
                sw = w.getsampwidth()
                sr = w.getframerate()
                nf = w.getnframes()
                if sw != 2:
                    errs.append(f"{fn} is not 16-bit PCM (sampwidth={sw})")
                if sr not in (22050, 44100, 48000):
                    errs.append(f"{fn} unusual sample rate {sr}")
                if nf <= 0:
                    errs.append(f"{fn} has 0 frames")
                wav_checked += 1
    wav_refs = events_seen
    efb_xml = os.path.join(EFB_DIR, "Tu154GroundEFB.xml")
    efb_html = os.path.join(EFB_DIR, "Tu154GroundEFB.html")
    efb_css = os.path.join(EFB_DIR, "Tu154GroundEFB.css")
    efb_js = os.path.join(EFB_DIR, "Tu154GroundEFB.js")
    efb_svg = os.path.join(EFB_DIR, "icon.svg")
    for p in (efb_xml, efb_html, efb_css, efb_js, efb_svg):
        if not os.path.isfile(p):
            errs.append(f"Missing EFB file: {os.path.basename(p)}")
    if os.path.isfile(efb_xml):
        er = ET.parse(efb_xml).getroot()
        if er.attrib.get("Type") != "InGamePanels":
            errs.append(f"Tu154GroundEFB.xml Type != InGamePanels")
        defn = er.find("InGamePanels.InGamePanelDefinition")
        if defn is None or defn.attrib.get("id") != "TU154_GROUND_EFB":
            errs.append("Tu154GroundEFB.xml missing TU154_GROUND_EFB definition")
    efb_reads = set()
    efb_writes = set()
    if os.path.isfile(efb_js):
        js_txt = open(efb_js, encoding="utf-8").read()
        for m in re.finditer(r'\bgetL\("([A-Za-z0-9_]+)"\)', js_txt):
            efb_reads.add(m.group(1))
        for m in re.finditer(r'\b(?:setL|toggleL)\("([A-Za-z0-9_]+)"', js_txt):
            efb_writes.add(m.group(1))
        for lv in sorted(efb_reads | efb_writes):
            if lv not in exports:
                errs.append(f"Tu154GroundEFB.js L:1:{lv} not in exports.csv")
        for lv in sorted(efb_writes):
            if exports.get(lv) != "inout":
                errs.append(f"Tu154GroundEFB.js writes L:1:{lv} whose dir is '{exports.get(lv)}' (must be inout)")
        res = subprocess.run(["node", "--check", efb_js], capture_output=True, text=True)
        if res.returncode != 0:
            errs.append(f"Tu154GroundEFB.js syntax error: {res.stderr.strip()}")
    for p in (CFG_XML, efb_xml, efb_html, efb_css, efb_js, efb_svg):
        if os.path.isfile(p):
            txt = open(p, encoding="utf-8").read()
            for pat in FORBIDDEN:
                if pat.search(txt):
                    errs.append(f"Release hygiene hit ({pat.pattern}) in {os.path.basename(p)}")
    report = {
        "sound_entries": len(sounds),
        "wavs_referenced": len(wav_refs),
        "wavs_verified_16bit": wav_checked,
        "sound_lvars": sorted(lvar_refs),
        "efb_lvars_read": sorted(efb_reads),
        "efb_lvars_write": sorted(efb_writes),
        "errors": errs,
    }
    print(json.dumps(report, indent=2))
    if errs:
        print(f"FAIL SOUND-EFB-CHECK: {len(errs)} error(s)")
        sys.exit(1)
    print(
        f"PASS SOUND-EFB-CHECK: {len(sounds)} sounds, {wav_checked} 16-bit WAVs, "
        f"{len(lvar_refs)} sound L:vars, {len(efb_writes)} EFB inout controls"
    )
if __name__ == "__main__":
    main()
