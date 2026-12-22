#!/usr/bin/env python3
"""
Reproducible Wave 1B Technical Art pipeline for OrbitSQL.

Builds and unifies:
  - public/assets/mako-operator-portrait.png  (256x256 pixel-art clustered to match Vance)
  - public/assets/mako-portrait-alert.png     (256x256 alert state: red/amber LEDs + rim-light)
  - public/assets/mako-portrait-victory.png   (256x256 victory state: emerald LEDs + rim-light)
  - public/assets/kronos-portrait-alert.png   (256x256 tactical alert lens/LEDs, metal intact)
  - public/assets/kronos-portrait-victory.png (256x256 nominal emerald lens/LEDs, metal intact)
  - public/assets/machine-gate-25d.png        (256x256 frontal 2.5D scanner gate, open belt gap)
  - public/assets/reactor-chamber-bg.jpg      (1344x756 Wave 4 Reactor Chamber background)

Requires: Python 3.14 stdlib + ImageMagick 7 (`magick` with RSVG support).
"""

from __future__ import annotations

import argparse
import colorsys
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "public" / "assets"
BACKUP_MAKO = Path("/tmp/mako-operator-portrait.orig.png")


def clamp_u8(val: float) -> int:
    if val <= 0.0:
        return 0
    if val >= 255.0:
        return 255
    return int(round(val))


