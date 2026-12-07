# Synthesizes the two engine roar loops the Felis recordings lack (GPL-3, no third-party audio).
import os
import wave
import numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "port", "msfs", "assets", "sound_synth")
SR = 44100
SECONDS = 10.0
# Octave-band power targets in dB relative to the loudest band (centre Hz -> dB).
INN_TARGET = {16: -46, 31.5: -24, 63: -11, 125: 0, 250: -1, 500: -9, 1000: -18, 2000: -26, 4000: -34, 8000: -45, 16000: -60}
INN_RASP = {125: -30, 250: -12, 500: -3, 1000: 0, 2000: -4, 4000: -16, 8000: -35, 16000: -60}
OUT_RASP = {63: -30, 125: -14, 250: -5, 500: 0, 1000: 0, 2000: -5, 4000: -15, 8000: -32, 16000: -60}
# Cockpit airflow bed at cruise (octave power 63 Hz-8 kHz, rolled off above 2 kHz to avoid harsh HF hiss).
WIND_INN = {16: -26, 31.5: -8, 63: -2, 125: 0, 250: -2, 500: -5, 1000: -9, 2000: -17, 4000: -24, 8000: -29, 16000: -45}
OUT_TARGET = {16: -44, 31.5: -26, 63: -9, 125: 0, 250: 0, 500: -4, 1000: -11, 2000: -17, 4000: -32, 8000: -50, 16000: -65}
TARGET_RMS_DBFS = -16.0
FAN_REF_HZ = 1500.0  # loop pitch; the event maps N1 to ratio 25.2 * N1 / FAN_REF_HZ
def shaped_noise(n, target, seed):
    rng = np.random.default_rng(seed)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    cs = np.array(sorted(target))
    ds = np.array([target[c] for c in cs], dtype=float)
    lf = np.log2(np.clip(freqs, cs[0], cs[-1]))
    band_db = np.interp(lf, np.log2(cs), ds)
    # octave-band power = density x bandwidth, and bandwidth grows with f: density ~ 10^(dB/10) / f
    dens = 10.0 ** (band_db / 10.0) / np.clip(freqs, cs[0], None)
    mag = np.sqrt(dens)
    mag[0] = 0.0
    mag[freqs < 18.0] *= (np.clip(freqs[freqs < 18.0], 0, None) / 18.0) ** 2  # no DC rumble below 18 Hz
    spec = mag * np.exp(1j * rng.uniform(0, 2 * np.pi, len(freqs)))
    return np.fft.irfft(spec, n)
def periodic_am(n, cycles_and_depth_db, seed):
    rng = np.random.default_rng(seed)
    t = np.arange(n) / n
    db = np.zeros(n)
    for cyc, depth in cycles_and_depth_db:
        db += depth * np.sin(2 * np.pi * (cyc * t + rng.uniform()))
    return 10.0 ** (db / 20.0)
def crackle(n, seed, rate_hz=9.0):
    # Sparse, high-passed bursts for the jet crackle (outside only); placed on the loop circle, so still periodic.
    rng = np.random.default_rng(seed)
    x = np.zeros(n)
    count = int(rate_hz * n / SR)
    for pos in rng.integers(0, n, count):
        length = int(rng.uniform(0.004, 0.018) * SR)
        burst = rng.standard_normal(length) * np.hanning(length) * rng.uniform(0.3, 1.0)
        idx = (pos + np.arange(length)) % n
        x[idx] += burst
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    spec *= np.clip((f - 700.0) / 1500.0, 0, 1) * np.clip((4500.0 - f) / 2500.0, 0, 1)  # 0.7-4.5 kHz band
    return np.fft.irfft(spec, n)
def rough_am(n, seed, swell_db=4.0):
    # Irregular slow swell (0.3-2.9 Hz) times fast roughness (40-70 Hz) whose depth also wanders; whole cycles per loop.
    rng = np.random.default_rng(seed)
    t = np.arange(n) / n
    slow = np.zeros(n)
    for cyc in (3, 5, 8, 13, 21, 29):
        slow += rng.uniform(0.5, 1.0) * np.sin(2 * np.pi * (cyc * t + rng.uniform()))
    slow = slow / np.max(np.abs(slow)) * swell_db
    depth = 0.25 + 0.08 * np.sin(2 * np.pi * (7 * t + rng.uniform()))
    fast = np.zeros(n)
    for cyc in (410, 530, 670):
        fast += np.sin(2 * np.pi * (cyc * t + rng.uniform()))
    fast /= np.max(np.abs(fast))
    return 10.0 ** (slow / 20.0) * (1.0 + depth * fast)
