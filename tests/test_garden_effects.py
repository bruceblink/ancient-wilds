"""Check deterministic garden motion without starting Blender."""

import math
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts/garden"))
from effects import cycle_fraction, fall_sample, wind_sample, ripple_sample


class GardenEffectsTests(unittest.TestCase):
    def test_motion_repeats_after_the_shot(self):
        for frame in (1, 17, 99, 230, 360):
            for sample in (
                lambda f: fall_sample(f, 13, 60, -4.7, 3.11, 1.84),
                lambda f: wind_sample(f, 0.7, (-5, 9, 4)),
                lambda f: ripple_sample(f, 12, 90),
            ):
                a, b = sample(frame), sample(frame + 360)
                for x, y in zip(a, b):
                    self.assertAlmostEqual(x, y)

    def test_fall_fades_at_both_ends(self):
        self.assertEqual(cycle_fraction(1, 0, 60), 0)
        top = fall_sample(1, 0, 60, -4.7, 3.11, 1.84)
        middle = fall_sample(31, 0, 60, -4.7, 3.11, 1.84)
        self.assertAlmostEqual(top[1], 3.11)
        self.assertAlmostEqual(top[2], 0)
        self.assertAlmostEqual(middle[1], (3.11 + 1.84) / 2)
        self.assertAlmostEqual(middle[2], 1)
        self.assertTrue(all(math.isfinite(v) for v in middle))

    def test_ripple_expands_and_fades(self):
        start = ripple_sample(1, 0, 90)
        middle = ripple_sample(46, 0, 90)
        end = ripple_sample(90, 0, 90)
        self.assertLess(start[0], middle[0])
        self.assertLess(middle[0], end[0])
        self.assertAlmostEqual(start[1], 0)
        self.assertGreater(middle[1], end[1])


if __name__ == "__main__":
    unittest.main()
