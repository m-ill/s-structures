"""Cross-check the C675 layout probe only, without a strength or pressure verdict."""
from pathlib import Path
import argparse
import json
import runpy
from hashlib import sha256

book=runpy.run_path("tools/elastic/rc31-book.py")
layout=runpy.run_path(str(Path(__file__).with_name("layout.py")))
need=book["need"]
C675="9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3"
cases={"d00":[4244,3177],"dnn":[4242,3175],"dnp":[4242,3179],"dpn":[4246,3175],"dpp":[4246,3179]}
ap=argparse.ArgumentParser(description=__doc__)
ap.add_argument("fit",type=Path)
ap.add_argument("raw",type=Path)
ap.add_argument("--save",type=Path)
args=ap.parse_args()
b=args.raw.read_bytes()
raw=json.loads(b,parse_float=book["Literal"],object_pairs_hook=book["unique"])
hashof=lambda r:sha256(book["canonical"](r).encode()).hexdigest()
digest=raw.pop("digest")
need(hashof(raw)==digest and raw["sourceHash"]==C675 and raw["geometryOnly"] and
     raw["designTransferAllowed"] is raw["soilApproved"] is raw["strengthChecked"] is False,"scope")
model=book["book_model"](args.fit/"test-book.json",raw,"rc34-column-study-v1")
records=json.loads(b)["records"]
need(set(records)==set(cases),"plan cases")
original=records["d00"]["bases"][0]
result={}
for name,(X,Y) in cases.items():
    obj=records[name]
    need(hashof(raw["records"][name]["bases"])==obj["optionHash"],"geometry identifier")
    need(len(obj["bases"])==6 and all(f["B"]==X/1000 and f["L"]==Y/1000 for f in obj["bases"]),"size")
    need(len(obj["mats"])==5 and {(m["dx"],m["dy"]) for m in obj["mats"]}==
         {(0,0),(-10,-10),(-10,10),(10,-10),(10,10)},"position grid")
    need(all(set(m["layout"])=={"topB","topL","bottomB","bottomL"} for m in obj["mats"]),"layers")
    g=layout["verify_layout"](obj,model,original)
    result[name]=dict(X=X,Y=Y,optionHash=obj["optionHash"],**{k:round(x,6) for k,x in g.items()})
    print(name,*[result[name][k] for k in ("extraApproach","fixedEdge","extensionL","bottom","plan")])
if args.save:
    report=dict(sourceHash=C675,geometryOnly=True,strengthChecked=False,soilApproved=False,
                appliedToModel=False,designTransferAllowed=False,cases=result)
    with args.save.open("x",encoding="utf8") as stream:
        json.dump(report,stream,indent=2,allow_nan=False)
        stream.write("\n")
