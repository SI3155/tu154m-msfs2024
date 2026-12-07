# Tu-154M MSFS 2024 Sound Package Builder (GPL-3).
import array
import json
import math
import os
import struct
import wave
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
FELIS = os.path.join(ROOT, "felis_ce")
FELIS_CS = os.path.join(FELIS, "Custom Sounds")
FELIS_ENG = os.path.join(FELIS_CS, "engines")
FELIS_CNT = os.path.join(FELIS, "sounds", "contact")
SYNTH_SND = os.path.join(ROOT, "port", "msfs", "assets", "sound_synth")  # our own synthesized loops (gen_engine_roar.py)
PORT_VOICES = os.path.join(ROOT, "port", "msfs", "assets", "voices")
STAGE_SND = os.path.join(ROOT, "port", "msfs", "stage", "sound")
CFG_XML = os.path.join(ROOT, "port", "msfs", "cfg", "sound.xml")
VOICE_LUA = os.path.join(ROOT, "port", "systems", "runtime", "voice_manifest.lua")
# Asset manifest: (output_basename_no_ext, source_rel_path_or_tuple, is_loop[, gain_db]) gain_db calibrates quiet/hot Felis WAVs into a unified MSFS 2024 mix before peak-limiting at -0.5 dBFS.
ASSETS = [
    ("tu154_eng_inn_mid", (FELIS_ENG, "inn_middle_left.wav"), True),
    ("tu154_eng_out_idle", (FELIS_ENG, "out_idle_left.wav"), True),
    ("tu154_eng_out_jet", (FELIS_ENG, "out_behind_left.wav"), True),
    ("tu154_eng_inn_roar", (SYNTH_SND, "tu154_eng_inn_roar.wav"), True),
    ("tu154_eng_out_roar", (SYNTH_SND, "tu154_eng_out_roar.wav"), True),
    ("tu154_eng_inn_rasp", (SYNTH_SND, "tu154_eng_inn_rasp.wav"), True),
    ("tu154_eng_out_rasp", (SYNTH_SND, "tu154_eng_out_rasp.wav"), True),
    ("tu154_eng_out_fan", (SYNTH_SND, "tu154_eng_out_fan.wav"), True),
    ("tu154_eng_inn_fan", (SYNTH_SND, "tu154_eng_inn_fan.wav"), True),
    ("tu154_eng_out_buzz", (SYNTH_SND, "tu154_eng_out_buzz.wav"), True),
    ("tu154_wind_inn", (SYNTH_SND, "tu154_wind_inn.wav"), True),
    ("tu154_eng_inn_start", (FELIS_ENG, "inn_starter_left.wav"), True),
    ("tu154_eng_out_start", (FELIS_ENG, "out_starter_left.wav"), True),
    ("tu154_eng_inn_rev", (FELIS_ENG, "inn_reverse.wav"), True),
    ("tu154_eng_out_rev", (FELIS_ENG, "out_reverse_left.wav"), True),
    ("tu154_apu_inn", (FELIS_ENG, "inn_apu_left.wav"), True),
    ("tu154_apu_out", (FELIS_ENG, "out_apu_left.wav"), True),
    # Ground & contact
    ("tu154_roll_inn", (FELIS_CS, "roll_inn.wav"), True),
    ("tu154_roll_out", (FELIS_CNT, "roll_runway.wav"), True),
    ("tu154_roll_gnd", (FELIS_CNT, "roll_ground.wav"), True),
    ("tu154_td_1", (FELIS_CNT, "boom1.wav"), False, 5.0),
    ("tu154_td_2", (FELIS_CNT, "boom2.wav"), False),
    ("tu154_td_3", (FELIS_CNT, "boom3.wav"), False),
    ("tu154_td_4", (FELIS_CNT, "boom4.wav"), False, -4.0),
    ("tu154_skid_dry", (FELIS_CNT, "skid_dry.wav"), False),
    ("tu154_scrape", (FELIS_CNT, "clunck.wav"), True),
    # Cabin ambience & GPU
    ("tu154_air_noise", (FELIS_CS, "air_noise.wav"), True),
    ("tu154_inverters", (FELIS_CS, "inverters.wav"), True),
    ("tu154_cockpit_fan", (FELIS_CS, "cockpit_fan.wav"), True, 16.0),
    ("tu154_lights_noise", (FELIS_CS, "lights_noise.wav"), True),
    ("tu154_gpu_inn", (FELIS_CS, "gpu_run_inn.wav"), True),
    ("tu154_gpu_out", (FELIS_CS, "gpu_run_out.wav"), True),
    ("tu154_gpu_start_inn", (FELIS_CS, "gpu_start_inn.wav"), False),
    ("tu154_gpu_start_out", (FELIS_CS, "gpu_start_out.wav"), False),
    ("tu154_gpu_stop_inn", (FELIS_CS, "gpu_stop_inn.wav"), False),
    ("tu154_gpu_stop_out", (FELIS_CS, "gpu_stop_out.wav"), False),
    # Mechanical & controls
    ("tu154_gear_lvr", (FELIS_CS, "geal_lvr.wav"), False, 9.0),
    ("tu154_gear_lock", (FELIS_CS, "gear_lock.wav"), False),
    ("tu154_flaps_hnd", (FELIS_CS, "flaps_hnd.wav"), False),
    ("tu154_park_on", (FELIS_CS, "parking_on.wav"), False, 4.0),
    ("tu154_park_off", (FELIS_CS, "parking_off.wav"), False),
    ("tu154_win_open", (FELIS_CS, "window_open.wav"), False, -6.0),
    ("tu154_win_close", (FELIS_CS, "window_close.wav"), False, -9.0),
    ("tu154_trim_up", (FELIS_CS, "trimm_up.wav"), False),
    ("tu154_trim_dn", (FELIS_CS, "trimm_down.wav"), False),
    ("tu154_trim_ctr", (FELIS_CS, "trimm_ctr.wav"), False),
    ("tu154_metal_switch", (FELIS_CS, "metal_switch.wav"), False),
    ("tu154_plastic_switch", (FELIS_CS, "plastic_switch.wav"), False),
    ("tu154_plastic_btn", (FELIS_CS, "plastic_btn.wav"), False),
    ("tu154_cap", (FELIS_CS, "cap.wav"), False, 5.0),
    ("tu154_rot_click", (FELIS_CS, "rot_click.wav"), False, 9.0),
    ("tu154_rot_click_big", (FELIS_CS, "rot_click_big.wav"), False),
    ("tu154_acs_btn", (FELIS_CS, "acs_btn.wav"), False),
    ("tu154_com_rot", (FELIS_CS, "com.wav"), False, -9.0),
    ("tu154_cursmp_rot", (FELIS_CS, "cursmp.wav"), False, -4.0),
    ("tu154_ark_inn_click", (FELIS_CS, "ark_inn.wav"), False),
    ("tu154_ark_mid_click", (FELIS_CS, "ark_mid.wav"), False),
    ("tu154_ark_out_click", (FELIS_CS, "ark_out.wav"), False),
    ("tu154_rod_on", (FELIS_CS, "ROD_ON.wav"), False, -3.0),
    ("tu154_rod_off", (FELIS_CS, "ROD_OFF.wav"), False, -3.0),
    # Warnings & avionics
    ("tu154_siren_long", (FELIS_CS, "long_siren.wav"), True, -9.5),
    ("tu154_speaker_long", (FELIS_CS, "long_speaker.wav"), True, -6.0),
    ("tu154_short_speaker", (FELIS_CS, "short_speaker.wav"), False, -5.0),
    ("tu154_vbe_alarm", (FELIS_CS, "vbe_alarm.wav"), False, -9.0),
    ("tu154_rv5_tone", (FELIS_CS, "rv5_tone.wav"), True, -3.0),
    ("tu154_mrp_bell", (FELIS_CS, "mrp_bell.wav"), False),
    ("tu154_ark_out", (FELIS_CS, "ark_out.wav"), True),
    ("tu154_ark_mid", (FELIS_CS, "ark_mid.wav"), True),
    ("tu154_ark_inn", (FELIS_CS, "ark_inn.wav"), True),
    ("tu154_acs_tick", (FELIS_CS, "acs_tik_tik.wav"), True, 6.0),
]
def apply_gain_db(raw, sw, gain_db):
    if abs(gain_db) < 0.05:
        return raw
    pcm = array.array("h")
    pcm.frombytes(raw)
    peak = max((abs(x) for x in pcm), default=0)
    if peak == 0:
        return raw
    scale = 10.0 ** (gain_db / 20.0)
    max_safe = (32767.0 * (10.0 ** (-0.5 / 20.0))) / peak  # ceiling -0.5 dBFS
    scale = min(scale, max_safe)
    scaled = array.array("h", (max(-32767, min(32767, int(round(x * scale)))) for x in pcm))
    return scaled.tobytes()
