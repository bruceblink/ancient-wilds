#!/usr/bin/env python3
"""Compose locally edited wrists onto the existing Boss animation frames."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage, optimize

from pack_motion import ALPHA_MIN, clean_image, scale_image, sha256, split_sheet, visible_image

ROOT = Path(__file__).resolve().parents[1]
ORIGINAL = ROOT / "assets/source/motion/mingfan"
EDITED = ROOT / "assets/source/motion-v2/mingfan"
RUNTIME = ROOT / "assets/runtime/motion"

# Approximate amber centers in each source crop, from screen left to right.
CUFF_CENTERS = {
    "master": [[(.13, .63), (.44, .78)]],
    "idle": [[(.17, .69), (.47, .83)], [(.14, .65), (.44, .83)],
             [(.17, .62), (.46, .76)], [(.14, .64), (.43, .76)]],
    "sweep": [[(.24, .66), (.47, .77)], [(.16, .62), (.56, .78)],
              [(.20, .72), (.55, .74)], [(.19, .61), (.48, .74)]],
    "slam": [[(.23, .83), (.44, .54)], [(.14, .81), (.44, .82)],
             [(.14, .78), (.49, .79)], [(.15, .79), (.41, .80)]],
    "gust": [[(.15, .63), (.40, .80)], [(.22, .76), (.46, .79)],
             [(.16, .76), (.40, .77)], [(.15, .71), (.40, .81)]],
    "struggle": [[(.14, .72), (.42, .84)], [(.26, .58), (.40, .62)],
                 [(.18, .77), (.47, .80)], [(.16, .77), (.44, .81)]],
}


def action_plan(side):
    """Map an unavailable attack to the harmless struggle animation."""
    if side not in ("left", "right"):
        raise ValueError("Unknown cuff side")
    disabled = "sweep" if side == "left" else "slam"
    attack = "slam" if side == "left" else "sweep"
    return {"actions": ["idle", attack, "gust", "struggle", "break"],
            "fallback": {disabled: "struggle"}}


def find_cuffs(image, hints=None):
    """Find the amber cuffs and return their boxes from screen left to right."""
    pixels = np.asarray(image.convert("RGBA"))
    hsv = np.asarray(image.convert("RGB").convert("HSV"))
    h, s, v = np.moveaxis(hsv, -1, 0)
    height, width = h.shape
    yy, xx = np.indices(h.shape)
    gold = ((h >= 12) & (h <= 42) & (s > 125) & (v > 145)
            & (pixels[:, :, 3] > 128))
    if hints:
        boxes = []
        distance = np.stack([((xx / width - x) / 0.115) ** 2
                             + ((yy / height - y) / 0.09) ** 2 for x, y in hints])
        nearest = np.argmin(distance, axis=0)
        for index, (x, y) in enumerate(hints):
            near = (distance[index] < 1) & (nearest == index)
            ys, xs = np.where(gold & near)
            if len(xs) < 20:
                raise ValueError(f"No cuff near {x}, {y}")
            boxes.append((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
        return boxes
    region = (yy > height * 0.57) & (xx < width * 0.63)
    labels, count = ndimage.label(ndimage.binary_dilation(gold & region, iterations=3))
    if count < 2:
        raise ValueError("Could not locate two cuffs")
    areas = np.bincount(labels.ravel())
    ids = np.argsort(areas[1:])[-2:] + 1
    boxes = []
    for label in ids:
        ys, xs = np.where(labels == label)
        boxes.append((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    return sorted(boxes, key=lambda box: box[0])


def blend_region(original, edited, box, padding=8, feather=3):
    """Replace only the cuff and its immediate outline."""
    if original.size != edited.size:
        raise ValueError("Original and edit must share a canvas")
    left, top, right, bottom = box
    mask = Image.new("L", original.size)
    ImageDraw.Draw(mask).rounded_rectangle(
        (left - padding, top - padding, right + padding, bottom + padding),
        radius=max(1, padding), fill=255,
    )
    if feather:
        mask = mask.filter(ImageFilter.GaussianBlur(feather))
    return Image.composite(edited.convert("RGBA"), original.convert("RGBA"), mask)


def align_edit(original, edited, box):
    """Align the edited wrist using the surrounding unchanged pixels."""
    if original.size != edited.size:
        raise ValueError("Original and edit must share a canvas")
    a = np.asarray(original.convert("RGBA"), dtype=np.float32)
    b = np.asarray(edited.convert("RGBA"), dtype=np.float32)
    a[:, :, :3] *= a[:, :, 3:4] / 255
    b[:, :, :3] *= b[:, :, 3:4] / 255
    left, top, right, bottom = box
    cx, cy = (left + right) / 2, (top + bottom) / 2
    margin = max(12, round(original.width * 0.04))
    y0, y1 = max(0, top - margin), min(original.height, bottom + margin)
    x0, x1 = max(0, left - margin), min(original.width, right + margin)
    yy, xx = np.mgrid[y0:y1:2, x0:x1:2]
    ring = (xx < left - 3) | (xx >= right + 3) | (yy < top - 3) | (yy >= bottom + 3)
    target = ndimage.gaussian_filter(a, (2, 2, 0))[yy[ring], xx[ring]]
    smooth = ndimage.gaussian_filter(b, (2, 2, 0))

    def coords(params, y, x):
        dx, dy, scale = params
        return (cy + (y - cy) * scale + dy, cx + (x - cx) * scale + dx)

    def loss(params):
        sy, sx = coords(params, yy[ring], xx[ring])
        sample = np.stack([ndimage.map_coordinates(smooth[:, :, c], (sy, sx), order=1)
                           for c in range(4)], axis=-1)
        return np.minimum((target - sample) ** 2, 900).mean()

    result = optimize.minimize(loss, (0, 0, 1), method="Powell",
                               bounds=((-margin, margin), (-margin, margin), (0.94, 1.06)),
                               options={"maxiter": 30, "xtol": 0.1})
    y, x = np.indices(a.shape[:2], dtype=np.float32)
    sy, sx = coords(result.x, y, x)
    warped = np.stack([ndimage.map_coordinates(b[:, :, c], (sy, sx), order=1)
                       for c in range(4)], axis=-1)
    alpha = warped[:, :, 3:4]
    warped[:, :, :3] = np.divide(warped[:, :, :3] * 255, alpha,
                                  out=np.zeros_like(warped[:, :, :3]), where=alpha > 0)
    return Image.fromarray(np.clip(warped, 0, 255).astype(np.uint8))


def read_poses(action, spec):
    if action == "master":
        with Image.open(ROOT / "assets/source/g3/mingfan.png") as source:
            original = source.convert("RGBA")
        with Image.open(EDITED / "master.png") as source:
            return [original], [source.convert("RGBA")]
    with Image.open(ORIGINAL / f"{action}.png") as source:
        original = split_sheet(source.convert("RGBA"), spec)
    with Image.open(EDITED / f"{action}.png") as source:
        edited = split_sheet(source.convert("RGBA"), spec)
    return original, edited


def patch_pose(original, edited, hints, side):
    boxes = find_cuffs(original, hints)
    box = boxes[0 if side == "left" else 1]
    aligned = align_edit(original, edited, box)
    padding = max(5, round(original.width * 0.014))
    return blend_region(original, aligned, box, padding, max(2, padding // 3))


def register_pose(original, patched, spec, index, size, anchor, scale):
    """Keep the original frame's scale and root when applying a wrist patch."""
    cleaned = clean_image(original)
    box = cleaned.getbbox()
    patched = clean_image(patched).crop(box)
    dx, dy, multiplier = spec.get("adjust", {}).get(str(index), [0, 0, 1])
    image = scale_image(patched, scale * multiplier)
    x = round(-image.width / 2 + dx * spec["height"]) + anchor[0]
    y = round(-image.height + dy * spec["height"]) + anchor[1]
    canvas = Image.new("RGBA", size)
    canvas.alpha_composite(image, (x, y))
    return canvas


