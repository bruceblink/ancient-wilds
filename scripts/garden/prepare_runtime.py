"""Prepare browser layers and double-broken poses from approved G3 assets.

Run after bake_runtime.py. No generated file needs manual editing.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
MOTION = ROOT / "assets/runtime/motion"
GARDEN = ROOT / "assets/runtime/garden"
ACTORS = ("cen", "mingfan", "mingfan-left-broken", "mingfan-right-broken", "mingfan-both-broken")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def record(path):
    return {"path": path.relative_to(ROOT).as_posix(), "sha256": digest(path)}


def amber_pixels(pixels):
    r, g, b, a = np.moveaxis(pixels.astype(float), 2, 0)
    return (a > 180) & (r > 140) & (r > g * 1.08) & (g > b * 1.35) & (b < 165)


def combine_broken(left, right):
    """Keep the missing left cuff from left and replace the remaining cuff from right.

    The two approved variants share their underlying pose. Restrict the patch
    to amber pixels that are present only in the left-broken image.
    """
    a, b = np.asarray(left), np.asarray(right)
    y, x = np.indices(a.shape[:2])
    delta = np.max(np.abs(a.astype(int) - b.astype(int)), axis=2)
    mask = amber_pixels(a) & ~amber_pixels(b) & (delta > 32) & (x < 510) & (y > 350)
    patch = Image.fromarray((mask * 255).astype("uint8")).filter(ImageFilter.MaxFilter(19))
    protect = Image.fromarray((amber_pixels(b) & ~amber_pixels(a)).astype("uint8") * 255)
    protect = np.asarray(protect.filter(ImageFilter.MaxFilter(9))) > 0
    alpha = np.asarray(patch).copy()
    alpha[protect] = 0
    patch = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(2))
    return Image.composite(right, left, patch)


def build_double():
    inputs, outputs = [], []
    for action in ("idle", "gust", "struggle"):
        left_dir = MOTION / "mingfan-left-broken" / action
        right_dir = MOTION / "mingfan-right-broken" / action
        left_clip = json.loads((left_dir / "clip.json").read_text())
        right_clip = json.loads((right_dir / "clip.json").read_text())
        if left_clip["timeline"] != right_clip["timeline"]:
            raise ValueError(f"Unmatched timelines for {action}")
        out = GARDEN / "motion/mingfan-both-broken" / action
        out.mkdir(parents=True, exist_ok=True)
        for frame in left_clip["frames"]:
            a, b = left_dir / frame["file"], right_dir / frame["file"]
            with Image.open(a) as left, Image.open(b) as right:
                result = combine_broken(left.convert("RGBA"), right.convert("RGBA"))
            target = out / frame["file"]
            result.save(target, lossless=True, method=6)
            inputs.extend((record(a), record(b)))
            outputs.append(record(target))
        left_clip["sources"] = {"method": "combine_broken", "inputs": inputs[-2 * len(left_clip["frames"]):]}
        clip_path = out / "clip.json"
        clip_path.write_text(json.dumps(left_clip, ensure_ascii=False, indent=2) + "\n")
        outputs.append(record(clip_path))
    return inputs, outputs


def build_layers(stage):
    GARDEN.mkdir(parents=True, exist_ok=True)
    outputs = []
    for src, name, lossless in ((stage, "background.webp", False),
                                (ROOT / "assets/source/garden/foliage.png", "foliage.webp", True)):
        with Image.open(src) as image:
            if name == "background.webp":
                # Extend the playable terrace to the far edge of the depth band.
                image = fit_terrace(image.convert("RGB"))
            target = GARDEN / name
            image.save(target, "WEBP", quality=94, lossless=lossless, method=6)
        outputs.append(record(target))
    return outputs


def fit_terrace(image):
    """Keep the painted horizon and put every playable foot position on stone."""
    if image.size != (1920, 1080):
        raise ValueError("Expected a 1920 by 1080 stage")
    output = Image.new("RGB", image.size)
    upper = image.crop((0, 0, 1920, 840)).resize((1920, 740), Image.Resampling.LANCZOS)
    floor = image.crop((0, 840, 1920, 1080)).resize((1920, 340), Image.Resampling.LANCZOS)
    output.paste(upper, (0, 0))
    output.paste(floor, (0, 740))
    return output


def build_manifest():
    clips = {}
    for actor in ACTORS:
        folder = GARDEN / "motion" if actor == "mingfan-both-broken" else MOTION
        for path in sorted((folder / actor).glob("*/clip.json")):
            data = json.loads(path.read_text())
            frames = [None if frame is None else {
                "url": "../" + (path.parent / frame["file"]).relative_to(ROOT).as_posix(),
                "width": frame["width"], "height": frame["height"],
                "anchorX": frame["anchorX"], "anchorY": frame["anchorY"],
            } for frame in data["frames"]]
            clips[f"{actor}.{path.parent.name}"] = {
                "loop": data["loop"], "timeline": data["timeline"],
                "phases": data["phases"], "frames": frames,
            }
    manifest = GARDEN / "manifest.js"
    manifest.write_text("globalThis.AWMedia = " + json.dumps(clips, separators=(",", ":")) + ";\n")
    return record(manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path, required=True, help="PNG from bake_runtime.py")
    args = parser.parse_args()
    inputs, outputs = build_double()
    outputs.extend(build_layers(args.stage))
    outputs.append(build_manifest())
    sources = [record(ROOT / f"assets/source/garden/{name}.png")
               for name in ("far", "stone", "landmark", "foliage")]
    provenance = {
        "description": "G3 已确认场景的静态烘焙层和双箍破坏姿势",
        "license": "项目原创生成资产，沿用 G3 来源记录和许可状态",
        "source_records": ["assets/garden-provenance.json", "assets/motion-provenance.json"],
        "commands": [
            "Blender -b -P scripts/garden/bake_runtime.py -- --output .tools/garden/runtime-stage.png",
            ".venv/bin/python scripts/garden/prepare_runtime.py --stage .tools/garden/runtime-stage.png",
        ],
        "stage_bake": {"sha256": digest(args.stage), "renderer": "Blender 5.3.1 Cycles Metal",
                       "frame": 180, "samples": 16, "direct": True,
                       "processing": "Upper 0–840 to 0–740, floor 840–1080 to 740–1080"},
        "scripts": [record(ROOT / f"scripts/garden/{name}.py")
                    for name in ("bake_runtime", "prepare_runtime", "stage", "render")],
        "scene_inputs": sources, "pose_inputs": inputs, "outputs": outputs,
    }
    (ROOT / "assets/garden-runtime-provenance.json").write_text(
        json.dumps(provenance, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