def normalize_wav(src_path, dst_path, is_loop, gain_db=0.0):
    with wave.open(src_path, "rb") as r:
        nch = r.getnchannels()
        sw = r.getsampwidth()
        sr = r.getframerate()
        nframes = r.getnframes()
        raw = r.readframes(nframes)
    # Upgrade 8-bit unsigned PCM to 16-bit signed PCM
    if sw == 1:
        samples = [((b - 128) << 8) for b in raw]
        raw = struct.pack("<" + "h" * len(samples), *samples)
        sw = 2
    elif sw != 2:
        raise ValueError(f"Unsupported sample width {sw} in {src_path}")
    # Collapse Felis split-stereo (*_left.wav / *_right.wav where one channel is near-silent) to true mono
    if nch == 2:
        pcm = array.array("h")
        pcm.frombytes(raw)
        ch_l = pcm[0::2]
        ch_r = pcm[1::2]
        pk_l = max((abs(x) for x in ch_l), default=0)
        pk_r = max((abs(x) for x in ch_r), default=0)
        if pk_r < pk_l * 0.05:
            raw = array.array("h", ch_l).tobytes()
            nch = 1
        elif pk_l < pk_r * 0.05:
            raw = array.array("h", ch_r).tobytes()
            nch = 1
    raw = apply_gain_db(raw, sw, gain_db)
    dur_s = nframes / float(sr) if sr > 0 else 0.0
    pad_frames = 0
    tail_frames = 0
    if (not is_loop) and dur_s < 0.25:
        # 15 ms leading silence protects MSFS WaveData initial transient without audible switch lag; trailing pad brings total duration >= 0.26 s so MSFS never drops short clicks.
        pad_frames = int(round(sr * 0.015))
        min_total = int(round(sr * 0.26))
        tail_frames = max(0, min_total - (pad_frames + nframes))
        frame_bytes = nch * sw
        raw = (b"\x00" * (pad_frames * frame_bytes)) + raw + (b"\x00" * (tail_frames * frame_bytes))
    with wave.open(dst_path, "wb") as w:
        w.setnchannels(nch)
        w.setsampwidth(sw)
        w.setframerate(sr)
        w.writeframes(raw)
    return {
        "channels": nch,
        "bits": sw * 8,
        "rate": sr,
        "duration_s": round((nframes + pad_frames + tail_frames) / float(sr), 3),
        "padded": (pad_frames + tail_frames) > 0,
        "bytes": os.path.getsize(dst_path),
    }
