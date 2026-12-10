#!/usr/bin/env python3
"""
Slice a 5x2 (or arbitrary cols x rows) chroma-keyed holiday studio sheet
into centered, transparent 256x256 RGBA WebP sprites (`01.webp`..`10.webp`).

Usage:
  python scripts/slice-holiday-sheet.py <input_sheet.png> <output_dir> [--cols 5] [--rows 2] [--size 256]
"""

from __future__ import annotations

import argparse
from collections import deque
import math
from pathlib import Path
import statistics
import sys
from PIL import Image


def detect_backdrop_mode(bg_r: int, bg_g: int, bg_b: int) -> str:
    if bg_g - max(bg_r, bg_b) > 45:
        return "green"
    if min(bg_r, bg_b) - bg_g > 45:
        return "magenta"
    return "neutral"


def estimate_border_bg(rgb_bytes: bytes, w: int, h: int) -> tuple[int, int, int]:
    rs: list[int] = []
    gs: list[int] = []
    bs: list[int] = []
    step_x = max(1, w // 64)
    step_y = max(1, h // 64)
    for y in (0, 1, 2, h - 3, h - 2, h - 1):
        if not (0 <= y < h):
            continue
        row_off = y * w * 3
        for x in range(0, w, step_x):
            i = row_off + x * 3
            rs.append(rgb_bytes[i])
            gs.append(rgb_bytes[i + 1])
            bs.append(rgb_bytes[i + 2])
    for x in (0, 1, 2, w - 3, w - 2, w - 1):
        if not (0 <= x < w):
            continue
        for y in range(0, h, step_y):
            i = (y * w + x) * 3
            rs.append(rgb_bytes[i])
            gs.append(rgb_bytes[i + 1])
            bs.append(rgb_bytes[i + 2])
    return (
        int(statistics.median(rs)),
        int(statistics.median(gs)),
        int(statistics.median(bs)),
    )


def bg_score(r: int, g: int, b: int, bg_r: int, bg_g: int, bg_b: int, mode: str) -> float:
    dr = r - bg_r
    dg = g - bg_g
    db = b - bg_b
    dist = math.sqrt(dr * dr + dg * dg + db * db)
    if mode == "green":
        excess = g - max(r, b)
        if excess > 24 and dist < 215:
            return min(dist, max(0.0, 106.0 - excess * 1.9))
    elif mode == "magenta":
        excess = min(r, b) - g
        if excess > 28 and dist < 215:
            return min(dist, max(0.0, 106.0 - excess * 1.8))
    return dist


def matte_cell(cell: Image.Image, inner_thresh: float, outer_thresh: float) -> tuple[Image.Image, float]:
    rgb = cell.convert("RGB")
    w, h = rgb.size
    raw = rgb.tobytes()
    bg_r, bg_g, bg_b = estimate_border_bg(raw, w, h)
    mode = detect_backdrop_mode(bg_r, bg_g, bg_b)

    total = w * h
    scores = [0.0] * total
    for p in range(total):
        i = p * 3
        scores[p] = bg_score(raw[i], raw[i + 1], raw[i + 2], bg_r, bg_g, bg_b, mode)

    # Border-seeded flood fill so interior greens/pinks enclosed inside foreground stay 100% opaque
    visited = bytearray(total)
    q: deque[int] = deque()

    def try_seed(idx: int) -> None:
        if not visited[idx] and scores[idx] < outer_thresh:
            visited[idx] = 1
            q.append(idx)

    for x in range(w):
        try_seed(x)
        try_seed((h - 1) * w + x)
    for y in range(1, h - 1):
        try_seed(y * w)
        try_seed(y * w + (w - 1))

    # Also seed enclosed chroma-key holes (e.g. handle loops, filigree cutouts, menorah arches)
    if mode in ("green", "magenta"):
        hole_thresh = 30 if mode == "green" else 42
        for p in range(total):
            if visited[p]:
                continue
            i3 = p * 3
            r = raw[i3]
            g = raw[i3 + 1]
            b = raw[i3 + 2]
            excess = (g - max(r, b)) if mode == "green" else (min(r, b) - g)
            if excess > hole_thresh and scores[p] < outer_thresh * 0.95:
                visited[p] = 1
                q.append(p)

    while q:
        idx = q.popleft()
        x = idx % w
        y = idx // w
        if x > 0:
            n = idx - 1
            if not visited[n] and scores[n] < outer_thresh:
                visited[n] = 1
                q.append(n)
        if x + 1 < w:
            n = idx + 1
            if not visited[n] and scores[n] < outer_thresh:
                visited[n] = 1
                q.append(n)
        if y > 0:
            n = idx - w
            if not visited[n] and scores[n] < outer_thresh:
                visited[n] = 1
                q.append(n)
        if y + 1 < h:
            n = idx + w
            if not visited[n] and scores[n] < outer_thresh:
                visited[n] = 1
                q.append(n)

    alphas = bytearray(total)
    span = max(1.0, outer_thresh - inner_thresh)
    for p in range(total):
        if visited[p]:
            sc = scores[p]
            if sc <= inner_thresh:
                alphas[p] = 0
            else:
                t = (sc - inner_thresh) / span
                t = max(0.0, min(1.0, t))
                alphas[p] = int(round((t * t * (3.0 - 2.0 * t)) * 255))
        else:
            alphas[p] = 255

    # Identify 1-2px perimeter ring bordering transparent background for chroma spill decontamination
    rgba = bytearray(total * 4)
    opaque_count = 0
    for p in range(total):
        i3 = p * 3
        i4 = p * 4
        r = raw[i3]
        g = raw[i3 + 1]
        b = raw[i3 + 2]
        a = alphas[p]
        if a > 32:
            opaque_count += 1
        if a == 0:
            rgba[i4] = 0
            rgba[i4 + 1] = 0
            rgba[i4 + 2] = 0
            rgba[i4 + 3] = 0
            continue

        x = p % w
        y = p // w
        near_bg = False
        if a < 252:
            near_bg = True
        if not near_bg:
            for dy in (-2, -1, 0, 1, 2):
                ny = y + dy
                if ny < 0 or ny >= h:
                    continue
                row = ny * w
                for dx in (-2, -1, 0, 1, 2):
                    nx = x + dx
                    if 0 <= nx < w and alphas[row + nx] < 180:
                        near_bg = True
                        break
                if near_bg:
                    break

        if a < 255:
            # Un-mix backdrop contribution on semi-transparent anti-aliased edge
            af = max(0.28, a / 255.0)
            r = max(0, min(255, int(round((r - (1.0 - af) * bg_r) / af))))
            g = max(0, min(255, int(round((g - (1.0 - af) * bg_g) / af))))
            b = max(0, min(255, int(round((b - (1.0 - af) * bg_b) / af))))

        if near_bg:
            if mode == "green":
                limit = int(max(r, b) * 0.96 + 4)
                if g > limit:
                    g = limit
            elif mode == "magenta":
                limit = int(g * 1.18 + 18)
                if r > limit and b > limit:
                    excess = min(r, b) - limit
                    r = max(0, r - excess)
                    b = max(0, b - excess)

        rgba[i4] = r
        rgba[i4 + 1] = g
        rgba[i4 + 2] = b
        rgba[i4 + 3] = a

    out = Image.frombytes("RGBA", (w, h), bytes(rgba))
    coverage = opaque_count / max(1, total)
    return out, coverage


def center_and_resize(sprite: Image.Image, target_size: int, pad_ratio: float = 0.06) -> Image.Image:
    bbox = sprite.getbbox()
    if bbox is None:
        return Image.new("RGBA", (target_size, target_size), (0, 0, 0, 0))
    cropped = sprite.crop(bbox)
    cw, ch = cropped.size
    inner_max = max(1, int(round(target_size * (1.0 - pad_ratio * 2.0))))
    scale = min(inner_max / max(1, cw), inner_max / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (target_size, target_size), (0, 0, 0, 0))
    ox = (target_size - nw) // 2
    oy = (target_size - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def main() -> int:
    parser = argparse.ArgumentParser(description="Slice chroma-keyed holiday sheet into transparent WebP sprites.")
    parser.add_argument("input_sheet", help="Path to source contact sheet image")
    parser.add_argument("output_dir", help="Destination folder for 01.webp..10.webp")
    parser.add_argument("--cols", type=int, default=5)
    parser.add_argument("--rows", type=int, default=2)
    parser.add_argument("--size", type=int, default=256)
    parser.add_argument("--inner", type=float, default=58.0)
    parser.add_argument("--outer", type=float, default=108.0)
    args = parser.parse_args()

    src_path = Path(args.input_sheet)
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    sheet = Image.open(src_path).convert("RGB")
    sw, sh = sheet.size
    cell_w = sw / args.cols
    cell_h = sh / args.rows

    idx = 0
    warnings = 0
    for r in range(args.rows):
        for c in range(args.cols):
            idx += 1
            x0 = int(round(c * cell_w))
            y0 = int(round(r * cell_h))
            x1 = int(round((c + 1) * cell_w))
            y1 = int(round((r + 1) * cell_h))
            # Inset 2px to drop any thin outer seam pixels
            pad = 2 if (x1 - x0 > 24 and y1 - y0 > 24) else 0
            cell = sheet.crop((x0 + pad, y0 + pad, x1 - pad, y1 - pad))
            matted, coverage = matte_cell(cell, args.inner, args.outer)
            final_img = center_and_resize(matted, args.size)
            out_file = out_dir / f"{idx:02d}.webp"
            final_img.save(out_file, format="WEBP", quality=86, method=6)
            flag = ""
            if coverage < 0.03 or coverage > 0.96:
                flag = " [WARN coverage]"
                warnings += 1
            print(f"  {out_file.name}: {out_file.stat().st_size}B coverage={coverage:.1%}{flag}")

    return 0 if warnings == 0 else 2


if __name__ == "__main__":
    sys.exit(main())
