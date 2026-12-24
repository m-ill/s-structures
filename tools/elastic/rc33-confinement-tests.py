"""Local standard-library tests. Run with python -B -O tools/elastic/rc33-confinement-tests.py --folder RUN."""
import csv
import json
import math
import runpy
import sys
import unittest
import tempfile
from collections import Counter, defaultdict
from contextlib import contextmanager
from fractions import Fraction as F
from pathlib import Path

work = Path(__file__).parent
if "--folder" not in sys.argv:
    raise SystemExit("Supply --folder RUN for a complete pair of RC33 exports")
if "--folder" in sys.argv:
    idx = sys.argv.index("--folder")
    source = Path(sys.argv[idx+1])
    del sys.argv[idx:idx+2]
module = work/"rc33-confinement.py"
if not module.exists():
    module = Path("tools/elastic/rc33-confinement.py")
api = runpy.run_path(str(module))
before, trial = "before", "trial"
checks = api["CHECK"]
safety = "NOT_ESTABLISHED"


@contextmanager
def altered(row, **fields):
    original = dict(row)
    row.update(fields)
    try:
        yield
    finally:
        row.clear()
        row.update(original)


def exact_end(n, length, end):
    """Independent integer-mm solution by rounding tie indices at one face."""
    pitch = F(length, n)
    radius = F(953, 200)
    plane = F(330)
    def next_at(offset):
        u = (plane-offset)/pitch - F(1, 2)
        return (math.ceil(u)-u)*pitch
    def margin(offset):
        gap = next_at(offset)
        return min(gap, pitch-gap)-radius
    tip = pitch/2 - 25 - radius
    return dict(pitchM=pitch, endOffsetM=pitch/2, radiusM=radius, firstCenterM=next_at(0),
                firstFarEdgeM=next_at(0)+radius, minFullLengthMarginM=tip,
                hoopPlaneMarginM=margin(0), crossTiePlaneMarginM=margin(25 if end=="start" else -25),
                faceMarginM=min(margin(0), margin(25 if end=="start" else -25)))


