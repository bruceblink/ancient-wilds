"""Check side selection and local edits for the Boss cuff branches."""

from pathlib import Path
import json
import sys
import unittest

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from pack_cuffs import CUFF_CENTERS, ROOT, action_plan, blend_region, find_cuffs, read_poses
from pack_motion import clean_image, visible_image


def gold_pixels(image, box):
    crop = image.crop(box)
    hsv = np.asarray(crop.convert("RGB").convert("HSV"))
    h, s, v = np.moveaxis(hsv, -1, 0)
    alpha = np.asarray(crop.getchannel("A"))
    return int(np.count_nonzero((h >= 12) & (h <= 42) & (s > 125) & (v > 145) & (alpha > 128)))


def output_boxes(source, hints, spec, index, entry, scale):
    bounds = clean_image(source).getbbox()
    boxes = find_cuffs(source, hints)
    dx, dy, multiplier = spec.get("adjust", {}).get(str(index), [0, 0, 1])
    factor = scale * multiplier
    width = round((bounds[2] - bounds[0]) * factor)
    height = round((bounds[3] - bounds[1]) * factor)
    x = round(-width / 2 + dx * spec["height"]) + entry["anchorX"]
    y = round(-height + dy * spec["height"]) + entry["anchorY"]
    return [
        (round(x + (l - bounds[0]) * factor), round(y + (t - bounds[1]) * factor),
         round(x + (r - bounds[0]) * factor), round(y + (b - bounds[1]) * factor))
        for l, t, r, b in boxes
    ]


class CuffTests(unittest.TestCase):
    def test_side_plans_disable_only_the_related_attack(self):
        left = action_plan("left")
        right = action_plan("right")
        self.assertIn("slam", left["actions"])
        self.assertNotIn("sweep", left["actions"])
        self.assertEqual(left["fallback"], {"sweep": "struggle"})
        self.assertIn("sweep", right["actions"])
        self.assertNotIn("slam", right["actions"])
        self.assertEqual(right["fallback"], {"slam": "struggle"})
        self.assertIn("break", left["actions"])
        self.assertIn("break", right["actions"])

    def test_local_edit_keeps_pixels_outside_region(self):
        original = Image.new("RGBA", (100, 100), (20, 80, 70, 255))
        edited = Image.new("RGBA", original.size, (180, 80, 70, 255))
        result = blend_region(original, edited, (30, 30, 60, 60))
        self.assertEqual(result.getpixel((5, 5)), original.getpixel((5, 5)))
        self.assertEqual(result.getpixel((45, 45)), edited.getpixel((45, 45)))

    def test_cuffs_are_ordered_by_screen_position(self):
        image = Image.new("RGBA", (400, 400))
        draw = ImageDraw.Draw(image)
        draw.rectangle((35, 260, 95, 310), fill=(255, 170, 15, 255))
        draw.rectangle((165, 300, 230, 360), fill=(255, 170, 15, 255))
        left, right = find_cuffs(image)
        self.assertLess(left[0], right[0])

    def test_packaged_branches_remove_only_the_selected_cuff(self):
        config = json.loads((ROOT / "scripts/motion.json").read_text(encoding="utf-8"))["mingfan"]
        master, _ = read_poses("master", {})
        for side, removed in (("left", 0), ("right", 1)):
            for action in action_plan(side)["actions"]:
                if action == "break":
                    continue
                with self.subTest(side=side, action=action):
                    spec = config[action]
                    poses, _ = read_poses(action, spec)
                    scale = spec.get("poseHeight", spec["height"]) / max(visible_image(p).height for p in poses)
                    base = ROOT / "assets/runtime/motion/mingfan" / action
                    branch = ROOT / f"assets/runtime/motion/mingfan-{side}-broken" / action
                    clip = json.loads((base / "clip.json").read_text(encoding="utf-8"))
                    changed = json.loads((branch / "clip.json").read_text(encoding="utf-8"))
                    for index, entry in enumerate(clip["frames"]):
                        if entry is None:
                            continue
                        source = master[0] if index == 0 else poses[index - 1]
                        hints = CUFF_CENTERS["master"][0] if index == 0 else CUFF_CENTERS[action][index - 1]
                        factor = spec["height"] / visible_image(source).height if index == 0 else scale
                        boxes = output_boxes(source, hints, spec, index, entry, factor)
                        with Image.open(base / entry["file"]) as original, Image.open(branch / changed["frames"][index]["file"]) as edited:
                            counts = [(gold_pixels(original, box), gold_pixels(edited, box)) for box in boxes]
                        for cuff, (before, after) in enumerate(counts):
                            self.assertGreater(before, 0, (index, cuff))
                            ratio = after / before
                            if cuff == removed:
                                self.assertLess(ratio, 0.35, (index, cuff, ratio))
                            else:
                                self.assertGreater(ratio, 0.85, (index, cuff, ratio))


if __name__ == "__main__":
    unittest.main()
