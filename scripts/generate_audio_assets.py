#!/usr/bin/env python3
"""
Procedural stereo 48kHz audio asset generator for OrbitSQL.
Uses only Python stdlib (array, math, os, random, struct, subprocess, tempfile, wave)
and ffmpeg with libvorbis (-q:a 5).
"""

from __future__ import annotations

import array
import math
import os
import random
import subprocess
import sys
import tempfile
import wave

SAMPLE_RATE = 48000
TWO_PI = math.tau
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT_DIR, "public", "audio")


def db_to_lin(db: float) -> float:
    return 10.0 ** (db / 20.0)


def check_libvorbis() -> None:
    res = subprocess.run(
        ["ffmpeg", "-hide_banner", "-encoders"],
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode != 0 or "libvorbis" not in res.stdout:
        raise RuntimeError("ffmpeg libvorbis encoder not available")


def clamp_stereo_normalize(
    left: list[float],
    right: list[float],
    peak_db: float,
    drive: float = 1.25,
) -> tuple[list[float], list[float]]:
    n = len(left)
    peak = 1e-9
    for i in range(n):
        a = abs(left[i])
        b = abs(right[i])
        if a > peak:
            peak = a
        if b > peak:
            peak = b

    # Soft-clip after pre-gain so transients feel analog without harsh clipping
    pre = 1.0 / peak
    tanh_norm = math.tanh(drive)
    inv_tanh = 1.0 / tanh_norm
    target = db_to_lin(peak_db)

    out_l = [0.0] * n
    out_r = [0.0] * n
    post_peak = 1e-9
    for i in range(n):
        sl = math.tanh(left[i] * pre * drive) * inv_tanh
        sr = math.tanh(right[i] * pre * drive) * inv_tanh
        out_l[i] = sl
        out_r[i] = sr
        al = abs(sl)
        ar = abs(sr)
        if al > post_peak:
            post_peak = al
        if ar > post_peak:
            post_peak = ar

    scale = target / post_peak
    for i in range(n):
        out_l[i] *= scale
        out_r[i] *= scale
    return out_l, out_r


def circular_crossfade(
    left: list[float],
    right: list[float],
    loop_len: int,
    fade_len: int,
) -> tuple[list[float], list[float]]:
    """
    Expects buffers of length >= loop_len + fade_len.
    Folds the tail [loop_len : loop_len + fade_len] over [0 : fade_len]
    using equal-power sin/cos curves for a click-free seamless loop.
    """
    out_l = left[:loop_len]
    out_r = right[:loop_len]
    half_pi = math.pi * 0.5
    inv_f = 1.0 / max(1, fade_len - 1)
    for i in range(fade_len):
        t = i * inv_f
        # Head fades IN from tail end, tail fades OUT toward loop end
        w_head = math.sin(t * half_pi)
        w_tail = math.cos(t * half_pi)
        out_l[i] = out_l[i] * w_head + left[loop_len + i] * w_tail
        out_r[i] = out_r[i] * w_head + right[loop_len + i] * w_tail
    return out_l, out_r


def apply_edge_fades(
    left: list[float],
    right: list[float],
    fade_in_ms: float = 2.0,
    fade_out_ms: float = 8.0,
) -> None:
    n = len(left)
    fi = min(n // 4, int(SAMPLE_RATE * fade_in_ms / 1000.0))
    fo = min(n // 4, int(SAMPLE_RATE * fade_out_ms / 1000.0))
    for i in range(fi):
        g = i / max(1, fi)
        left[i] *= g
        right[i] *= g
    for i in range(fo):
        g = (fo - i) / max(1, fo)
        idx = n - fo + i
        left[idx] *= g
        right[idx] *= g


def write_wav_and_encode_ogg(
    filename: str,
    left: list[float],
    right: list[float],
    tmp_dir: str,
) -> str:
    n = len(left)
    pcm = array.array("h", [0]) * (n * 2)
    for i in range(n):
        lv = left[i]
        rv = right[i]
        if lv > 1.0:
            lv = 1.0
        elif lv < -1.0:
            lv = -1.0
        if rv > 1.0:
            rv = 1.0
        elif rv < -1.0:
            rv = -1.0
        pcm[i * 2] = int(lv * 32767.0)
        pcm[i * 2 + 1] = int(rv * 32767.0)

    wav_path = os.path.join(tmp_dir, filename.replace(".ogg", ".wav"))
    out_path = os.path.join(OUT_DIR, filename)

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())

    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        wav_path,
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "libvorbis",
        "-q:a",
        "5",
        out_path,
    ]
    subprocess.run(cmd, check=True)
    os.remove(wav_path)
    return out_path


class Biquad:
    __slots__ = ("b0", "b1", "b2", "a1", "a2", "x1", "x2", "y1", "y2")

    def __init__(self) -> None:
        self.b0 = 1.0
        self.b1 = 0.0
        self.b2 = 0.0
        self.a1 = 0.0
        self.a2 = 0.0
        self.x1 = 0.0
        self.x2 = 0.0
        self.y1 = 0.0
        self.y2 = 0.0

    def set_lowpass(self, cutoff: float, q: float = 0.707) -> None:
        fc = max(25.0, min(SAMPLE_RATE * 0.45, cutoff))
        w0 = TWO_PI * fc / SAMPLE_RATE
        cw = math.cos(w0)
        sw = math.sin(w0)
        alpha = sw / (2.0 * max(0.1, q))
        a0 = 1.0 + alpha
        inv_a0 = 1.0 / a0
        self.b0 = ((1.0 - cw) * 0.5) * inv_a0
        self.b1 = (1.0 - cw) * inv_a0
        self.b2 = self.b0
        self.a1 = (-2.0 * cw) * inv_a0
        self.a2 = (1.0 - alpha) * inv_a0

    def set_bandpass(self, freq: float, q: float = 1.5) -> None:
        fc = max(30.0, min(SAMPLE_RATE * 0.45, freq))
        w0 = TWO_PI * fc / SAMPLE_RATE
        cw = math.cos(w0)
        sw = math.sin(w0)
        alpha = sw / (2.0 * max(0.15, q))
        a0 = 1.0 + alpha
        inv_a0 = 1.0 / a0
        self.b0 = alpha * inv_a0
        self.b1 = 0.0
        self.b2 = -alpha * inv_a0
        self.a1 = (-2.0 * cw) * inv_a0
        self.a2 = (1.0 - alpha) * inv_a0

    def set_highpass(self, cutoff: float, q: float = 0.707) -> None:
        fc = max(20.0, min(SAMPLE_RATE * 0.45, cutoff))
        w0 = TWO_PI * fc / SAMPLE_RATE
        cw = math.cos(w0)
        sw = math.sin(w0)
        alpha = sw / (2.0 * max(0.1, q))
        a0 = 1.0 + alpha
        inv_a0 = 1.0 / a0
        self.b0 = ((1.0 + cw) * 0.5) * inv_a0
        self.b1 = (-(1.0 + cw)) * inv_a0
        self.b2 = self.b0
        self.a1 = (-2.0 * cw) * inv_a0
        self.a2 = (1.0 - alpha) * inv_a0

    def process(self, x: float) -> float:
        y = (
            self.b0 * x
            + self.b1 * self.x1
            + self.b2 * self.x2
            - self.a1 * self.y1
            - self.a2 * self.y2
        )
        self.x2 = self.x1
        self.x1 = x
        self.y2 = self.y1
        self.y1 = y
        return y


class StereoSchroederReverb:
    """4 parallel damped combs + 2 series allpasses per channel with distinct L/R times."""

    def __init__(self, feedback: float = 0.80, damp: float = 0.34, wet: float = 0.36) -> None:
        # Prime-ish lengths in milliseconds, offset between L and R for stereo width
        comb_ms_l = (29.7, 37.1, 41.3, 47.9)
        comb_ms_r = (31.3, 38.9, 43.7, 50.3)
        ap_ms_l = (5.1, 1.7)
        ap_ms_r = (5.7, 2.3)

        self.feedback = feedback
        self.damp = damp
        self.damp_inv = 1.0 - damp
        self.wet = wet

        self.comb_l = [[0.0] * int(SAMPLE_RATE * ms / 1000.0) for ms in comb_ms_l]
        self.comb_r = [[0.0] * int(SAMPLE_RATE * ms / 1000.0) for ms in comb_ms_r]
        self.comb_idx_l = [0, 0, 0, 0]
        self.comb_idx_r = [0, 0, 0, 0]
        self.comb_len_l = [len(b) for b in self.comb_l]
        self.comb_len_r = [len(b) for b in self.comb_r]
        self.comb_lp_l = [0.0, 0.0, 0.0, 0.0]
        self.comb_lp_r = [0.0, 0.0, 0.0, 0.0]

        self.ap_l = [[0.0] * int(SAMPLE_RATE * ms / 1000.0) for ms in ap_ms_l]
        self.ap_r = [[0.0] * int(SAMPLE_RATE * ms / 1000.0) for ms in ap_ms_r]
        self.ap_idx_l = [0, 0]
        self.ap_idx_r = [0, 0]
        self.ap_len_l = [len(b) for b in self.ap_l]
        self.ap_len_r = [len(b) for b in self.ap_r]

    def process_buffers(self, in_l: list[float], in_r: list[float]) -> tuple[list[float], list[float]]:
        n = len(in_l)
        out_l = [0.0] * n
        out_r = [0.0] * n
        fb = self.feedback
        d = self.damp
        di = self.damp_inv
        wet = self.wet
        dry = 1.0 - wet * 0.35

        cl = self.comb_l
        cr = self.comb_r
        cil = self.comb_idx_l
        cir = self.comb_idx_r
        cll = self.comb_len_l
        clr = self.comb_len_r
        lpl = self.comb_lp_l
        lpr = self.comb_lp_r

        apl = self.ap_l
        apr = self.ap_r
        apil = self.ap_idx_l
        apir = self.ap_idx_r
        apll = self.ap_len_l
        aplr = self.ap_len_r

        for i in range(n):
            xl = in_l[i]
            xr = in_r[i]
            # Subtle crossfeed into tank for rich orbital space
            tank_l = xl * 0.78 + xr * 0.22
            tank_r = xr * 0.78 + xl * 0.22

            sl = 0.0
            sr = 0.0
            for c in range(4):
                bl = cl[c]
                il = cil[c]
                yl = bl[il]
                f_l = yl * di + lpl[c] * d
                lpl[c] = f_l
                bl[il] = tank_l + f_l * fb
                il += 1
                if il == cll[c]:
                    il = 0
                cil[c] = il
                sl += yl

                br = cr[c]
                ir = cir[c]
                yr = br[ir]
                f_r = yr * di + lpr[c] * d
                lpr[c] = f_r
                br[ir] = tank_r + f_r * fb
                ir += 1
                if ir == clr[c]:
                    ir = 0
                cir[c] = ir
                sr += yr

            sl *= 0.25
            sr *= 0.25

            # 2 series allpass diffusers per channel
            for a in range(2):
                bal = apl[a]
                ial = apil[a]
                buf_out = bal[ial]
                vn = sl + buf_out * 0.5
                bal[ial] = vn
                sl = buf_out - vn * 0.5
                ial += 1
                if ial == apll[a]:
                    ial = 0
                apil[a] = ial

                bar = apr[a]
                iar = apir[a]
                buf_out_r = bar[iar]
                vnr = sr + buf_out_r * 0.5
                bar[iar] = vnr
                sr = buf_out_r - vnr * 0.5
                iar += 1
                if iar == aplr[a]:
                    iar = 0
                apir[a] = iar

            out_l[i] = xl * dry + sl * wet
            out_r[i] = xr * dry + sr * wet

        return out_l, out_r


def make_ping_pong_delay(
    in_l: list[float],
    in_r: list[float],
    delay_l_sec: float = 0.45,
    delay_r_sec: float = 0.90,
    feedback: float = 0.40,
    wet: float = 0.42,
) -> tuple[list[float], list[float]]:
    n = len(in_l)
    dl = int(SAMPLE_RATE * delay_l_sec)
    dr = int(SAMPLE_RATE * delay_r_sec)
    buf_l = [0.0] * dl
    buf_r = [0.0] * dr
    il = 0
    ir = 0
    lp_l = 0.0
    lp_r = 0.0
    out_l = [0.0] * n
    out_r = [0.0] * n

    for i in range(n):
        xl = in_l[i]
        xr = in_r[i]
        tap_l = buf_l[il]
        tap_r = buf_r[ir]
        # Warm analog echo damping
        lp_l = lp_l * 0.58 + tap_l * 0.42
        lp_r = lp_r * 0.58 + tap_r * 0.42

        buf_l[il] = xl + lp_r * feedback
        buf_r[ir] = xr + lp_l * feedback
        il += 1
        if il == dl:
            il = 0
        ir += 1
        if ir == dr:
            ir = 0

        out_l[i] = xl + tap_l * wet
        out_r[i] = xr + tap_r * wet
    return out_l, out_r


def warm_saw_tri(phase: float) -> float:
    """Band-limited warm analog saw/triangle hybrid without harsh aliasing."""
    s1 = math.sin(phase)
    s2 = math.sin(2.0 * phase)
    s3 = math.sin(3.0 * phase)
    s4 = math.sin(4.0 * phase)
    s5 = math.sin(5.0 * phase)
    return 0.55 * s1 + 0.25 * s2 + 0.14 * s3 + 0.075 * s4 + 0.04 * s5


def render_calm_music(tmp_dir: str) -> str:
    loop_sec = 24.0
    fade_sec = 2.5
    total_sec = loop_sec + fade_sec
    loop_len = int(SAMPLE_RATE * loop_sec)
    fade_len = int(SAMPLE_RATE * fade_sec)
    total_len = loop_len + fade_len

    # D Dorian cinematic progression: Dm9 -> Bbmaj7#11 -> Fmaj9 -> Cadd9 (6s each)
    chords = [
        # (root_bass_hz, pad_notes_hz, arp_notes_hz)
        (73.42, (146.83, 174.61, 220.00, 261.63, 329.63), (587.33, 659.25, 523.25, 440.00)),
        (58.27, (116.54, 146.83, 174.61, 220.00, 329.63), (523.25, 659.25, 587.33, 440.00)),
        (87.31, (174.61, 220.00, 261.63, 329.63, 392.00), (659.25, 783.99, 523.25, 440.00)),
        (65.41, (130.81, 164.81, 196.00, 293.66, 392.00), (587.33, 783.99, 659.25, 493.88)),
    ]
    chord_sec = 6.0
    chord_samples = int(SAMPLE_RATE * chord_sec)
    pad_xfade = int(SAMPLE_RATE * 1.15)

    # Detune factors in cents: L = (-13, +6), R = (-6, +13) for wide analog pad
    det_l1 = 2.0 ** (-13.0 / 1200.0)
    det_l2 = 2.0 ** (6.0 / 1200.0)
    det_r1 = 2.0 ** (-6.0 / 1200.0)
    det_r2 = 2.0 ** (13.0 / 1200.0)

    pad_l = [0.0] * total_len
    pad_r = [0.0] * total_len

    # Render each chord with smooth overlap so chord changes breathe like an analog synth
    # Chord 0 is also repeated at 24.0s so the 2.5s circular crossfade wraps harmoniously.
    chord_events = [
        (0, chords[0]),
        (1, chords[1]),
        (2, chords[2]),
        (3, chords[3]),
        (4, chords[0]),
    ]
    for idx, (bass_hz, notes, _) in chord_events:
        start = idx * chord_samples - (pad_xfade // 2 if idx > 0 else 0)
        dur = chord_samples + pad_xfade
        if idx == 4:
            dur = fade_len + pad_xfade
        s_start = max(0, start)
        s_end = min(total_len, start + dur)
        attack = int(SAMPLE_RATE * 1.45)
        release = int(SAMPLE_RATE * 1.65)
        span = s_end - s_start

        # Sub-bass phase
        p_bass = 0.0
        dp_bass = TWO_PI * bass_hz / SAMPLE_RATE

        # 4 detuned oscillators per note split across L/R
        osc_l = []
        osc_r = []
        for ni, freq in enumerate(notes):
            # Spread initial phases so oscillators never stack into harsh spikes
            osc_l.append([ni * 0.71, TWO_PI * freq * det_l1 / SAMPLE_RATE])
            osc_l.append([ni * 1.93 + 0.4, TWO_PI * freq * det_l2 / SAMPLE_RATE])
            osc_r.append([ni * 1.37 + 1.1, TWO_PI * freq * det_r1 / SAMPLE_RATE])
            osc_r.append([ni * 2.51 + 0.2, TWO_PI * freq * det_r2 / SAMPLE_RATE])

        for k in range(span):
            t_local = k
            if t_local < attack:
                env = 0.5 - 0.5 * math.cos(math.pi * (t_local / max(1, attack)))
            elif t_local > span - release:
                env = 0.5 - 0.5 * math.cos(math.pi * ((span - t_local) / max(1, release)))
            else:
                env = 1.0

            # On chord 0 at t=0 start already near steady-state to avoid dip at seam
            if idx == 0 and t_local < attack:
                env = 0.85 + 0.15 * env

            # Slow warm breath modulation per chord
            breath = 0.90 + 0.10 * math.sin(TWO_PI * (k / SAMPLE_RATE) * 0.17 + idx * 1.1)
            env *= breath

            sub = (math.sin(p_bass) + 0.14 * math.sin(2.0 * p_bass)) * 0.27
            p_bass += dp_bass

            sl = 0.0
            sr = 0.0
            for o in osc_l:
                ph = o[0]
                sl += warm_saw_tri(ph)
                o[0] = ph + o[1]
            for o in osc_r:
                ph = o[0]
                sr += warm_saw_tri(ph)
                o[0] = ph + o[1]

            gi = s_start + k
            pad_l[gi] += (sl * 0.048 + sub) * env
            pad_r[gi] += (sr * 0.048 + sub) * env

    # Warm modulated lowpass filter across the stereo pad (620..1250 Hz)
    lp_l1 = Biquad()
    lp_l2 = Biquad()
    lp_r1 = Biquad()
    lp_r2 = Biquad()
    for i in range(total_len):
        if i % 64 == 0:
            t = i / SAMPLE_RATE
            # Smooth LFO synced neatly to 24s cycle (2 full cycles + subtle drift)
            cutoff = 935.0 + 315.0 * math.sin(TWO_PI * t / 12.0 - 0.4)
            lp_l1.set_lowpass(cutoff, 0.82)
            lp_l2.set_lowpass(cutoff * 1.12, 0.65)
            cutoff_r = 935.0 + 315.0 * math.sin(TWO_PI * t / 12.0 - 0.15)
            lp_r1.set_lowpass(cutoff_r, 0.82)
            lp_r2.set_lowpass(cutoff_r * 1.12, 0.65)
        pad_l[i] = lp_l2.process(lp_l1.process(pad_l[i]))
        pad_r[i] = lp_r2.process(lp_r1.process(pad_r[i]))

    # Subtle orbital dust / analog tape warmth (very quiet low-passed stereo air)
    rng = random.Random(104729)
    air_l = Biquad()
    air_r = Biquad()
    air_l.set_bandpass(420.0, 0.65)
    air_r.set_bandpass(480.0, 0.65)
    for i in range(total_len):
        pad_l[i] += air_l.process(rng.uniform(-1.0, 1.0)) * 0.0045
        pad_r[i] += air_r.process(rng.uniform(-1.0, 1.0)) * 0.0045

    # Sparse bell/FM arpeggios routed through stereo ping-pong delay (0.45s L / 0.90s R)
    arp_dry_l = [0.0] * total_len
    arp_dry_r = [0.0] * total_len

    def add_fm_bell(start_sec: float, freq: float, amp: float, pan: float, dur_sec: float = 2.6) -> None:
        s0 = int(start_sec * SAMPLE_RATE)
        n = int(dur_sec * SAMPLE_RATE)
        mod_ratio = 2.0
        gain_l = math.cos((pan + 1.0) * math.pi * 0.25) * amp
        gain_r = math.sin((pan + 1.0) * math.pi * 0.25) * amp
        inv_sr = 1.0 / SAMPLE_RATE
        for k in range(n):
            idx = s0 + k
            if idx >= total_len:
                break
            t = k * inv_sr
            env = (1.0 - math.exp(-t * 90.0)) * math.exp(-t * 1.95)
            mod_env = math.exp(-t * 5.2)
            mod = math.sin(TWO_PI * freq * mod_ratio * t) * 1.15 * mod_env
            val = (math.sin(TWO_PI * freq * t + mod) + 0.12 * math.sin(TWO_PI * freq * 3.0 * t) * mod_env) * env
            arp_dry_l[idx] += val * gain_l
            arp_dry_r[idx] += val * gain_r

    arp_offsets = (0.65, 2.05, 3.65, 4.95)
    arp_pans = (-0.52, 0.42, -0.25, 0.58)
    for ci, (_, _, arp_notes) in enumerate(chords):
        base_t = ci * chord_sec
        for si, note_hz in enumerate(arp_notes):
            # Vary intensity slightly for cinematic storytelling
            amp = 0.115 if si % 2 == 0 else 0.088
            add_fm_bell(base_t + arp_offsets[si], note_hz, amp, arp_pans[si])
        # Occasional dreamy high octave twinkle
        add_fm_bell(base_t + 4.35, arp_notes[0] * 2.0, 0.042, -0.38 if ci % 2 == 0 else 0.38, 3.0)

    # First gentle note in the tail mirrors chord 0 start so crossfade matches cleanly
    add_fm_bell(24.0 + arp_offsets[0], chords[0][2][0], 0.115, arp_pans[0])

    arp_l, arp_r = make_ping_pong_delay(
        arp_dry_l,
        arp_dry_r,
        delay_l_sec=0.45,
        delay_r_sec=0.90,
        feedback=0.42,
        wet=0.48,
    )

    mix_l = [pad_l[i] + arp_l[i] for i in range(total_len)]
    mix_r = [pad_r[i] + arp_r[i] for i in range(total_len)]

    reverb = StereoSchroederReverb(feedback=0.81, damp=0.38, wet=0.38)
    wet_l, wet_r = reverb.process_buffers(mix_l, mix_r)

    loop_l, loop_r = circular_crossfade(wet_l, wet_r, loop_len, fade_len)
    norm_l, norm_r = clamp_stereo_normalize(loop_l, loop_r, peak_db=-3.0, drive=1.18)
    return write_wav_and_encode_ogg("music-calm-loop.ogg", norm_l, norm_r, tmp_dir)


def render_crisis_music(tmp_dir: str) -> str:
    loop_sec = 16.0
    fade_sec = 2.0
    total_sec = loop_sec + fade_sec
    loop_len = int(SAMPLE_RATE * loop_sec)
    fade_len = int(SAMPLE_RATE * fade_sec)
    total_len = loop_len + fade_len

    # 105 BPM -> 1.75 beats/s -> exactly 28 beats (56 eighth-notes) across 16.0s
    bpm = 105.0
    eighth_sec = 30.0 / bpm
    total_eighths = int(math.ceil(total_sec / eighth_sec)) + 1

    # D -> Bb -> G -> A (4.0s each, dark Dorian/Aeolian without shrill tritones)
    progression = [
        (73.42, (146.83, 174.61, 220.00, 329.63)),  # Dm(add9)
        (58.27, (116.54, 146.83, 174.61, 220.00)),  # Bbmaj7
        (49.00, (98.00, 146.83, 174.61, 233.08)),   # Gm7
        (55.00, (110.00, 164.81, 196.00, 261.63)),  # Am7
    ]
    chord_sec = 4.0

    def chord_at_time(t: float) -> tuple[float, tuple[float, ...]]:
        # Wrap modulo 16s so the 2.0s tail repeats chord 0 seamlessly
        tw = t % loop_sec
        idx = int(tw // chord_sec) % 4
        return progression[idx]

    # 1. Atmospheric dark stereo pad
    pad_l = [0.0] * total_len
    pad_r = [0.0] * total_len
    det_l1 = 2.0 ** (-11.0 / 1200.0)
    det_l2 = 2.0 ** (7.0 / 1200.0)
    det_r1 = 2.0 ** (-7.0 / 1200.0)
    det_r2 = 2.0 ** (11.0 / 1200.0)

    chord_samples = int(chord_sec * SAMPLE_RATE)
    xfade = int(0.8 * SAMPLE_RATE)
    events = [
        (0, progression[0]),
        (1, progression[1]),
        (2, progression[2]),
        (3, progression[3]),
        (4, progression[0]),
    ]
    for idx, (_, notes) in events:
        start = idx * chord_samples - (xfade // 2 if idx > 0 else 0)
        dur = chord_samples + xfade if idx < 4 else fade_len + xfade
        s0 = max(0, start)
        s1 = min(total_len, start + dur)
        span = s1 - s0
        att = int(0.95 * SAMPLE_RATE)
        rel = int(1.05 * SAMPLE_RATE)

        ol = []
        or_ = []
        for ni, f in enumerate(notes):
            ol.append([ni * 0.83, TWO_PI * f * det_l1 / SAMPLE_RATE])
            ol.append([ni * 1.61 + 0.5, TWO_PI * f * det_l2 / SAMPLE_RATE])
            or_.append([ni * 1.19 + 0.9, TWO_PI * f * det_r1 / SAMPLE_RATE])
            or_.append([ni * 2.27 + 0.2, TWO_PI * f * det_r2 / SAMPLE_RATE])

        for k in range(span):
            if k < att:
                env = 0.5 - 0.5 * math.cos(math.pi * k / max(1, att))
            elif k > span - rel:
                env = 0.5 - 0.5 * math.cos(math.pi * (span - k) / max(1, rel))
            else:
                env = 1.0
            if idx == 0 and k < att:
                env = 0.88 + 0.12 * env

            sl = 0.0
            sr = 0.0
            for o in ol:
                ph = o[0]
                sl += warm_saw_tri(ph)
                o[0] = ph + o[1]
            for o in or_:
                ph = o[0]
                sr += warm_saw_tri(ph)
                o[0] = ph + o[1]
            gi = s0 + k
            pad_l[gi] += sl * 0.042 * env
            pad_r[gi] += sr * 0.042 * env

    lp_pl = Biquad()
    lp_pr = Biquad()
    for i in range(total_len):
        if i % 64 == 0:
            t = i / SAMPLE_RATE
            cut = 470.0 + 170.0 * math.sin(TWO_PI * t / 8.0)
            lp_pl.set_lowpass(cut, 0.85)
            lp_pr.set_lowpass(cut * 1.08, 0.85)
        pad_l[i] = lp_pl.process(pad_l[i])
        pad_r[i] = lp_pr.process(pad_r[i])

    # 2. Focused analog bass ostinato at 105 BPM (135..440 Hz LP envelope)
    bass_l = [0.0] * total_len
    bass_r = [0.0] * total_len
    bass_phase = 0.0
    bass_sub_phase = 0.0
    lp_b1 = Biquad()
    lp_b2 = Biquad()

    # Subtle rhythmic accent pattern across 14 eighth-notes per chord (7/4 pulse)
    accent = (1.0, 0.42, 0.72, 0.48, 0.88, 0.44, 0.78, 0.45, 0.84, 0.42, 0.68, 0.50, 0.80, 0.56)

    for e in range(total_eighths):
        t0 = e * eighth_sec
        s0 = int(t0 * SAMPLE_RATE)
        if s0 >= total_len:
            break
        dur_s = min(int(eighth_sec * 0.96 * SAMPLE_RATE), total_len - s0)
        root_hz, _ = chord_at_time(t0)
        # Subtle octave jump on select steps for Ben Prunty propulsion
        oct_mul = 2.0 if (e % 14 in (6, 12)) else 1.0
        freq = root_hz * oct_mul
        vel = accent[e % len(accent)]

        dp = TWO_PI * freq / SAMPLE_RATE
        dps = TWO_PI * (root_hz * 0.5) / SAMPLE_RATE
        inv_sr = 1.0 / SAMPLE_RATE

        for k in range(dur_s):
            tk = k * inv_sr
            # Smooth attack avoids clicks; short decay creates focused pulse
            amp_env = (1.0 - math.exp(-tk * 150.0)) * math.exp(-tk * 7.8) * vel
            flt_env = math.exp(-tk * 14.5) * vel
            if k % 16 == 0:
                cutoff = 135.0 + 305.0 * flt_env
                lp_b1.set_lowpass(cutoff, 1.35)
                lp_b2.set_lowpass(cutoff * 1.15, 0.75)

            osc = warm_saw_tri(bass_phase) * 0.65 + math.sin(bass_sub_phase) * 0.55
            bass_phase += dp
            bass_sub_phase += dps
            val = lp_b2.process(lp_b1.process(osc)) * amp_env * 0.34
            # Slight stereo width via tiny level tilt
            idx = s0 + k
            bass_l[idx] += val * 0.98
            bass_r[idx] += val * 1.02

    # 3. Three gentle spatialized sonar pings over 16s (low-mid, warm, zero piercing beep)
    sonar_l = [0.0] * total_len
    sonar_r = [0.0] * total_len
    pings = (
        (1.60, 659.25, -0.48, 0.085),
        (7.20, 587.33, 0.52, 0.075),
        (12.80, 698.46, -0.22, 0.070),
    )
    for t_ping, freq, pan, amp in pings:
        s0 = int(t_ping * SAMPLE_RATE)
        dur = int(1.35 * SAMPLE_RATE)
        gl = math.cos((pan + 1.0) * math.pi * 0.25) * amp
        gr = math.sin((pan + 1.0) * math.pi * 0.25) * amp
        inv_sr = 1.0 / SAMPLE_RATE
        for k in range(dur):
            idx = s0 + k
            if idx >= total_len:
                break
            tk = k * inv_sr
            env = (1.0 - math.exp(-tk * 110.0)) * math.exp(-tk * 3.2)
            # Soft sine + subtle second harmonic fading quickly
            val = (math.sin(TWO_PI * freq * tk) + 0.14 * math.sin(TWO_PI * freq * 2.0 * tk) * math.exp(-tk * 9.0)) * env
            sonar_l[idx] += val * gl
            sonar_r[idx] += val * gr

    sonar_l, sonar_r = make_ping_pong_delay(
        sonar_l,
        sonar_r,
        delay_l_sec=0.57,  # 1 beat at 105 BPM
        delay_r_sec=0.86,
        feedback=0.35,
        wet=0.45,
    )

    mix_l = [pad_l[i] + bass_l[i] + sonar_l[i] for i in range(total_len)]
    mix_r = [pad_r[i] + bass_r[i] + sonar_r[i] for i in range(total_len)]

    # Deep dark stereo reverb
    reverb = StereoSchroederReverb(feedback=0.83, damp=0.46, wet=0.42)
    wet_l, wet_r = reverb.process_buffers(mix_l, mix_r)

    loop_l, loop_r = circular_crossfade(wet_l, wet_r, loop_len, fade_len)
    norm_l, norm_r = clamp_stereo_normalize(loop_l, loop_r, peak_db=-3.0, drive=1.28)
    return write_wav_and_encode_ogg("music-crisis-loop.ogg", norm_l, norm_r, tmp_dir)


def render_ptt_open(tmp_dir: str) -> str:
    dur_sec = 0.14
    n = int(SAMPLE_RATE * dur_sec)
    l = [0.0] * n
    r = [0.0] * n
    rng = random.Random(201)
    bp = Biquad()
    bp.set_bandpass(1280.0, 1.05)  # ~500..2300 Hz analog radio hiss
    click_hp = Biquad()
    click_hp.set_bandpass(2100.0, 2.2)

    inv_sr = 1.0 / SAMPLE_RATE
    phase_body = 0.0
    phase_q = 0.0
    for i in range(n):
        t = i * inv_sr
        # Mechanical PTT button click (0..24ms)
        body_env = math.exp(-t * 145.0)
        f_body = 85.0 + 105.0 * math.exp(-t * 210.0)
        phase_body += TWO_PI * f_body * inv_sr
        click_body = math.sin(phase_body) * body_env * 0.65

        spring = click_hp.process(rng.uniform(-1.0, 1.0)) * math.exp(-t * 320.0) * 0.85

        # 65ms analog radio hiss starting right after switch engagement
        hiss = 0.0
        if t >= 0.012:
            th = t - 0.012
            if th < 0.072:
                env_h = min(1.0, th / 0.008) * math.exp(-th * 16.0)
                hiss = bp.process(rng.uniform(-1.0, 1.0)) * env_h * 0.42

        # Discreet Quindar micro-chirp (soft, filtered, non-piercing)
        chirp = 0.0
        if 0.022 <= t < 0.068:
            tq = t - 0.022
            env_q = math.sin(math.pi * (tq / 0.046))
            phase_q += TWO_PI * 1980.0 * inv_sr
            chirp = math.sin(phase_q) * env_q * 0.085

        sample = click_body + spring + hiss + chirp
        # Slight stereo air on hiss
        l[i] = sample + hiss * 0.08
        r[i] = sample - hiss * 0.08

    apply_edge_fades(l, r, 1.0, 8.0)
    l, r = clamp_stereo_normalize(l, r, peak_db=-1.5, drive=1.22)
    return write_wav_and_encode_ogg("sfx-ptt-open.ogg", l, r, tmp_dir)


def render_ptt_close(tmp_dir: str) -> str:
    dur_sec = 0.11
    n = int(SAMPLE_RATE * dur_sec)
    l = [0.0] * n
    r = [0.0] * n
    rng = random.Random(202)
    bp = Biquad()
    lp_rel = Biquad()
    lp_rel.set_bandpass(1350.0, 1.8)

    inv_sr = 1.0 / SAMPLE_RATE
    phase_rel = 0.0
    for i in range(n):
        t = i * inv_sr
        # 75ms descending radio squelch tail
        squelch = 0.0
        if t < 0.082:
            if i % 8 == 0:
                fc = 2100.0 * math.exp(-t * 16.0)
                bp.set_bandpass(max(450.0, fc), 1.35)
            env_s = min(1.0, t / 0.006) * math.exp(-t * 28.0)
            squelch = bp.process(rng.uniform(-1.0, 1.0)) * env_s * 0.45

        # Relay release micro-click around 68ms
        relay = 0.0
        if t >= 0.064:
            tr = t - 0.064
            env_r = math.exp(-tr * 260.0)
            phase_rel += TWO_PI * (145.0 * math.exp(-tr * 90.0) + 75.0) * inv_sr
            relay = math.sin(phase_rel) * env_r * 0.48 + lp_rel.process(rng.uniform(-1.0, 1.0)) * math.exp(-tr * 380.0) * 0.55

        l[i] = squelch * 1.05 + relay
        r[i] = squelch * 0.95 + relay

    apply_edge_fades(l, r, 1.0, 6.0)
    l, r = clamp_stereo_normalize(l, r, peak_db=-1.5, drive=1.2)
    return write_wav_and_encode_ogg("sfx-ptt-close.ogg", l, r, tmp_dir)


def render_machine_clack(tmp_dir: str) -> str:
    dur_sec = 0.24
    n = int(SAMPLE_RATE * dur_sec)
    l = [0.0] * n
    r = [0.0] * n
    rng = random.Random(303)
    bp = Biquad()
    metal_bp = Biquad()
    metal_bp.set_bandpass(620.0, 2.0)

    inv_sr = 1.0 / SAMPLE_RATE
    p_thud = 0.0
    p_m1 = 0.0
    p_m2 = 0.0
    p_m3 = 0.0
    for i in range(n):
        t = i * inv_sr
        # Heavy magnetic latch thud (140 -> 62 Hz)
        f_thud = 62.0 + 78.0 * math.exp(-t * 36.0)
        p_thud += TWO_PI * f_thud * inv_sr
        thud = (math.sin(p_thud) + 0.25 * math.sin(2.0 * p_thud)) * math.exp(-t * 24.0) * 0.95

        # Secondary latch snap (~36ms)
        snap = 0.0
        if t >= 0.032:
            ts = t - 0.032
            snap = math.sin(TWO_PI * (220.0 * ts)) * math.exp(-ts * 95.0) * 0.38

        # Damped metallic resonance
        p_m1 += TWO_PI * 310.0 * inv_sr
        p_m2 += TWO_PI * 472.0 * inv_sr
        p_m3 += TWO_PI * 735.0 * inv_sr
        metal = (
            math.sin(p_m1) * 0.42 * math.exp(-t * 28.0)
            + math.sin(p_m2) * 0.26 * math.exp(-t * 38.0)
            + math.sin(p_m3) * 0.16 * math.exp(-t * 52.0)
        ) * 0.45
        clack_noise = metal_bp.process(rng.uniform(-1.0, 1.0)) * math.exp(-t * 140.0) * 0.65

        # Short pneumatic puff ("pssht!")
        puff = 0.0
        if t >= 0.028:
            tp = t - 0.028
            if i % 8 == 0:
                fc = 520.0 + 1450.0 * math.exp(-tp * 19.0)
                bp.set_bandpass(fc, 1.55)
            env_p = min(1.0, tp / 0.014) * math.exp(-tp * 18.0)
            puff = bp.process(rng.uniform(-1.0, 1.0)) * env_p * 0.48

        l[i] = thud + snap + metal * 1.08 + clack_noise + puff * 0.92
        r[i] = thud + snap + metal * 0.92 + clack_noise + puff * 1.08

    apply_edge_fades(l, r, 1.0, 16.0)
    l, r = clamp_stereo_normalize(l, r, peak_db=-1.5, drive=1.35)
    return write_wav_and_encode_ogg("sfx-machine-clack.ogg", l, r, tmp_dir)


def render_launch(tmp_dir: str) -> str:
    dur_sec = 0.34
    n = int(SAMPLE_RATE * dur_sec)
    l = [0.0] * n
    r = [0.0] * n
    rng = random.Random(404)
    bp = Biquad()
    lp = Biquad()

    inv_sr = 1.0 / SAMPLE_RATE
    p_turb1 = 0.0
    p_turb2 = 0.0
    p_lever = 0.0
    for i in range(n):
        t = i * inv_sr
        # Console lever engagement (double tactile clack)
        p_lever += TWO_PI * (120.0 + 60.0 * math.exp(-t * 90.0)) * inv_sr
        lever = math.sin(p_lever) * math.exp(-t * 85.0) * 0.6
        if 0.032 <= t < 0.09:
            tl = t - 0.032
            lever += math.sin(TWO_PI * 340.0 * tl) * math.exp(-tl * 110.0) * 0.35

        # Smooth electromagnetic turbine spin-up
        prog = t / dur_sec
        freq = 165.0 + 385.0 * (prog ** 1.35)
        p_turb1 += TWO_PI * freq * inv_sr
        p_turb2 += TWO_PI * (freq * 1.505) * inv_sr
        if i % 8 == 0:
            lp.set_lowpass(480.0 + 1350.0 * prog, 0.9)
            bp.set_bandpass(420.0 + 1150.0 * prog, 1.4)

        env_t = math.sin(math.pi * min(1.0, prog)) ** 0.85
        turb = lp.process(math.sin(p_turb1) * 0.65 + warm_saw_tri(p_turb2) * 0.30) * env_t * 0.62
        whoosh = bp.process(rng.uniform(-1.0, 1.0)) * env_t * 0.32

        l[i] = lever + turb * 1.03 + whoosh * 0.88
        r[i] = lever + turb * 0.97 + whoosh * 1.12

    apply_edge_fades(l, r, 1.5, 24.0)
    l, r = clamp_stereo_normalize(l, r, peak_db=-1.5, drive=1.22)
    return write_wav_and_encode_ogg("sfx-launch.ogg", l, r, tmp_dir)


def render_bulkhead_seal(tmp_dir: str) -> str:
    dur_sec = 1.15
    n = int(SAMPLE_RATE * dur_sec)
    dry_l = [0.0] * n
    dry_r = [0.0] * n
    rng = random.Random(505)
    bp_air = Biquad()
    lp_bloom = Biquad()
    lp_bloom.set_lowpass(1850.0, 0.72)

    inv_sr = 1.0 / SAMPLE_RATE
    p_sub = 0.0
    # Warm Cmaj9 bloom triad
    bloom_notes = (
        (130.81, -0.25, 0.24),  # C3
        (196.00, 0.22, 0.19),   # G3
        (293.66, -0.45, 0.16),  # D4
        (329.63, 0.45, 0.17),   # E4
        (392.00, 0.10, 0.14),   # G4
    )
    bloom_phases = [0.0] * len(bloom_notes)

    steel_freqs = (118.0, 189.0, 276.0, 412.0)
    steel_phases = [0.0] * len(steel_freqs)

    for i in range(n):
        t = i * inv_sr
        # Heavy sub-bass bulkhead lock impact settling at 52 Hz
        f_sub = 52.0 + 62.0 * math.exp(-t * 22.0)
        p_sub += TWO_PI * f_sub * inv_sr
        sub_env = min(1.0, t / 0.005) * math.exp(-t * 4.4)
        sub = (math.sin(p_sub) + 0.22 * math.sin(2.0 * p_sub)) * sub_env * 0.92

        # Steel hull resonance
        steel = 0.0
        for si, sf in enumerate(steel_freqs):
            steel_phases[si] += TWO_PI * sf * inv_sr
            steel += math.sin(steel_phases[si]) * math.exp(-t * (6.8 + si * 2.1)) * (0.14 / (si + 1))

        # Pressurized pneumatic seal hiss (45ms .. 520ms)
        air = 0.0
        if t >= 0.04:
            ta = t - 0.04
            if i % 16 == 0:
                fc = 360.0 + 1350.0 * math.exp(-ta * 4.8)
                bp_air.set_bandpass(fc, 1.55)
            env_a = min(1.0, ta / 0.055) * math.exp(-ta * 5.2)
            air = bp_air.process(rng.uniform(-1.0, 1.0)) * env_a * 0.34

        # Warm stereo Cmaj9 harmonic bloom entering after impact
        bl_l = 0.0
        bl_r = 0.0
        if t >= 0.08:
            tb = t - 0.08
            env_b = (1.0 - math.exp(-tb * 7.5)) * math.exp(-tb * 1.95)
            for bi, (freq, pan, amp) in enumerate(bloom_notes):
                bloom_phases[bi] += TWO_PI * freq * inv_sr
                v = (math.sin(bloom_phases[bi]) + 0.16 * math.sin(2.0 * bloom_phases[bi])) * env_b * amp
                bl_l += v * math.cos((pan + 1.0) * math.pi * 0.25)
                bl_r += v * math.sin((pan + 1.0) * math.pi * 0.25)

        bl_sum_l = lp_bloom.process(bl_l)
        dry_l[i] = sub + steel * 1.04 + air * 0.92 + bl_sum_l
        dry_r[i] = sub + steel * 0.96 + air * 1.08 + bl_r

    reverb = StereoSchroederReverb(feedback=0.76, damp=0.42, wet=0.34)
    out_l, out_r = reverb.process_buffers(dry_l, dry_r)
    apply_edge_fades(out_l, out_r, 1.5, 45.0)
    out_l, out_r = clamp_stereo_normalize(out_l, out_r, peak_db=-1.5, drive=1.22)
    return write_wav_and_encode_ogg("sfx-bulkhead-seal.ogg", out_l, out_r, tmp_dir)


def render_short_circuit(tmp_dir: str) -> str:
    dur_sec = 0.44
    n = int(SAMPLE_RATE * dur_sec)
    l = [0.0] * n
    r = [0.0] * n
    rng = random.Random(606)
    bp_l = Biquad()
    bp_r = Biquad()
    lp_tx = Biquad()

    # Stereo electrical arc bursts (alternating L/R panning)
    bursts = (
        (0.004, 0.055, 2900.0, -0.65),
        (0.068, 0.045, 3600.0, 0.62),
        (0.125, 0.072, 2450.0, -0.35),
        (0.215, 0.048, 3200.0, 0.45),
    )

    inv_sr = 1.0 / SAMPLE_RATE
    p_tx = 0.0
    p_hum = 0.0
    for i in range(n):
        t = i * inv_sr
        arc_l = 0.0
        arc_r = 0.0
        for bt, bd, bf, bpan in bursts:
            if bt <= t < bt + bd:
                tb = t - bt
                # Sharp crackle modulation
                mod = 0.45 + 0.55 * abs(math.sin(TWO_PI * 190.0 * tb + bf))
                env = min(1.0, tb / 0.0025) * math.exp(-tb * 34.0) * mod
                if i % 8 == 0:
                    bp_l.set_bandpass(bf, 2.4)
                    bp_r.set_bandpass(bf * 1.08, 2.4)
                nl = bp_l.process(rng.uniform(-1.0, 1.0)) * env
                nr = bp_r.process(rng.uniform(-1.0, 1.0)) * env
                arc_l += nl * math.cos((bpan + 1.0) * math.pi * 0.25)
                arc_r += nr * math.sin((bpan + 1.0) * math.pi * 0.25)

        # Transformer power-down drop (155 -> 42 Hz)
        f_tx = 42.0 + 113.0 * math.exp(-t * 5.8)
        p_tx += TWO_PI * f_tx * inv_sr
        p_hum += TWO_PI * (60.0 * (1.0 - 0.35 * (t / dur_sec))) * inv_sr
        if i % 16 == 0:
            lp_tx.set_lowpass(620.0 * math.exp(-t * 3.8) + 120.0, 1.1)
        env_tx = min(1.0, t / 0.008) * math.exp(-t * 4.5)
        tx = lp_tx.process(warm_saw_tri(p_tx) * 0.72 + math.sin(p_hum) * 0.35) * env_tx * 0.85

        l[i] = tx + arc_l * 0.88
        r[i] = tx + arc_r * 0.88

    apply_edge_fades(l, r, 1.0, 22.0)
    l, r = clamp_stereo_normalize(l, r, peak_db=-1.5, drive=1.35)
    return write_wav_and_encode_ogg("sfx-short-circuit.ogg", l, r, tmp_dir)


def render_siren_rollback(tmp_dir: str) -> str:
    dur_sec = 0.88
    n = int(SAMPLE_RATE * dur_sec)
    dry_l = [0.0] * n
    dry_r = [0.0] * n
    rng = random.Random(707)
    lp_siren = Biquad()
    lp_siren.set_lowpass(1280.0, 0.9)  # Warm muffled industrial deck alarm (<1400 Hz)
    bp_dep = Biquad()

    inv_sr = 1.0 / SAMPLE_RATE
    pulse_dur = 0.23
    pulse_gap = 0.255
    p_s = 0.0
    for i in range(n):
        t = i * inv_sr
        siren = 0.0
        for pi in range(3):
            pt = pi * pulse_gap
            if pt <= t < pt + pulse_dur:
                tp = t - pt
                prog = tp / pulse_dur
                freq = 560.0 - 185.0 * prog
                p_s += TWO_PI * freq * inv_sr
                env = math.sin(math.pi * prog) ** 0.72
                raw = warm_saw_tri(p_s) * 0.58 + math.sin(p_s * 0.5) * 0.28
                siren = lp_siren.process(raw) * env * 0.78

        # Emergency depressurization hiss beneath alarm
        if i % 16 == 0:
            fc = 320.0 + 780.0 * math.exp(-t * 2.8)
            bp_dep.set_bandpass(fc, 1.15)
        env_d = min(1.0, t / 0.04) * math.exp(-t * 2.4)
        dep = bp_dep.process(rng.uniform(-1.0, 1.0)) * env_d * 0.30

        dry_l[i] = siren * 1.02 + dep * 0.90
        dry_r[i] = siren * 0.98 + dep * 1.10

    reverb = StereoSchroederReverb(feedback=0.68, damp=0.52, wet=0.26)
    out_l, out_r = reverb.process_buffers(dry_l, dry_r)
    apply_edge_fades(out_l, out_r, 2.0, 32.0)
    out_l, out_r = clamp_stereo_normalize(out_l, out_r, peak_db=-1.5, drive=1.24)
    return write_wav_and_encode_ogg("sfx-siren-rollback.ogg", out_l, out_r, tmp_dir)


def render_ui_click(tmp_dir: str) -> str:
    dur_sec = 0.055
    n = int(SAMPLE_RATE * dur_sec)
    l = [0.0] * n
    r = [0.0] * n
    rng = random.Random(808)
    bp_cap = Biquad()
    bp_cap.set_bandpass(1650.0, 1.8)
    lp_body = Biquad()
    lp_body.set_lowpass(950.0, 0.8)

    inv_sr = 1.0 / SAMPLE_RATE
    phase = 0.0
    for i in range(n):
        t = i * inv_sr
        # Crisp 4ms mechanical keycap transient + damped low-mid body (zero beep)
        att = min(1.0, t / 0.004)
        f_body = 115.0 + 165.0 * math.exp(-t * 170.0)
        phase += TWO_PI * f_body * inv_sr
        body = lp_body.process(math.sin(phase) + 0.25 * math.sin(2.0 * phase)) * att * math.exp(-t * 115.0) * 0.85

        cap_click = bp_cap.process(rng.uniform(-1.0, 1.0)) * att * math.exp(-t * 260.0) * 0.72
        # Subtle bottom-out micro-tick at 11ms
        bottom = 0.0
        if t >= 0.011:
            tb = t - 0.011
            bottom = math.sin(TWO_PI * 185.0 * tb) * math.exp(-tb * 240.0) * 0.28

        val = body + cap_click + bottom
        l[i] = val
        r[i] = val

    apply_edge_fades(l, r, 0.5, 5.0)
    l, r = clamp_stereo_normalize(l, r, peak_db=-1.5, drive=1.18)
    return write_wav_and_encode_ogg("sfx-ui-click.ogg", l, r, tmp_dir)


def main() -> None:
    check_libvorbis()
    os.makedirs(OUT_DIR, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="orbitsql_audio_") as tmp_dir:
        jobs = [
            ("music-calm-loop.ogg", render_calm_music),
            ("music-crisis-loop.ogg", render_crisis_music),
            ("sfx-ptt-open.ogg", render_ptt_open),
            ("sfx-ptt-close.ogg", render_ptt_close),
            ("sfx-machine-clack.ogg", render_machine_clack),
            ("sfx-launch.ogg", render_launch),
            ("sfx-bulkhead-seal.ogg", render_bulkhead_seal),
            ("sfx-short-circuit.ogg", render_short_circuit),
            ("sfx-siren-rollback.ogg", render_siren_rollback),
            ("sfx-ui-click.ogg", render_ui_click),
        ]
        for name, fn in jobs:
            print(f"Generating {name}...", flush=True)
            out_path = fn(tmp_dir)
            size_kb = os.path.getsize(out_path) / 1024.0
            print(f"  -> {out_path} ({size_kb:.1f} KiB)", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
