"""Boundary and mutation tests for the RC34 SciPy envelope checks."""

from copy import deepcopy
import json
from pathlib import Path
import random
import runpy
import unittest


HERE = Path(__file__).resolve().parent
AUDIT = runpy.run_path(str(HERE / "rc34-scipy-audit.py"))
ABS, SIGNED = AUDIT["BASE"], AUDIT["SIGNED"]
VALUE = ABS["value"]
ZERO = (0.0, 0.0, 0.0)


class PolynomialTest(unittest.TestCase):
    def test_small_moments_are_not_clipped(self):
        cases = ABS["segments"]
        self.assertFalse(list(cases((1.0, 0.0, 0.0), (-1.4, 0.0, 0.0))))
        self.assertFalse(list(cases(ZERO, (1.0e-10, 0.0, 0.0))))
        self.assertTrue(list(cases(ZERO, (-1.0e-7, 0.0, 0.0))))
        self.assertTrue(list(cases((1.0e-8, 0.0, 0.0), (-1.6e-8, 0.0, 0.0))))

    def test_tangent_and_two_roots(self):
        self.assertEqual(set(ABS["roots"]((0.25, -1.0, 1.0))), {0.5})
        self.assertEqual(set(ABS["roots"]((0.1875, -1.0, 1.0))), {0.25, 0.75})
        self.assertEqual(ABS["roots"]((0.25, 0.0, 1.0)), ())

    def test_stationary_ratio(self):
        one, two = (1.25, -1.0, 1.0), (1.0, 0.0, 0.0)
        critical = list(ABS["ratio_extrema"](one, two, 0.0, 1.0))
        self.assertEqual(sorted(critical), [0.0, 0.5, 1.0])
        self.assertEqual(max(VALUE(two, x) / VALUE(one, x) for x in critical), 1.0)

    def test_rescale_and_uniform_load_signs(self):
        v = [0.0] * 12
        v[4], v[10], v[5], v[11] = 2.0, 3.0, 4.0, 5.0
        p, q = ABS["polynomial"](v, 2.0, 3.0)
        self.assertEqual([VALUE(a, x) for a in (p, q) for x in (0.0, 1.0)], [2.0, -3.0, -4.0, 5.0])
        self.assertAlmostEqual(VALUE(q, 0.5), 0.5 + 9.0 / 4)
        re = ABS["rescale"](q, 0.125, 0.25)
        for x in (0.0, 0.3, 1.0):
            self.assertAlmostEqual(VALUE(re, x), VALUE(q, 0.125 + 0.25 * x))

    def test_own_zero_shift(self):
        pieces = list(ABS["segments"]((-0.5, 1.0, 0.0), (-0.48, 1.0, 0.0)))
        self.assertTrue(any(row[2] for row in pieces))
        self.assertAlmostEqual(max(row[3] for row in pieces), 0.02)
        self.assertTrue(all(0.49 < x < 0.551 for row in pieces for x in row[:2]))

    def test_abs_and_one_sign_can_disagree(self):
        one, two = [(-15.0, 0.0, 0.0), (-0.5, 1.0, 0.0)], [(-12.0, 0.0, 0.0), (-0.48, 1.0, 0.0)]
        abs1, abs2 = map(ABS["envelope"], (one, two))
        self.assertEqual((len(abs1), len(abs2)), (1, 1))
        self.assertFalse(list(ABS["segments"](abs1[0][2], abs2[0][2])))
        oriented = [SIGNED["positive_envelope"](v)[0] for v in (one, two)]
        spans = []
        for lo, hi, p, _, q, _ in ABS["intersections"](*oriented):
            g = SIGNED["above"](p, q)
            spans.extend(SIGNED["positive_intervals"](g, lo, hi))
        self.assertAlmostEqual(min(x for x, y in spans), 0.48, places=7)
        self.assertAlmostEqual(max(y for x, y in spans), 0.55, places=7)

    def test_duplicate_strength_cases_can_share_the_peak(self):
        p, q = (1.0, 0.0, 0.0), (-0.5, 1.0, 0.0)
        row = SIGNED["point"](0.5, ([q, q], [p, p]), ["A", "B"], 1, lambda x: x)
        self.assertEqual(row["firstCases"], [])
        self.assertEqual(row["secondCases"], ["A", "B"])
        self.assertTrue(all(r["ownExceeded"] for r in row["simultaneous"]))

    def test_concurrent_first_can_have_opposite_sign(self):
        row = SIGNED["point"](0.5, ([(-5.0, 0.0, 0.0)], [(0.01, 0.0, 0.0)]), ["A"], 1, lambda x: x)
        self.assertTrue(row["signedExcessKNm"] > 0)
        self.assertTrue(row["simultaneous"][0]["opposite"])
        self.assertFalse(row["simultaneous"][0]["ownExceeded"])

    def test_interior_peak_seen_between_endpoints(self):
        p, q = (1.0, 0.0, 0.0), (1.0, 2.0, -2.0)
        failed = list(ABS["segments"](p, q))
        self.assertEqual(len(failed), 1)
        self.assertAlmostEqual(failed[0][4], 0.5)
        self.assertAlmostEqual(failed[0][3], 0.1)

    def test_random_hulls_against_all_curve_pairs(self):
        rng = random.Random(34142020)
        for _ in range(10):
            p = [tuple(rng.uniform(-5, 5) for _ in range(3)) for _ in range(7)]
            for abs_mode in (False, True):
                branches = p + ([tuple(-z for z in c) for c in p] if abs_mode else [ZERO])
                roots = {0.0, 1.0}
                for i, u in enumerate(branches):
                    for v in branches[:i]:
                        poly = [a - b for a, b in zip(u, v)]
                        roots.update(
                            float(z.real)
                            for z in ABS["np"].roots(poly[::-1])
                            if abs(z.imag) < 1.0e-10 and 0 < z.real < 1
                        )
                hull = ABS["envelope"](p) if abs_mode else SIGNED["positive_envelope"](p)[0]
                checks = sorted(roots)
                for x in checks + [(a + b) * 0.5 for a, b in zip(checks, checks[1:])]:
                    expected = max(VALUE(c, x) for c in branches)
                    actual = next(VALUE(c, x) for a, b, c, k in hull if a <= x <= b)
                    self.assertAlmostEqual(expected, actual, places=9)