def normalize_voice_wav(src_path, dst_path):
    # Downmix & loudness-normalize speech WAV to mono 16-bit PCM @ 22050/24000 Hz (-13.5 dBFS active speech RMS).
    with wave.open(src_path, "rb") as r:
        nch = r.getnchannels()
        sw = r.getsampwidth()
        sr = r.getframerate()
        nframes = r.getnframes()
        raw = r.readframes(nframes)
    if sw == 1:
        pcm = array.array("h", (((b - 128) << 8) for b in raw))
    elif sw == 2:
        pcm = array.array("h")
        pcm.frombytes(raw)
    else:
        raise ValueError(f"Unsupported sample width {sw} in {src_path}")
    # Stereo -> Mono: preserve active channel if one side is near-silent, otherwise average
    if nch == 2:
        ch_l = pcm[0::2]
        ch_r = pcm[1::2]
        pk_l = max((abs(x) for x in ch_l), default=0)
        pk_r = max((abs(x) for x in ch_r), default=0)
        if pk_r < pk_l * 0.12:
            mono = array.array("h", ch_l)
        elif pk_l < pk_r * 0.12:
            mono = array.array("h", ch_r)
        else:
            mono = array.array("h", ((ch_l[i] + ch_r[i]) >> 1 for i in range(min(len(ch_l), len(ch_r)))))
    elif nch == 1:
        mono = pcm
    else:
        raise ValueError(f"Unsupported channel count {nch} in {src_path}")
    # 44100/48000 Hz -> exact 2:1 boxcar lowpass downsample (22050/24000 Hz)
    out_sr = sr
    if sr >= 40000:
        out = array.array("h", ((mono[i] + mono[i + 1]) >> 1 for i in range(0, len(mono) - 1, 2)))
        out_sr = sr // 2
    else:
        out = mono
    # Active-speech RMS loudness normalization to -13.5 dBFS (max boost +22 dB, soft-knee ceiling -0.6 dBFS)
    n_out = len(out)
    peak = max((abs(x) for x in out), default=0)
    if n_out > 0 and peak > 32:
        win = max(64, int(out_sr * 0.02))  # 20 ms energy windows
        gate_sq = max(64.0, (peak * 0.08) ** 2)
        act_sum = 0.0
        act_cnt = 0
        for i in range(0, n_out, win):
            seg = out[i : i + win]
            if not seg:
                continue
            ms = sum(float(x) * float(x) for x in seg) / len(seg)
            if ms >= gate_sq:
                act_sum += ms * len(seg)
                act_cnt += len(seg)
        rms = math.sqrt(act_sum / act_cnt) if act_cnt > 0 else math.sqrt(sum(float(x) * float(x) for x in out) / n_out)
        target_rms = 32767.0 * (10.0 ** (-13.5 / 20.0))
        raw_gain = target_rms / max(1.0, rms)
        gain = max(0.75, min(12.59, raw_gain))
        ceiling = 30500.0  # 0.62 dBFS
        knee = 24000.0
        normed = array.array("h")
        for x in out:
            y = float(x) * gain
            ay = abs(y)
            if ay > knee:
                ay = knee + (ceiling - knee) * math.tanh((ay - knee) / (ceiling - knee))
                y = ay if y >= 0 else -ay
            normed.append(max(-32767, min(32767, int(round(y)))))
        out = normed
    with wave.open(dst_path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(out_sr)
        w.writeframes(out.tobytes())
    return {
        "channels": 1,
        "bits": 16,
        "rate": out_sr,
        "duration_s": round(len(out) / float(out_sr), 3) if out_sr > 0 else 0.0,
        "bytes": os.path.getsize(dst_path),
    }
def discover_voice_wavs(subdirs):
    # Return sorted list of (rel_posix_path, abs_path) under felis_ce/Custom Sounds/ and port/msfs/assets/voices/.
    by_rel = {}
    roots = [
        (FELIS_CS, FELIS, ""),
        (PORT_VOICES, PORT_VOICES, "Custom Sounds/"),
    ]
    for base_root, rel_base, prefix in roots:
        if not os.path.isdir(base_root):
            continue
        for sub in subdirs:
            base = os.path.join(base_root, sub)
            if not os.path.isdir(base):
                continue
            for dp, _, fns in os.walk(base):
                for fn in fns:
                    if fn.lower().endswith(".wav"):
                        ap = os.path.join(dp, fn)
                        rel = prefix + os.path.relpath(ap, rel_base).replace("\\", "/")
                        by_rel[rel.lower()] = (rel, ap)
    return [by_rel[k] for k in sorted(by_rel.keys())]
COCKPIT_CLICKS = [
    ("custom sounds/metal_switch.wav", "tu154_metal_switch", "TU_EFB_SW_METAL", "sw_metal", "TU_EFB_CK_GAIN"),
    ("custom sounds/plastic_switch.wav", "tu154_plastic_switch", "TU_EFB_SW_PLASTIC", "sw_plastic", "TU_EFB_CK_GAIN"),
    ("custom sounds/plastic_btn.wav", "tu154_plastic_btn", "TU_EFB_SW_BTN", "sw_btn", "TU_EFB_CK_GAIN"),
    ("custom sounds/cap.wav", "tu154_cap", "TU_EFB_SW_CAP", "sw_cap", "TU_EFB_CK_GAIN"),
    ("custom sounds/rot_click.wav", "tu154_rot_click", "TU_EFB_SW_ROT", "sw_rot", "TU_EFB_CK_GAIN"),
    ("custom sounds/rot_click_big.wav", "tu154_rot_click_big", "TU_EFB_SW_ROTB", "sw_rotb", "TU_EFB_CK_GAIN"),
    ("custom sounds/acs_btn.wav", "tu154_acs_btn", "TU_EFB_SW_ACS", "sw_acs", "TU_EFB_CK_GAIN"),
    ("custom sounds/com.wav", "tu154_com_rot", "TU_EFB_SW_COM", "sw_com", "TU_EFB_CK_GAIN"),
    ("custom sounds/cursmp.wav", "tu154_cursmp_rot", "TU_EFB_SW_CURS", "sw_curs", "TU_EFB_CK_GAIN"),
    ("custom sounds/ark_inn.wav", "tu154_ark_inn_click", "TU_EFB_SW_ARKI", "sw_arki", "TU_EFB_CK_GAIN"),
    ("custom sounds/ark_mid.wav", "tu154_ark_mid_click", "TU_EFB_SW_ARKM", "sw_arkm", "TU_EFB_CK_GAIN"),
    ("custom sounds/ark_out.wav", "tu154_ark_out_click", "TU_EFB_SW_ARKO", "sw_arko", "TU_EFB_CK_GAIN"),
    ("custom sounds/rod_on.wav", "tu154_rod_on", "TU_EFB_SW_RODON", "sw_rodon", "TU_EFB_CK_GAIN"),
    ("custom sounds/rod_off.wav", "tu154_rod_off", "TU_EFB_SW_RODOFF", "sw_rodoff", "TU_EFB_CK_GAIN"),
    ("custom sounds/trimm_up.wav", "tu154_trim_up", "TU_EFB_SW_TRIMU", "sw_trimu", "TU_EFB_CK_GAIN"),
    ("custom sounds/trimm_down.wav", "tu154_trim_dn", "TU_EFB_SW_TRIMD", "sw_trimd", "TU_EFB_CK_GAIN"),
    ("custom sounds/trimm_ctr.wav", "tu154_trim_ctr", "TU_EFB_SW_TRIMC", "sw_trimc", "TU_EFB_CK_GAIN"),
    ("custom sounds/window_open.wav", "tu154_win_open", "TU_EFB_SW_WINO", "sw_wino", "TU_EFB_CK_GAIN"),
    ("custom sounds/window_close.wav", "tu154_win_close", "TU_EFB_SW_WINC", "sw_winc", "TU_EFB_CK_GAIN"),
    ("custom sounds/short_speaker.wav", "tu154_short_speaker", "TU_EFB_WARN_ABSU", "warn_absu", "TU_EFB_WARN_VO_GAIN"),
    ("custom sounds/vbe_alarm.wav", "tu154_vbe_alarm", "TU_EFB_WARN_VBE", "warn_vbe", "TU_EFB_WARN_VO_GAIN"),
    ("custom sounds/mrp_bell.wav", "tu154_mrp_bell", "TU_EFB_MRP_BELL", "mrp_bell", "TU_EFB_WARN_VO_GAIN"),
]
GPU_TRANSITION_CLICKS = [
    ("custom sounds/gpu_start_inn.wav", "tu154_gpu_start_inn", "TU_EFB_GPU_STI", "gpu_start_inn", "Inside", ""),
    ("custom sounds/gpu_start_out.wav", "tu154_gpu_start_out", "TU_EFB_GPU_STO", "gpu_start_out", "Outside", ' FullScaleDistance="30"'),
    ("custom sounds/gpu_stop_inn.wav", "tu154_gpu_stop_inn", "TU_EFB_GPU_SPI", "gpu_stop_inn", "Inside", ""),
    ("custom sounds/gpu_stop_out.wav", "tu154_gpu_stop_out", "TU_EFB_GPU_SPO", "gpu_stop_out", "Outside", ' FullScaleDistance="30"'),
]
def build_voice_manifest_lua(crew_entries, warn_entries):
    test_rus = 0
    test_eng = 0
    for e in crew_entries:
        k = e["rel"].lower()
        if k == "custom sounds/crew/rus/engineer/check_before_start.wav":
            test_rus = e["id"]
        elif k == "custom sounds/crew/eng/engineer/check_before_start.wav":
            test_eng = e["id"]
    lines = [
        "-- Auto-generated by port/msfs/tools/build_sound.py (GPL-3). Do not edit by hand.",
        "-- Maps normalized lowercase Felis sample path -> { channel (1=crew/chklist, 2=taws/tcas), id, duration_s }",
        "-- and cockpit one-shot switch/cap/button/rotary paths -> { lvar, isWarn }.",
        "return {",
        f"  crewCount = {len(crew_entries)},",
        f"  warnCount = {len(warn_entries)},",
        f"  testRusId = {test_rus},",
        f"  testEngId = {test_eng},",
        "  byPath = {",
    ]
    for e in crew_entries:
        k = e["rel"].lower().replace("\\", "/")
        lines.append(f"    ['{k}'] = {{ 1, {e['id']}, {e['duration_s']:.3f} }},")
    for e in warn_entries:
        k = e["rel"].lower().replace("\\", "/")
        lines.append(f"    ['{k}'] = {{ 2, {e['id']}, {e['duration_s']:.3f} }},")
    lines.extend([
        "  },",
        "  cockpitClicks = {",
    ])
    for rel, _wav, lv, _tag, gain_lv in COCKPIT_CLICKS:
        is_w = 1 if gain_lv == "TU_EFB_WARN_VO_GAIN" else 0
        lines.append(f"    ['{rel}'] = {{ '{lv}', {is_w} }},")
    for rel, _wav, lv, _tag, _vp, _extra in GPU_TRANSITION_CLICKS:
        lines.append(f"    ['{rel}'] = {{ '{lv}', 0 }},")
    lines.extend([
        "  },",
        "}",
        "",
    ])
    return "\n".join(lines)
def build_sound_xml(crew_entries, warn_entries):
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<SoundInfo Version="0.1">',
        "  <AcousticParameters>",
        '    <Parameter Name="Insulation_ExitClosed" Value="-24"/>',
        '    <Parameter Name="Insulation_ExitOpen" Value="-8"/>',
        "  </AcousticParameters>",
        "",
        "  <GroundSounds>",
        '    <Sound WwiseData="false" WwiseEvent="GROUND_ROLL" FileName="tu154_roll_out" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" FullScaleDistance="25">',
        '      <PitchCurve SimVar="GROUND VELOCITY" Units="knots">',
        '        <Point SimValue="0" Output="0.60"/>',
        '        <Point SimValue="20" Output="0.80"/>',
        '        <Point SimValue="80" Output="1.00"/>',
        '        <Point SimValue="160" Output="1.35"/>',
        "      </PitchCurve>",
        '      <VolumeCurve SimVar="GROUND VELOCITY" Units="knots">',
        '        <Point SimValue="0" Output="0.00"/>',
        '        <Point SimValue="5" Output="0.20"/>',
        '        <Point SimValue="40" Output="0.65"/>',
        '        <Point SimValue="120" Output="1.00"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="GROUND_ROLL" FileName="tu154_roll_inn" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.20">',
        '      <PitchCurve SimVar="GROUND VELOCITY" Units="knots">',
        '        <Point SimValue="0" Output="0.70"/>',
        '        <Point SimValue="40" Output="0.90"/>',
        '        <Point SimValue="100" Output="1.05"/>',
        '        <Point SimValue="160" Output="1.30"/>',
        "      </PitchCurve>",
        '      <VolumeCurve SimVar="GROUND VELOCITY" Units="knots">',
        '        <Point SimValue="0" Output="0.00"/>',
        '        <Point SimValue="8" Output="0.15"/>',
        '        <Point SimValue="50" Output="0.60"/>',
        '        <Point SimValue="130" Output="1.00"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="CENTER_TOUCHDOWN" FileName="tu154_td_1,tu154_td_2" ViewPoint="All" Continuous="false"/>',
        '    <Sound WwiseData="false" WwiseEvent="LEFT_TOUCHDOWN" FileName="tu154_td_3,tu154_skid_dry" ViewPoint="All" Continuous="false"/>',
        '    <Sound WwiseData="false" WwiseEvent="RIGHT_TOUCHDOWN" FileName="tu154_td_4,tu154_skid_dry" ViewPoint="All" Continuous="false"/>',
        '    <Sound WwiseData="false" WwiseEvent="FUSELAGE_SCRAPE" FileName="tu154_scrape" ViewPoint="All" Continuous="true"/>',
        '    <Sound WwiseData="false" WwiseEvent="XTAIL_SCRAPE" FileName="tu154_scrape" ViewPoint="All" Continuous="true"/>',
        '    <Sound WwiseData="false" WwiseEvent="LEFT_WING_SCRAPE" FileName="tu154_scrape" ViewPoint="All" Continuous="true"/>',
        '    <Sound WwiseData="false" WwiseEvent="RIGHT_WING_SCRAPE" FileName="tu154_scrape" ViewPoint="All" Continuous="true"/>',
        "  </GroundSounds>",
        "",
        "  <MiscellaneousSounds>",
        '    <Sound WwiseData="false" WwiseEvent="GEAR_UP" FileName="tu154_gear_lock" ViewPoint="Inside" Continuous="false"/>',
        '    <Sound WwiseData="false" WwiseEvent="GEAR_DOWN" FileName="tu154_gear_lock" ViewPoint="Inside" Continuous="false"/>',
        '    <Sound WwiseData="false" WwiseEvent="OVERSPEED_WARNING_SOUND" FileName="tu154_speaker_long" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.10"/>',
        '    <Sound WwiseData="false" WwiseEvent="STALL_WARNING" FileName="tu154_speaker_long" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.10"/>',
        "  </MiscellaneousSounds>",
        "",
        "  <SimVarSounds>",
    ]
    # 3x Soloviev D-30KU-154 engines (positions match engines.cfg: Eng 1 left, Eng 2 tail center, Eng 3 right)
    eng_pos = {
        1: (-3.22, -1.50, -12.95),
        2: (0.00, -1.16, -15.39),
        3: (3.22, -1.50, -12.95),
    }
    for idx in (1, 2, 3):
        px, py, pz = eng_pos[idx]
        # Inside continuous spool (Felis inn_pitch_tbl: 0->0.2, 5->0.4, 70->1.0, 100->2.3)
        lines.extend([
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_inn" FileName="tu154_eng_inn_mid" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="2.0" UpperBound="115.0"/>',
            f'      <PitchCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="0" Output="0.20"/>',
            '        <Point SimValue="5" Output="0.40"/>',
            '        <Point SimValue="70" Output="1.00"/>',
            '        <Point SimValue="100" Output="2.30"/>',
            "      </PitchCurve>",
            f'      <VolumeCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="0" Output="0.00"/>',
            '        <Point SimValue="10" Output="0.08"/>',
            '        <Point SimValue="60" Output="0.44"/>',
            '        <Point SimValue="82" Output="0.65"/>',
            '        <Point SimValue="100" Output="1.00"/>',
            "      </VolumeCurve>",
            "    </Sound>",
            # Outside intake/idle turbine whine (Felis out_pitch_tbl: 0->0.2, 5->0.4, 71->1.0, 100->2.0)
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_out_idle" FileName="tu154_eng_out_idle" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" FullScaleDistance="65" PositionX="{px:.2f}" PositionY="{py:.2f}" PositionZ="{pz:.2f}" SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="2.0" UpperBound="115.0"/>',
            f'      <PitchCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="0" Output="0.20"/>',
            '        <Point SimValue="5" Output="0.40"/>',
            '        <Point SimValue="71" Output="1.00"/>',
            '        <Point SimValue="100" Output="2.00"/>',
            "      </PitchCurve>",
            f'      <VolumeCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="0" Output="0.00"/>',
            '        <Point SimValue="10" Output="0.12"/>',
            '        <Point SimValue="50" Output="0.70"/>',
            '        <Point SimValue="100" Output="1.00"/>',
            "      </VolumeCurve>",
            "    </Sound>",
            # Outside rear exhaust jet roar (ConeHeading=180 aft, cubic gain ramp per Felis rpm_gain^3)
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_out_jet" FileName="tu154_eng_out_jet" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" FullScaleDistance="110" ConeHeading="180" CancelConeHeadingWhenInside="true" PositionX="{px:.2f}" PositionY="{py:.2f}" PositionZ="{pz:.2f}" SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="25.0" UpperBound="115.0"/>',
            f'      <PitchCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="25" Output="0.82"/>',
            '        <Point SimValue="71" Output="1.00"/>',
            '        <Point SimValue="100" Output="1.40"/>',
            "      </PitchCurve>",
            f'      <VolumeCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="25" Output="0.05"/>',
            '        <Point SimValue="50" Output="0.34"/>',
            '        <Point SimValue="80" Output="0.75"/>',
            '        <Point SimValue="100" Output="1.00"/>',
            "      </VolumeCurve>",
            "    </Sound>",
            # Air starter inside & outside
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_start_inn" FileName="tu154_eng_inn_start" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" SimVar="GENERAL ENG STARTER" Units="Bool" Index="{idx}">',
            '      <Range LowerBound="0.5"/>',
            "    </Sound>",
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_start_out" FileName="tu154_eng_out_start" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" FullScaleDistance="45" PositionX="{px:.2f}" PositionY="{py:.2f}" PositionZ="{pz:.2f}" SimVar="GENERAL ENG STARTER" Units="Bool" Index="{idx}">',
            '      <Range LowerBound="0.5"/>',
            "    </Sound>",
        ])
    # Thrust reversers on outer engines 1 & 3 (Tu-154M center engine 2 has no reverser)
    for idx in (1, 3):
        px, py, pz = eng_pos[idx]
        lines.extend([
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_rev_inn" FileName="tu154_eng_inn_rev" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="10.0"/>',
            f'      <PitchCurve SimVar="TURB ENG N2" Units="Percent" Index="{idx}">',
            '        <Point SimValue="50" Output="0.72"/>',
            '        <Point SimValue="78" Output="1.00"/>',
            '        <Point SimValue="95" Output="1.17"/>',
            "      </PitchCurve>",
            f'      <VolumeCurve SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}">',
            '        <Point SimValue="10" Output="0.15"/>',
            '        <Point SimValue="100" Output="0.85"/>',
            "      </VolumeCurve>",
            "    </Sound>",
            f'    <Sound WwiseData="false" WwiseEvent="custom_eng{idx}_rev_out" FileName="tu154_eng_out_rev" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" FullScaleDistance="90" PositionX="{px:.2f}" PositionY="{py:.2f}" PositionZ="{pz:.2f}" SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}">',
            '      <Range LowerBound="10.0"/>',
            f'      <VolumeCurve SimVar="TURB ENG REVERSE NOZZLE PERCENT" Units="Percent" Index="{idx}">',
            '        <Point SimValue="10" Output="0.20"/>',
            '        <Point SimValue="100" Output="1.00"/>',
            "      </VolumeCurve>",
            "    </Sound>",
        ])
    lines.extend([
        '    <Sound WwiseData="false" WwiseEvent="custom_apu_inn" FileName="tu154_apu_inn" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" LocalVarEX1="TU_eng_apu_n1">',
        '      <Range LowerBound="4.0" UpperBound="115.0"/>',
        '      <PitchCurve LocalVarEX1="TU_eng_apu_n1">',
        '        <Point SimValue="5" Output="0.55"/>',
        '        <Point SimValue="20" Output="0.80"/>',
        '        <Point SimValue="50" Output="0.96"/>',
        '        <Point SimValue="100" Output="1.10"/>',
        "      </PitchCurve>",
        '      <VolumeCurve LocalVarEX1="TU_eng_apu_n1">',
        '        <Point SimValue="4" Output="0.05"/>',
        '        <Point SimValue="40" Output="0.35"/>',
        '        <Point SimValue="100" Output="0.50"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_apu_out" FileName="tu154_apu_out" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" FullScaleDistance="45" PositionX="0.00" PositionY="-1.20" PositionZ="-16.20" LocalVarEX1="TU_eng_apu_n1">',
        '      <Range LowerBound="4.0" UpperBound="115.0"/>',
        '      <PitchCurve LocalVarEX1="TU_eng_apu_n1">',
        '        <Point SimValue="5" Output="0.55"/>',
        '        <Point SimValue="20" Output="0.80"/>',
        '        <Point SimValue="50" Output="0.96"/>',
        '        <Point SimValue="100" Output="1.10"/>',
        "      </PitchCurve>",
        '      <VolumeCurve LocalVarEX1="TU_eng_apu_n1">',
        '        <Point SimValue="4" Output="0.08"/>',
        '        <Point SimValue="40" Output="0.60"/>',
        '        <Point SimValue="100" Output="0.95"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        # Ground Power Unit (GPU: start/stop one-shots + steady run loop once work_timer >= 0.95)
        '    <Sound WwiseData="false" WwiseEvent="custom_gpu_inn" FileName="tu154_gpu_inn" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" LocalVarEX1="TU_anim_gpu_work">',
        '      <Range LowerBound="0.95"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_gpu_out" FileName="tu154_gpu_out" ViewPoint="Outside" Continuous="true" FadeOutType="1" FadeOutTime="0.30" FullScaleDistance="30" LocalVarEX1="TU_anim_gpu_work">',
        '      <Range LowerBound="0.95"/>',
        "    </Sound>",
        # Cabin electrical inverters hum & cockpit airflow
        '    <Sound WwiseData="false" WwiseEvent="custom_inverters" FileName="tu154_inverters" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.35" SimVar="ELECTRICAL MAIN BUS VOLTAGE" Units="Volts">',
        '      <Range LowerBound="13.0"/>',
        '      <VolumeCurve SimVar="ELECTRICAL MAIN BUS VOLTAGE" Units="Volts">',
        '        <Point SimValue="13" Output="0.10"/>',
        '        <Point SimValue="24" Output="0.35"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_air_noise" FileName="tu154_air_noise" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" SimVar="AIRSPEED INDICATED" Units="knots">',
        '      <Range LowerBound="40.0"/>',
        '      <VolumeCurve SimVar="AIRSPEED INDICATED" Units="knots">',
        '        <Point SimValue="40" Output="0.02"/>',
        '        <Point SimValue="160" Output="0.25"/>',
        '        <Point SimValue="280" Output="0.55"/>',
        '        <Point SimValue="350" Output="0.75"/>',
        "      </VolumeCurve>",
        "    </Sound>",
    ])
    for i, (lo, hi) in enumerate([(None, 1), (14, 16), (27, 29), (35, 37), (44, None)]):
        rng = "".join([f' LowerBound="{lo}"' if lo is not None else "", f' UpperBound="{hi}"' if hi is not None else ""])
        lines += [
            f'    <Sound WwiseData="false" WwiseEvent="custom_flaps_hnd_{i}" FileName="tu154_flaps_hnd" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_flaps_lever">',
            f"      <Range{rng}/>",
            "    </Sound>",
        ]
    for i, rng in enumerate([' UpperBound="-0.5"', ' LowerBound="-0.5" UpperBound="0.5"', ' LowerBound="0.5"']):
        lines += [
            f'    <Sound WwiseData="false" WwiseEvent="custom_gear_lvr_{i}" FileName="tu154_gear_lvr" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_gear_lever">',
            f"      <Range{rng}/>",
            "    </Sound>",
        ]
    lines += [
        '    <Sound WwiseData="false" WwiseEvent="custom_park_on" FileName="tu154_park_on" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_parking_brake">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_park_off" FileName="tu154_park_off" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_controll_parking_brake">',
        '      <Range UpperBound="0.5"/>',
        "    </Sound>",
    ]
    # GPU start / stop transition sounds (Inside & Outside ping-pong)
    for _rel, out_wav, lv, tag, vp, extra in GPU_TRANSITION_CLICKS:
        for slot, lo, hi in (("a", "0.5", "1.5"), ("b", "1.5", "2.5")):
            lines.extend([
                f'    <Sound WwiseData="false" WwiseEvent="custom_{tag}_{slot}" FileName="{out_wav}" ViewPoint="{vp}" Continuous="false"{extra} LocalVarEX1="{lv}">',
                f'      <Range LowerBound="{lo}" UpperBound="{hi}"/>',
                "    </Sound>",
            ])
    # Main fire / gear / flaps / cabin-pressure siren (Felis long_siren.wav via TU_EFB_SIREN)
    lines.extend([
        '    <Sound WwiseData="false" WwiseEvent="custom_siren_long" FileName="tu154_siren_long" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.08" LocalVarEX1="TU_EFB_SIREN">',
        '      <Range LowerBound="0.01"/>',
        '      <VolumeCurve LocalVarEX1="TU_EFB_SIREN">',
        '        <Point SimValue="0.0" Output="0.00"/>',
        '        <Point SimValue="1.0" Output="1.00"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        # Retractable landing lights aerodynamic wind noise (Felis lights_noise.wav via TU_EFB_LIGHTS_NOISE)
        '    <Sound WwiseData="false" WwiseEvent="custom_lights_noise" FileName="tu154_lights_noise" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.25" LocalVarEX1="TU_EFB_LIGHTS_NOISE">',
        '      <Range LowerBound="0.01"/>',
        '      <VolumeCurve LocalVarEX1="TU_EFB_LIGHTS_NOISE">',
        '        <Point SimValue="0.0" Output="0.00"/>',
        '        <Point SimValue="1.0" Output="0.35"/>',
        "      </VolumeCurve>",
        "    </Sound>",
        # AChS-1 mechanical clock tick-tock (subtle interior ambience scaled by cockpit slider)
        '    <Sound WwiseData="false" WwiseEvent="custom_acs_tick" FileName="tu154_acs_tick" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.20" LocalVarEX1="TU_EFB_ACS_TICK">',
        '      <Range LowerBound="0.02"/>',
        '      <VolumeCurve LocalVarEX1="TU_EFB_ACS_TICK">',
        '        <Point SimValue="0.0" Output="0.00"/>',
        '        <Point SimValue="1.0" Output="0.25"/>',
        "      </VolumeCurve>",
        "    </Sound>",
    ])
    # Overhead cockpit fans (3 units, driven by OVHD vent switches)
    for idx in (1, 2, 3):
        lines.extend([
            f'    <Sound WwiseData="false" WwiseEvent="custom_cockpit_fan_{idx}" FileName="tu154_cockpit_fan" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.40" LocalVarEX1="TU_switchers_ovhd_vent_{idx}">',
            '      <Range LowerBound="0.5"/>',
            '      <VolumeCurve LocalVarEX1="TU_EFB_CK_GAIN">',
            '        <Point SimValue="0.0" Output="0.00"/>',
            '        <Point SimValue="1.0" Output="0.45"/>',
            "      </VolumeCurve>",
            "    </Sound>",
        ])
    # Cockpit switches, buttons, caps, rotaries, trimmers, fuel rods & panel chimes (ping-pong 1 <-> 2 for instant zero-lag trigger)
    for _rel, out_wav, lv, tag, gain_lv in COCKPIT_CLICKS:
        for slot, lo, hi in (("a", "0.5", "1.5"), ("b", "1.5", "2.5")):
            lines.extend([
                f'    <Sound WwiseData="false" WwiseEvent="custom_{tag}_{slot}" FileName="{out_wav}" ViewPoint="Inside" Continuous="false" LocalVarEX1="{lv}">',
                f'      <Range LowerBound="{lo}" UpperBound="{hi}"/>',
                f'      <VolumeCurve LocalVarEX1="{gain_lv}">',
                '        <Point SimValue="0.0" Output="0.00"/>',
                '        <Point SimValue="1.0" Output="1.00"/>',
                "      </VolumeCurve>",
                "    </Sound>",
            ])
    lines += [
        # Warnings & radio navigation tones
        '    <Sound WwiseData="false" WwiseEvent="custom_rv5_dh_l" FileName="tu154_rv5_tone" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.10" LocalVarEX1="TU_lights_small_rv5_left_dh">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_rv5_dh_r" FileName="tu154_rv5_tone" ViewPoint="Inside" Continuous="true" FadeOutType="1" FadeOutTime="0.10" LocalVarEX1="TU_lights_small_rv5_right_dh">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_marker_out" FileName="tu154_ark_out" ViewPoint="Inside" Continuous="true" SimVar="OUTER MARKER" Units="Bool">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_marker_mid" FileName="tu154_ark_mid" ViewPoint="Inside" Continuous="true" SimVar="MIDDLE MARKER" Units="Bool">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_marker_inn" FileName="tu154_ark_inn" ViewPoint="Inside" Continuous="true" SimVar="INNER MARKER" Units="Bool">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
        '    <Sound WwiseData="false" WwiseEvent="custom_mrp_bell" FileName="tu154_mrp_bell" ViewPoint="Inside" Continuous="false" SimVar="INNER MARKER" Units="Bool">',
        '      <Range LowerBound="0.5"/>',
        "    </Sound>",
    ]
    # Original Felis crew & checklist voice callouts (ENG + RUS, driven by WASM efb_voice.lua via TU_EFB_VO_ID / TU_EFB_VO_GAIN)
    for e in crew_entries:
        vid = e["id"]
        lines.extend([
            f'    <Sound WwiseData="false" WwiseEvent="custom_vo_{vid:03d}" FileName="{e["out_name"]}" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_EFB_VO_ID">',
            f'      <Range LowerBound="{vid - 0.5:.1f}" UpperBound="{vid + 0.5:.1f}"/>',
            '      <VolumeCurve LocalVarEX1="TU_EFB_VO_GAIN">',
            '        <Point SimValue="0.0" Output="0.00"/>',
            '        <Point SimValue="1.0" Output="1.00"/>',
            "      </VolumeCurve>",
            "    </Sound>",
        ])
    # Original Felis TAWS / GPWS & TCAS voice warnings (independent channel TU_EFB_WARN_VO_ID / TU_EFB_WARN_VO_GAIN)
    for e in warn_entries:
        wid = e["id"]
        lines.extend([
            f'    <Sound WwiseData="false" WwiseEvent="custom_wv_{wid:03d}" FileName="{e["out_name"]}" ViewPoint="Inside" Continuous="false" LocalVarEX1="TU_EFB_WARN_VO_ID">',
            f'      <Range LowerBound="{wid - 0.5:.1f}" UpperBound="{wid + 0.5:.1f}"/>',
            '      <VolumeCurve LocalVarEX1="TU_EFB_WARN_VO_GAIN">',
            '        <Point SimValue="0.0" Output="0.00"/>',
            '        <Point SimValue="1.0" Output="1.00"/>',
            "      </VolumeCurve>",
            "    </Sound>",
        ])
    lines.extend([
        "  </SimVarSounds>",
        "</SoundInfo>",
        "",
    ])
    return "\n".join(lines)
