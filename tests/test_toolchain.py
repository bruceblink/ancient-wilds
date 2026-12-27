"""Offline checks for the project tool setup helpers."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from forge_setup import SHA, archive_path
from check_tools import version


class ToolchainTests(unittest.TestCase):
    def test_pinned_commit_is_full_sha(self):
        self.assertRegex(SHA, r"^[0-9a-f]{40}$")

    def test_archive_root_is_removed(self):
        self.assertIsNone(archive_path("forge-root"))
        self.assertEqual(archive_path("forge-root/skills/a.md"), Path("skills/a.md"))

    def test_archive_traversal_is_rejected(self):
        for name in ("/absolute", "root/../outside", "root\\outside"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                archive_path(name)

    def test_missing_command_is_reported(self):
        self.assertEqual(version("ancient-wilds-nonexistent-command"), {"available": False})


if __name__ == "__main__":
    unittest.main()
