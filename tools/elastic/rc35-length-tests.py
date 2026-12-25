"""Run standalone RC35 reference tests, optionally checking a sealed Book.

Examples:
 py -3.11 -I -B -X utf8 tools/elastic/rc35-length-tests.py
 py -3.11 -I -B -X utf8 tools/elastic/rc35-length-tests.py --trial detail \
    --book RUN/detail-book.json --expect ORIGINAL.json
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
T = runpy.run_path(str(HERE/"rc35-length.py"))
R = T["RESPONSE"]
PEAKS = runpy.run_path(str(HERE/"rc35-length-peaks.py"))

import numpy as np
from scipy.linalg import expm

PARSER = argparse.ArgumentParser(description=__doc__)
PARSER.add_argument("--trial", choices=sorted(T["NAMES"]))
PARSER.add_argument("--book", type=Path)
PARSER.add_argument("--expect", type=Path)
PARSER.add_argument("--extended", action="store_true", help="test all 100 load inputs")
ARGS = None


def transfer(H, EI, S, P, z=1.):
    """Integrate the first-order state [v, theta, H_force, M] independently."""
    a = S/(S-P)
    generator = np.array([[0.,a,1/(S-P),0.], [0.,0.,0.,1/EI], [0.,0.,0.,0.], [0.,-P*a,-a,0.]])
    end = expm(H*generator)
    actions = np.linalg.solve(end[:2,2:], np.column_stack([-end[:2,:2],np.eye(2)]))
    states = np.vstack([np.eye(4)[:2],actions])
    response = expm((z*H)*generator)@states
    return np.vstack([-actions,response[2:]])


def exact(H, EI, S, P):
    B = T["modes"](H)
    k = T["stiffness"](H,EI,S,P)
    return B.T@np.diag(k)@B


class Reference(unittest.TestCase):
    def test_phase_root(self):
        fn = T["alignment"]
        self.assertEqual(fn(0,0),1)
        self.assertAlmostEqual(fn(12/math.pi,12/math.pi),2,places=13)
        self.assertAlmostEqual(fn(0,9e7),2,places=6)
        for x,y in [(2,3),(10,7),(0,.1),(0,17),(40,75),(.5,2),(0,1e4)]:
            self.assertAlmostEqual(fn(x,y),T["BASE"]["chart"](x,y),places=10)
            self.assertGreater(fn(x+1.,y),fn(x,y))
            self.assertAlmostEqual(fn(x,y),fn(y,x),places=11)
        for x in [-.01,1e8,math.inf,math.nan]:
            with self.assertRaises(ValueError):
                fn(x,0)

    def test_exact_state_transfer(self):
        for H, EI, S in [(3.6,332146.428768,4538710.),(3.,270000.,3800000.),(5.,24.,300.)]:
            pole = T["fixed_limit"](H,EI,S)
            for f in (0.,1e-10,.003,.025,.2,.45,.75,.975):
                load = f*pole
                solved = exact(H,EI,S,load)
                reference = transfer(H,EI,S,load)
                np.testing.assert_allclose(solved,reference,rtol=5e-10,atol=1e-7)
                self.assertLess(np.max(abs(solved@[1,0,1,0])),1e-8)
                self.assertGreater(np.linalg.eigvalsh(exact(H,EI,S,0)-solved)[0],-1e-7)

    def test_kernels_at_pinned_cantilever_and_guided_limits(self):
        length, EI, S = 3., 260., 2800.
        for kfactor,keep in [(1.,[1,3]),(2.,[2,3]),(1.,[2])]:
            euler=math.pi**2*EI/(kfactor*length)**2
            P=euler/(1+euler/S)
            def eig(factor):
                K = exact(length,EI,S,factor*P)
                return np.linalg.eigvalsh(K[np.ix_(keep,keep)])[0]
            self.assertGreater(eig(.999),0)
            self.assertAlmostEqual(eig(1.),0,places=10)
            self.assertLess(eig(1.001),0)

    def test_pole_and_inputs(self):
        H,EI,S = 3., 400., 700.
        P=T["fixed_limit"](H,EI,S)
        for x in (-1., P, S, float("nan")):
            with self.assertRaises(ValueError):
                exact(H,EI,S,x)
        for x in ((0.,EI,S),(H,-1.,S),(H,EI,0.),(H,math.inf,S)):
            with self.assertRaises(ValueError):
                exact(*x,0.)
        with self.assertRaises(ValueError):
            R["Moment"](1.,2.,wave=math.pi)
        with self.assertRaises(ValueError):
            R["Moment"](1.,2.,wave=.1,c=1.)
        with self.assertRaises(ValueError):
            R["Moment"](float("nan"),2.)

    def test_loaded_interior_against_exponential(self):
        H,EI,S = 3.4, 210., 4200.
        for P in (0.,2.,100.,160.):
            wave = H*math.sqrt(P/(EI*(1-P/S)))
            end = transfer(H,EI,S,P)
            for vector in ([1.,.3,-.9,.15],[.1,-.5,.2,.1]):
                e = end@vector
                field = R["Moment"](-e[1],e[3],wave=wave)
                for x in (.05,.31,.5,.74,.9):
                    self.assertAlmostEqual(field.value(x),(transfer(H,EI,S,P,x)@vector)[3],places=9)

    def test_signed_linear_crossings(self):
        M, intervals = R["Moment"], R["intervals"]
        for s in (-1,1):
            rows = list(intervals(M(-10*s,10*s), M(-9*s,11*s)))
            self.assertEqual(len(rows),1)
            lo,hi,peak,t,zero,end=rows[0]
            self.assertTrue(zero)
            self.assertFalse(end)
            self.assertAlmostEqual(peak,1.)
            self.assertAlmostEqual(t,.5)
            self.assertAlmostEqual(lo,.5-(1-2e-9)/(2.4-1e-9)/20,places=12)
            self.assertAlmostEqual(hi,.5+(1-2e-9)/(.4+1e-9)/20,places=12)

    def test_beam_and_column_intervals(self):
        M, intervals = R["Moment"], R["intervals"]
        rows = list(intervals(M(-1,-1,-8), M(-.9,-.9,-8)))
        self.assertEqual(len(rows),2)
        self.assertTrue(all(r[4] and not r[5] for r in rows))
        for j,r in enumerate(rows):
            self.assertAlmostEqual(r[3],(1+(2*j-1)*math.sqrt(.5))/2)
        # A downward UDL magnitude supplied by the FE assembler has negative
        # local sign. A pinned beam must sag by wL²/8 at the midpoint.
        field = R["fields"](np.zeros(12),6.,12.,0.)[1]
        self.assertAlmostEqual(field.value(.5),54.)
        rows = list(intervals(M(1.,1.),M(1.35,1.35,wave=math.pi/3)))
        self.assertEqual(len(rows),1)
        lo,hi,peak,t,zero,end=rows[0]
        self.assertFalse(zero or end)
        self.assertAlmostEqual(lo+hi,1.)
        self.assertAlmostEqual(t,.5)
        self.assertAlmostEqual(peak,1.35/math.cos(math.pi/6)-1.4)

    def test_threshold_and_end_classification(self):
        M, intervals=R["Moment"],R["intervals"]
        self.assertEqual(list(intervals(M(1,1),M(1.4+1e-9,1.4+1e-9))),[])
        self.assertEqual(list(intervals(M(0,0),M(1e-11,-1e-11))),[])
        self.assertTrue(next(intervals(M(1,1),M(1.4+3e-9,1.4+3e-9)))[5])
        self.assertTrue(next(intervals(M(0,0),M(0,0,-1)))[4])
        ends=list(intervals(M(1,1),M(1.65,1.6,5)))
        self.assertEqual(len(ends),2)
        self.assertTrue(all(not r[4] and r[5] for r in ends))

    def test_internal_axis_and_combined_maxima(self):
        fn = PEAKS["maxima_at"]
        w = math.pi/3
        m = np.array([[1.,0.],[1.,0.]])
        v, ts = fn(m,w)
        self.assertAlmostEqual(ts[0],.5)
        self.assertAlmostEqual(ts[2],.5)
        self.assertAlmostEqual(v(ts[0])[0],1/math.cos(w/2))
        for wave in (0.,-w,math.pi/2,math.nan):
            with self.assertRaises(ValueError):
                fn(m,wave)

        # Rotate an ellipse with its major axis reached away from either end.
        centre, angle, wave = .376, .4, .12
        major = np.array([math.cos(angle),math.sin(angle)])
        minor = np.array([-major[1],major[0]])
        def exact_pair(t):
            z = wave*(t-centre)
            return 2.*major*math.cos(z)+.45*minor*math.sin(z)
        v, ts = fn(np.vstack([exact_pair(0),exact_pair(1)]),wave)
        self.assertAlmostEqual(ts[2],centre,places=11)
        self.assertAlmostEqual(math.hypot(*v(ts[2])),2.)
        self.assertNotEqual(ts[0],ts[1])
        self.assertGreater(math.hypot(v(ts[0])[0],v(ts[1])[1]),2.)
        for t in PEAKS["GRID"]:
            np.testing.assert_allclose(v(t),exact_pair(t),atol=1e-13)

    def test_peaks_record_integrity(self):
        verify = PEAKS["verify"]
        expected = {"scope":"direct-elastic-only", "flags":[False,2.5]}
        verify(expected,{"scope":"direct-elastic-only", "flags":[False,2.5+1e-10]})
        for flags in ([True,2.5],[0,2.5],[False,2.501],[False],[False,None]):
            with self.assertRaises(ValueError):
                verify(expected,{"scope":"direct-elastic-only","flags":flags})

    def test_no_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d)
            kept,unused=base/"kept",base/"new"
            kept.write_bytes(b"unchanged")
            for p,q in [(kept,None),(unused,kept),(unused,unused)]:
                with self.assertRaises(ValueError):
                    T["write"](p,q,"detail",base/"not-read")
                self.assertEqual(kept.read_bytes(),b"unchanged")
                self.assertFalse(unused.exists())


class Pilot(unittest.TestCase):
    def test_trial_combinations(self):
        model = T["read_model"](ARGS.book,ARGS.trial)
        frame = T["F"]["Frame"](model)
        base = [*T["study_cases"](frame)]
        self.assertEqual(len(base),34)
        extra = T["extra_cases"](frame.cases)
        self.assertEqual(len(extra),42)
        frame.cases.update(extra)
        full = [*T["study_cases"](frame)]
        self.assertEqual(len(full),len(set(full)))
        self.assertTrue(set(base)<=set(full))
        self.assertEqual(len(full),100)
        factors = [v["factors"] for v in frame.cases.values()]
        self.assertEqual(len({frozenset(x.items()) for x in factors}),60)
        for letter, expected in (("W",28),("E",20)):
            group = [v for v in factors if any(k.startswith(letter) for k in v)]
            self.assertEqual(len(group),expected)
        shifted = {(c,p,s) for c,d,p in full if d==0. and p for s in (-.05,.05)}
        self.assertEqual(len(shifted),40)
        self.assertEqual(shifted,{(c,p,d) for c,d,p in full if d})
        with self.assertRaises(ValueError):
            T["extra_cases"](frame.cases)

    def test_story_stiffness(self):
        model = T["read_model"](ARGS.book,ARGS.trial)
        frame = T["F"]["Frame"](model)
        rows = T["geometry"](frame,model)
        tangent = T["Continuous"](frame,rows)
        self.assertAlmostEqual(tangent.rho(np.zeros(36)),0.)
        with self.assertRaises(ValueError):
            tangent.critical(np.zeros(36))
        with self.assertRaises(ValueError):
            tangent.critical(np.tile([.01,-.01],18))
        probes = T["probes"](frame,tangent)
        self.assertEqual(len(probes),6)
        for probe in probes:
            match = [r for r in rows if r["story"]==probe["story"] and r["axis"]==probe["axis"]]
            self.assertAlmostEqual(math.fsum(r["unitShearKN"] for r in match),1.)
            self.assertGreater(probe["criticalPatterns"]["frame22KN"]["ratioToBound"],1.)
            self.assertLess(probe["criticalPatterns"]["shearShareKN"]["firstRoot"],1.)
        p = T["column_array"](rows,"pc8KN")
        envelope = T["common"](rows,p,max)
        self.assertTrue(all(envelope>=p))
        self.assertAlmostEqual(tangent.critical(.75*envelope)*.75,tangent.critical(envelope),places=10)
        self.assertLess(tangent.rho(.75*envelope),1.)
        self.assertGreater(tangent.rho(envelope),1.)

    def test_model_scope_and_snapshot(self):
        source = ARGS.book.read_bytes()
        before = hashlib.sha256(source).digest()
        with tempfile.TemporaryDirectory() as d:
            test = Path(d)/"altered"
            model = json.loads(source)
            model["pages"][0]["model"]["nodes"][6]["x"] += .003
            test.write_text(json.dumps(model),encoding="utf-8")
            with self.assertRaises(ValueError):
                T["read_model"](test,ARGS.trial)
            test.write_bytes(b'{"version":2,' + source.lstrip()[1:])
            with self.assertRaises(ValueError):
                T["read_model"](test,ARGS.trial)
        other = "S40" if ARGS.trial=="detail" else "detail"
        with self.assertRaises(ValueError):
            T["read_model"](ARGS.book,other)
        result,zones=T["study"](ARGS.trial,ARGS.book,ARGS.extended)
        self.assertEqual(hashlib.sha256(ARGS.book.read_bytes()).digest(),before)
        self.assertFalse(result["designTransferAllowed"] or result["kAccepted"] or result["bracingAccepted"])
        self.assertEqual(result["sourceRowsReclassified"],0)
        self.assertTrue(result["methodReviewRequired"])
        self.assertEqual(len(result["loads"]),100 if ARGS.extended else 34)
        self.assertEqual(len(result["axes"]),36)
        self.assertEqual(len(zones),sum(x["counts"]["zones"] for x in result["continuous"]["groups"].values()))
        if ARGS.expect:
            self.compare(T["BASE"]["read"](ARGS.expect),json.loads(json.dumps(result,allow_nan=False)))

    def compare(self,expected,actual):
        if isinstance(expected,dict):
            self.assertEqual(set(expected),set(actual))
            for key,value in expected.items():
                self.compare(value,actual[key])
        elif isinstance(expected,list):
            self.assertEqual(len(expected),len(actual))
            for x,y in zip(expected,actual):
                self.compare(x,y)
        elif type(expected) is float:
            self.assertTrue(math.isclose(expected,actual,rel_tol=1e-8,abs_tol=1e-9),(expected,actual))
        else:
            self.assertEqual(type(expected),type(actual))
            self.assertEqual(expected,actual)


if __name__=="__main__":
    ARGS=PARSER.parse_args()
    if bool(ARGS.book)!=bool(ARGS.trial) or (ARGS.expect or ARGS.extended) and not ARGS.book:
        PARSER.error("use --book and --trial together before --expect or --extended")
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(Reference)
    if ARGS.book:
        suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(Pilot))
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