def frame_entry(image, filename, anchor):
    box = image.getchannel("A").point(lambda a: 255 if a >= ALPHA_MIN else 0).getbbox()
    left, top, right, bottom = box
    return {"file": filename, "width": image.width, "height": image.height,
            "anchorX": anchor[0], "anchorY": anchor[1],
            "bounds": {"x": left, "y": top, "width": right - left, "height": bottom - top}}


def write_clip(folder, spec, images, anchor, sources, side):
    folder.mkdir(parents=True, exist_ok=True)
    entries = [None] * (max(images) + 1)
    for index, image in images.items():
        filename = f"{index}.webp"
        image.save(folder / filename, "WEBP", lossless=True, method=6)
        entries[index] = frame_entry(image, filename, anchor)
    clip = dict(spec, frames=entries, sources=sources,
                branch={"brokenCuff": side, "fallback": action_plan(side)["fallback"]})
    (folder / "clip.json").write_text(json.dumps(clip, ensure_ascii=False, indent=2) + "\n",
                                      encoding="utf-8")


def describe(path):
    return {"path": path.relative_to(ROOT).as_posix(), "sha256": sha256(path)}


def build_action(side, action, spec):
    base = RUNTIME / "mingfan" / action
    clip = json.loads((base / "clip.json").read_text(encoding="utf-8"))
    entries = clip["frames"]
    original, edited = read_poses(action, spec)
    master, master_edit = read_poses("master", {})
    originals = [master[0], *original]
    edits = [master_edit[0], *edited]
    heights = [visible_image(pose).height for pose in original]
    pose_scale = spec.get("poseHeight", spec["height"]) / max(heights)
    images = {}
    anchor = None
    for index, entry in enumerate(entries):
        if entry is None:
            continue
        anchor = (entry["anchorX"], entry["anchorY"])
        source_index = index
        hints = CUFF_CENTERS["master"][0] if index == 0 else CUFF_CENTERS[action][index - 1]
        patched = patch_pose(originals[source_index], edits[source_index], hints, side)
        scale = spec["height"] / visible_image(master[0]).height if index == 0 else pose_scale
        images[index] = register_pose(originals[source_index], patched, spec, index,
                                      (entry["width"], entry["height"]), anchor, scale)
    sources = {"originalClip": describe(base / "clip.json"),
               "originalSheet": describe(ORIGINAL / f"{action}.png"),
               "editedSheet": describe(EDITED / f"{action}.png"),
               "master": describe(ROOT / "assets/source/g3/mingfan.png"),
               "editedMaster": describe(EDITED / "master.png")}
    write_clip(RUNTIME / f"mingfan-{side}-broken" / action, spec, images, anchor, sources, side)


