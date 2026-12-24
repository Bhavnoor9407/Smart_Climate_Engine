import unittest

from app.services.pcmc_nlp_parser import PCMCNLPParser


class TestPCMCBudgetParsing(unittest.TestCase):
    def test_budget_crores_from_request(self):
        cases = [
            ("₹25 lakh", 0.25),
            ("Rs. 50 lacs", 0.5),
            ("budget of 7.5 lakhs", 0.075),
            ("INR 10 Lac", 0.1),
            ("budget is 30 lakh", 0.3),
            ("INR 25.5 crore", 25.5),
            ("25 cr", 25.0),
            ("RS. 25 CRORES", 25.0),
            ("budget of 50", 50.0),
            ("budget INR 1,500 crore", 1500.0),
            ("budget 1,00,000 rupees", 0.01),
            ("budget INR 1, 500 crore", 1500.0),
            ("budget 1, 00, 000 rupees", 0.01),
            ("budget 1 ,234 , 567.50 lakh", 12345.675),
            ("budget 1, 23 crore", None),
            ("budget 1, , 500 crore", None),
            ("budget 12, 34, 5678 rupees", None),
            ("₹12,34,567.50 lakh", 12345.675),
            ("budget 1,234,567.50", 1234567.5),
            ("Rs. 250000 rupees", 0.025),
            ("budget INR 1,23 crore", None),
            ("budget 1,,500 crore", None),
            ("budget 12,34,5678", None),
            ("budget of 50, preferably lower", 50.0),
            ("budget of 50, 12 months", 50.0),
            ("budget 50, 200 trees", 50.0),
            ("for parks, 50 crore", 50.0),
            ("no monetary amount", None),
        ]
        parser = PCMCNLPParser()
        for phrase, expected in cases:
            with self.subTest(phrase=phrase):
                parsed = parser.parse(f"Road project in Wakad: {phrase}")
                if expected is None:
                    self.assertIsNone(parsed.budget_crores)
                else:
                    self.assertAlmostEqual(parsed.budget_crores, expected)
                self.assertEqual(parsed.project_type, "road")
                self.assertEqual(parsed.location_description, "Wakad")


class TestPCMCWidthParsing(unittest.TestCase):
    def test_deadline_months_are_not_read_as_width(self):
        parser = PCMCNLPParser()
        parsed = parser.parse("Widen Wakad road within 12 months")
        self.assertIsNone(parsed.road_width_target_m)
        self.assertEqual(parsed.deadline_months, 12)

    def test_explicit_width_wins_over_deadline_months(self):
        parser = PCMCNLPParser()
        parsed = parser.parse("Widen Wakad road within 12 months to 8 m wide")
        self.assertEqual(parsed.road_width_target_m, 8.0)
        self.assertEqual(parsed.deadline_months, 12)

    def test_valid_width_phrases(self):
        cases = [
            ("Widen Wakad road to 8 m wide", 8.0),
            ("Widen Wakad road to 8m wide", 8.0),
            ("Widen Wakad road to 8 meters wide", 8.0),
            ("Widen Wakad road to 8 metres wide", 8.0),
            ("Widen Wakad road to 8.5 m wide", 8.5),
            ("Widen Wakad road with a width of 8 m", 8.0),
            ("Widen Wakad road width to 8 meters", 8.0),
            ("Widen Wakad road width = 8", 8.0),
            ("Widen Wakad road width 8", 8.0),
            ("Widen Wakad road to 8 m", 8.0),
            ("Widen Wakad road to 8 metres", 8.0),
        ]
        parser = PCMCNLPParser()
        for phrase, expected in cases:
            with self.subTest(phrase=phrase):
                parsed = parser.parse(phrase)
                self.assertEqual(parsed.road_width_target_m, expected)

    def test_other_units_are_not_read_as_width(self):
        cases = [
            "Widen Wakad road within 12 months",
            "Widen Wakad road for 12 miles",
            "Widen Wakad road for 12 km",
            "Widen Wakad road for 12km",
        ]
        parser = PCMCNLPParser()
        for phrase in cases:
            with self.subTest(phrase=phrase):
                parsed = parser.parse(phrase)
                self.assertIsNone(parsed.road_width_target_m)

    def test_explicit_width_phrase_beats_earlier_measurement(self):
        parser = PCMCNLPParser()
        parsed = parser.parse(
            "Add a 5 m footpath and widen Wakad road to 8 m wide"
        )
        self.assertEqual(parsed.road_width_target_m, 8.0)
