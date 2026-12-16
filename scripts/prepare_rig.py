#!/usr/bin/env python3
"""
Builds deterministic 2.5D mascot rig assets from assets/source/mascot_original.png:
- Clean RGBA cutout (background removed while preserving interior white/cream parts)
- Base face with mouth cleanly patched using exact two-tone low-poly skin shading
- 9 Rhubarb lip-sync mouth visemes (X, A, B, C, D, E, F, G, H) styled to match the mascot
- Eye expression overlays (half-blink, closed blink, happy smile)
- rig_metadata.json with exact anchor coordinates + visual preview contact sheet
"""

import json
import os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC_PATH = "assets/source/mascot_original.png"
RIG_DIR = "assets/rig"


def remove_cream_background(img: Image.Image) -> Image.Image:
    """
    Border flood-fill background removal tuned for the warm cream studio backdrop
    and subtle floor shadow around the sneakers, while preserving enclosed
    cream/white areas (collar, shirt, flashcard, shoes).
    """
    rgba = np.array(img.convert("RGBA"), dtype=np.float32)
    h, w, _ = rgba.shape
    rgb = rgba[:, :, :3]

    # Estimate smooth background field from left & right border columns per row
    left_col = rgb[:, 2, :]
    right_col = rgb[:, w - 3, :]
    xs = np.linspace(0.0, 1.0, w)[None, :, None]
    bg_est = left_col[:, None, :] * (1.0 - xs) + right_col[:, None, :] * xs

    # Euclidean color distance to estimated local background
    dist = np.linalg.norm(rgb - bg_est, axis=2)

    # Also detect soft gray-beige studio floor shadow near bottom (y >= 910)
    # Floor shadow has low saturation and high luminance compared to sneakers/legs
    cmax = rgb.max(axis=2)
    cmin = rgb.min(axis=2)
    sat = (cmax - cmin) / np.maximum(cmax, 1.0)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    # Candidate background pixels: close to studio cream, OR soft floor shadow at y >= 925
    is_bg_candidate = dist < 24.0
    # Lower floor shadow region around y=915..1024 (outside the warm tan shoe soles)
    y_grid = np.arange(h)[:, None]
    x_grid = np.arange(w)[None, :]
    floor_shadow = (y_grid >= 912) & (dist < 58.0) & (sat < 0.22) & (lum > 155.0)
    # Tight sneaker protection masks (left shoe + right shoe)
    shoe_protect = (
        ((y_grid >= 872) & (y_grid <= 961) & (x_grid >= 186) & (x_grid <= 306))
        | ((y_grid >= 872) & (y_grid <= 968) & (x_grid >= 344) & (x_grid <= 419))
    )
    # Also allow removing soft shadow directly beneath/between shoes (y >= 954 for left, y >= 966 for right, or gap x: 306..344)
    between_shoes = (y_grid >= 912) & (x_grid >= 306) & (x_grid <= 344) & (dist < 65.0) & (lum > 155.0)
    is_bg_candidate = is_bg_candidate | (floor_shadow & (~shoe_protect)) | between_shoes

    # Flood fill from all 4 image edges so interior cream areas (flashcard, shirt) stay untouched
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_candidate[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if is_bg_candidate[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if is_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    # Also remove enclosed background gap between the two legs and inside the ankle ribbon loop
    seed_points = [(800, 320), (880, 325), (945, 325), (874, 412)]
    for sy, sx in seed_points:
        if 0 <= sy < h and 0 <= sx < w and is_bg_candidate[sy, sx] and not visited[sy, sx]:
            visited[sy, sx] = True
            q.append((sy, sx))
            while q:
                cy, cx = q.popleft()
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                        visited[ny, nx] = True
                        q.append((ny, nx))

    alpha = np.where(visited, 0.0, 255.0).astype(np.uint8)

    # Anti-alias 1px boundary smoothly using alpha blur + gentle threshold
    alpha_img = Image.fromarray(alpha, mode="L")
    alpha_smooth = alpha_img.filter(ImageFilter.GaussianBlur(radius=0.85))
    a_arr = np.array(alpha_smooth, dtype=np.float32)
    a_arr = np.clip((a_arr - 95.0) / (215.0 - 95.0) * 255.0, 0.0, 255.0)

    out = rgba.copy()
    out[:, :, 3] = a_arr
    return Image.fromarray(out.astype(np.uint8), mode="RGBA")


def sample_median_color(arr: np.ndarray, x0: int, y0: int, x1: int, y1: int):
    patch = arr[y0:y1, x0:x1, :3]
    med = np.median(patch.reshape(-1, 3), axis=0)
    return tuple(int(round(v)) for v in med)


def create_nomouth_base(cutout: Image.Image) -> tuple[Image.Image, dict]:
    """
    Removes the original open-smile mouth cleanly by reconstructing the exact
    low-poly two-tone skin facets (left shaded plane vs right sunlit plane)
    sampled directly around the mouth.
    """
    base = cutout.copy()
    arr = np.array(base)

    left_upper = sample_median_color(arr, 284, 222, 302, 228)
    left_lower = sample_median_color(arr, 286, 246, 304, 252)
    right_upper = sample_median_color(arr, 312, 219, 332, 224)
    right_lower = sample_median_color(arr, 313, 245, 333, 251)

    out_arr = arr.copy()
    y_top, y_bot = 221, 250
    x_left, x_right = 278, 338

    for y in range(y_top, y_bot + 1):
        t = (y - y_top) / max(1, (y_bot - y_top))
        ridge_x = 307.0 + 2.5 * t
        c_left = np.array(left_upper) * (1 - t) + np.array(left_lower) * t
        c_right = np.array(right_upper) * (1 - t) + np.array(right_lower) * t

        for x in range(x_left, x_right + 1):
            # Tilted ellipse covering the full original smile including upper-right tip
            dy = (y - (235.0 - 0.19 * (x - 308.0))) / 12.2
            dx = (x - 308.0) / 26.5
            r2 = dx * dx + dy * dy
            if r2 <= 1.0:
                blend = np.clip((1.0 - r2) * 4.0, 0.0, 1.0)
                target = c_left if x < ridge_x else c_right
                if abs(x - ridge_x) < 1.2:
                    frac = (x - (ridge_x - 1.2)) / 2.4
                    target = c_left * (1 - frac) + c_right * frac
                out_arr[y, x, :3] = (
                    out_arr[y, x, :3] * (1.0 - blend) + target * blend
                ).astype(np.uint8)

    colors = {
        "left_upper": left_upper,
        "left_lower": left_lower,
        "right_upper": right_upper,
        "right_lower": right_lower,
    }
    return Image.fromarray(out_arr, mode="RGBA"), colors


def draw_viseme_sprite(viseme: str, size=(64, 44)) -> Image.Image:
    """
    Draws a 4x supersampled, low-poly-friendly stylized mouth sprite matching
    the mascot's warm anime/low-poly aesthetic.
    Centered at (32, 22) in the 64x44 box -> placed at (275, 215) on the 576x1024 canvas.
    """
    scale = 4
    W, H = size[0] * scale, size[1] * scale
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    cx, cy = W // 2, H // 2
    outline = (92, 42, 30, 255)
    interior = (128, 46, 36, 255)
    deep = (86, 28, 24, 255)
    tongue = (206, 98, 80, 255)
    teeth = (247, 239, 228, 255)
    lip_shadow = (165, 96, 66, 110)

    def pt(x, y):
        tilt = -0.10 * x
        return (cx + x * scale, cy + (y + tilt) * scale)

    if viseme == "X":
        pts = [pt(-15, -1), pt(-6, 3.2), pt(4, 3.2), pt(15, -2.5)]
        d.line(pts, fill=outline, width=int(2.2 * scale), joint="curve")
        d.line([pt(-5, 6.2), pt(4, 6.0)], fill=lip_shadow, width=int(1.6 * scale))

    elif viseme == "A":
        pts = [pt(-14, 0.5), pt(-4, 1.8), pt(5, 1.8), pt(14, -0.5)]
        d.line(pts, fill=outline, width=int(2.6 * scale), joint="curve")
        d.line([pt(-5, 5.2), pt(5, 5.0)], fill=lip_shadow, width=int(1.6 * scale))

    elif viseme == "B":
        poly = [
            pt(-15, -1.5), pt(-5, -0.5), pt(6, -0.8), pt(15, -2.2),
            pt(11, 4.0), pt(0, 5.8), pt(-11, 4.2),
        ]
        d.polygon(poly, fill=interior)
        t_poly = [pt(-11, -0.7), pt(11, -1.3), pt(9, 2.2), pt(-9, 2.2)]
        d.polygon(t_poly, fill=teeth)
        d.line(poly + [poly[0]], fill=outline, width=int(1.8 * scale), joint="curve")

    elif viseme == "C":
        poly = [
            pt(-17, -2.2), pt(-5, -1.0), pt(6, -1.3), pt(17, -3.0),
            pt(12, 6.2), pt(1, 9.2), pt(-12, 6.5),
        ]
        d.polygon(poly, fill=interior)
        tg = [pt(-7, 5.0), pt(0, 3.6), pt(8, 4.8), pt(5, 8.2), pt(-5, 8.2)]
        d.polygon(tg, fill=tongue)
        t_poly = [pt(-13, -1.3), pt(13, -2.0), pt(10, 2.4), pt(-10, 2.4)]
        d.polygon(t_poly, fill=teeth)
        d.line(poly + [poly[0]], fill=outline, width=int(1.9 * scale), joint="curve")

    elif viseme == "D":
        poly = [
            pt(-16, -2.8), pt(0, -1.8), pt(16, -3.2),
            pt(13, 8.5), pt(0, 12.8), pt(-13, 8.8),
        ]
        d.polygon(poly, fill=deep)
        tg = [pt(-9, 6.0), pt(0, 4.0), pt(9, 5.8), pt(7, 11.2), pt(0, 12.2), pt(-7, 11.2)]
        d.polygon(tg, fill=tongue)
        t_poly = [pt(-12, -2.0), pt(12, -2.4), pt(10, 2.0), pt(-10, 2.0)]
        d.polygon(t_poly, fill=teeth)
        d.line(poly + [poly[0]], fill=outline, width=int(2.0 * scale), joint="curve")

    elif viseme == "E":
        poly = [
            pt(-11, -2.0), pt(0, -3.5), pt(11, -2.2),
            pt(12, 4.2), pt(7, 9.5), pt(0, 10.8), pt(-7, 9.5), pt(-12, 4.2),
        ]
        d.polygon(poly, fill=deep)
        tg = [pt(-6, 5.5), pt(0, 4.2), pt(6, 5.5), pt(4, 9.6), pt(-4, 9.6)]
        d.polygon(tg, fill=tongue)
        t_poly = [pt(-7, -2.4), pt(7, -2.6), pt(6, 0.8), pt(-6, 0.8)]
        d.polygon(t_poly, fill=teeth)
        d.line(poly + [poly[0]], fill=outline, width=int(2.0 * scale), joint="curve")

    elif viseme == "F":
        poly = [
            pt(-7.5, -1.2), pt(0, -2.8), pt(7.5, -1.4),
            pt(8.2, 3.5), pt(4.5, 7.2), pt(0, 8.0), pt(-4.5, 7.2), pt(-8.2, 3.5),
        ]
        d.polygon(poly, fill=deep)
        d.polygon([pt(-4, 4.0), pt(0, 3.0), pt(4, 4.0), pt(3, 6.8), pt(-3, 6.8)], fill=tongue)
        d.line(poly + [poly[0]], fill=outline, width=int(2.0 * scale), joint="curve")

    elif viseme == "G":
        poly = [
            pt(-14, -1.2), pt(0, -1.0), pt(14, -1.8),
            pt(11, 3.8), pt(0, 4.8), pt(-11, 3.8),
        ]
        d.polygon(poly, fill=interior)
        t_poly = [pt(-11, -1.0), pt(11, -1.4), pt(9, 3.4), pt(-9, 3.4)]
        d.polygon(t_poly, fill=teeth)
        d.line(poly + [poly[0]], fill=outline, width=int(1.9 * scale), joint="curve")

    elif viseme == "H":
        poly = [
            pt(-14, -2.0), pt(0, -1.2), pt(14, -2.6),
            pt(11, 6.8), pt(0, 9.6), pt(-11, 7.0),
        ]
        d.polygon(poly, fill=deep)
        tg = [pt(-9, 3.2), pt(0, 1.4), pt(9, 3.0), pt(7, 8.4), pt(0, 9.0), pt(-7, 8.4)]
        d.polygon(tg, fill=tongue)
        t_poly = [pt(-11, -1.4), pt(11, -1.8), pt(9, 1.8), pt(-9, 1.8)]
        d.polygon(t_poly, fill=teeth)
        d.line(poly + [poly[0]], fill=outline, width=int(1.9 * scale), joint="curve")

    return img.resize(size, Image.Resampling.LANCZOS)


def paint_gradient_eyelid(arr: np.ndarray, cx: float, cy: float, rx: float, ry: float, top_col, bot_col, half_only: bool = False):
    """Paints a vertically gradient-matched, soft-feathered skin eyelid patch directly onto RGBA array."""
    h, w, _ = arr.shape
    c_top = np.array(top_col, dtype=np.float32)
    c_bot = np.array(bot_col, dtype=np.float32)
    y0 = max(0, int(cy - ry - 3))
    y1 = min(h, int((cy + 2) if half_only else (cy + ry + 3)))
    x0 = max(0, int(cx - rx - 3))
    x1 = min(w, int(cx + rx + 3))
    for y in range(y0, y1):
        t = np.clip((y - (cy - ry)) / max(1.0, 2.0 * ry), 0.0, 1.0)
        col = c_top * (1.0 - t) + c_bot * t
        for x in range(x0, x1):
            dx = (x - cx) / rx
            dy = (y - cy) / ry
            r2 = dx * dx + dy * dy
            if half_only and y > cy:
                continue
            if r2 <= 1.0:
                a = np.clip((1.0 - r2) * 3.8, 0.0, 1.0)
                arr[y, x, :3] = col
                arr[y, x, 3] = max(arr[y, x, 3], a * 255.0)


def create_eye_overlays(cutout: Image.Image) -> dict:
    """
    Creates seamless feathered skin-gradient eye overlays (half, closed, happy)
    that cover the eyes cleanly without visible oval borders.
    """
    arr = np.array(cutout)
    w, h = cutout.size

    # Sample top-of-eye and cheek-below-eye skin tones separately for each side
    L_top = sample_median_color(arr, 260, 178, 282, 183)
    L_bot = sample_median_color(arr, 256, 214, 282, 222)
    R_top = sample_median_color(arr, 326, 168, 348, 173)
    R_bot = sample_median_color(arr, 324, 206, 352, 214)
    lash = (46, 30, 26, 255)
    crease_L = tuple(max(0, c - 18) for c in L_top) + (150,)
    crease_R = tuple(max(0, c - 18) for c in R_top) + (150,)

    crop_box = (238, 166, 368, 224)
    overlays = {}

    for mode in ("half", "closed", "happy"):
        patch = np.zeros((h, w, 4), dtype=np.float32)
        if mode == "half":
            paint_gradient_eyelid(patch, 267.5, 199.0, 24.5, 19.0, L_top, L_bot, half_only=True)
            paint_gradient_eyelid(patch, 336.5, 190.0, 25.5, 19.0, R_top, R_bot, half_only=True)
        else:
            paint_gradient_eyelid(patch, 267.5, 199.0, 25.5, 19.5, L_top, L_bot, half_only=False)
            paint_gradient_eyelid(patch, 336.5, 190.0, 26.5, 19.5, R_top, R_bot, half_only=False)

        base_ov = Image.fromarray(patch.astype(np.uint8), mode="RGBA")
        # Draw crisp 2x supersampled lashes on top
        scale = 2
        lash_layer = Image.new("RGBA", (w * scale, h * scale), (0, 0, 0, 0))
        d = ImageDraw.Draw(lash_layer)

        if mode == "half":
            d.line([(246*scale, 199*scale), (268*scale, 196*scale), (289*scale, 199*scale)], fill=lash, width=3*scale, joint="curve")
            d.line([(314*scale, 190*scale), (336*scale, 187*scale), (359*scale, 190*scale)], fill=lash, width=3*scale, joint="curve")
        elif mode == "closed":
            d.arc([(248*scale, 186*scale), (287*scale, 208*scale)], 15, 165, fill=lash, width=3*scale)
            d.arc([(252*scale, 182*scale), (283*scale, 198*scale)], 205, 335, fill=crease_L, width=2*scale)
            d.arc([(317*scale, 177*scale), (357*scale, 199*scale)], 15, 165, fill=lash, width=3*scale)
            d.arc([(321*scale, 173*scale), (353*scale, 189*scale)], 205, 335, fill=crease_R, width=2*scale)
        elif mode == "happy":
            d.arc([(249*scale, 190*scale), (286*scale, 215*scale)], 198, 342, fill=lash, width=4*scale)
            d.arc([(318*scale, 181*scale), (356*scale, 206*scale)], 198, 342, fill=lash, width=4*scale)

        base_ov.alpha_composite(lash_layer.resize((w, h), Image.Resampling.LANCZOS))
        overlays[mode] = (base_ov.crop(crop_box), crop_box)

    return overlays


def main():
    os.makedirs(RIG_DIR, exist_ok=True)
    src = Image.open(SRC_PATH).convert("RGBA")
    w, h = src.size

    print("1. Removing studio cream background...")
    cutout = remove_cream_background(src)
    cutout.save(os.path.join(RIG_DIR, "mascot_cutout.png"))

    print("2. Building mouth-free base mascot...")
    nomouth, skin_colors = create_nomouth_base(cutout)
    nomouth.save(os.path.join(RIG_DIR, "mascot_base.png"))

    print("3. Generating 9 Rhubarb mouth viseme sprites...")
    mouth_box = (275, 215, 339, 259)  # 64 x 44
    visemes = ["X", "A", "B", "C", "D", "E", "F", "G", "H"]
    mouth_imgs = {}
    for v in visemes:
        m_img = draw_viseme_sprite(v, size=(64, 44))
        m_img.save(os.path.join(RIG_DIR, f"mouth_{v}.png"))
        mouth_imgs[v] = m_img

    print("4. Generating eye expression overlays...")
    eye_overlays = create_eye_overlays(cutout)
    eye_box = None
    for mode, (e_img, box) in eye_overlays.items():
        e_img.save(os.path.join(RIG_DIR, f"eyes_{mode}.png"))
        eye_box = box

    # Save rig metadata for Remotion/Three.js & GitHub Pages Studio
    meta = {
        "canvas": {"width": w, "height": h},
        "mouth": {
            "x": mouth_box[0],
            "y": mouth_box[1],
            "width": mouth_box[2] - mouth_box[0],
            "height": mouth_box[3] - mouth_box[1],
            "visemes": visemes,
        },
        "eyes": {
            "x": eye_box[0],
            "y": eye_box[1],
            "width": eye_box[2] - eye_box[0],
            "height": eye_box[3] - eye_box[1],
            "modes": ["open", "half", "closed", "happy"],
        },
        "anchors": {
            "headPivot": {"x": 308, "y": 272},
            "flashcard": {
                "centerX": 313,
                "centerY": 403,
                "width": 72,
                "height": 64,
                "rotationDeg": -6.5,
            },
            "openPalm": {"x": 100, "y": 290},
        },
        "skinColors": skin_colors,
    }
    with open(os.path.join(RIG_DIR, "rig_metadata.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    # Create a visual QA contact sheet (cutout + face visemes + eye states)
    qa_w, qa_h = 1100, 760
    qa = Image.new("RGBA", (qa_w, qa_h), (242, 246, 252, 255))
    d = ImageDraw.Draw(qa)

    # Left: full transparent cutout over subtle light-blue studio card to check edges
    d.rounded_rectangle([(20, 20), (360, 740)], radius=18, fill=(224, 236, 250, 255), outline=(180, 200, 224, 255), width=2)
    thumb = cutout.resize((320, 569), Image.Resampling.LANCZOS)
    qa.alpha_composite(thumb, (30, 85))
    d.text((34, 34), "Cutout QA (on blue bg)", fill=(30, 45, 70, 255))

    # Right: 3x4 grid of face closeups (9 mouth visemes + 3 eye states)
    samples = [
        ("Viseme X (Rest)", "open", "X"),
        ("Viseme A (M/B/P)", "open", "A"),
        ("Viseme B (Cons)", "open", "B"),
        ("Viseme C (E/I)", "open", "C"),
        ("Viseme D (Wide A)", "open", "D"),
        ("Viseme E (O)", "open", "E"),
        ("Viseme F (U/W)", "open", "F"),
        ("Viseme G (F/V)", "open", "G"),
        ("Viseme H (L/R)", "open", "H"),
        ("Eyes: Half Blink", "half", "X"),
        ("Eyes: Closed", "closed", "X"),
        ("Eyes: Happy ^_^", "happy", "D"),
    ]
    face_crop = (224, 136, 392, 276)  # 168 x 140
    for idx, (label, eye_m, vis) in enumerate(samples):
        col = idx % 4
        row = idx // 4
        comp = nomouth.copy()
        if eye_m != "open":
            comp.alpha_composite(eye_overlays[eye_m][0], (eye_box[0], eye_box[1]))
        comp.alpha_composite(mouth_imgs[vis], (mouth_box[0], mouth_box[1]))
        tile = comp.crop(face_crop).resize((168, 140), Image.Resampling.LANCZOS)
        # Put on cream tile background
        tile_bg = Image.new("RGBA", (168, 140), (248, 241, 228, 255))
        tile_bg.alpha_composite(tile, (0, 0))
        px = 385 + col * 176
        py = 52 + row * 230
        qa.alpha_composite(tile_bg, (px, py))
        d.rectangle([(px, py), (px + 168, py + 140)], outline=(180, 190, 205, 255), width=1)
        d.text((px + 4, py + 146), label, fill=(30, 45, 70, 255))

    d.text((385, 22), "Mouth Visemes (Rhubarb A-H, X) & Eye Expressions QA", fill=(30, 45, 70, 255))
    qa.save(os.path.join(RIG_DIR, "rig_qa_sheet.png"))
    print("Done! Saved rig assets and rig_qa_sheet.png")


if __name__ == "__main__":
    main()
