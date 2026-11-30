"""Integration invariants for two additive 30-model collections."""

from __future__ import annotations

import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


def load_json(path: str) -> dict:
    """Load a tracked JSON document from the repository."""
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


class IntegratedCollectionTests(unittest.TestCase):
    """Verify catalog and source agreement without assuming print readiness."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.assets = load_json("catalog/models.json")["assets"]
        cls.collections = {
            version: load_json(f"catalog/collections/{version}.json")
            for version in ("v17", "v18")
        }

    def test_all_legacy_assets_are_preserved(self) -> None:
        self.assertEqual(len(self.assets), 685)
        self.assertEqual(len({asset["id"] for asset in self.assets}), 685)
        self.assertEqual(len({asset["slug"] for asset in self.assets}), 685)
        self.assertEqual(sum(a.get("collection") == "v1.5" for a in self.assets), 30)
        self.assertEqual(sum(a.get("collection") == "v1.6" for a in self.assets), 30)
        self.assertEqual(sum(a.get("collection") == "v1.7" for a in self.assets), 30)
        self.assertEqual(sum(a.get("collection") == "v1.8" for a in self.assets), 30)
        self.assertEqual(
            [a["id"] for a in self.assets[625:655]],
            [a["id"] for a in self.collections["v17"]["assets"]],
        )
        self.assertEqual(
            [a["id"] for a in self.assets[655:685]],
            [a["id"] for a in self.collections["v18"]["assets"]],
        )

    def test_source_manifest_and_collection_agreement(self) -> None:
        by_id = {asset["id"]: asset for asset in self.assets}
        for key, version in (("v17", "v1.7"), ("v18", "v1.8")):
            collection = self.collections[key]
            self.assertEqual(collection["version"], version)
            self.assertEqual(collection["asset_count"], 30)
            self.assertEqual(len(collection["assets"]), 30)
            self.assertEqual(collection["category_count"], 14)
            self.assertEqual(sum(collection["category_counts"].values()), 30)
            for entry in collection["assets"]:
                with self.subTest(version=version, identifier=entry["id"]):
                    asset = by_id[entry["id"]]
                    self.assertEqual(asset["collection"], version)
                    self.assertEqual(asset["source_path"], entry["source_path"])
                    self.assertEqual(asset["generator"], entry["generator"])
                    self.assertEqual(asset["dimensions_m"], entry["dimensions_m"])
                    source_path = (ROOT / asset["source_path"]).resolve()
                    self.assertTrue(source_path.is_relative_to((ROOT / "src/models").resolve()))
                    source = source_path.read_text(encoding="utf-8")
                    metadata = json.loads(
                        source.split("export const assetMeta = ", 1)[1]
                        .split(";\nexport function", 1)[0]
                    )
                    self.assertEqual(metadata, asset)
                    self.assertEqual(asset["kind"], "procedural")
                    self.assertEqual(asset["license"], "MIT")

    def test_complete_static_projection(self) -> None:
        projection = load_json("catalog/public_models.json")
        self.assertGreaterEqual(projection["limit"], 685)
        self.assertEqual(projection["assets"], self.assets)


if __name__ == "__main__":
    unittest.main()
