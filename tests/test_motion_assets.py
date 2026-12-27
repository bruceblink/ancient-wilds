"""Verify packaged motion, timing and recorded provenance."""

import hashlib
import json
from pathlib import Path
import sys
import unittest

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from index_motion import APPROVED_FINGERPRINT, APPROVED_COMMIT, approval_for, motion_fingerprint


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def alpha_mask(path):
    with Image.open(path) as image:
        return image.getchannel("A").point(lambda value: 255 if value >= 32 else 0)


class MotionAssetTests(unittest.TestCase):
    def test_approval_only_matches_the_recorded_version(self):
        records = {"approvedStills": [], "poseSheets": [], "poseSheetsV2": [],
                   "runtimeFiles": [{"path": "clip.json", "sha256": "original"}]}
        before = motion_fingerprint(records, [])
        records["runtimeFiles"][0]["sha256"] = "changed"
        self.assertNotEqual(before, motion_fingerprint(records, []))
        self.assertTrue(approval_for(APPROVED_FINGERPRINT)["matchesCurrent"])
        self.assertFalse(approval_for(before)["matchesCurrent"])

    def test_manifest_approval_matches_current_fingerprint(self):
        from index_motion import describe, REQUESTS, REQUESTS_V2
        manifest = read_json(ROOT / "assets/motion-provenance.json")
        fingerprint = motion_fingerprint(manifest, [describe(REQUESTS), describe(REQUESTS_V2)])
        self.assertEqual(manifest["approval"]["commit"], APPROVED_COMMIT)
        self.assertEqual(manifest["approval"], approval_for(fingerprint))
        self.assertEqual(manifest["status"],
                         "第二版动作已定稿" if fingerprint == APPROVED_FINGERPRINT else "动作评审中")

    def test_broken_cuff_clips(self):
        actions = {
            "mingfan-left-broken": {"idle", "slam", "gust", "struggle", "break"},
            "mingfan-right-broken": {"idle", "sweep", "gust", "struggle", "break"},
        }
        for actor, expected in actions.items():
            folder = ROOT / "assets/runtime/motion" / actor
            actual = {path.parent.name for path in folder.glob("*/clip.json")}
            self.assertEqual(actual, expected)
            for action in expected:
                with self.subTest(actor=actor, action=action):
                    clip = read_json(folder / action / "clip.json")
                    self.assertTrue(clip["timeline"])
                    self.assertTrue(clip["phases"])
                    for index, duration in clip["timeline"]:
                        self.assertGreater(duration, 0)
                        frame = clip["frames"][index]
                        self.assertIsNotNone(frame)
                        path = folder / action / frame["file"]
                        with Image.open(path) as image:
                            self.assertEqual(image.size, (frame["width"], frame["height"]))
                            self.assertIn("A", image.getbands())
                            self.assertIsNotNone(image.getchannel("A").getbbox())
                    for source in clip["sources"].values():
                        self.assertEqual(digest(ROOT / source["path"]), source["sha256"])

    def test_clips_match_timing_and_frames(self):
        config = read_json(ROOT / "scripts/motion.json")
        for actor, actions in config.items():
            for action, spec in actions.items():
                with self.subTest(actor=actor, action=action):
                    folder = ROOT / "assets/runtime/motion" / actor / action
                    clip = read_json(folder / "clip.json")
                    for key, value in spec.items():
                        self.assertEqual(clip[key], value, key)
                    used = {index for index, _ in spec["timeline"]}
                    frames = clip["frames"]
                    self.assertEqual({i for i, frame in enumerate(frames) if frame}, used)
                    anchors = set()
                    for index in used:
                        frame = frames[index]
                        path = folder / frame["file"]
                        self.assertTrue(path.is_file(), path)
                        with Image.open(path) as image:
                            self.assertEqual(image.size, (frame["width"], frame["height"]))
                            self.assertIn("A", image.getbands())
                            self.assertIsNotNone(image.getchannel("A").getbbox())
                            box = image.getchannel("A").point(lambda value: 255 if value >= 32 else 0).getbbox()
                            self.assertIsNotNone(box)
                            left, top, right, bottom = box
                            self.assertEqual(frame["bounds"], {
                                "x": left, "y": top, "width": right - left, "height": bottom - top,
                            })
                        self.assertTrue(0 <= frame["anchorX"] <= frame["width"])
                        self.assertTrue(0 <= frame["anchorY"] <= frame["height"])
                        anchors.add((frame["anchorX"], frame["anchorY"]))
                    self.assertEqual(len(anchors), 1)
                    for source in clip["sources"].values():
                        self.assertEqual(digest(ROOT / source["path"]), source["sha256"])

    def test_loop_seam_alpha_iou(self):
        config = read_json(ROOT / "scripts/motion.json")
        for actor, actions in config.items():
            for action, spec in actions.items():
                if not spec["loop"]:
                    continue
                with self.subTest(actor=actor, action=action):
                    folder = ROOT / "assets/runtime/motion" / actor / action
                    frames = read_json(folder / "clip.json")["frames"]
                    first, last = spec["timeline"][0][0], spec["timeline"][-1][0]
                    a = alpha_mask(folder / frames[first]["file"])
                    b = alpha_mask(folder / frames[last]["file"])
                    self.assertEqual(a.size, b.size)
                    intersection = ImageChops.darker(a, b).histogram()[255]
                    union = ImageChops.lighter(a, b).histogram()[255]
                    self.assertGreater(union, 0)
                    print(f"{actor}/{action} loop alpha IoU (alpha >= 32): {intersection / union:.4f}")

    def test_provenance_hashes_and_coverage(self):
        manifest = read_json(ROOT / "assets/motion-provenance.json")
        records = list(manifest["approvedStills"]) + list(manifest["runtimeFiles"])
        for study in manifest["studies"]:
            records.extend(study[key] for key in ("video", "record", "input", "triage"))
        for sheet in manifest["poseSheets"] + manifest["poseSheetsV2"]:
            records.append(sheet)
            records.extend(sheet["inputs"])
            request = read_json(ROOT / sheet["promptFile"])[sheet["promptKey"]]
            self.assertTrue(request["prompt"])
            self.assertEqual(request["referenced_image_paths"], [r["path"] for r in sheet["inputs"]])
        for record in records:
            with self.subTest(path=record["path"]):
                path = ROOT / record["path"]
                self.assertTrue(path.is_file())
                self.assertEqual(path.stat().st_size, record["bytes"])
                self.assertEqual(digest(path), record["sha256"])
                if "size" in record:
                    with Image.open(path) as image:
                        self.assertEqual(list(image.size), record["size"])
        actual = {
            path.relative_to(ROOT).as_posix()
            for path in (ROOT / "assets/runtime/motion").rglob("*") if path.is_file()
        }
        self.assertEqual(actual, {record["path"] for record in manifest["runtimeFiles"]})
        config = read_json(ROOT / "scripts/motion.json")
        expected = {f"{actor}/{action}" for actor, actions in config.items() for action in actions}
        self.assertEqual(expected, {sheet["promptKey"] for sheet in manifest["poseSheets"]})
        requests = read_json(ROOT / "assets/source/motion-v2/requests.json")
        sheets = manifest["poseSheetsV2"]
        self.assertEqual(set(requests), {sheet["promptKey"] for sheet in sheets})
        self.assertEqual(
            {f"assets/source/motion-v2/{key}.png" for key in requests},
            {sheet["path"] for sheet in sheets},
        )
        actual_v2 = {
            path.relative_to(ROOT).as_posix()
            for path in (ROOT / "assets/source/motion-v2").rglob("*.png")
        }
        self.assertEqual(actual_v2, {sheet["path"] for sheet in sheets})


if __name__ == "__main__":
    unittest.main()