def smooth_periodic(n, seed, max_cycles):
    # Zero-mean, unit-peak random curve made of whole cycles only (1..max_cycles per loop).
    rng = np.random.default_rng(seed)
    t = np.arange(n) / n
    y = np.zeros(n)
    for cyc in range(1, max_cycles + 1):
        y += rng.standard_normal() / cyc ** 0.7 * np.sin(2 * np.pi * (cyc * t + rng.uniform()))
    return y / np.max(np.abs(y))
def fan_tone(n, seed):
    # Blade tone at FAN_REF_HZ (+2nd harmonic -20 dB, 3rd -30 dB) with slow wobble and a little narrow-band haze.
    t = np.arange(n) / SR
    cycles = round(FAN_REF_HZ * n / SR)  # whole cycles per loop -> seamless
    f0 = cycles * SR / n
    wob = smooth_periodic(n, seed, 40)  # up to 4 Hz wobble, +-0.4 % in frequency
    phase = 2 * np.pi * f0 * t + 2 * np.pi * 0.004 * f0 * np.cumsum(wob - wob.mean()) / SR
    x = np.sin(phase) + 10 ** (-20 / 20) * np.sin(2 * phase + 1.1) + 10 ** (-30 / 20) * np.sin(3 * phase + 2.3)
    x *= 10 ** (1.5 * smooth_periodic(n, seed + 1, 60) / 20)  # 1.5 dB level flutter
    haze = shaped_noise(n, {500: -60, 1000: -40, 1400: -12, 1500: 0, 1600: -12, 2200: -40, 3000: -42, 4000: -60}, seed + 2)
    x_rms = np.sqrt(np.mean(x ** 2))
    return x + haze / np.sqrt(np.mean(haze ** 2)) * x_rms * 10 ** (-14 / 20)
def inn_fan(n, seed):
    # Cockpit N1 layer: low hump around 180 Hz with slow AM, plus the blade tone ~34 dB under the hump.
    hump = shaped_noise(n, {16: -50, 31.5: -30, 63: -12, 125: -3, 180: 0, 250: -2, 500: -13, 1000: -26, 2000: -40, 4000: -55, 16000: -70}, seed)
    hump *= periodic_am(n, [(5, 0.3), (11, 0.2)], seed + 1)  # near-steady: slow swells read as wind
    tone = fan_tone(n, seed + 2)
    return hump + tone / np.sqrt(np.mean(tone ** 2)) * np.sqrt(np.mean(hump ** 2)) * 10 ** (-34 / 20)
FAN_BLADES = 33  # D-30KU first fan stage (BPF = 33 x shaft rate = 25.2 Hz x N1 %)
BUZZ_INN = {16: -40, 31.5: -16, 63: -4, 125: 0, 250: -2, 500: -7, 1000: -16, 2000: -32, 4000: -44, 8000: -55, 16000: -70}
BUZZ_OUT = {16: -40, 31.5: -18, 63: -6, 125: -1, 250: 0, 500: -2, 1000: -6, 2000: -10, 4000: -24, 8000: -40, 16000: -60}
def octave_shape(x, target):
    # re-level x's octave bands to target (dB rel. loudest, power), keeping the fine structure (harmonic levels)
    n = len(x)
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    cs = np.array(sorted(target))
    have = []
    for c in cs:
        m = (f >= c / np.sqrt(2)) & (f < c * np.sqrt(2))
        have.append(10 * np.log10(np.sum(np.abs(spec[m]) ** 2) + 1e-30))
    have = np.array(have) - max(have)
    want = np.array([target[c] for c in cs], dtype=float)
    corr = np.interp(np.log2(np.clip(f, cs[0], cs[-1])), np.log2(cs), want - have)
    spec *= 10 ** (corr / 20)
    spec[f < 18.0] *= (np.clip(f[f < 18.0], 0, None) / 18.0) ** 2
    return np.fft.irfft(spec, n)
