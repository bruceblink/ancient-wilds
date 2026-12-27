"""Check recorded asset hashes, dimensions and generation references."""

import hashlib
import json
import unittest
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


class AssetProvenanceTests(unittest.TestCase):
    def test_g3_master_sources(self):
        manifest = json.loads((ROOT / "assets/provenance.json").read_text())
        assets = {asset["path"]: asset for asset in manifest["assets"]}
        for name in ("cen", "mingfan", "garden"):
            with self.subTest(name=name):
                asset = assets[f"assets/source/g3/{name}.png"]
                self.assertEqual(asset["role"], "master-concept")
                self.assertEqual(asset["promptFile"], "assets/source/g3/requests.json")
                self.assertEqual(asset["promptKey"], name)
                self.assertFalse(asset["runtimeAllowed"])
                with Image.open(ROOT / asset["path"]) as image:
                    if name == "garden":
                        self.assertGreater(image.width, image.height)
                    else:
                        self.assertIn("A", image.getbands())
                        self.assertEqual(image.getchannel("A").getextrema(), (0, 255))

    def test_recorded_assets(self):
        manifest = json.loads((ROOT / "assets/provenance.json").read_text())
        paths = set()
        for asset in manifest["assets"]:
            with self.subTest(path=asset["path"]):
                path = ROOT / asset["path"]
                self.assertTrue(path.is_file())
                self.assertNotIn(asset["path"], paths)
                paths.add(asset["path"])
                self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), asset["sha256"])
                if "size" in asset:
                    with Image.open(path) as image:
                        self.assertEqual(list(image.size), asset["size"])
                if "promptFile" in asset:
                    requests = json.loads((ROOT / asset["promptFile"]).read_text())
                    request = requests[asset["promptKey"]]
                    self.assertTrue(request["prompt"].strip())
                    self.assertEqual(request["referenced_image_paths"], asset["inputReferences"])
                    for reference in asset["inputReferences"]:
                        self.assertTrue((ROOT / reference).is_file())


if __name__ == "__main__":
    unittest.main()
