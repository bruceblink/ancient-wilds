"""Check the camera projection and stage coordinates without starting Blender."""

import math
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts/garden"))
from stage import (CAMERA_Y, CAMERA_Z, FPS, FRAME_COUNT, image_plane_size,
                   landmark_transform, project, unproject, camera_x)
from render import configure_quality


class GardenStageTests(unittest.TestCase):
    def test_direct_render_settings_are_reversible(self):
        scene = SimpleNamespace(cycles=SimpleNamespace(),
                                render=SimpleNamespace(image_settings=SimpleNamespace()))
        configure_quality(scene, True)
        self.assertEqual(scene.cycles.max_bounces, 0)
        self.assertFalse(scene.cycles.use_denoising)
        self.assertFalse(scene.cycles.use_adaptive_sampling)
        self.assertFalse(scene.cycles.use_light_tree)
        self.assertEqual(scene.render.image_settings.compression, 12)
        configure_quality(scene, False)
        self.assertEqual(scene.cycles.max_bounces, 1)
        self.assertTrue(scene.cycles.use_denoising)
        self.assertTrue(scene.cycles.use_adaptive_sampling)
        self.assertTrue(scene.cycles.use_light_tree)

    def test_game_plane_matches_design_pixels(self):
        self.assertEqual(project(0, 0, 0), (960, 965))
        self.assertEqual(project(1, 0, 0), (1060, 965))
        self.assertEqual(project(0, 0, 1), (960, 865))
        self.assertEqual((FPS, FRAME_COUNT), (30, 360))

    def test_projection_round_trip_and_parallax(self):
        for y in (0, 10, 95):
            x, z = unproject(625, 557, y)
            u, v = project(x, y, z)
            self.assertAlmostEqual(u, 625)
            self.assertAlmostEqual(v, 557)
        near = project(0, 0, 0, camera_x=1)[0]
        far = project(0, 95, 0, camera_x=1)[0]
        self.assertGreater(abs(960 - near), abs(960 - far))

    def test_vertical_plane_matches_projected_extent(self):
        width, height = image_plane_size(10)
        self.assertAlmostEqual(width / height, 16 / 9)
        self.assertAlmostEqual(project(width / 2, 10, CAMERA_Z)[0], 1920)
        self.assertAlmostEqual(project(0, 10, CAMERA_Z + height / 2)[1], 0)

    def test_landmark_anchor_and_camera_motion(self):
        transform = landmark_transform(500, 700)
        self.assertAlmostEqual(transform["height"], 9.65)
        self.assertAlmostEqual(transform["width"] / transform["height"], 500 / 700)
        self.assertEqual(transform["bottom"], 0)
        self.assertAlmostEqual(camera_x(1), 0.7)
        self.assertAlmostEqual(camera_x(360), -0.7)
        self.assertLessEqual(abs(camera_x(180)), 0.01)
        self.assertTrue(math.isfinite(CAMERA_Y))


if __name__ == "__main__":
    unittest.main()