def main():
    os.makedirs(STAGE_SND, exist_ok=True)
    os.makedirs(os.path.dirname(CFG_XML), exist_ok=True)
    os.makedirs(os.path.dirname(VOICE_LUA), exist_ok=True)
    import importlib.util as _ilu
    _roar_spec = _ilu.spec_from_file_location("gen_engine_roar", os.path.join(os.path.dirname(__file__), "gen_engine_roar.py"))
    _roar = _ilu.module_from_spec(_roar_spec)
    _roar_spec.loader.exec_module(_roar)
    _roar.main()
    manifest = {}
    total_bytes = 0
    padded_count = 0
    for item in ASSETS:
        out_name, (src_dir, src_file), is_loop = item[:3]
        gain_db = item[3] if len(item) > 3 else 0.0
        src_path = os.path.join(src_dir, src_file)
        if not os.path.isfile(src_path):
            raise FileNotFoundError(f"Missing Felis sound asset: {src_path}")
        dst_path = os.path.join(STAGE_SND, f"{out_name}.wav")
        info = normalize_wav(src_path, dst_path, is_loop, gain_db=gain_db)
        info["loop"] = is_loop
        manifest[out_name] = info
        total_bytes += info["bytes"]
        if info["padded"]:
            padded_count += 1
    # Stage Felis + Port Crew & Checklist voice WAVs (Channel 1: TU_EFB_VO_ID)
    for fn in os.listdir(STAGE_SND):
        if fn.startswith(("tu154_vo_", "tu154_wv_")) and fn.lower().endswith(".wav"):
            os.remove(os.path.join(STAGE_SND, fn))
    crew_entries = []
    voice_bytes = 0
    for idx, (rel, src_path) in enumerate(discover_voice_wavs(("crew", "chklist")), 1):
        out_name = f"tu154_vo_{idx:03d}"
        dst_path = os.path.join(STAGE_SND, f"{out_name}.wav")
        info = normalize_voice_wav(src_path, dst_path)
        voice_bytes += info["bytes"]
        crew_entries.append({
            "id": idx,
            "out_name": out_name,
            "rel": rel,
            "duration_s": info["duration_s"],
            "bytes": info["bytes"],
        })
    # Stage Felis TAWS / TCAS warning voice WAVs (Channel 2: TU_EFB_WARN_VO_ID)
    warn_entries = []
    for idx, (rel, src_path) in enumerate(discover_voice_wavs(("taws", "tcas")), 1):
        out_name = f"tu154_wv_{idx:03d}"
        dst_path = os.path.join(STAGE_SND, f"{out_name}.wav")
        info = normalize_voice_wav(src_path, dst_path)
        voice_bytes += info["bytes"]
        warn_entries.append({
            "id": idx,
            "out_name": out_name,
            "rel": rel,
            "duration_s": info["duration_s"],
            "bytes": info["bytes"],
        })
    lua_text = build_voice_manifest_lua(crew_entries, warn_entries)
    with open(VOICE_LUA, "w", encoding="utf-8", newline="\n") as f:
        f.write(lua_text)
    with open(os.path.join(STAGE_SND, "sound_manifest.json"), "w", encoding="utf-8") as f:
        json.dump({
            "aircraft": manifest,
            "crew_voices": crew_entries,
            "warn_voices": warn_entries,
        }, f, indent=2)
    # Compile Wwise multi-bank SoundBanks (.PC.PCK) & write WwiseData="true" port/msfs/cfg/sound.xml
    import importlib.util
    _ww_spec = importlib.util.spec_from_file_location("build_wwise_sound", os.path.join(os.path.dirname(__file__), "build_wwise_sound.py"))
    _ww_mod = importlib.util.module_from_spec(_ww_spec)
    _ww_spec.loader.exec_module(_ww_mod)
    _ww_mod.main()
    print(json.dumps({
        "aircraft_wavs": len(manifest),
        "crew_voice_wavs": len(crew_entries),
        "warn_voice_wavs": len(warn_entries),
        "total_wavs": len(manifest) + len(crew_entries) + len(warn_entries),
        "aircraft_mb": round(total_bytes / 1e6, 2),
        "voice_mb": round(voice_bytes / 1e6, 2),
        "total_mb": round((total_bytes + voice_bytes) / 1e6, 2),
        "padded_short_oneshots": padded_count,
        "xml_path": os.path.relpath(CFG_XML, ROOT).replace("\\", "/"),
        "voice_lua_path": os.path.relpath(VOICE_LUA, ROOT).replace("\\", "/"),
    }, indent=2))
if __name__ == "__main__":
    main()