def buzzsaw(n, target, seed):
    rng = np.random.default_rng(seed)
    os_ = 4
    N = n * os_
    rev = round(FAN_REF_HZ / FAN_BLADES * n / SR)  # whole revolutions per loop -> seamless
    t = np.arange(N) / N
    wob = smooth_periodic(N, seed + 1, 30)
    turns = rev * t + 0.0025 * rev * np.cumsum(wob - wob.mean()) / N
    blade_pos = turns * FAN_BLADES
    b = np.floor(blade_pos).astype(np.int64)
    u = blade_pos - b
    h = 1.0 + 0.35 * rng.standard_normal(FAN_BLADES)
    flutter = 1.0 + 0.06 * smooth_periodic(N, seed + 2, 400)  # combustion / turbulence: heights breathe a little
    x = (1.0 - 2.0 * u) * h[b % FAN_BLADES] * flutter
    spec = np.fft.rfft(x)[: n // 2 + 1]  # band-limit to the output rate (drops the aliasing)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    spec[f > 16000] = 0
    y = np.fft.irfft(spec, n)
    return octave_shape(y, target)
def to_wav(path, x):
    x = x / np.sqrt(np.mean(x ** 2)) * 10.0 ** (TARGET_RMS_DBFS / 20.0)
    peak = np.max(np.abs(x))
    ceiling = 10.0 ** (-1.0 / 20.0)
    if peak > ceiling:  # soft-limit the rare noise peaks instead of clipping them
        x = np.tanh(x / ceiling) * ceiling
    pcm = np.round(x * 32767.0).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return {"rms_dbfs": round(20 * np.log10(np.sqrt(np.mean((pcm / 32767.0) ** 2))), 2),
            "peak_dbfs": round(20 * np.log10(np.max(np.abs(pcm)) / 32767.0), 2), "seconds": len(pcm) / SR}
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    n = int(SR * SECONDS)
    inn = shaped_noise(n, INN_TARGET, 154001) * periodic_am(n, [(7, 0.3), (13, 0.2)], 11)
    out = shaped_noise(n, OUT_TARGET, 154002) * periodic_am(n, [(9, 0.3), (17, 0.2)], 12)
    out_rms = np.sqrt(np.mean(out ** 2))
    cr = crackle(n, 154003)
    out = out + cr / np.sqrt(np.mean(cr ** 2)) * out_rms * 10.0 ** (-27.0 / 20.0)  # crackle 27 dB under the roar
    report = {
        "tu154_eng_inn_roar": to_wav(os.path.join(OUT_DIR, "tu154_eng_inn_roar.wav"), inn),
        "tu154_eng_out_roar": to_wav(os.path.join(OUT_DIR, "tu154_eng_out_roar.wav"), out),
    }
    inn_r = shaped_noise(n, INN_RASP, 154011) * rough_am(n, 21, 0.8)
    out_r = shaped_noise(n, OUT_RASP, 154012) * rough_am(n, 22, 1.0)
    cr2 = crackle(n, 154013, rate_hz=18.0)
    out_r = out_r + cr2 / np.sqrt(np.mean(cr2 ** 2)) * np.sqrt(np.mean(out_r ** 2)) * 10.0 ** (-18.0 / 20.0)
    report |= {
        "tu154_eng_inn_rasp": to_wav(os.path.join(OUT_DIR, "tu154_eng_inn_rasp.wav"), inn_r),
        "tu154_eng_out_rasp": to_wav(os.path.join(OUT_DIR, "tu154_eng_out_rasp.wav"), out_r),
        "tu154_eng_out_fan": to_wav(os.path.join(OUT_DIR, "tu154_eng_out_fan.wav"), fan_tone(n, 154021)),
        "tu154_eng_inn_fan": to_wav(os.path.join(OUT_DIR, "tu154_eng_inn_fan.wav"), inn_fan(n, 154031)),
        "tu154_eng_inn_buzz": to_wav(os.path.join(OUT_DIR, "tu154_eng_inn_buzz.wav"), buzzsaw(n, BUZZ_INN, 154051)),
        "tu154_eng_out_buzz": to_wav(os.path.join(OUT_DIR, "tu154_eng_out_buzz.wav"), buzzsaw(n, BUZZ_OUT, 154061)),
        # airflow: steady with only a gentle +-1 dB drift, so it reads as smooth slipstream, not gusts
        "tu154_wind_inn": to_wav(os.path.join(OUT_DIR, "tu154_wind_inn.wav"),
                                 shaped_noise(n, WIND_INN, 154041) * periodic_am(n, [(2, 0.6), (5, 0.4), (11, 0.2)], 41)),
    }
    print(report)
    return report
if __name__ == "__main__":
    main()
