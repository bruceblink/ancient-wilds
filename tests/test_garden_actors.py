"""Check shot timing and camera projection without importing Blender."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/garden"))
from actors import pose_ref, sample_pose, screen_to_world, shot_state


class GardenActorTests(unittest.TestCase):
    def test_projection_uses_camera_distance(self):
        self.assertEqual(screen_to_world(960, 0), 0)
        self.assertAlmostEqual(screen_to_world(1060, 0), 1)
        self.assertAlmostEqual(screen_to_world(1060, 1), 25 / 24)

    def test_pose_timing_loops_and_holds(self):
        clip = {"timeline": [[0, 4], [2, 3], [1, 2]], "loop": True}
        self.assertEqual(sample_pose(clip, 4), 2)
        self.assertEqual(sample_pose(clip, 9), 0)
        clip["loop"] = False
        self.assertEqual(sample_pose(clip, 100), 1)

    def test_shot_has_dodge_strike_and_broken_cuff(self):
        self.assertEqual(shot_state(54)["hero"]["action"], "dodge")
        self.assertEqual(shot_state(68)["hero"]["action"], "attack")
        self.assertEqual(shot_state(70)["boss"]["action"], "break")
        self.assertEqual(shot_state(110)["boss"]["action"], "slam")
        self.assertEqual(shot_state(218)["boss"]["action"], "gust")
        self.assertEqual(shot_state(359)["hero"]["action"], "idle")

    def test_first_strike_meets_the_lowered_cuff(self):
        state = shot_state(69)
        self.assertGreater(state["hero"]["lift"], 0.5)
        self.assertEqual(pose_ref(state["boss"]), ("mingfan", "sweep", 51))
        self.assertEqual(shot_state(72)["boss"]["action"], "break")
        self.assertEqual(shot_state(80)["hero"]["lift"], 0)


if __name__ == "__main__":
    unittest.main()