def build_break(side):
    """Begin with both cuffs intact, then show the broken wrist and a struggle."""
    idle = RUNTIME / "mingfan/idle"
    struggle = RUNTIME / f"mingfan-{side}-broken/struggle"
    initial = json.loads((idle / "clip.json").read_text(encoding="utf-8"))["frames"][0]
    follow = json.loads((struggle / "clip.json").read_text(encoding="utf-8"))["frames"]
    selected = [(idle, initial), (struggle, follow[0]), (struggle, follow[1]),
                (struggle, follow[2]), (struggle, follow[3]), (struggle, follow[4])]
    left = max(entry["anchorX"] for _, entry in selected)
    top = max(entry["anchorY"] for _, entry in selected)
    right = max(entry["width"] - entry["anchorX"] for _, entry in selected)
    bottom = max(entry["height"] - entry["anchorY"] for _, entry in selected)
    size = (left + right, top + bottom)
    images = {}
    for index, (folder, entry) in enumerate(selected):
        canvas = Image.new("RGBA", size)
        with Image.open(folder / entry["file"]) as image:
            canvas.alpha_composite(image.convert("RGBA"),
                                   (left - entry["anchorX"], top - entry["anchorY"]))
        images[index] = canvas
    spec = {"height": 720, "loop": False,
            "timeline": [[0, 8], [1, 4], [2, 10], [3, 8], [4, 8], [5, 10]],
            "phases": [[0, "双箍受力"], [8, "根箍破坏"], [12, "挣扎"]]}
    sources = {"intact": describe(idle / "clip.json"),
               "broken": describe(struggle / "clip.json")}
    write_clip(RUNTIME / f"mingfan-{side}-broken/break", spec, images, (left, top), sources, side)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--side", choices=("left", "right"), help="Build one branch")
    args = parser.parse_args()
    config = json.loads((ROOT / "scripts/motion.json").read_text(encoding="utf-8"))["mingfan"]
    for side in ([args.side] if args.side else ["left", "right"]):
        for action in action_plan(side)["actions"]:
            if action != "break":
                build_action(side, action, config[action])
                print(f"Packed {side} broken/{action}", flush=True)
        build_break(side)
        print(f"Packed {side} broken/break", flush=True)


if __name__ == "__main__":
    main()
