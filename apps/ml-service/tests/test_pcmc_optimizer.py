import unittest
from unittest.mock import patch

from app.services.pcmc_optimizer import generate_candidates


class TestParkCandidates(unittest.TestCase):
    def parks(self, **kwargs):
        species = {"id": "banyan", "name": "Banyan", "db_id": "1"}
        with patch("app.services.pcmc_optimizer.load_tree_species_catalog", return_value=[species]):
            return generate_candidates("park", 0, 100, None, **kwargs)

    def test_default_areas(self):
        self.assertEqual(sorted(p["area_hectares"] for p in self.parks()), [1.5, 2.5, 3.5])

    def test_designs_scale_to_site(self):
        for area in (0.75, 2.5, 7.0):
            with self.subTest(area=area):
                parks = self.parks(area_hectares=area)
                sizes = sorted(p["area_hectares"] for p in parks)
                self.assertEqual(len(set(sizes)), 3)
                self.assertEqual(sizes[-1], area)
                for park in parks:
                    size = park["area_hectares"]
                    self.assertTrue(0 < size <= area)
                    self.assertEqual(park["trees_count"], int(size * 140))

    def test_invalid_area(self):
        for area in (0, -1, float("nan"), float("inf")):
            with self.subTest(area=area), self.assertRaisesRegex(ValueError, "area_hectares"):
                self.parks(area_hectares=area)
