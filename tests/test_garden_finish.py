"""Check sequence and video validation without invoking Blender or FFmpeg."""

import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/garden"))
from finish import strip_file_text_chunks, validate_probe, validate_sequence


def png_header(width, height):
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I4sII", 13, b"IHDR", width, height)


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


class GardenFinishTests(unittest.TestCase):
    def test_preview_removes_only_file_text_chunks(self):
        signature = b"\x89PNG\r\n\x1a\n"
        header = png_chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
        color = png_chunk(b"gAMA", struct.pack(">I", 45455))
        pixels = png_chunk(b"IDAT", zlib.compress(b"\x00\x12\x34\x56"))
        note = png_chunk(b"tEXt", b"Description\x00kept")
        end = png_chunk(b"IEND", b"")
        private = [
            png_chunk(b"tEXt", b"File\x00/private/path"),
            png_chunk(b"zTXt", b"File\x00\x00" + zlib.compress(b"/private/path")),
            png_chunk(b"iTXt", b"File\x00\x00\x00\x00\x00/private/path"),
        ]
        original = signature + header + color + private[0] + note + private[1] + pixels + private[2] + end
        self.assertEqual(strip_file_text_chunks(original), signature + header + color + note + pixels + end)
        damaged = bytearray(original)
        damaged[-1] ^= 1
        with self.assertRaises(ValueError):
            strip_file_text_chunks(bytes(damaged))

    def test_sequence_requires_every_frame_and_correct_size(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            (folder / "frame_0001.png").write_bytes(png_header(1920, 1080))
            (folder / "frame_0003.png").write_bytes(png_header(1920, 1080))
            with self.assertRaises(ValueError):
                validate_sequence(folder, count=3)
            (folder / "frame_0002.png").write_bytes(png_header(960, 540))
            with self.assertRaises(ValueError):
                validate_sequence(folder, count=3)
            (folder / "frame_0002.png").write_bytes(png_header(1920, 1080))
            self.assertEqual([p.name for p in validate_sequence(folder, count=3)],
                             ["frame_0001.png", "frame_0002.png", "frame_0003.png"])

    def test_probe_requires_silent_high_profile_video(self):
        stream = {"codec_type": "video", "codec_name": "h264", "profile": "High",
                  "width": 1920, "height": 1080, "pix_fmt": "yuv420p",
                  "r_frame_rate": "30/1", "avg_frame_rate": "30/1", "nb_frames": "360"}
        validate_probe({"streams": [stream]})
        with self.assertRaises(ValueError):
            validate_probe({"streams": [stream, {"codec_type": "audio"}]})
        with self.assertRaises(ValueError):
            validate_probe({"streams": [dict(stream, nb_frames="359")]})


if __name__ == "__main__":
    unittest.main()
