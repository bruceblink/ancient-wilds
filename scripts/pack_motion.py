#!/usr/bin/env python3
"""Register transparent motion studies to the approved character stills."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
ALPHA_MIN = 32


def clean_image(image):
    """Remove weak alpha noise and small disconnected components."""
    pixels = np.array(image.convert("RGBA"))
    alpha = pixels[:, :, 3]
    labels, count = ndimage.label(alpha >= ALPHA_MIN)
    if not count:
        raise ValueError("Image has no visible figure")
    areas = np.bincount(labels.ravel())
    largest = int(areas[1:].max())
    keep = areas >= max(12, round(largest * 0.0002))
    keep[0] = False
    mask = ndimage.binary_dilation(keep[labels], iterations=2)
    pixels[:, :, 3] = np.where(mask, alpha, 0)
    result = Image.fromarray(pixels)
    if result.getbbox() is None:
        raise ValueError("Image has no visible components after cleaning")
    return result


def split_sheet(image, spec):
    """Read custom pixel rectangles or a row-major grid of poses."""
    width, height = image.size
    if "crops" in spec:
        boxes = []
        for x, y, w, h in spec["crops"]:
            if x < 0 or y < 0 or w <= 0 or h <= 0 or x + w > width or y + h > height:
                raise ValueError("Pose crop is outside the source sheet")
            boxes.append((x, y, x + w, y + h))
    else:
        cols, rows = spec["cols"], spec["rows"]
        if cols < 1 or rows < 1:
            raise ValueError("Grid dimensions must be positive")
        boxes = [
            (round(x * width / cols), round(y * height / rows),
             round((x + 1) * width / cols), round((y + 1) * height / rows))
            for y in range(rows) for x in range(cols)
        ]
    return [image.crop(box) for box in boxes]


def load_motion_sheets(root, actor, action, spec):
    """Read pose sheets in order, retaining each source for the clip record."""
    sheets = spec.get("sheets")
    if sheets is None:
        sheets = [dict(spec, path=f"assets/source/motion/{actor}/{action}.png")]
    if not sheets:
        raise ValueError("At least one pose sheet is required")
    poses, paths = [], []
    for sheet in sheets:
        path = root / sheet["path"]
        with Image.open(path) as image:
            poses.extend(split_sheet(image.convert("RGBA"), sheet))
        paths.append(path)
    return poses, paths


def visible_image(image):
    cleaned = clean_image(image)
    return cleaned.crop(cleaned.getbbox())


def scale_image(image, scale):
    size = tuple(max(1, round(n * scale)) for n in image.size)
    return image.resize(size, Image.Resampling.LANCZOS)


def render_clip(master, poses, spec):
    """Use one scale per sheet and place every pose relative to a shared root."""
    used = {int(index) for index, _ in spec["timeline"]}
    if not used or min(used) < 0 or max(used) > len(poses):
        raise ValueError("Timeline refers to a missing pose")
    height = spec["height"]
    if height <= 0 or any(ticks <= 0 for _, ticks in spec["timeline"]):
        raise ValueError("Height and frame durations must be positive")
    source = {0: visible_image(master)}
    source.update({i: visible_image(pose) for i, pose in enumerate(poses, 1) if i in used})
    master_scale = height / source[0].height
    pose_scale = spec.get("poseHeight", height) / max(
        (image.height for i, image in source.items() if i), default=1
    )
    placed = {}
    for index in sorted(used):
        dx, dy, multiplier = spec.get("adjust", {}).get(str(index), [0, 0, 1])
        if multiplier <= 0:
            raise ValueError("Pose scale must be positive")
        image = scale_image(source[index], (master_scale if index == 0 else pose_scale) * multiplier)
        x = round(-image.width / 2 + dx * height)
        y = round(-image.height + dy * height)
        placed[index] = (image, x, y)
    left = min(x for image, x, y in placed.values())
    top = min(y for image, x, y in placed.values())
    right = max(x + image.width for image, x, y in placed.values())
    bottom = max(y + image.height for image, x, y in placed.values())
    frames = {}
    for index, (image, x, y) in placed.items():
        canvas = Image.new("RGBA", (right - left, bottom - top))
        canvas.alpha_composite(image, (x - left, y - top))
        frames[index] = canvas
    return frames, (-left, -top)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def review_sheet(frames, anchor):
    """Show each registered frame against the same ground line."""
    indices = sorted(frames)
    tile = (250, 220)
    sheet = Image.new("RGB", (tile[0] * len(indices), tile[1]), (36, 34, 44))
    draw = ImageDraw.Draw(sheet)
    for col, index in enumerate(indices):
        frame = frames[index].copy()
        frame.thumbnail((tile[0] - 16, tile[1] - 30), Image.Resampling.LANCZOS)
        x = col * tile[0] + (tile[0] - frame.width) // 2
        y = tile[1] - 24 - frame.height
        sheet.paste(frame, (x, y), frame)
        draw.text((col * tile[0] + 8, tile[1] - 18), f"Frame {index}", fill="white")
    return sheet


def pack_action(actor, action, spec, root=ROOT):
    master_path = root / "assets/source/g3" / f"{actor}.png"
    with Image.open(master_path) as image:
        master = image.convert("RGBA")
    poses, sheet_paths = load_motion_sheets(root, actor, action, spec)
    frames, anchor = render_clip(master, poses, spec)
    output = root / "assets/runtime/motion" / actor / action
    output.mkdir(parents=True, exist_ok=True)
    entries = [None] * (max(frames) + 1)
    for index, frame in frames.items():
        filename = f"{index}.webp"
        frame.save(output / filename, "WEBP", lossless=True, method=6)
        box = frame.getchannel("A").point(lambda value: 255 if value >= ALPHA_MIN else 0).getbbox()
        left, top, right, bottom = box
        entries[index] = {"file": filename, "width": frame.width, "height": frame.height,
                          "anchorX": anchor[0], "anchorY": anchor[1],
                          "bounds": {"x": left, "y": top, "width": right - left, "height": bottom - top}}
    sources = {"master": {"path": master_path.relative_to(root).as_posix(),
                          "sha256": sha256(master_path)}}
    for index, path in enumerate(sheet_paths, 1):
        key = "sheet" if index == 1 else f"sheet{index}"
        sources[key] = {"path": path.relative_to(root).as_posix(), "sha256": sha256(path)}
    clip = dict(spec, frames=entries, sources=sources)
    (output / "clip.json").write_text(json.dumps(clip, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    review = root / ".tools/motion-review"
    review.mkdir(parents=True, exist_ok=True)
    review_sheet(frames, anchor).save(review / f"{actor}-{action}.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--actor", help="Build only this actor")
    parser.add_argument("--action", help="Build only this action")
    args = parser.parse_args()
    config = json.loads((ROOT / "scripts/motion.json").read_text(encoding="utf-8"))
    if args.actor and args.actor not in config:
        parser.error("Unknown actor")
    for actor, actions in config.items():
        if args.actor and args.actor != actor:
            continue
        if args.action and args.action not in actions:
            if args.actor:
                parser.error("Unknown action")
            continue
        for action, spec in actions.items():
            if not args.action or args.action == action:
                pack_action(actor, action, spec)
                print(f"Packed {actor}/{action}")


if __name__ == "__main__":
    main()