class Tie(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.direct, cls.first, cls.models = api["load_inputs"](source)
        cls.methods = {"direct":cls.direct, "firstOrder":cls.first}
        cls.summary, cls.details, cls.probes = api["verify_models"](cls.direct,cls.first,cls.models)
        cls.cages = {k:api["build_cages"](m) for k,m in cls.models.items()}
        cls.combos = {k:{r["id"]:r for r in m["loadCombinations"]} for k,m in cls.models.items()}

    def get(self, method="direct", stage=trial, member="BX10", check=checks, cid="D-ONLY"):
        return next(r for r in self.methods[method][stage]["rows"] if
                    (r["entityId"], r["comboId"], r["checkId"]) == (member, cid, check))

    def reject(self, method, stage, target, error, **fields):
        with altered(target,**fields),self.assertRaisesRegex(ValueError,error):
            api["check_stage"](self.methods[method][stage],self.cages[stage],self.combos[stage],stage,method,{})

    def test_fields(self):
        s = self.summary
        self.assertIs(s["designTransferAllowed"],False)
        self.assertIs(s["seismicCreditEstablished"],False)
        self.assertEqual(s["engineeringQualification"],safety)
        self.assertEqual(s["diaphragmCollectorTransfer"],"NOT_CHECKED")
        self.assertEqual(s["memberCases"],3276)
        self.assertEqual(s["subchecks"],51660)
        self.assertEqual(len(self.details),1230)
        self.assertEqual(len({(r["memberId"],r["stage"],r["subcheckIndex"]) for r in self.details}),1230)
        for method in self.methods:
            self.assertEqual(s[before][method]["ngMemberCases"],441)
            self.assertEqual(s[before][method]["ngSubchecks"],882)
            self.assertEqual(s[trial][method]["ngMemberCases"],0)
            for stage in (before,trial):
                self.assertEqual(s[stage][method]["methodReviewCases"],819)
                self.assertEqual(s[stage][method]["missingAggregateLinks"],819)
                self.assertEqual(s[stage][method]["subchecks"],12915)
                self.assertLess(s[stage][method]["maxAbsDifference"]["kN.m"],4e-8)
        self.assertEqual(s[before]["geometry"]["beamEndsWithNegativeEdgeMargin"],0)
        self.assertEqual(s[trial]["geometry"]["beamEndsWithNegativeEdgeMargin"],42)
        self.assertEqual(s[trial]["geometry"]["directionsDependingOnCrossTies"],36)

    def test_independent_integer_projection(self):
        seen = set()
        for row in self.probes:
            mid, n, end = row["memberId"],row["stations"],row["end"]
            self.assertNotIn((mid,n,end),seen)
            seen.add((mid,n,end))
            length = 4600 if mid.startswith("BX") else 3400
            initial = 62 if length==4600 else 46
            self.assertIn(n,range(initial,13*initial//10+1))
            sides = {k: exact_end(n,length,k) for k in ("start","end")}
            for key,val in sides[end].items():
                self.assertAlmostEqual(row[key]*1000,float(val),places=9,msg=f"{mid} {n} {end} {key}")
            full = all(r["minFullLengthMarginM"]>=0 and r["hoopPlaneMarginM"]>=0 and
                       r["firstCenterM"]<=50 for r in sides.values())
            edge = full and all(r["firstFarEdgeM"]<=50 for r in sides.values())
            both = edge and all(r["faceMarginM"]>=0 for r in sides.values())
            self.assertEqual((full,edge,both),(row["hoopAndCenter"],row["hoopAndEdge"],row["allBodyProjections"]))
            self.assertLessEqual(row["countFactor"],1.30)
            self.assertAlmostEqual(row["countFactor"],n/initial,places=11)
            self.assertAlmostEqual(abs(row["nearestCrossTieSignedCenterM"])-row["radiusM"],
                                   row["crossTiePlaneMarginM"],places=11)
            self.assertAlmostEqual(abs(row["nearestHoopSignedCenterM"])-row["radiusM"],
                                   row["hoopPlaneMarginM"],places=11)
            self.assertAlmostEqual(row["minProjectedFaceMarginM"]*1000,
                                   float(min(r["faceMarginM"]for r in sides.values())),places=9)
            self.assertFalse(row["analysisRepeated"])
            self.assertFalse(row["designTransferAllowed"])
        self.assertEqual(len(seen),678)

    def test_optima(self):
        by_member=defaultdict(list)
        for row in self.probes:
            by_member[row["memberId"]].append(row)
        self.assertEqual(len(by_member),21)
        for name,data in by_member.items():
            is_x=name.startswith("BX")
            family=name[:2]
            expected=[62,67,68,69,74] if is_x else [46,50,50,51,55]
            selected=self.summary["sensitivity"]["families"][family]["choices"]
            self.assertEqual([v["stations"] for v in selected.values()],expected)
            actual=max((r for r in data if r["allBodyProjections"]),
                       key=lambda r:(r["minProjectedFaceMarginM"],-r["stations"]))
            self.assertEqual(actual["stations"],expected[-1])
            self.assertAlmostEqual(selected["minimumWithCrossTies"]["minProjectedFaceMarginM"]*1000,.235,places=8)
            if not is_x:
                overflow=next(r for r in data if r["stations"]==59)
                self.assertGreater(overflow["minProjectedFaceMarginM"],actual["minProjectedFaceMarginM"])
                self.assertLess(overflow["minFullLengthMarginM"],0)
                self.assertFalse(overflow["allBodyProjections"])
        self.assertEqual(self.summary["sensitivity"]["addedBeamHoopStations"]["maximumFaceMargin"],216)
        self.assertEqual(self.summary["sensitivity"]["endsWithProjectedPlaneOverlap"],
                         {"existing":42,"minimumHoopCenter":21,"minimumHoopEdge":21,
                          "minimumWithCrossTies":0,"maximumFaceMargin":0})

    def test_orthogonal_quantities(self):
        items=[r for r in self.details if r["checkId"]=="column-nominal-hoop-area"]
        self.assertEqual(Counter(r["side"] for r in items),{"B":36,"H":36})
        for row in items:
            self.assertEqual(row["legs"],5)
            self.assertEqual(row["outerTwoLegsMm2"],142.66)
            self.assertEqual(row["extraNominalMm2"],213.99)
            self.assertEqual(row["provided"],356.65)
            self.assertFalse(row["seismicCreditEstablished"])
            self.assertLess(row["outerTwoLegsMm2"],row["limit"])
            b=625 if row["stage"]=="before" else 660
            rho=F(b**2,(b-80)**2)-1
            need_mm=F(str(row["pitchM"]))*1000 * (F(b-80)-F(953,100))*F(36,500)
            self.assertAlmostEqual(row["limit"],float(need_mm*max(F(3,10)*rho,F(9,100))),places=10)
        # Confirm the labels really refer to orthogonal core dimensions
        # even where the real square fixture has identical B and H numbers.
        g=dict(self.cages[trial]["C100"],B=.6,H=.7)
        lines={"B":[-.3,0,.3], "H":[-.2,-.1,0,.1,.2]}
        out=api["column_checks"](g,[(0,0,.001,.001)]*16,lines,.04,71.33e-6)
        self.assertEqual([i["legs"]for i in out[-2:]],[3,5])
        self.assertEqual([i["coreDimensionM"]for i in out[-2:]],[.6,.4])

    def test_reversal_uses_both_axes(self):
        for stage in (before,trial):
            for mid in ("BX10","BY100"):
                d=next(r for r in self.models[stage]["designDetails"]["reinforcement"] if r["memberId"]==mid)
                g=self.cages[stage][mid]
                bars=tuple((v["y"],v["z"],v["area"],v["area"]) for v in d["bars"])
                opp=tuple((-y,-z,a,p)for y,z,a,p in bars)
                def moment(b,face):
                    return api["nominal_moment"](g["B"],g["H"],b,36,400,200000,face)
                self.assertAlmostEqual(moment(bars,1),moment(opp,-1),places=9)
                self.assertGreater(abs(moment(bars,1)-moment(bars,-1)),.1)

    def test_steel_and_first_location_tamper(self):
        for method in self.methods:
            for stage in (before,trial):
                b=self.get(method,stage)
                face=next(x for x in b["specialFrame"] if x["id"]=="beam-minimum-face-steel")
                self.reject(method,stage,face,"provided",provided=face["provided"]+10)
                self.reject(method,stage,face,"subcheck",face="top")
                self.reject(method,stage,b["specialFrame"][-2],"provided",provided=.01)
                self.reject(method,stage,b["specialFrame"][-1],"limit",limit=.051)
                self.reject(method,stage,b["specialFrame"][-1],"support end",end="start")
                hoop=next(x for x in b["specialFrame"] if x["id"]=="beam-hoop-spacing")
                self.reject(method,stage,hoop,"limit",limit=hoop["limit"]+1e-4)
                m=next(x for x in b["specialFrame"] if x["id"]=="beam-reversal-capacity")
                self.reject(method,stage,m,"provided",provided=round(m["provided"],2))
                self.reject(method,stage,b,"number of subchecks",specialFrame=b["specialFrame"][:-1])

    def test_shear_and_cover_tamper(self):
        for method in self.methods:
            col=self.get(method,trial,"C100")
            a,b=col["specialFrame"][-2:]
            self.reject(method,trial,a,"provided",provided=142.66)
            self.reject(method,trial,b,"limit",limit=b["limit"]*.95)
            self.reject(method,trial,b,"seismic credit",qualifiedSeismicCredit=True)
            self.reject(method,trial,a,"wrong direction",direction="H")
            self.reject(method,trial,col["specialFrame"][-4],"provided",provided=.155)
            self.reject(method,trial,col["specialFrame"][-3],"ratio",ratio=0)
            self.reject(method,trial,col["specialFrame"][-3],"ratio",ratio=float("nan"))
            self.reject(method,trial,col["specialFrame"][-3],"ratio",ratio=False)

    def test_rigid_beam_force_bounds(self):
        for method in self.methods:
            m=self.methods[method][trial]
            f=next(k for k in m["responses"][0]["forces"] if k["id"]=="BY100")
            self.reject(method,trial,f,"rigid beam axial force",N=.00001)
            row=self.get(method,trial,"BY100")
            load=next(z for z in row["specialFrame"] if z["id"]=="beam-axial-load")
            self.reject(method,trial,load,"absolute envelope",provided=1e-9)
            self.reject(method,trial,load,"absolute envelope",provided=-1e-13)

    def test_hidden_ng_and_promotion(self):
        for method in self.methods:
            primary=self.get(method,before)
            parent=self.get(method,before,check="rc-code-compliance")
            self.reject(method,before,primary,"verdict",status="OK",reason=None)
            self.reject(method,before,parent,"protection",failed=[])
            self.reject(method,before,parent,"protection",missing=[])
            self.reject(method,before,parent,"protection",status="OK",incomplete=False)
            self.reject(method,before,primary,"approval",designTransferAllowed=True)
            self.reject(method,before,primary,"verdict",codeStatus="CLAUSE_APPLIED")
            self.reject(method,before,primary,"verdict",review=False)
            self.reject(method,before,self.methods[method][before],"scope",globalMethodQualified=True)
            self.reject(method,before,self.methods[method][before]["summary"]["byCheck"][checks],"summary",ng=0)

    def test_model_safety(self):
        direct,first,models=self.direct,self.first,self.models
        for item,key,value in ((direct,"designTransferAllowed",True),(direct,"engineeringQualification","APPROVED"),
                               (first,"diaphragmCollectorTransfer","OK"),(first,"disposition","OK")):
            with altered(item,**{key:value}),self.assertRaises(ValueError):
                api["verify_models"](direct,first,models)
        with altered(first[before],sourceHash="bogus"),self.assertRaisesRegex(ValueError,"Book mismatch"):
            api["verify_models"](direct,first,models)
        with altered(direct[before],sourceHash="bogus"),self.assertRaisesRegex(ValueError,"hash"):
            api["book_model"](source/"before-book.json",direct[before],direct["version"])
        with altered(first["comparison"],resolved=[]),self.assertRaisesRegex(ValueError,"resolved"):
            api["verify_models"](direct,first,models)

    def test_missing_and_duplicate(self):
        for name,study in self.methods.items():
            run=study[trial]
            records=run["rows"]
            target=self.get(name,trial)
            drop=[v for v in records if v is not target]
            self.reject(name,trial,run,"coverage",rows=drop)
            self.reject(name,trial,run,"duplicate",rows=records+[target])
            self.reject(name,trial,run,"response",responses=run["responses"][:-1])
            self.reject(name,trial,run["responses"][0],"response",forces=run["responses"][0]["forces"][1:])

    def test_unsupported_geometry(self):
        model=self.models[trial]
        col=next(r for r in model["designDetails"]["reinforcement"] if r["memberId"]=="C100")
        beam=next(r for r in model["designDetails"]["reinforcement"] if r["memberId"]=="BX10")
        fields=col["crossTieBarPairs"]
        for target,params in ((col,{"crossTieBarPairs":fields[:-1]+[fields[0]]}),
                              (col,{"crossTieBarPairs":["1:8"]+fields[1:]}),
                              (col,{"crossTiePlaneOffsets":[]}),
                              (beam,{"tieFirstStart":.5}),(beam,{"tieClosure":"other"}),
                              (beam["stirrups"],{"area":.001}),(beam["bars"][0],{"area":.001}),
                              (model,{"diaphragms":[]}), (model["designDetails"],{"splices":[{}]})):
            with altered(target,**params),self.assertRaises(ValueError):
                api["build_cages"](model)
        candidate=self.cages[trial]["BX10"]
        with altered(candidate,stations=candidate["stations"][:-1]),self.assertRaisesRegex(ValueError,"baseline"):
            api["sensitivity"](self.cages[before],self.cages[trial],[])

    def test_detail_csv_and_no_raw_path(self):
        for records in (self.details,self.probes):
            tmp=tempfile.TemporaryDirectory()
            self.addCleanup(tmp.cleanup)
            path=Path(tmp.name)/"table.csv"
            api["write_table"](path,records)
            try:
                with self.assertRaises(FileExistsError):
                    api["write_table"](path,records)
                with path.open("r",encoding="utf-8-sig", newline="") as f:
                    read=list(csv.DictReader(f))
                self.assertEqual(len(read),len(records))
                self.assertTrue(all(r["designTransferAllowed"]=="False" for r in read))
                self.assertNotRegex(path.read_text(encoding="utf-8-sig"),r"[a-zA-Z]:[\\/]")
            finally:
                path.unlink(missing_ok=True)
        text=json.dumps(self.summary,allow_nan=False)
        self.assertNotRegex(text,r"[a-zA-Z]:[\\/]")
        self.assertNotIn('"bars": [',text)
        self.assertNotIn('"nodes": [',text)

    def test_cause_records(self):
        with (source/"review-causes.csv").open(encoding="utf-8-sig",newline="") as f:
            rows=list(csv.DictReader(f))
        tab=[r for r in rows if r["checkId"]==checks]
        self.assertEqual(api["check_causes"](rows,self.direct,self.first),3276)
        with self.assertRaisesRegex(ValueError,"repeated"):
            api["check_causes"](tab+[tab[0]],self.direct,self.first)
        with self.assertRaisesRegex(ValueError,"missing method"):
            api["check_causes"](tab[1:],self.direct,self.first)
        ng=next(r for r in rows if r["checkId"]==checks and r["status"]=="NG")
        ok=next(r for r in rows if r["checkId"]==checks and r["status"]=="OK")
        for target, fields in ((ng,dict(failed="false")), (ok,dict(missing="false")),
                               (ok,dict(review="false")), (ok,dict(codeStatus="CLAUSE_APPLIED"))):
            with altered(target,**fields),self.assertRaisesRegex(ValueError,"changed method"):
                api["check_causes"](rows,self.direct,self.first)

    def test_json_guards(self):
        class Overlay:
            def __init__(self,direct,first):
                self.files={"review.json":direct,"first-order.json":first}
            def __truediv__(self,k):
                data=self.files[k]
                class Reader:
                    def read_bytes(self):
                        return data
                return Reader()
        for item,text in ((Overlay(b'{"id":1,"id":2}', b'{}'),"duplicate JSON"),
                          (Overlay(b'{"v":NaN}', b'{}'),"invalid JSON number"),
                          (Overlay(b'{}', b'{"digest":"stale"}'),"stale first-order")):
            with self.assertRaisesRegex(ValueError,text):
                api["load_inputs"](item)


if __name__=="__main__":
    unittest.main(verbosity=2)
