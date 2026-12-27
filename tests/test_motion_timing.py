"""Check animation timing against the documented 60 Hz combat rules."""

import json
from pathlib import Path
import sys
import unittest

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pack_motion import load_motion_sheets, render_clip


class MotionTimingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.motion = json.loads((ROOT / "scripts/motion.json").read_text(encoding="utf-8"))

    def test_actions_and_frame_references(self):
        self.assertEqual(set(self.motion["cen"]), {"idle", "run", "attack", "dodge", "hurt", "defeat"})
        self.assertEqual(set(self.motion["mingfan"]), {"idle", "sweep", "slam", "gust", "struggle", "release"})
        for actor, actions in self.motion.items():
            for name, clip in actions.items():
                with self.subTest(actor=actor, action=name):
                    sheets = clip.get("sheets", [clip])
                    count = sum(len(s["crops"]) if "crops" in s else s["cols"] * s["rows"]
                                for s in sheets)
                    expected = 12 if (actor, name) == ("cen", "run") else (
                        8 if actor == "cen" and name in {"attack", "dodge"} else 4
                    )
                    self.assertEqual(count, expected)
                    self.assertEqual(clip["height"], 144 if actor == "cen" else 720)
                    for frame, ticks in clip["timeline"]:
                        self.assertTrue(0 <= frame <= count)
                        self.assertGreater(ticks, 0)

    def test_run_covers_both_halves_in_order(self):
        clip = self.motion["cen"]["run"]
        self.assertEqual([frame for frame, _ in clip["timeline"]], list(range(1, 13)))
        self.assertEqual(len(clip["sheets"]), 2)
        durations = dict(clip["timeline"])
        self.assertLess(durations[6], durations[5])
        self.assertLess(durations[12], durations[11])
        for frame in ("1", "7", "12"):
            self.assertLess(clip["adjust"][frame][1], 0)

    def test_run_alternates_bright_boot_and_keeps_support_feet_grounded(self):
        clip = self.motion["cen"]["run"]
        poses, _ = load_motion_sheets(ROOT, "cen", "run", clip)
        with Image.open(ROOT / "assets/source/g3/cen.png") as master:
            frames, (root_x, ground_y) = render_clip(master, poses, clip)
        for index, bright_side in ((1, "right"), (7, "left")):
            with self.subTest(frame=index):
                pixels = np.asarray(frames[index])
                red, green, blue, alpha = np.moveaxis(pixels, 2, 0)
                y, x = np.indices(red.shape)
                boot = ((alpha >= 64) & (red > 120) & (green > 65) & (blue < 130)
                        & (red > green.astype(float) * 1.25)
                        & (red > blue.astype(float) * 1.3)
                        & (y >= ground_y - 24) & (y <= ground_y + 2))
                left, right = int((boot & (x < root_x)).sum()), int((boot & (x >= root_x)).sum())
                bright, dark = (left, right) if bright_side == "left" else (right, left)
                self.assertGreater(bright, 20)
                self.assertGreater(bright, dark * 2)
        for index in (2, 3, 4, 5, 8, 9, 10, 11):
            with self.subTest(landing=index):
                alpha = frames[index].getchannel("A").point(lambda value: 255 if value >= 32 else 0)
                self.assertLessEqual(abs(ground_y - alpha.getbbox()[3]), 3)

    def test_combat_durations_and_phases(self):
        expected = {
            ("cen", "attack"): (27, [0, 9, 15]),
            ("cen", "dodge"): (27, [0, 5, 18]),
            ("mingfan", "sweep"): (84, [0, 42, 51]),
            ("mingfan", "slam"): (103, [0, 57, 64]),
            ("mingfan", "gust"): (135, [0, 75, 93]),
            ("mingfan", "struggle"): (48, [0, 24]),
        }
        for (actor, name), (duration, phases) in expected.items():
            with self.subTest(actor=actor, action=name):
                clip = self.motion[actor][name]
                self.assertFalse(clip["loop"])
                self.assertEqual(sum(t for _, t in clip["timeline"]), duration)
                self.assertEqual([t for t, _ in clip["phases"]], phases)

    def test_loop_and_terminal_states(self):
        for actor, name in (("cen", "idle"), ("cen", "run"), ("mingfan", "idle")):
            self.assertTrue(self.motion[actor][name]["loop"])
        for actor, name in (("cen", "defeat"), ("mingfan", "release")):
            clip = self.motion[actor][name]
            self.assertFalse(clip["loop"])
            self.assertEqual(clip["timeline"][-1][0], 4)


if __name__ == "__main__":
    unittest.main()
