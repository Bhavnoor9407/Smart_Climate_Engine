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
