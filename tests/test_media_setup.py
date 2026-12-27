"""Offline checks for the local video setup and model verification."""

import hashlib
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from setup_video import MODEL_SHA, selected_files, verify_file
from check_tools import model_status


class MediaSetupTests(unittest.TestCase):
    def test_selection_excludes_examples_and_hidden_files(self):
        meta = {"id": "Lightricks/LTX-Video-0.9.5", "sha": MODEL_SHA,
                "siblings": [{"rfilename": name} for name in
                             (".gitattributes", "media/a.gif", "vae/config.json")]}
        self.assertEqual([f["rfilename"] for f in selected_files(meta)], ["vae/config.json"])

    def test_rejects_wrong_revision_and_unsafe_path(self):
        with self.assertRaises(ValueError):
            selected_files({"id": "Lightricks/LTX-Video-0.9.5", "sha": "wrong", "siblings": []})
        meta = {"id": "Lightricks/LTX-Video-0.9.5", "sha": MODEL_SHA,
                "siblings": [{"rfilename": "../escape"}]}
        with self.assertRaises(ValueError):
            selected_files(meta)

    def test_verifies_git_blob_and_lfs_content(self):
        data = b"sample"
        blob = hashlib.sha1(b"blob 6\0" + data).hexdigest()
        digest = hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "file"
            path.write_bytes(data)
            self.assertTrue(verify_file(path, {"size": 6, "blobId": blob}))
            self.assertTrue(verify_file(path, {"size": 6, "lfs": {"sha256": digest}}))
            self.assertFalse(verify_file(path, {"size": 6, "blobId": "0" * 40}))
            self.assertFalse(verify_file(path, {"size": 5, "lfs": {"sha256": digest}}))
            self.assertFalse(verify_file(path.with_name("missing"), {"size": 6, "blobId": blob}))

    def test_model_status_checks_sizes_without_claiming_hash_verification(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            metadata = {"id": "Lightricks/LTX-Video-0.9.5", "sha": MODEL_SHA,
                        "siblings": [{"rfilename": "config.json", "size": 2}]}
            (root / "ltx-meta.json").write_text(__import__("json").dumps(metadata))
            self.assertFalse(model_status(root)["present"])
            (root / "ltx").mkdir()
            (root / "ltx/config.json").write_bytes(b"{}")
            self.assertTrue(model_status(root)["present"])
            self.assertFalse(model_status(root)["hashVerified"])


if __name__ == "__main__":
    unittest.main()