def mix(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def run_magick(args: list[str], input_bytes: bytes | None = None) -> bytes:
    proc = subprocess.run(
        ["magick", *args],
        input=input_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=True,
    )
    return proc.stdout


def read_rgb(path: Path, width: int, height: int) -> bytearray:
    raw = run_magick(
        [
            str(path),
            "-filter",
            "Box",
            "-resize",
            f"{width}x{height}!",
            "-colorspace",
            "sRGB",
            "-alpha",
            "off",
            "-depth",
            "8",
            "rgb:-",
        ]
    )
    expected = width * height * 3
    if len(raw) != expected:
        raise RuntimeError(f"Expected {expected} RGB bytes for {path}, got {len(raw)}")
    return bytearray(raw)


def write_png_from_rgb(
    rgb: bytes | bytearray,
    src_w: int,
    src_h: int,
    out_path: Path,
    *,
    colors: int | None = None,
    sample_size: tuple[int, int] | None = None,
) -> None:
    cmd = [
        "-size",
        f"{src_w}x{src_h}",
        "-depth",
        "8",
        "rgb:-",
    ]
    if colors is not None:
        cmd.extend(["+dither", "-colors", str(colors)])
    if sample_size is not None:
        cmd.extend(["-sample", f"{sample_size[0]}x{sample_size[1]}!"])
    cmd.extend(["-strip", f"PNG24:{out_path}"])
    run_magick(cmd, input_bytes=bytes(rgb))


def compute_mako_masks(
    rgb: bytearray, w: int, h: int
) -> tuple[list[float], list[float], list[float], list[float]]:
    """
    Build soft masks for Mako (128x128):
      - skin_mask: protects skin tone from slate cooling / alert/victory tinting
      - bg_mask: dark low-saturation industrial background & shadows
      - lamp_mask: warm wall sconces/lamps in the background left/right
      - chest_led_mask: small emerald chest harness indicator LED
    """
    n = w * h
    skin_mask = [0.0] * n
    bg_mask = [0.0] * n
    lamp_mask = [0.0] * n
    chest_led_mask = [0.0] * n

    for y in range(h):
        for x in range(w):
            idx = y * w + x
            i = idx * 3
            r, g, b = rgb[i], rgb[i + 1], rgb[i + 2]
            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            hv, sv, vv = colorsys.rgb_to_hsv(rf, gf, bf)
            deg = hv * 360.0
            luma = 0.299 * r + 0.587 * g + 0.114 * b

            # Central face/neck region protection
            dx_f = (x - 67.0) / 28.0
            dy_f = (y - 54.0) / 36.0
            face_box = smoothstep(1.35, 0.72, math.hypot(dx_f, dy_f))
            is_skin_hue = 1.0 - smoothstep(10.0, 26.0, abs(deg - 24.0))
            is_skin_sat = smoothstep(0.18, 0.34, sv) * (1.0 - smoothstep(0.68, 0.85, sv))
            is_skin_val = smoothstep(0.28, 0.48, vv)
            skin = face_box * is_skin_hue * is_skin_sat * is_skin_val
            # Also exclude yellow headset saturation spike
            yellow_spike = smoothstep(34.0, 44.0, deg) * smoothstep(0.55, 0.75, sv)
            skin *= 1.0 - yellow_spike * 0.85
            skin_mask[idx] = skin

            # Background likelihood: outer flanks, upper ceiling, away from character silhouette
            # Rough torso/head silhouette envelope
            head_dist = math.hypot((x - 65.0) / 31.0, (y - 52.0) / 38.0)
            body_dist = math.hypot((x - 61.0) / 57.0, (y - 122.0) / 48.0)
            fg = max(
                smoothstep(1.18, 0.88, head_dist),
                smoothstep(1.08, 0.82, body_dist),
            )
            bg_pos = 1.0 - fg
            dark_low_sat = (1.0 - smoothstep(0.30, 0.55, sv)) * (1.0 - smoothstep(90.0, 145.0, luma))
            bg_mask[idx] = max(bg_pos * 0.92, dark_low_sat * (1.0 - skin) * 0.65)

            # Warm background sconces (left wall x<36, y in 42..76; right wall lamp x>95, y in 48..92)
            left_sconce = smoothstep(42.0, 18.0, x) * smoothstep(36.0, 50.0, y) * (1.0 - smoothstep(70.0, 82.0, y))
            right_lamp = smoothstep(92.0, 106.0, x) * smoothstep(42.0, 56.0, y) * (1.0 - smoothstep(82.0, 100.0, y))
            warm_glow = smoothstep(140.0, 210.0, r) * smoothstep(90.0, 165.0, g) * smoothstep(0.22, 0.48, sv)
            is_warm_hue = 1.0 - smoothstep(20.0, 38.0, abs(deg - 38.0))
            lamp_mask[idx] = max(left_sconce, right_lamp * 0.85) * warm_glow * is_warm_hue

            # Chest harness emerald LED (bottom right of buckle around x=78..94, y=108..122)
            chest_box = (
                smoothstep(74.0, 80.0, x)
                * (1.0 - smoothstep(92.0, 98.0, x))
                * smoothstep(106.0, 111.0, y)
                * (1.0 - smoothstep(121.0, 126.0, y))
            )
            cyan_green = smoothstep(0.22, 0.42, sv) * smoothstep(125.0, 150.0, deg) * (1.0 - smoothstep(185.0, 205.0, deg))
            chest_led_mask[idx] = chest_box * cyan_green

    return skin_mask, bg_mask, lamp_mask, chest_led_mask


def build_mako_portraits() -> None:
    """Unify Op. Mako into clustered pixel-art matching Vance + alert/victory variants."""
    src = ASSETS / "mako-operator-portrait.png"
    if not BACKUP_MAKO.exists():
        shutil.copy2(src, BACKUP_MAKO)
    source_path = BACKUP_MAKO

    w, h = 128, 128
    # Pre-cluster painterly texture with mean-shift at 256 then box-downsample to 128
    with tempfile.TemporaryDirectory(prefix="orbit_mako_") as td:
        tmp_pre = Path(td) / "mako_pre.png"
        run_magick(
            [
                str(source_path),
                "-mean-shift",
                "4x4+8%",
                "-filter",
                "Box",
                "-resize",
                f"{w}x{h}!",
                "-unsharp",
                "0x0.55+0.8+0.02",
                str(tmp_pre),
            ]
        )
        rgb = read_rgb(tmp_pre, w, h)

    skin_mask, bg_mask, lamp_mask, chest_led_mask = compute_mako_masks(rgb, w, h)

    # Step 1: Cool background and shadows toward Vance's cool dark slate (#16202c)
    base_rgb = bytearray(len(rgb))
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            i = idx * 3
            r, g, b = float(rgb[i]), float(rgb[i + 1]), float(rgb[i + 2])
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            skin = skin_mask[idx]
            bgm = bg_mask[idx]
            lamp = lamp_mask[idx]
            led = chest_led_mask[idx]

            # Detect dark neutral / rusty background shadows & cool them strongly
            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            hv, sv, vv = colorsys.rgb_to_hsv(rf, gf, bf)
            deg = hv * 360.0

            # Warm rust tint suppression on background steel & dark harness browns
            is_yellow_headset = (
                smoothstep(32.0, 42.0, deg)
                * (1.0 - smoothstep(54.0, 66.0, deg))
                * smoothstep(0.48, 0.68, sv)
                * (1.0 - bgm * 0.7)
            )
            protect = max(skin * 0.95, is_yellow_headset * 0.92, lamp * 0.85, led)

            # Pull background luminance gently into cool #16202c (22, 32, 44) scale
            if bgm > 0.05 and protect < 0.85:
                t_cool = bgm * (1.0 - protect) * 0.78
                target_r = luma * 0.64 + 4.0
                target_g = luma * 0.84 + 9.0
                target_b = luma * 1.12 + 15.0
                r = mix(r, target_r, t_cool)
                g = mix(g, target_g, t_cool)
                b = mix(b, target_b, t_cool)

            # Cool deep shadows globally (jacket, dark hair, steel) to match Vance's ink tone
            shadow_w = (1.0 - smoothstep(30.0, 95.0, luma)) * (1.0 - protect)
            if shadow_w > 0.0:
                t_sh = shadow_w * 0.52
                r = mix(r, luma * 0.72 + 2.0, t_sh)
                g = mix(g, luma * 0.90 + 6.0, t_sh)
                b = mix(b, luma * 1.14 + 12.0, t_sh)

            # Darken muddy mid-background pipes slightly so portrait pops cleanly
            if bgm > 0.45 and lamp < 0.25 and luma < 110.0:
                dim = 1.0 - (bgm - 0.45) * 0.34
                r *= dim
                g *= dim
                b *= dim

            # Very gentle skin tone cleanup (reduce heavy red-orange muddiness slightly)
            if skin > 0.2:
                r = mix(r, r * 1.02, skin * 0.3)
                g = mix(g, g * 1.03, skin * 0.3)
                b = mix(b, b * 1.08, skin * 0.3)

            # Boost deep outline pixels slightly to crisp dark slate #0f161f
            if luma < 24.0 and skin < 0.2:
                r = mix(r, 14.0, 0.55)
                g = mix(g, 20.0, 0.55)
                b = mix(b, 28.0, 0.55)

            base_rgb[i] = clamp_u8(r)
            base_rgb[i + 1] = clamp_u8(g)
            base_rgb[i + 2] = clamp_u8(b)

    # Quantize base once at 128x128 (36 crisp clusters matching Vance, zero noisy dithering)
    with tempfile.TemporaryDirectory(prefix="orbit_mako_q_") as td:
        tmp_base = Path(td) / "base128.png"
        write_png_from_rgb(base_rgb, w, h, tmp_base, colors=36)
        q_rgb = read_rgb(tmp_base, w, h)

    # Write final default Mako portrait (nearest-neighbor 256x256)
    write_png_from_rgb(
        q_rgb,
        w,
        h,
        ASSETS / "mako-operator-portrait.png",
        colors=36,
        sample_size=(256, 256),
    )

    # Compute tight 1-2px outer silhouette rim map for clean alert/victory lighting
    def compute_rim_map(rgb_buf: bytearray, bgm_arr: list[float], skin_arr: list[float]) -> list[float]:
        rim = [0.0] * (w * h)
        luma_map = [0.0] * (w * h)
        for idx in range(w * h):
            i = idx * 3
            luma_map[idx] = 0.299 * rgb_buf[i] + 0.587 * rgb_buf[i + 1] + 0.114 * rgb_buf[i + 2]

        # Build clean foreground binary mask from silhouette geometry + brightness
        fg_bin = [0] * (w * h)
        for y in range(h):
            for x in range(w):
                idx = y * w + x
                if bgm_arr[idx] < 0.48:
                    fg_bin[idx] = 1

        for y in range(2, h - 2):
            for x in range(2, w - 2):
                idx = y * w + x
                if fg_bin[idx] == 0 or skin_arr[idx] > 0.18:
                    continue
                # Require direct adjacency to background within 2px horizontally (clean crisp rim, no speckles)
                right_adj = (fg_bin[idx + 1] == 0) or (fg_bin[idx + 2] == 0 and x > 68)
                left_adj = (fg_bin[idx - 1] == 0 and x < 38 and 34 <= y <= 78)
                top_adj = (fg_bin[idx - w] == 0 and y < 34)
                if not (right_adj or left_adj or top_adj):
                    continue
                if luma_map[idx] < 20.0:
                    continue
                # Exclude yellow/orange right shoulder harness stripe interior from getting noisy specks
                r, g, b = rgb_buf[idx * 3], rgb_buf[idx * 3 + 1], rgb_buf[idx * 3 + 2]
                if r > 120 and g > 85 and b < 55 and y > 82:
                    continue
                # Slightly stronger right rim (matches Vance alert/victory portraits)
                if fg_bin[idx + 1] == 0 or fg_bin[idx - 1] == 0:
                    rim[idx] = 0.90
                else:
                    rim[idx] = 0.55
        return rim

    rim_map = compute_rim_map(q_rgb, bg_mask, skin_mask)

    # Subtle architectural LED pips on background walls (clean single pixels + restrained soft halo)
    def add_wall_leds(buf: bytearray, color_hi: tuple[int, int, int], color_glow: tuple[int, int, int]) -> None:
        led_spots = [
            # Right ceiling/wall status pips (mirroring Vance's clean instrument LEDs)
            (113, 54, 1.0),
            (108, 30, 0.9),
            (119, 21, 0.8),
            (19, 14, 0.9),
            (29, 26, 0.8),
        ]
        for y in range(h):
            for x in range(w):
                idx = y * w + x
                if bg_mask[idx] < 0.35 or skin_mask[idx] > 0.05:
                    continue
                i = idx * 3
                for lx, ly, rad in led_spots:
                    d = math.hypot(x - lx, y - ly)
                    if d <= rad:
                        buf[i] = clamp_u8(mix(buf[i], color_hi[0], 0.92))
                        buf[i + 1] = clamp_u8(mix(buf[i + 1], color_hi[1], 0.92))
                        buf[i + 2] = clamp_u8(mix(buf[i + 2], color_hi[2], 0.92))
                    elif d <= rad * 3.0 and bg_mask[idx] > 0.35:
                        fall = (1.0 - d / (rad * 3.0)) ** 2 * 0.28
                        buf[i] = clamp_u8(mix(buf[i], color_glow[0], fall))
                        buf[i + 1] = clamp_u8(mix(buf[i + 1], color_glow[1], fall))
                        buf[i + 2] = clamp_u8(mix(buf[i + 2], color_glow[2], fall))

    # Step 2: Alert variant (emergency crimson/red LEDs + subtle warm rim-light, natural skin)
    alert_rgb = bytearray(q_rgb)
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            i = idx * 3
            r, g, b = float(alert_rgb[i]), float(alert_rgb[i + 1]), float(alert_rgb[i + 2])
            skin = skin_mask[idx]
            bgm = bg_mask[idx]
            lamp = lamp_mask[idx]
            led = chest_led_mask[idx]
            rim = rim_map[idx]

            # Subtle emergency crimson ambient bounce in dark background
            if bgm > 0.34 and skin < 0.12:
                wash = bgm * 0.22 * (0.45 + 0.55 * smoothstep(26.0, 92.0, y))
                r = mix(r, min(255.0, r * 1.40 + 30.0), wash)
                g = mix(g, g * 0.62 + 2.0, wash)
                b = mix(b, b * 0.58 + 3.0, wash)

            # Background sconces -> crisp tactical crimson-red alert beacons (preserving lamp glass highlight)
            if lamp > 0.18:
                luma_l = 0.299 * r + 0.587 * g + 0.114 * b
                lt = min(1.0, (lamp - 0.18) * 1.25)
                if luma_l > 165.0:
                    r = mix(r, 255.0, lt * 0.9)
                    g = mix(g, 118.0, lt * 0.85)
                    b = mix(b, 86.0, lt * 0.85)
                else:
                    r = mix(r, 226.0, lt * 0.85)
                    g = mix(g, 56.0, lt * 0.85)
                    b = mix(b, 52.0, lt * 0.85)

            # Chest LED -> tactical crimson/amber alert
            if led > 0.15:
                r = mix(r, 248.0, led * 0.95)
                g = mix(g, 78.0, led * 0.95)
                b = mix(b, 74.0, led * 0.95)

            # Clean crimson rim-light along outer hair, headset & collar edges (distinct from yellow headset)
            if rim > 0.25 and skin < 0.15:
                rt = min(0.68, rim * 0.58)
                r = mix(r, 240.0, rt)
                g = mix(g, 78.0, rt)
                b = mix(b, 72.0, rt)

            alert_rgb[i] = clamp_u8(r)
            alert_rgb[i + 1] = clamp_u8(g)
            alert_rgb[i + 2] = clamp_u8(b)

    add_wall_leds(alert_rgb, (255, 92, 80), (210, 42, 42))
    write_png_from_rgb(
        alert_rgb,
        w,
        h,
        ASSETS / "mako-portrait-alert.png",
        colors=40,
        sample_size=(256, 256),
    )

    # Step 3: Victory variant (stabilized emerald #2dd4a0 LEDs + clean subtle emerald rim-light)
    vic_rgb = bytearray(q_rgb)
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            i = idx * 3
            r, g, b = float(vic_rgb[i]), float(vic_rgb[i + 1]), float(vic_rgb[i + 2])
            skin = skin_mask[idx]
            bgm = bg_mask[idx]
            lamp = lamp_mask[idx]
            led = chest_led_mask[idx]
            rim = rim_map[idx]

            # Subtle emerald ambient bounce on dark background
            if bgm > 0.34 and skin < 0.12:
                wash = bgm * 0.20
                r = mix(r, r * 0.62 + 2.0, wash)
                g = mix(g, min(255.0, g * 1.18 + 18.0), wash)
                b = mix(b, min(255.0, b * 1.05 + 14.0), wash)

            # Background sconces -> crisp stabilized emerald #2dd4a0 (preserving lamp glass core)
            if lamp > 0.18:
                luma_l = 0.299 * r + 0.587 * g + 0.114 * b
                lt = min(1.0, (lamp - 0.18) * 1.25)
                if luma_l > 165.0:
                    r = mix(r, 152.0, lt * 0.85)
                    g = mix(g, 248.0, lt * 0.92)
                    b = mix(b, 212.0, lt * 0.88)
                else:
                    r = mix(r, 42.0, lt * 0.82)
                    g = mix(g, 206.0, lt * 0.88)
                    b = mix(b, 156.0, lt * 0.85)

            # Chest LED -> bright stabilized emerald
            if led > 0.15:
                r = mix(r, 120.0, led * 0.92)
                g = mix(g, 244.0, led * 0.96)
                b = mix(b, 198.0, led * 0.96)

            # Clean emerald rim-light strictly along outer silhouette edges (avoiding face/jaw skin)
            if rim > 0.25 and skin < 0.15:
                rt = min(0.64, rim * 0.54)
                r = mix(r, 52.0, rt)
                g = mix(g, 220.0, rt)
                b = mix(b, 168.0, rt)

            vic_rgb[i] = clamp_u8(r)
            vic_rgb[i + 1] = clamp_u8(g)
            vic_rgb[i + 2] = clamp_u8(b)

    add_wall_leds(vic_rgb, (124, 245, 202), (45, 196, 148))
    write_png_from_rgb(
        vic_rgb,
        w,
        h,
        ASSETS / "mako-portrait-victory.png",
        colors=40,
        sample_size=(256, 256),
    )


def remap_kronos_palette(mode: str) -> bytearray:
    """
    Selectively remap ONLY cyan lens/LED pixels in kronos-ai-portrait.png
    while keeping the neutral metallic chassis completely untouched.
    """
    src = ASSETS / "kronos-ai-portrait.png"
    w, h = 256, 256
    rgb = read_rgb(src, w, h)
    out = bytearray(len(rgb))

    cx, cy = 128.0, 128.0

    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 3
            r, g, b = float(rgb[i]), float(rgb[i + 1]), float(rgb[i + 2])
            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            hv, sv, vv = colorsys.rgb_to_hsv(rf, gf, bf)
            deg = hv * 360.0

            # Cyan dominance score (high for cyan lens/LEDs, ~0 for neutral metal)
            cyan_delta = ((g + b) * 0.5 - r) / 255.0
            dist = math.hypot(x - cx, y - cy)
            in_lens = 1.0 - smoothstep(48.0, 74.0, dist)

            # Hue gate centered on cyan (180..208 deg)
            hue_w = 1.0 - smoothstep(14.0, 32.0, abs(deg - 190.0))

            # Strong LED / lens cyan pixels anywhere (including side strips & tiny dots)
            sat_led = smoothstep(0.26, 0.48, sv) * smoothstep(0.08, 0.20, cyan_delta) * hue_w
            # Inner lens bright core & cyan bounce inside octagonal bezel
            core_lens = in_lens * smoothstep(0.14, 0.34, sv) * smoothstep(0.06, 0.16, cyan_delta) * (
                1.0 - smoothstep(20.0, 42.0, abs(deg - 194.0))
            )
            # White-hot center dot right inside pupil
            hot_core = (1.0 - smoothstep(6.0, 26.0, dist)) * smoothstep(0.65, 0.88, vv) * smoothstep(0.05, 0.16, cyan_delta)

            mask = max(sat_led, core_lens, hot_core)

            if mask > 0.01:
                luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
                # Preserve exact glow hierarchy from dark cavity -> saturated ring -> bright core
                if mode == "alert":
                    # Tactical red/amber gradient (#f05d5e / #f5a524 / warm white core)
                    if luma < 0.45:
                        t = luma / 0.45
                        tr = mix(38.0, 224.0, t)
                        tg = mix(10.0, 56.0, t)
                        tb = mix(12.0, 52.0, t)
                    elif luma < 0.78:
                        t = (luma - 0.45) / 0.33
                        tr = mix(224.0, 248.0, t)
                        tg = mix(56.0, 148.0, t)
                        tb = mix(52.0, 52.0, t)
                    else:
                        t = (luma - 0.78) / 0.22
                        tr = mix(248.0, 255.0, t)
                        tg = mix(148.0, 232.0, t)
                        tb = mix(52.0, 168.0, t)
                else:
                    # Nominal emerald gradient (#2dd4a0 / #7bf2cb / crisp mint core)
                    if luma < 0.45:
                        t = luma / 0.45
                        tr = mix(8.0, 28.0, t)
                        tg = mix(36.0, 178.0, t)
                        tb = mix(28.0, 134.0, t)
                    elif luma < 0.78:
                        t = (luma - 0.45) / 0.33
                        tr = mix(28.0, 92.0, t)
                        tg = mix(178.0, 236.0, t)
                        tb = mix(134.0, 186.0, t)
                    else:
                        t = (luma - 0.78) / 0.22
                        tr = mix(92.0, 214.0, t)
                        tg = mix(236.0, 255.0, t)
                        tb = mix(186.0, 238.0, t)

                r = mix(r, tr, mask)
                g = mix(g, tg, mask)
                b = mix(b, tb, mask)

            out[i] = clamp_u8(r)
            out[i + 1] = clamp_u8(g)
            out[i + 2] = clamp_u8(b)

    return out


def build_kronos_portraits() -> None:
    w, h = 256, 256
    alert_rgb = remap_kronos_palette("alert")
    write_png_from_rgb(alert_rgb, w, h, ASSETS / "kronos-portrait-alert.png")

    vic_rgb = remap_kronos_palette("victory")
    write_png_from_rgb(vic_rgb, w, h, ASSETS / "kronos-portrait-victory.png")


def build_machine_gate_25d() -> None:
    """
    Build a frontal 2.5D (3/4 top-down) industrial scanner gate PNG (256x256, transparent).
    Geometry strictly keeps y = 114..186 (x = 0..256) completely transparent so the
    horizontal conveyor belt and capsules pass cleanly through the corridor.
    """
    # Designed on a 128x128 pixel-art grid, then rasterized crisp -> quantized -> -sample 256x256!
    # Coordinate mapping: 1 SVG unit = 2 final pixels.
    #   Upper gantry tower: y = 8..56   -> final y = 16..112
    #   CLEAR BELT GAP:     y = 57..93  -> final y = 114..186 (100% alpha=0!)
    #   Lower frontal curb: y = 94..122 -> final y = 188..244
    svg = """<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" shape-rendering="crispEdges">
  <defs>
    <pattern id="haz" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#18202b"/>
      <rect width="4" height="8" fill="#f5a524"/>
    </pattern>
    <linearGradient id="steelTop" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#5d7794"/>
      <stop offset="50%" stop-color="#43576e"/>
      <stop offset="100%" stop-color="#2c3b4d"/>
    </linearGradient>
    <linearGradient id="steelFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#3b4f66"/>
      <stop offset="55%" stop-color="#263445"/>
      <stop offset="100%" stop-color="#17202c"/>
    </linearGradient>
    <linearGradient id="steelDark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#263445"/>
      <stop offset="100%" stop-color="#121923"/>
    </linearGradient>
    <linearGradient id="copperV" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6b3d1c"/>
      <stop offset="40%" stop-color="#d48844"/>
      <stop offset="68%" stop-color="#b86f32"/>
      <stop offset="100%" stop-color="#5b3316"/>
    </linearGradient>
    <linearGradient id="copperH" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#e09850"/>
      <stop offset="45%" stop-color="#b86f32"/>
      <stop offset="100%" stop-color="#5b3316"/>
    </linearGradient>
    <clipPath id="hazTopClip">
      <rect x="27" y="47" width="74" height="4"/>
    </clipPath>
    <clipPath id="hazBotClip">
      <rect x="27" y="99" width="74" height="4"/>
    </clipPath>
    <clipPath id="hazLeftWing">
      <rect x="19" y="42" width="6" height="9"/>
    </clipPath>
    <clipPath id="hazRightWing">
      <rect x="103" y="42" width="6" height="9"/>
    </clipPath>
  </defs>

  <!-- ==================== UPPER GANTRY TOWER (y = 8..56) ==================== -->
  <g id="upper-tower">
    <!-- Main armored housing outer silhouette -->
    <polygon points="18,29 24,22 104,22 110,29 110,54 103,54 100,56 28,56 25,54 18,54" fill="#0d131b"/>
    <!-- Rear shoulder buttresses -->
    <rect x="19" y="30" width="9" height="23" fill="url(#steelDark)"/>
    <rect x="20" y="31" width="7" height="10" fill="#3b4f66"/>
    <rect x="21" y="32" width="5" height="2" fill="#5d7794"/>
    <rect x="100" y="30" width="9" height="23" fill="url(#steelDark)"/>
    <rect x="101" y="31" width="7" height="10" fill="#3b4f66"/>
    <rect x="102" y="32" width="5" height="2" fill="#5d7794"/>

    <!-- Main upper armored beam top deck (3/4 top face) -->
    <polygon points="25,23 103,23 105,36 23,36" fill="url(#steelTop)"/>
    <!-- Top bevel highlight -->
    <rect x="26" y="24" width="76" height="2" fill="#7089a3"/>
    <!-- Panel seams on top deck -->
    <rect x="42" y="23" width="1" height="13" fill="#18222e"/>
    <rect x="85" y="23" width="1" height="13" fill="#18222e"/>
    <!-- Recessed vents on left/right top deck -->
    <rect x="30" y="27" width="9" height="6" fill="#121923"/>
    <rect x="31" y="28" width="7" height="1" fill="#3b4f66"/>
    <rect x="31" y="30" width="7" height="1" fill="#3b4f66"/>
    <rect x="31" y="32" width="7" height="1" fill="#263445"/>
    <rect x="89" y="27" width="9" height="6" fill="#121923"/>
    <rect x="90" y="28" width="7" height="1" fill="#3b4f66"/>
    <rect x="90" y="30" width="7" height="1" fill="#3b4f66"/>
    <rect x="90" y="32" width="7" height="1" fill="#263445"/>

    <!-- Copper feeder pipes flanking turret on top deck -->
    <rect x="40" y="16" width="8" height="3" fill="#0d131b"/>
    <rect x="41" y="17" width="7" height="2" fill="url(#copperH)"/>
    <rect x="39" y="17" width="3" height="10" fill="#0d131b"/>
    <rect x="40" y="18" width="2" height="8" fill="url(#copperV)"/>

    <rect x="80" y="16" width="8" height="3" fill="#0d131b"/>
    <rect x="80" y="17" width="7" height="2" fill="url(#copperH)"/>
    <rect x="86" y="17" width="3" height="10" fill="#0d131b"/>
    <rect x="86" y="18" width="2" height="8" fill="url(#copperV)"/>

    <!-- Front vertical face of upper beam (2.5D depth) -->
    <rect x="24" y="36" width="80" height="17" fill="url(#steelFront)"/>
    <rect x="24" y="36" width="80" height="1" fill="#637d99"/>
    <rect x="24" y="45" width="80" height="1" fill="#121923"/>

    <!-- Side buttress hazard trims -->
    <rect x="19" y="42" width="6" height="9" fill="#121923"/>
    <g clip-path="url(#hazLeftWing)">
      <rect x="19" y="42" width="6" height="9" fill="url(#haz)"/>
    </g>
    <rect x="103" y="42" width="6" height="9" fill="#121923"/>
    <g clip-path="url(#hazRightWing)">
      <rect x="103" y="42" width="6" height="9" fill="url(#haz)"/>
    </g>

    <!-- Front armor ribs & vertical ventilation louvers -->
    <rect x="28" y="38" width="12" height="6" fill="#121923"/>
    <rect x="29" y="39" width="10" height="1" fill="#3b4f66"/>
    <rect x="29" y="41" width="10" height="1" fill="#3b4f66"/>
    <rect x="29" y="43" width="10" height="1" fill="#263445"/>
    <rect x="88" y="38" width="12" height="6" fill="#121923"/>
    <rect x="89" y="39" width="10" height="1" fill="#3b4f66"/>
    <rect x="89" y="41" width="10" height="1" fill="#3b4f66"/>
    <rect x="89" y="43" width="10" height="1" fill="#263445"/>

    <!-- Front copper clamps -->
    <rect x="44" y="37" width="4" height="8" fill="#0d131b"/>
    <rect x="45" y="38" width="2" height="6" fill="url(#copperV)"/>
    <rect x="80" y="37" width="4" height="8" fill="#0d131b"/>
    <rect x="81" y="38" width="2" height="6" fill="url(#copperV)"/>

    <!-- Lower inner hazard stripe lip facing conveyor corridor -->
    <rect x="26" y="46" width="76" height="6" fill="#121923"/>
    <g clip-path="url(#hazTopClip)">
      <rect x="27" y="47" width="74" height="4" fill="url(#haz)"/>
    </g>
    <!-- Dark recess lip + downward laser emitter nozzles (ending strictly at y=56 -> 112px!) -->
    <rect x="26" y="52" width="76" height="2" fill="#0d131b"/>
    <!-- Left emitter nozzle -->
    <rect x="47" y="51" width="8" height="5" fill="#0d131b"/>
    <rect x="48" y="51" width="6" height="3" fill="#3b4f66"/>
    <rect x="49" y="54" width="4" height="1" fill="#2dd4a0"/>
    <rect x="50" y="54" width="2" height="1" fill="#8df7d4"/>
    <!-- Central wide scanner optic bar -->
    <rect x="57" y="50" width="14" height="6" fill="#0d131b"/>
    <rect x="58" y="51" width="12" height="3" fill="#263445"/>
    <rect x="59" y="54" width="10" height="1" fill="#176e56"/>
    <rect x="60" y="54" width="8" height="1" fill="#2dd4a0"/>
    <rect x="62" y="54" width="4" height="1" fill="#9cfce0"/>
    <!-- Right emitter nozzle -->
    <rect x="73" y="51" width="8" height="5" fill="#0d131b"/>
    <rect x="74" y="51" width="6" height="3" fill="#3b4f66"/>
    <rect x="75" y="54" width="4" height="1" fill="#2dd4a0"/>
    <rect x="76" y="54" width="2" height="1" fill="#8df7d4"/>

    <!-- Subtle rivets & weathering dots on upper beam -->
    <g fill="#121923">
      <rect x="26" y="26" width="1" height="1"/>
      <rect x="26" y="34" width="1" height="1"/>
      <rect x="101" y="26" width="1" height="1"/>
      <rect x="101" y="34" width="1" height="1"/>
      <rect x="45" y="26" width="1" height="1"/>
      <rect x="82" y="26" width="1" height="1"/>
      <rect x="26" y="39" width="1" height="1"/>
      <rect x="101" y="39" width="1" height="1"/>
    </g>
    <g fill="#6d87a3">
      <rect x="27" y="25" width="1" height="1"/>
      <rect x="100" y="25" width="1" height="1"/>
      <rect x="41" y="38" width="1" height="1"/>
      <rect x="86" y="38" width="1" height="1"/>
    </g>
    <!-- Small weathering patina flecks matching silo/core -->
    <g fill="#6d4c32">
      <rect x="33" y="24" width="2" height="1"/>
      <rect x="93" y="34" width="2" height="1"/>
      <rect x="21" y="38" width="2" height="1"/>
      <rect x="105" y="36" width="2" height="1"/>
    </g>

    <!-- Corner clearance LEDs on upper beam -->
    <rect x="22" y="40" width="2" height="2" fill="#f5a524"/>
    <rect x="104" y="40" width="2" height="2" fill="#f5a524"/>
    <rect x="52" y="40" width="2" height="2" fill="#2dd4a0"/>
    <rect x="74" y="40" width="2" height="2" fill="#2dd4a0"/>

    <!-- CENTRAL LASER SCANNER TURRET (y = 8..31) -->
    <polygon points="48,12 52,8 76,8 80,12 80,30 75,33 53,33 48,30" fill="#0d131b"/>
    <!-- Turret top cap -->
    <polygon points="52,9 76,9 78,19 50,19" fill="url(#steelTop)"/>
    <rect x="53" y="10" width="22" height="2" fill="#7c96b2"/>
    <rect x="56" y="12" width="16" height="5" fill="#3b4f66"/>
    <rect x="57" y="13" width="14" height="1" fill="#5d7794"/>
    <!-- Turret side cheeks & cooling vents -->
    <rect x="49" y="14" width="5" height="15" fill="#263445"/>
    <rect x="50" y="16" width="3" height="1" fill="#121923"/>
    <rect x="50" y="18" width="3" height="1" fill="#121923"/>
    <rect x="50" y="20" width="3" height="1" fill="#121923"/>
    <rect x="74" y="14" width="5" height="15" fill="#263445"/>
    <rect x="75" y="16" width="3" height="1" fill="#121923"/>
    <rect x="75" y="18" width="3" height="1" fill="#121923"/>
    <rect x="75" y="20" width="3" height="1" fill="#121923"/>
    <!-- Turret front face -->
    <rect x="54" y="19" width="20" height="13" fill="url(#steelFront)"/>
    <rect x="54" y="19" width="20" height="1" fill="#6f89a3"/>
    <!-- Turret copper trim ring -->
    <rect x="55" y="30" width="18" height="2" fill="url(#copperH)"/>
    <!-- Turret central emerald scanner lens housing (round octagonal optic) -->
    <rect x="59" y="21" width="10" height="8" fill="#121923"/>
    <rect x="60" y="20" width="8" height="10" fill="#121923"/>
    <rect x="60" y="22" width="8" height="6" fill="#263445"/>
    <rect x="61" y="21" width="6" height="8" fill="#263445"/>
    <rect x="61" y="23" width="6" height="4" fill="#145947"/>
    <rect x="62" y="22" width="4" height="6" fill="#145947"/>
    <rect x="62" y="23" width="4" height="4" fill="#2dd4a0"/>
    <rect x="63" y="24" width="2" height="2" fill="#8df7d4"/>
    <rect x="62" y="23" width="1" height="1" fill="#e6fff6"/>
    <!-- Twin amber indicator LEDs flanking turret lens -->
    <rect x="55" y="23" width="2" height="2" fill="#f5a524"/>
    <rect x="55" y="26" width="2" height="1" fill="#2dd4a0"/>
    <rect x="71" y="23" width="2" height="2" fill="#f5a524"/>
    <rect x="71" y="26" width="2" height="1" fill="#2dd4a0"/>
    <!-- Turret bolts -->
    <rect x="54" y="11" width="1" height="1" fill="#121923"/>
    <rect x="73" y="11" width="1" height="1" fill="#121923"/>
    <rect x="54" y="17" width="1" height="1" fill="#121923"/>
    <rect x="73" y="17" width="1" height="1" fill="#121923"/>
  </g>

  <!-- ==================== CLEAR CONVEYOR GAP: y = 57..93 (final y = 114..186) ==================== -->

  <!-- ==================== LOWER FRONTAL BASE / CURB (y = 94..122) ==================== -->
  <g id="lower-curb">
    <!-- Outer silhouette -->
    <polygon points="18,97 25,95 28,94 100,94 103,95 110,97 110,120 104,122 24,122 18,120" fill="#0d131b"/>

    <!-- Upward-facing laser receiver pads aligned directly with upper emitters (starting at y=94 -> 188px) -->
    <!-- Left receiver -->
    <rect x="47" y="94" width="8" height="4" fill="#0d131b"/>
    <rect x="48" y="95" width="6" height="3" fill="#3b4f66"/>
    <rect x="49" y="95" width="4" height="1" fill="#2dd4a0"/>
    <rect x="50" y="95" width="2" height="1" fill="#9cfce0"/>
    <!-- Center wide receiver bar -->
    <rect x="57" y="94" width="14" height="4" fill="#0d131b"/>
    <rect x="58" y="95" width="12" height="3" fill="#263445"/>
    <rect x="59" y="95" width="10" height="1" fill="#176e56"/>
    <rect x="60" y="95" width="8" height="1" fill="#2dd4a0"/>
    <rect x="62" y="95" width="4" height="1" fill="#9cfce0"/>
    <!-- Right receiver -->
    <rect x="73" y="94" width="8" height="4" fill="#0d131b"/>
    <rect x="74" y="95" width="6" height="3" fill="#3b4f66"/>
    <rect x="75" y="95" width="4" height="1" fill="#2dd4a0"/>
    <rect x="76" y="95" width="2" height="1" fill="#9cfce0"/>

    <!-- Top horizontal bevel ledge of lower curb -->
    <rect x="20" y="97" width="88" height="8" fill="url(#steelTop)"/>
    <rect x="21" y="97" width="86" height="1" fill="#7089a3"/>
    <!-- Inner hazard stripe strip facing conveyor -->
    <rect x="26" y="98" width="76" height="6" fill="#121923"/>
    <g clip-path="url(#hazBotClip)">
      <rect x="27" y="99" width="74" height="4" fill="url(#haz)"/>
    </g>

    <!-- Front vertical armored face (shows chunky 2.5D depth) -->
    <rect x="19" y="105" width="90" height="15" fill="url(#steelFront)"/>
    <rect x="19" y="105" width="90" height="1" fill="#637d99"/>
    <rect x="24" y="119" width="80" height="2" fill="#121923"/>

    <!-- Heavy corner anchor feet -->
    <rect x="19" y="106" width="12" height="14" fill="#263445"/>
    <rect x="20" y="107" width="10" height="5" fill="#3b4f66"/>
    <rect x="21" y="108" width="8" height="1" fill="#5d7794"/>
    <rect x="20" y="115" width="10" height="5" fill="#1a2430"/>
    <rect x="22" y="116" width="6" height="2" fill="#121923"/>
    <rect x="23" y="116" width="1" height="1" fill="#566e8a"/>
    <rect x="26" y="116" width="1" height="1" fill="#566e8a"/>

    <rect x="97" y="106" width="12" height="14" fill="#263445"/>
    <rect x="98" y="107" width="10" height="5" fill="#3b4f66"/>
    <rect x="99" y="108" width="8" height="1" fill="#5d7794"/>
    <rect x="98" y="115" width="10" height="5" fill="#1a2430"/>
    <rect x="100" y="116" width="6" height="2" fill="#121923"/>
    <rect x="101" y="116" width="1" height="1" fill="#566e8a"/>
    <rect x="104" y="116" width="1" height="1" fill="#566e8a"/>

    <!-- Front recessed cooling grilles -->
    <rect x="34" y="108" width="14" height="8" fill="#121923"/>
    <rect x="35" y="109" width="12" height="1" fill="#3b4f66"/>
    <rect x="35" y="111" width="12" height="1" fill="#3b4f66"/>
    <rect x="35" y="113" width="12" height="1" fill="#263445"/>
    <rect x="35" y="115" width="12" height="1" fill="#1e2a38"/>

    <rect x="80" y="108" width="14" height="8" fill="#121923"/>
    <rect x="81" y="109" width="12" height="1" fill="#3b4f66"/>
    <rect x="81" y="111" width="12" height="1" fill="#3b4f66"/>
    <rect x="81" y="113" width="12" height="1" fill="#263445"/>
    <rect x="81" y="115" width="12" height="1" fill="#1e2a38"/>

    <!-- Copper stabilizer conduit stubs -->
    <rect x="50" y="108" width="4" height="10" fill="#0d131b"/>
    <rect x="51" y="109" width="2" height="8" fill="url(#copperV)"/>
    <rect x="74" y="108" width="4" height="10" fill="#0d131b"/>
    <rect x="75" y="109" width="2" height="8" fill="url(#copperV)"/>

    <!-- Center diagnostic access hatch + LEDs -->
    <rect x="56" y="107" width="16" height="10" fill="#18222e"/>
    <rect x="57" y="108" width="14" height="8" fill="#304154"/>
    <rect x="58" y="109" width="12" height="1" fill="#5d7794"/>
    <rect x="59" y="111" width="10" height="3" fill="#121923"/>
    <rect x="60" y="112" width="4" height="1" fill="#2dd4a0"/>
    <rect x="65" y="112" width="3" height="1" fill="#f5a524"/>

    <!-- Side clearance amber LEDs -->
    <rect x="23" y="100" width="2" height="2" fill="#f5a524"/>
    <rect x="103" y="100" width="2" height="2" fill="#f5a524"/>
    <rect x="24" y="112" width="2" height="2" fill="#f5a524"/>
    <rect x="102" y="112" width="2" height="2" fill="#f5a524"/>

    <!-- Bottom armor lip & weathering -->
    <rect x="33" y="118" width="62" height="2" fill="#1a2430"/>
    <g fill="#6d4c32">
      <rect x="26" y="107" width="2" height="1"/>
      <rect x="99" y="116" width="2" height="1"/>
      <rect x="44" y="117" width="2" height="1"/>
    </g>
    <g fill="#121923">
      <rect x="21" y="106" width="1" height="1"/>
      <rect x="29" y="106" width="1" height="1"/>
      <rect x="98" y="106" width="1" height="1"/>
      <rect x="106" y="106" width="1" height="1"/>
      <rect x="57" y="115" width="1" height="1"/>
      <rect x="70" y="115" width="1" height="1"/>
    </g>
  </g>
</svg>
"""

    with tempfile.TemporaryDirectory(prefix="orbit_gate_") as td:
        svg_path = Path(td) / "gate.svg"
        svg_path.write_text(svg, encoding="utf-8")
        # Rasterize natively at 128x128 with transparent background,
        # quantize cleanly to 32 colors (no noisy dithering), enforce binary alpha,
        # and double nearest-neighbor to 256x256.
        raw_rgba = run_magick(
            [
                "-background",
                "none",
                f"RSVG:{svg_path}",
                "-resize",
                "128x128!",
                "-depth",
                "8",
                "rgba:-",
            ]
        )
        buf = bytearray(raw_rgba)
        w = h = 128
        for y in range(h):
            for x in range(w):
                i = (y * w + x) * 4
                # Strictly enforce transparent horizontal conveyor gap y=57..93 (114..186 final)
                if 57 <= y <= 93:
                    buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0
                elif buf[i + 3] >= 110:
                    buf[i + 3] = 255
                else:
                    buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0

        out_path = ASSETS / "machine-gate-25d.png"
        run_magick(
            [
                "-size",
                "128x128",
                "-depth",
                "8",
                "rgba:-",
                "+dither",
                "-colors",
                "34",
                "-sample",
                "256x256!",
                "-strip",
                f"PNG32:{out_path}",
            ],
            input_bytes=bytes(buf),
        )

    # Verify clearance gap alpha == 0 across entire x=0..256, y=114..186
    check = run_magick(
        [
            str(ASSETS / "machine-gate-25d.png"),
            "-crop",
            "256x73+0+114",
            "+repage",
            "-channel",
            "A",
            "-separate",
            "-format",
            "%[fx:maxima]",
            "info:",
        ]
    ).decode().strip()
    if float(check) > 0.0:
        raise RuntimeError(f"machine-gate-25d.png corridor y=114..186 is NOT fully transparent! max alpha={check}")


def make_copper_coil_svg(x: int, y: int, w: int, h: int, horizontal: bool = True) -> str:
    """Reusable crisp pixel-art copper magnetic containment coil block."""
    parts = [
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#0d131b"/>',
        f'<rect x="{x+1}" y="{y+1}" width="{w-2}" height="{h-2}" fill="#6e3e1b"/>',
    ]
    if horizontal:
        for cx in range(x + 2, x + w - 2, 3):
            parts.append(f'<rect x="{cx}" y="{y+1}" width="2" height="{h-2}" fill="#b86f32"/>')
            parts.append(f'<rect x="{cx}" y="{y+2}" width="1" height="{max(1, h//3)}" fill="#e39a50"/>')
            parts.append(f'<rect x="{cx}" y="{y+h-3}" width="2" height="2" fill="#4f2b12"/>')
        # Steel end-cap clamps
        parts.append(f'<rect x="{x}" y="{y-1}" width="3" height="{h+2}" fill="#0d131b"/>')
        parts.append(f'<rect x="{x+1}" y="{y}" width="1" height="{h}" fill="#566e8a"/>')
        parts.append(f'<rect x="{x+w-3}" y="{y-1}" width="3" height="{h+2}" fill="#0d131b"/>')
        parts.append(f'<rect x="{x+w-2}" y="{y}" width="1" height="{h}" fill="#566e8a"/>')
    else:
        for cy in range(y + 2, y + h - 2, 3):
            parts.append(f'<rect x="{x+1}" y="{cy}" width="{w-2}" height="2" fill="#b86f32"/>')
            parts.append(f'<rect x="{x+2}" y="{cy}" width="{max(1, w//3)}" height="1" fill="#e39a50"/>')
            parts.append(f'<rect x="{x+w-3}" y="{cy}" width="2" height="2" fill="#4f2b12"/>')
        parts.append(f'<rect x="{x-1}" y="{y}" width="{w+2}" height="3" fill="#0d131b"/>')
        parts.append(f'<rect x="{x}" y="{y+1}" width="{w}" height="1" fill="#566e8a"/>')
        parts.append(f'<rect x="{x-1}" y="{y+h-3}" width="{w+2}" height="3" fill="#0d131b"/>')
        parts.append(f'<rect x="{x}" y="{y+h-2}" width="{w}" height="1" fill="#566e8a"/>')
    return "\n".join(parts)


def build_reactor_chamber_bg() -> None:
    """
    Build public/assets/reactor-chamber-bg.jpg (1344x756) based on engine-room-bg.jpg
    plus crisp half-res pixel-art SVG overlays (quantized cleanly) and a separate
    smooth 24-bit ambient lighting pass (zero color banding):
      - Copper magnetic containment coils & emerald/amber plasma conduits on walls/flanks
      - Subtle recessed octagonal containment pit centered at (44%, 52%) = (592, 394)
      - Dark, clean, flat central floor for maximum readability
    """
    src_bg = ASSETS / "engine-room-bg.jpg"
    # Design overlay at 672x378 (exact 2x texel scale matching engine-room-bg.jpg)
    # Final center pit: x=44% (296px in 672), y=52% (197px in 378) -> (592, 394) in 1344x756!
    px, py = 296, 197

    def oct_pts(rx: float, ry: float, cut: float = 0.41) -> str:
        pts = [
            (px - rx * (1 - cut), py - ry),
            (px + rx * (1 - cut), py - ry),
            (px + rx, py - ry * (1 - cut)),
            (px + rx, py + ry * (1 - cut)),
            (px + rx * (1 - cut), py + ry),
            (px - rx * (1 - cut), py + ry),
            (px - rx, py + ry * (1 - cut)),
            (px - rx, py - ry * (1 - cut)),
        ]
        return " ".join(f"{a:.0f},{b:.0f}" for a, b in pts)

    # Top and bottom wall copper coils placed neatly inside the architectural bays
    top_coils = "\n".join(
        [
            make_copper_coil_svg(68, 22, 34, 14, horizontal=True),
            make_copper_coil_svg(198, 22, 42, 14, horizontal=True),
            make_copper_coil_svg(334, 22, 38, 14, horizontal=True),
            make_copper_coil_svg(442, 22, 42, 14, horizontal=True),
            make_copper_coil_svg(564, 22, 34, 14, horizontal=True),
        ]
    )
    bot_coils = "\n".join(
        [
            make_copper_coil_svg(68, 340, 34, 14, horizontal=True),
            make_copper_coil_svg(198, 340, 42, 14, horizontal=True),
            make_copper_coil_svg(334, 340, 38, 14, horizontal=True),
            make_copper_coil_svg(442, 340, 42, 14, horizontal=True),
            make_copper_coil_svg(564, 340, 34, 14, horizontal=True),
        ]
    )

    # Extreme left & right containment ribs & vertical copper coils
    left_coils = "\n".join(
        [
            make_copper_coil_svg(12, 92, 14, 34, horizontal=False),
            make_copper_coil_svg(12, 174, 14, 36, horizontal=False),
            make_copper_coil_svg(12, 256, 14, 34, horizontal=False),
        ]
    )
    right_coils = "\n".join(
        [
            make_copper_coil_svg(646, 92, 14, 34, horizontal=False),
            make_copper_coil_svg(646, 174, 14, 36, horizontal=False),
            make_copper_coil_svg(646, 256, 14, 34, horizontal=False),
        ]
    )

    # Separate smooth 24-bit ambient glow SVG (no quantization -> zero banding!)
    glow_svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="1344" height="756" viewBox="0 0 1344 756">
  <defs>
    <radialGradient id="pitHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#f5a524" stop-opacity="0.14"/>
      <stop offset="46%" stop-color="#2dd4a0" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="flankL" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#2dd4a0" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#2dd4a0" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="flankR" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0%" stop-color="#2dd4a0" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#2dd4a0" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="topWash" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2dd4a0" stop-opacity="0.11"/>
      <stop offset="100%" stop-color="#2dd4a0" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="botWash" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#2dd4a0" stop-opacity="0.11"/>
      <stop offset="100%" stop-color="#2dd4a0" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="1344" height="756" fill="#091017" fill-opacity="0.22"/>
  <rect x="64" y="100" width="140" height="556" fill="url(#flankL)"/>
  <rect x="1140" y="100" width="140" height="556" fill="url(#flankR)"/>
  <rect x="0" y="80" width="1344" height="90" fill="url(#topWash)"/>
  <rect x="0" y="586" width="1344" height="90" fill="url(#botWash)"/>
  <ellipse cx="{px*2}" cy="{py*2}" rx="206" ry="182" fill="url(#pitHalo)"/>
</svg>
"""

    # Crisp pixel-art architecture & subtle recessed octagonal pit (672x378 -> 1344x756)
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="672" height="378" viewBox="0 0 672 378" shape-rendering="crispEdges">
  <!-- ==================== SUBTLE FLOOR FEEDER CONDUITS (PIT -> WALLS) ==================== -->
  <g opacity="0.48">
    <!-- North feeder tucked subtly into floor panels -->
    <rect x="{px-12}" y="62" width="24" height="{py-129}" fill="#141d28"/>
    <rect x="{px-12}" y="62" width="1" height="{py-129}" fill="#0c1219"/>
    <rect x="{px+11}" y="62" width="1" height="{py-129}" fill="#2b3a4c"/>
    <rect x="{px-8}" y="62" width="3" height="{py-129}" fill="#6e421e"/>
    <rect x="{px+5}" y="62" width="3" height="{py-129}" fill="#6e421e"/>
    <rect x="{px-1}" y="62" width="2" height="{py-129}" fill="#174a3e"/>
    <rect x="{px}" y="70" width="1" height="7" fill="#2dd4a0" fill-opacity="0.55"/>
    <rect x="{px}" y="94" width="1" height="7" fill="#2dd4a0" fill-opacity="0.42"/>
    <rect x="{px}" y="114" width="1" height="6" fill="#2dd4a0" fill-opacity="0.30"/>

    <!-- South feeder -->
    <rect x="{px-12}" y="{py+67}" width="24" height="{316-(py+67)}" fill="#141d28"/>
    <rect x="{px-12}" y="{py+67}" width="1" height="{316-(py+67)}" fill="#0c1219"/>
    <rect x="{px+11}" y="{py+67}" width="1" height="{316-(py+67)}" fill="#2b3a4c"/>
    <rect x="{px-8}" y="{py+67}" width="3" height="{316-(py+67)}" fill="#6e421e"/>
    <rect x="{px+5}" y="{py+67}" width="3" height="{316-(py+67)}" fill="#6e421e"/>
    <rect x="{px-1}" y="{py+67}" width="2" height="{316-(py+67)}" fill="#174a3e"/>
    <rect x="{px}" y="{py+78}" width="1" height="7" fill="#2dd4a0" fill-opacity="0.38"/>
    <rect x="{px}" y="{py+98}" width="1" height="7" fill="#2dd4a0" fill-opacity="0.50"/>
  </g>

  <!-- ==================== DISCREET RECESSED OCTAGONAL PIT (44%, 52%) ==================== -->
  <g id="containment-pit">
    <!-- Soft recessed outer seam integrated into steel floor tiles -->
    <polygon points="{oct_pts(78, 69)}" fill="#131b24" fill-opacity="0.58" stroke="#0d131a" stroke-opacity="0.70" stroke-width="1"/>
    <!-- Low-contrast beveled collar -->
    <polygon points="{oct_pts(74, 65)}" fill="#202c3a" fill-opacity="0.62" stroke="#314256" stroke-opacity="0.55" stroke-width="1"/>
    <!-- Recessed well interior (blends naturally with dark floor) -->
    <polygon points="{oct_pts(68, 59)}" fill="#121922" fill-opacity="0.76"/>
    <!-- Subtle inner mount ring (very low contrast so reactor sprite pops cleanly) -->
    <polygon points="{oct_pts(55, 47)}" fill="none" stroke="#253445" stroke-opacity="0.65" stroke-width="1"/>
    <polygon points="{oct_pts(38, 32)}" fill="#0e141c" fill-opacity="0.55" stroke="#1f2d3c" stroke-opacity="0.55" stroke-width="1"/>

    <!-- Subtle floor drainage cross-seams -->
    <line x1="{px-65}" y1="{py}" x2="{px+65}" y2="{py}" stroke="#1c2734" stroke-opacity="0.6" stroke-width="1"/>
    <line x1="{px}" y1="{py-57}" x2="{px}" y2="{py+57}" stroke="#1c2734" stroke-opacity="0.6" stroke-width="1"/>

    <!-- Subtle top-edge inner shadow & bottom-edge bevel light (creates true recessed depth) -->
    <line x1="{px-42}" y1="{py-64}" x2="{px+42}" y2="{py-64}" stroke="#0b1017" stroke-opacity="0.85" stroke-width="2"/>
    <line x1="{px-42}" y1="{py+65}" x2="{px+42}" y2="{py+65}" stroke="#3e5166" stroke-opacity="0.55" stroke-width="1"/>

    <!-- 4 restrained cardinal copper anchor tabs -->
    <g opacity="0.82">
      <rect x="{px-9}" y="{py-71}" width="18" height="6" fill="#0d131b"/>
      <rect x="{px-8}" y="{py-70}" width="16" height="4" fill="#2e3f52"/>
      <rect x="{px-5}" y="{py-69}" width="10" height="2" fill="#9c5d2a"/>

      <rect x="{px-9}" y="{py+65}" width="18" height="6" fill="#0d131b"/>
      <rect x="{px-8}" y="{py+66}" width="16" height="4" fill="#2e3f52"/>
      <rect x="{px-5}" y="{py+67}" width="10" height="2" fill="#9c5d2a"/>

      <rect x="{px-80}" y="{py-8}" width="6" height="16" fill="#0d131b"/>
      <rect x="{px-79}" y="{py-7}" width="4" height="14" fill="#2e3f52"/>
      <rect x="{px-78}" y="{py-4}" width="2" height="8" fill="#9c5d2a"/>

      <rect x="{px+74}" y="{py-8}" width="6" height="16" fill="#0d131b"/>
      <rect x="{px+75}" y="{py-7}" width="4" height="14" fill="#2e3f52"/>
      <rect x="{px+76}" y="{py-4}" width="2" height="8" fill="#9c5d2a"/>
    </g>

    <!-- Faint corner indicator slits on the pit rim -->
    <rect x="{px-52}" y="{py-62}" width="9" height="1" fill="#2dd4a0" fill-opacity="0.48"/>
    <rect x="{px+43}" y="{py-62}" width="9" height="1" fill="#2dd4a0" fill-opacity="0.48"/>
    <rect x="{px-52}" y="{py+62}" width="9" height="1" fill="#f5a524" fill-opacity="0.45"/>
    <rect x="{px+43}" y="{py+62}" width="9" height="1" fill="#f5a524" fill-opacity="0.45"/>
  </g>

  <!-- ==================== TOP WALL CONTAINMENT COILS & PLASMA CONDUITS ==================== -->
  <g id="top-wall-upgrades">
    <rect x="0" y="0" width="672" height="62" fill="#0f1822" fill-opacity="0.20"/>
    <!-- Horizontal emerald plasma busbar spanning upper wall -->
    <rect x="24" y="42" width="624" height="6" fill="#0d131b"/>
    <rect x="24" y="43" width="624" height="4" fill="#134a3c"/>
    <rect x="24" y="44" width="624" height="2" fill="#2dd4a0" fill-opacity="0.82"/>
    <rect x="24" y="44" width="624" height="1" fill="#82f7d0" fill-opacity="0.72"/>
    <!-- Secondary amber power conduit right beneath -->
    <rect x="24" y="51" width="624" height="4" fill="#0d131b"/>
    <rect x="24" y="52" width="624" height="2" fill="#704210"/>
    <rect x="24" y="52" width="624" height="1" fill="#f5a524" fill-opacity="0.75"/>

    <!-- Structural steel collar clamps locking plasma pipes -->
    <g fill="#263445" stroke="#0d131b" stroke-width="1">
      <rect x="50" y="40" width="6" height="17"/>
      <rect x="148" y="40" width="6" height="17"/>
      <rect x="258" y="40" width="6" height="17"/>
      <rect x="382" y="40" width="6" height="17"/>
      <rect x="508" y="40" width="6" height="17"/>
      <rect x="612" y="40" width="6" height="17"/>
    </g>

    <!-- Copper magnetic containment coils along top wall -->
    {top_coils}

    <!-- Junction glow over central feeder alignment -->
    <rect x="{px-14}" y="40" width="28" height="22" fill="#0d131b"/>
    <rect x="{px-12}" y="42" width="24" height="18" fill="#2c3b4d"/>
    <rect x="{px-8}" y="46" width="16" height="10" fill="#121923"/>
    <rect x="{px-6}" y="48" width="12" height="2" fill="#2dd4a0"/>
    <rect x="{px-6}" y="52" width="12" height="2" fill="#f5a524"/>
  </g>

  <!-- ==================== BOTTOM WALL CONTAINMENT COILS & PLASMA CONDUITS ==================== -->
  <g id="bottom-wall-upgrades">
    <rect x="0" y="316" width="672" height="62" fill="#0f1822" fill-opacity="0.20"/>
    <!-- Amber upper rail -->
    <rect x="24" y="324" width="624" height="4" fill="#0d131b"/>
    <rect x="24" y="325" width="624" height="2" fill="#704210"/>
    <rect x="24" y="325" width="624" height="1" fill="#f5a524" fill-opacity="0.72"/>
    <!-- Emerald plasma conduit -->
    <rect x="24" y="331" width="624" height="6" fill="#0d131b"/>
    <rect x="24" y="332" width="624" height="4" fill="#134a3c"/>
    <rect x="24" y="333" width="624" height="2" fill="#2dd4a0" fill-opacity="0.80"/>
    <rect x="24" y="333" width="624" height="1" fill="#82f7d0" fill-opacity="0.68"/>

    <!-- Collar clamps -->
    <g fill="#263445" stroke="#0d131b" stroke-width="1">
      <rect x="50" y="322" width="6" height="17"/>
      <rect x="148" y="322" width="6" height="17"/>
      <rect x="258" y="322" width="6" height="17"/>
      <rect x="382" y="322" width="6" height="17"/>
      <rect x="508" y="322" width="6" height="17"/>
      <rect x="612" y="322" width="6" height="17"/>
    </g>

    <!-- Copper magnetic coils along bottom wall -->
    {bot_coils}

    <!-- Central junction manifold -->
    <rect x="{px-14}" y="316" width="28" height="22" fill="#0d131b"/>
    <rect x="{px-12}" y="318" width="24" height="18" fill="#2c3b4d"/>
    <rect x="{px-8}" y="322" width="16" height="10" fill="#121923"/>
    <rect x="{px-6}" y="324" width="12" height="2" fill="#f5a524"/>
    <rect x="{px-6}" y="328" width="12" height="2" fill="#2dd4a0"/>
  </g>

  <!-- ==================== EXTREME LEFT & RIGHT CONTAINMENT FLANKS ==================== -->
  <g id="flank-ribs">
    <!-- Left heavy containment frame -->
    <rect x="0" y="56" width="38" height="266" fill="#0d131b" fill-opacity="0.92"/>
    <rect x="2" y="58" width="34" height="262" fill="#222e3d"/>
    <rect x="34" y="58" width="2" height="262" fill="#465b73"/>
    <!-- Left vertical emerald plasma conduit -->
    <rect x="29" y="64" width="5" height="250" fill="#0d131b"/>
    <rect x="30" y="64" width="3" height="250" fill="#134a3c"/>
    <rect x="31" y="64" width="1" height="250" fill="#2dd4a0"/>
    <!-- Left copper vertical coils -->
    {left_coils}
    <!-- Left cross ribs -->
    <g fill="#2d3e52" stroke="#0d131b" stroke-width="1">
      <rect x="4" y="138" width="30" height="14"/>
      <rect x="4" y="228" width="30" height="14"/>
    </g>
    <rect x="8" y="144" width="6" height="2" fill="#f5a524"/>
    <rect x="8" y="234" width="6" height="2" fill="#f5a524"/>

    <!-- Right heavy containment frame -->
    <rect x="634" y="56" width="38" height="266" fill="#0d131b" fill-opacity="0.92"/>
    <rect x="636" y="58" width="34" height="262" fill="#222e3d"/>
    <rect x="636" y="58" width="2" height="262" fill="#465b73"/>
    <!-- Right vertical emerald plasma conduit -->
    <rect x="638" y="64" width="5" height="250" fill="#0d131b"/>
    <rect x="639" y="64" width="3" height="250" fill="#134a3c"/>
    <rect x="640" y="64" width="1" height="250" fill="#2dd4a0"/>
    <!-- Right copper vertical coils -->
    {right_coils}
    <!-- Right cross ribs -->
    <g fill="#2d3e52" stroke="#0d131b" stroke-width="1">
      <rect x="638" y="138" width="30" height="14"/>
      <rect x="638" y="228" width="30" height="14"/>
    </g>
    <rect x="658" y="144" width="6" height="2" fill="#f5a524"/>
    <rect x="658" y="234" width="6" height="2" fill="#f5a524"/>
  </g>
</svg>
"""

    with tempfile.TemporaryDirectory(prefix="orbit_reactor_bg_") as td:
        glow_svg_path = Path(td) / "reactor_glow.svg"
        glow_png = Path(td) / "reactor_glow.png"
        svg_path = Path(td) / "reactor_overlay.svg"
        overlay_png = Path(td) / "reactor_overlay.png"
        glow_svg_path.write_text(glow_svg, encoding="utf-8")
        svg_path.write_text(svg, encoding="utf-8")

        # Full 24-bit smooth glow layer (zero banding!)
        run_magick(
            [
                "-background",
                "none",
                f"RSVG:{glow_svg_path}",
                "-resize",
                "1344x756!",
                f"PNG32:{glow_png}",
            ]
        )

        # Crisp pixel-art architecture overlay at 672x378 -> nearest-neighbor scale 1344x756
        run_magick(
            [
                "-background",
                "none",
                f"RSVG:{svg_path}",
                "-resize",
                "672x378!",
                "-sample",
                "1344x756!",
                f"PNG32:{overlay_png}",
            ]
        )

        # Composite base + smooth glow + crisp pixel-art coils/pit -> high-quality JPG
        out_jpg = ASSETS / "reactor-chamber-bg.jpg"
        run_magick(
            [
                str(src_bg),
                "-modulate",
                "96,98,100",
                str(glow_png),
                "-compose",
                "Over",
                "-composite",
                str(overlay_png),
                "-compose",
                "Over",
                "-composite",
                "-sampling-factor",
                "4:2:0",
                "-quality",
                "92",
                "-strip",
                str(out_jpg),
            ]
        )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Unify OrbitSQL Wave 1B art assets.")
    parser.add_argument(
        "--only",
        choices=["all", "mako", "kronos", "gate", "reactor-bg"],
        default="all",
        help="Optionally rebuild only a single asset group.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.only in ("all", "mako"):
        print("[1/4] Building Op. Mako portraits (base, alert, victory)...")
        build_mako_portraits()
    if args.only in ("all", "kronos"):
        print("[2/4] Building KRONOS-AI reactive portraits (alert, victory)...")
        build_kronos_portraits()
    if args.only in ("all", "gate"):
        print("[3/4] Building machine-gate-25d.png (frontal 2.5D, open belt gap)...")
        build_machine_gate_25d()
    if args.only in ("all", "reactor-bg"):
        print("[4/4] Building reactor-chamber-bg.jpg (1344x756)...")
        build_reactor_chamber_bg()
    print("Done.")


if __name__ == "__main__":
    main()
