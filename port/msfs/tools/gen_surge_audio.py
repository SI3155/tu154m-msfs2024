# Procedural D-30KU-154 compressor surge (stall) bang audio generator (GPL-3).
import array
import math
import os
import random
import wave
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "port", "msfs", "assets", "sound_synth")
SR = 44100
def biquad_lp(samples, fc, q=0.707):
    w0 = 2.0 * math.pi * fc / SR
    cw = math.cos(w0)
    sw = math.sin(w0)
    alpha = sw / (2.0 * q)
    b0 = (1.0 - cw) * 0.5
    b1 = 1.0 - cw
    b2 = (1.0 - cw) * 0.5
    a0 = 1.0 + alpha
    a1 = -2.0 * cw
    a2 = 1.0 - alpha
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0
    out = [0.0] * len(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(samples):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out
def biquad_bp(samples, fc, q=1.2):
    w0 = 2.0 * math.pi * fc / SR
    cw = math.cos(w0)
    sw = math.sin(w0)
    alpha = sw / (2.0 * q)
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * cw
    a2 = 1.0 - alpha
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0
    out = [0.0] * len(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(samples):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out
def write_wav(path, samples, peak_db=-0.6):
    # Remove DC offset
    mean = sum(samples) / max(1, len(samples))
    samples = [x - mean for x in samples]
    # Fade edges cleanly
    n_in = min(int(0.003 * SR), len(samples) // 8)
    n_out = min(int(0.060 * SR), len(samples) // 3)
    for i in range(n_in):
        samples[i] *= i / max(1, n_in)
    for i in range(n_out):
        idx = len(samples) - 1 - i
        samples[idx] *= 0.5 * (1.0 - math.cos(math.pi * i / max(1, n_out)))
    peak = max((abs(x) for x in samples), default=1e-9)
    gain = (10.0 ** (peak_db / 20.0)) / max(peak, 1e-9)
    pcm = array.array("h", [max(-32767, min(32767, int(round(x * gain * 32767.0)))) for x in samples])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    rms = math.sqrt(sum((x * gain) ** 2 for x in samples) / max(1, len(samples)))
    rms_db = 20.0 * math.log10(max(rms, 1e-9))
    print(f"wrote {os.path.basename(path)}: {len(samples)/SR:.2f}s, peak={peak_db:.1f} dBFS, rms={rms_db:.1f} dBFS")
def synth_interior():
    dur = 0.85
    n = int(dur * SR)
    rng = random.Random(15401)
    noise = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    chug_n = biquad_bp(noise, 240.0, q=0.9)
    rumble_n = biquad_lp(noise, 140.0, q=0.8)
    out = [0.0] * n
    ph_sub = 0.0
    for i in range(n):
        t = i / SR
        # Fast pressure shockwave sweep 84 Hz -> 32 Hz
        f_sub = 32.0 + 52.0 * math.exp(-t / 0.055)
        ph_sub += 2.0 * math.pi * f_sub / SR
        env_sub = (1.0 - math.exp(-t / 0.007)) * math.exp(-t / 0.145)
        sub = math.tanh(1.8 * math.sin(ph_sub)) * env_sub
        # Aft fuselage structural modal thump (96 Hz + 158 Hz)
        env_body = (1.0 - math.exp(-t / 0.010)) * math.exp(-t / 0.18)
        body = (0.55 * math.sin(2.0 * math.pi * 96.0 * t) + 0.30 * math.sin(2.0 * math.pi * 158.0 * t)) * env_body
        # Muffled compressor reverse-flow chug + secondary pressure rebound at ~120 ms
        env_chug = (1.0 - math.exp(-t / 0.008)) * math.exp(-t / 0.17)
        rebound = 0.45 * math.exp(-((t - 0.125) / 0.045) ** 2)
        chug = chug_n[i] * (env_chug + rebound) * 1.15
        # Deep after-rumble
        env_rum = (1.0 - math.exp(-t / 0.020)) * math.exp(-t / 0.34)
        rum = rumble_n[i] * env_rum * 0.95
        out[i] = 1.15 * sub + 0.42 * body + 0.65 * chug + 0.55 * rum
    # Through-bulkhead cockpit acoustic low-pass (~620 Hz)
    out = biquad_lp(out, 620.0, q=0.75)
    out = biquad_lp(out, 780.0, q=0.707)
    write_wav(os.path.join(OUT_DIR, "tu154_surge_inn.wav"), out, peak_db=-0.8)
def synth_exterior():
    dur = 0.95
    n = int(dur * SR)
    rng = random.Random(15402)
    noise = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    crack_n = biquad_bp(noise, 1450.0, q=0.55)
    blast_n = biquad_bp(noise, 520.0, q=0.65)
    rumble_n = biquad_lp(noise, 210.0, q=0.8)
    out = [0.0] * n
    ph_boom = 0.0
    for i in range(n):
        t = i / SR
        # Cannon-like exhaust shockwave 195 Hz -> 42 Hz
        f_boom = 42.0 + 153.0 * math.exp(-t / 0.028)
        ph_boom += 2.0 * math.pi * f_boom / SR
        env_boom = (1.0 - math.exp(-t / 0.0025)) * math.exp(-t / 0.135)
        boom = math.tanh(2.4 * math.sin(ph_boom)) * env_boom
        # Sharp backfire crack (first 45 ms)
        env_crack = (1.0 - math.exp(-t / 0.0018)) * math.exp(-t / 0.042)
        crack = math.tanh(2.2 * crack_n[i]) * env_crack
        # Turbulent blowback roar with ~19 Hz stall-cell flutter + rebound bark
        flutter = 0.72 + 0.28 * math.sin(2.0 * math.pi * 19.0 * t)
        env_blast = (1.0 - math.exp(-t / 0.004)) * math.exp(-t / 0.21) * flutter
        rebound = 0.40 * math.exp(-((t - 0.135) / 0.038) ** 2)
        blast = blast_n[i] * (env_blast + rebound) * 1.45
        # Compressor duct metallic bark (340 Hz + 710 Hz)
        env_bark = math.exp(-t / 0.075)
        bark = (0.45 * math.sin(2.0 * math.pi * 340.0 * t) + 0.25 * math.sin(2.0 * math.pi * 710.0 * t)) * env_bark
        # Deep tailpipe after-rumble
        env_rum = (1.0 - math.exp(-t / 0.015)) * math.exp(-t / 0.36)
        rum = rumble_n[i] * env_rum * 1.1
        out[i] = 1.20 * boom + 0.90 * crack + 0.85 * blast + 0.32 * bark + 0.65 * rum
    out = biquad_lp(out, 4200.0, q=0.707)
    write_wav(os.path.join(OUT_DIR, "tu154_surge_out.wav"), out, peak_db=-0.5)
if __name__ == "__main__":
    synth_interior()
    synth_exterior()