class ContractTest(unittest.TestCase):
    def test_positions_are_not_discarded(self):
        region = AUDIT["region"]
        self.assertEqual(region(0.1, 0.2, 0.3, 2.0), "endZone")
        self.assertEqual(region(0.2, 0.4, 0.3, 2.0), "acrossFace")
        self.assertEqual(region(0.4, 2.0, 0.3, 2.0), "inside")
        self.assertEqual(region(2.1, 3.0, 0.3, 2.0), "endZone")

    def test_expected_schema_and_drift(self):
        verify = AUDIT["verify"]
        expected = ABS["read"](HERE.parents[1] / "verification" / "evidence" / "rc34" / "scipy.json")
        self.assertEqual(len(expected["models"]), 2)
        for m in expected["models"]:
            self.assertEqual(m["sourceHash"], ABS["SCOPE"][m["model"]][0])
            self.assertEqual(len(m["sensitivity"]), 6)
            for r in m["native"]:
                self.assertEqual(r["byOrigin"]["nominal"]["individualRows"], 692)
                self.assertEqual(r["absolute"]["intervals"], 0)
                self.assertEqual(r["signed"]["positions"]["inside"], 78)
                self.assertEqual(
                    r["signed"]["leaders"], r["signed"]["onlyShared"] + r["signed"]["soleSomewhere"]
                )
        verify(expected, deepcopy(expected))
        for fn in (
            lambda d: d.update(designTransferAllowed=True),
            lambda d: d["models"][0]["native"][0]["signed"].update(leaders=0),
            lambda d: d["models"][1]["native"][1]["absolute"].update(maxRatio=float("nan")),
            lambda d: d["models"][0].update(sourceHash="changed"),
            lambda d: d["models"].pop(),
        ):
            altered = deepcopy(expected)
            fn(altered)
            with self.assertRaises(ValueError):
                verify(expected, altered)

    def test_duplicate_ids_rejected(self):
        with self.assertRaises(ValueError):
            json.loads('{"candidate":1,"candidate":2}', object_pairs_hook=ABS["BOOK"]["unique"])

    def test_interval_mutation_rejected(self):
        iv = dict(start=0.2, end=0.5, firstZero=True, physicalEnd=False, maxExcess=0.1, x=0.4)
        box = dict(axis="My", diagnostic=dict(length=1.0, intervals=[iv]))
        data = {"one": [None, None, 8, [dict(entityId="C", moments=[box])]]}
        args = (data, "C", "My", "one", [[0.2, 0.5, True, 0.1, 0.4]], True)
        ABS["audit_intervals"](*args, ABS["Counter"]())
        iv["end"] += 0.01
        with self.assertRaises(ValueError):
            ABS["audit_intervals"](*args, ABS["Counter"]())


if __name__ == "__main__":
    unittest.main()
