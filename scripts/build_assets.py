"""Turns vehicle art (side view on flat magenta #FF00FF) into game-ready sprites.

  python3 scripts/build_assets.py          (needs numpy, scipy, pillow)

Drop one PNG/JPG per vehicle into art/source/vehicles/, named by vehicle id:
  hero.png  scooter.png  minibus.png  icecream.png  lorry.png
Each sheet: the vehicle in side view, nose pointing RIGHT (or set "flip" below), on flat magenta,
wheels touching the bottom of the vehicle's bounding box.

The script:
- keys out the magenta (soft edge, removes the pink fringe/spill)
- keeps the biggest shape (drops stray specks), trims to the vehicle
- scales every vehicle to the same pixels-per-metre, from its length in src/vehicles.ts
- writes src/generated/sprites/veh_<id>.png and src/generated/sprites.json
A vehicle without a sheet keeps its code-drawn art. Re-run whenever the art changes.

Optional art/source/vehicles/config.json, per id:
  { "hero": { "flip": false, "nozzle": [0.03, 0.4] } }
  nozzle = where the jet flame comes out, as fractions of the sprite (x from the tail, y from the wheels).
"""
import json
import os
import re

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "art", "source", "vehicles")
OUT = os.path.join(ROOT, "src", "generated", "sprites")  # bundled by Vite (inlined in the single-file preview)
GEN = os.path.join(ROOT, "src", "generated")
PX_PER_M = 44  # stored resolution: in-game is ~20 px/m at 2x device pixels, so this stays crisp

# vehicle lengths (metres) straight from src/vehicles.ts, so the two never disagree
ts = open(os.path.join(ROOT, "src", "vehicles.ts")).read()
LENGTHS = {m.group(1): float(m.group(2)) for m in re.finditer(r'id: "(\w+)".*?len: ([\d.]+)', ts, re.S)}

cfg_path = os.path.join(SRC, "config.json")
CFG = json.load(open(cfg_path)) if os.path.exists(cfg_path) else {}


def cut(path):
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(float)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # "magenta-ness": high red and blue, low green
    mag = np.clip((np.minimum(r, b) - g) / 255.0, 0, 1)
    alpha = np.clip(1 - (mag - 0.35) / 0.35, 0, 1)  # soft key between 0.35 and 0.7
    fg = alpha > 0.5
    fg = ndimage.binary_opening(fg, iterations=1)
    lab, n = ndimage.label(fg)
    if n == 0:
        raise SystemExit(f"{path}: nothing found on the magenta")
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    keep = lab == (int(np.argmax(sizes)) + 1)
    keep = ndimage.binary_fill_holes(keep)
    alpha = np.where(ndimage.binary_dilation(keep, iterations=2), alpha, 0)
    # despill: pull the pink out of semi-transparent edge pixels
    spill = np.clip(np.minimum(r, b) - g, 0, None) * (1 - alpha)
    rgb[..., 0] -= spill
    rgb[..., 2] -= spill
    ys, xs = np.nonzero(alpha > 0.04)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    out = np.dstack([np.clip(rgb, 0, 255), alpha * 255])[y0:y1, x0:x1]
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(GEN, exist_ok=True)
    for old in os.listdir(OUT):  # a sheet that was removed shouldn't linger
        if old.startswith("veh_"):
            os.remove(os.path.join(OUT, old))
    manifest = {"pxPerM": PX_PER_M, "sprites": {}}
    files = sorted(f for f in os.listdir(SRC) if f.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))) if os.path.isdir(SRC) else []
    for f in files:
        vid = os.path.splitext(f)[0]
        if vid not in LENGTHS:
            print(f"skip {f}: no vehicle with id '{vid}' in src/vehicles.ts")
            continue
        c = CFG.get(vid, {})
        im = cut(os.path.join(SRC, f))
        if c.get("flip"):
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        w = round(LENGTHS[vid] * PX_PER_M)
        h = max(2, round(im.height * w / im.width))
        im = im.resize((w, h), Image.LANCZOS)
        im.save(os.path.join(OUT, f"veh_{vid}.png"), optimize=True)
        entry = {"w": w, "h": h, "len": LENGTHS[vid]}
        if "nozzle" in c:
            entry["nozzle"] = c["nozzle"]
        manifest["sprites"][f"veh_{vid}"] = entry
        print(f"veh_{vid}.png  {w}x{h}px  ({LENGTHS[vid]} m long, {h / PX_PER_M:.2f} m tall)")
    with open(os.path.join(GEN, "sprites.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)
    if not manifest["sprites"]:
        print("no vehicle art in art/source/vehicles: every vehicle uses its code-drawn art")


if __name__ == "__main__":
    main()
