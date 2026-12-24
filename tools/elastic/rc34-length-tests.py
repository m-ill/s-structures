"""Boundary and record checks for the standalone pilot. No writes or reanalysis."""

import hashlib
import json
import math
from pathlib import Path
import runpy
import unittest
import sys

HERE = Path(__file__).resolve().parent
TOOLS = HERE / "rc34-length.py"
R = runpy.run_path(str(TOOLS))
REPORT = Path(sys.argv.pop(1)) if len(sys.argv) == 2 else HERE.parents[1] / "verification/evidence/rc34/length.json"
DATA = R["read"](REPORT)
STUDY = DATA["endStudy"]
MODES = DATA["buckling"]


class Length(unittest.TestCase):

    def test_source(self):
        self.assertEqual(DATA["sourceHash"], R["SOURCE"])
        self.assertEqual(hashlib.sha256(TOOLS.read_bytes()).hexdigest(),
                         DATA["provenance"]["sha256"][TOOLS.name])
        self.assertEqual(DATA["provenance"]["sha256"]["KDS-142020-official.json"], R["CODESHA"])
        if DATA["provenance"]["verifiedPublicCaptureSHA256"] is not None:
            self.assertEqual(DATA["provenance"]["verifiedPublicCaptureSHA256"], R["PUBLICSHA"])
        self.assertEqual(DATA["provenance"]["officialRows"], 360)

    def test_grade_and_duplicate_checks(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            json.loads('{"id":1, "id":2}', object_pairs_hook=R["EN"]["unique"])
        with self.assertRaisesRegex(ValueError, "unstable|denominator"):
            R["delta"](750.0, 1000.0)
        with self.assertRaisesRegex(ValueError, "unstable|denominator"):
            R["delta"](760.0, 1000.0)
        self.assertAlmostEqual(R["delta"](375.0, 1000.0), 2.0)

    def test_chart_ideal_limits(self):
        chart = R["chart"]
        self.assertEqual(chart(0, 0), 1.0)
        self.assertAlmostEqual(chart(0, 1e10), 2.0, places=8)
        self.assertAlmostEqual(chart(2.0, 13.0), chart(13.0, 2.0), places=11)
        for a, b in [(1.0, 2.0), (7.0, 8.0), (0.0, 2.0), (3.1, 9.6)]:
            q = math.pi/chart(a,b)
            self.assertAlmostEqual((a*b*q*q-36)/(6*(a+b)), q/math.tan(q), places=10)
        self.assertAlmostEqual(R["legacy"](1,3), .9 * math.sqrt(3), places=13)

    def test_timoshenko_boundary_cases(self):
        for item in DATA["columnChecks"].values():
            errors = item["relativeErrorByDiv4_8_16_32"]
            self.assertGreater(item["eulerKN"], item["engesserKN"])
            self.assertTrue(all(0 < b < a for a, b in zip(errors, errors[1:])))
            self.assertLess(errors[-1], 5e-5)

    def test_signed_threshold(self):
        self.assertFalse(R["over"](0, 0, 1.4))
        self.assertTrue(R["over"](0, -0.00001, 1.4))
        self.assertFalse(R["over"](1, -1.4, 1.4))
        self.assertTrue(R["over"](-1, -1.401, 1.4))
        sample = {"first":1.0, "pattern":-2.0, "factors":{"chart-clear-8":1.01}}
        v = R["crossing"](sample, {"clearM":3}, "pattern")
        self.assertAlmostEqual(v["delta140"], 2.2)
        self.assertAlmostEqual(1-2*(v["delta140"]-1), -1.4)

    def test_screens(self):
        for mode in ("chart","legacy"):
            self.assertEqual(DATA["lengthSummary"][mode]["over22Clear"], 36)
            self.assertEqual(DATA["lengthSummary"][mode]["over22Center"], 36)
        self.assertEqual(DATA["chartOnlyStiffness"]["axesAbove22AtGross"], 8)
        self.assertEqual(STUDY["measuredQCount"], 48)
        self.assertEqual(STUDY["undefinedQCount"], 60)
        self.assertEqual(STUDY["directEndCounts"]["over105"], 8)
        self.assertEqual(STUDY["directFivePercentWithoutQ"], 6)
        self.assertEqual(STUDY["directEndCounts"]["over140"], 0)
        self.assertEqual(STUDY["directEndCounts"]["count"], 1296)
        methods = STUDY["endDiagnostics"]
        self.assertEqual(methods["chart-center-7"]["msLoad"]["over140"], 2)
        self.assertEqual(methods["chart-center-8"]["msLoad"]["over140"], 0)
        self.assertEqual(methods["chart-clear-7"]["msLoad"]["over105"], 2)
        self.assertEqual(methods["chart-clear-7"]["msRelease"]["over105"], 12)

    def test_subspace_order(self):
        self.assertEqual(len(MODES["firstOrderRows"]), 18)
        for row in MODES["firstOrderRows"]:
            self.assertEqual(len(row["PuKN"]), 18)
            self.assertGreater(min(row["PuKN"]), 0)
            for axis in ("X", "Y"):
                direction, *stories = row["directional"][axis]
                self.assertGreaterEqual(direction+1e-7, row["firstThreeFactors"][0])
                self.assertGreaterEqual(min(stories)+1e-7, direction)
            self.assertAlmostEqual(sum(sum(pair) for pair in row["firstModeEnergy"]), 1)
        self.assertLess(MODES["meshes"]["8"]["maxRelativeChangeFromPrevious"], .00021)
        self.assertLess(MODES["meshes"]["8"]["maxEigResidual"], 1e-8)

    def test_fit_identity(self):
        for r in MODES["firstOrderRows"]:
            for i, g in enumerate(DATA["geometry"]):
                ids = [MODES["firstOrderColumns"].index(c) for c in g["columns"]]
                P = [r["PuKN"][j] for j in ids]
                factor = r["firstThreeFactors"][0]
                v = R["fitted"](P, 1/factor, g, DATA["sectionBasis"][g["axis"]])
                self.assertAlmostEqual(v["delta8"], 1/(1-7/(3*factor)), places=12)
        self.assertEqual(MODES["inverseFits"]["all"]["total"]["over22"],648)
        self.assertEqual(MODES["inverseFits"]["storyDirection"]["total"]["over22"],588)

    def test_rayleigh_witness(self):
        v = MODES["algebraWitness"]
        ratio = v["lambdaAfter"]/v["lambdaBefore"]
        self.assertTrue(v["lambdaRatioBounds"][0] <= ratio <= v["lambdaRatioBounds"][1])
        self.assertLess(ratio, 1.01)
        self.assertGreater(v["forcedKAfter"]/v["forcedKBefore"], 9.95)
        self.assertFalse(v["actualLoadCase"])

    def test_no_approval(self):
        self.assertFalse(DATA["designTransferAllowed"])
        self.assertFalse(DATA["kAccepted"])
        self.assertFalse(DATA["bracingAccepted"])
        self.assertTrue(DATA["methodReviewRequired"])
        self.assertEqual(DATA["directStabilityRetained"],692)


if __name__ == "__main__":
    unittest.main(verbosity=2)
