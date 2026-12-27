"""Check source sheet extraction and fixed-scale motion registration."""

import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from pack_motion import clean_image, load_motion_sheets, render_clip, split_sheet


def figure(width, height):
    image = Image.new("RGBA", (width, height))
    ImageDraw.Draw(image).rectangle((5, 5, width - 6, height - 6), fill=(80, 120, 160, 255))
    return image


class MotionPackTests(unittest.TestCase):
    def test_clean_removes_disconnected_specks(self):
        image = figure(40, 40)
        image.putpixel((0, 0), (255, 0, 255, 255))
        result = clean_image(image)
        self.assertEqual(result.getpixel((0, 0))[3], 0)
        self.assertEqual(result.getpixel((10, 10))[3], 255)

    def test_sheet_order_and_custom_crops(self):
        sheet = Image.new("RGBA", (80, 80))
        poses = split_sheet(sheet, {"cols": 2, "rows": 2})
        self.assertEqual([p.size for p in poses], [(40, 40)] * 4)
        poses = split_sheet(sheet, {"crops": [[10, 12, 20, 25]]})
        self.assertEqual(poses[0].size, (20, 25))

    def test_multiple_sheets_preserve_order_and_provenance(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            Image.new("RGBA", (80, 40), "red").save(root / "first.png")
            Image.new("RGBA", (60, 40), "blue").save(root / "second.png")
            spec = {"sheets": [
                {"path": "first.png", "cols": 2, "rows": 1},
                {"path": "second.png", "crops": [[10, 0, 20, 40]]},
            ]}
            poses, paths = load_motion_sheets(root, "cen", "attack", spec)
            self.assertEqual([p.size for p in poses], [(40, 40), (40, 40), (20, 40)])
            self.assertEqual([p.getpixel((0, 0)) for p in poses], [
                (255, 0, 0, 255), (255, 0, 0, 255), (0, 0, 255, 255),
            ])
            self.assertEqual(paths, [root / "first.png", root / "second.png"])

    def test_legacy_sheet_is_still_supported(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "assets/source/motion/cen/idle.png"
            path.parent.mkdir(parents=True)
            Image.new("RGBA", (80, 80), "red").save(path)
            poses, paths = load_motion_sheets(root, "cen", "idle", {"cols": 2, "rows": 2})
            self.assertEqual(len(poses), 4)
            self.assertEqual(paths, [path])

    def test_registration_keeps_pose_scale_and_applies_offset(self):
        master = figure(40, 40)
        poses = [figure(40, 40), figure(40, 30)]
        spec = {"height": 60, "poseHeight": 60, "timeline": [[0, 6], [1, 6], [2, 6]],
                "adjust": {"2": [0.1, -0.2, 1]}}
        frames, anchor = render_clip(master, poses, spec)
        self.assertEqual(set(frames), {0, 1, 2})
        self.assertEqual(len({frame.size for frame in frames.values()}), 1)
        self.assertGreater(anchor[1], 0)
        # A shorter pose stays shorter and its raised feet are above the baseline.
        a, b = frames[1].getbbox(), frames[2].getbbox()
        self.assertLess(b[3] - b[1], a[3] - a[1])
        self.assertLess(b[3], a[3])


if __name__ == "__main__":
    unittest.main()
