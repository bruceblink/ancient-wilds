"""Offline tests for local image-to-video input and provenance helpers."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from local_video import Settings, file_hash, generate, validate_settings


class LocalVideoTests(unittest.TestCase):
    def test_default_settings(self):
        validate_settings(Settings())

    def test_reject_invalid_geometry_and_timing(self):
        for settings in (
            Settings(width=321), Settings(height=0), Settings(frames=16),
            Settings(steps=0), Settings(fps=0), Settings(seed=-1),
        ):
            with self.subTest(settings=settings), self.assertRaises(ValueError):
                validate_settings(settings)

    def test_hash_is_content_based(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.png"
            path.write_bytes(b"test input")
            self.assertEqual(file_hash(path), hashlib.sha256(b"test input").hexdigest())

    def test_existing_output_is_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "clip.mp4"
            output.write_bytes(b"existing")
            with self.assertRaises(ValueError):
                generate(Path(directory) / "input.png", "motion", output, Settings())
            self.assertEqual(output.read_bytes(), b"existing")

    def test_existing_record_is_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "clip.mp4"
            record = output.with_suffix(".json")
            record.write_text("existing", encoding="utf-8")
            with self.assertRaises(ValueError):
                generate(Path(directory) / "input.png", "motion", output, Settings())
            self.assertEqual(record.read_text(encoding="utf-8"), "existing")


if __name__ == "__main__":
    unittest.main()
