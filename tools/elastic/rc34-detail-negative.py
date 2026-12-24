"""Negative tests. Arguments: detail-book.json and detail-review.json or detail-shapes.json."""
import copy
import importlib.util
import json
import sys
sys.dont_write_bytecode=True
from pathlib import Path

spec=importlib.util.spec_from_file_location("rc34_check",Path(__file__).with_name("rc34-detail-check.py"))
audit=importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
model,packet=audit.read_arguments()
report=packet.get("details",packet)
before=json.dumps([model,report],sort_keys=True)
result=audit.audit(model,packet)
audit.require(result["zones"]==57 and result["columnDirections"]==36,"baseline coverage")
def mutate(name,callback):
    r=copy.deepcopy(report)
    callback(r["candidate"])
    try:
        audit.audit(model,r)
    except ValueError:
        return
    raise AssertionError(name)

mutate("transfer",lambda c:c.update(designTransferAllowed=True))
mutate("missing panel",lambda c:c["schedule"].pop())
mutate("changed diameter",lambda c:c["shapes"][0].update(diameter=.0127))
mutate("changed hook end",lambda c:c["shapes"][0]["phases"][0][0].update(hookAngles=[135,135]))
mutate("changed hook direction",lambda c:c["shapes"][0]["phases"][1][0]["primitives"][1].update(sweep=-2.0))
mutate("changed quantity",lambda c:c["summary"]["quantity"].update(mass=50))
mutate("changed plane",lambda c:c["schedule"][0]["offsets"].__setitem__(0,.022))
mutate("changed original plane",lambda c:c["placement"]["columnAndPanel"]["sourceOffsets"].__setitem__(0,-.018))
mutate("proposal used in analysis",lambda c:c["placement"].update(appliedToAnalysis=True))
mutate("changed chord coordinate",lambda c:c["placement"]["criticalChord"]["tieChordXYZ"].__setitem__(2,0))
mutate("removed arc error",lambda c:c["placement"]["criticalChord"].update(tieSagitta=0))
mutate("changed member origin",lambda c:c["schedule"][0]["origin"].__setitem__(0,.01))
mutate("changed axis",lambda c:c["schedule"][0]["axes"].update(z=[0,0,1]))
mutate("changed support",lambda c:c["summary"].update(maxSupportedClear=.14))
mutate("changed clearance",lambda c:c["summary"]["criticalClearance"].update(lowerBound=.02))
mutate("lost link",lambda c:c["schedule"][0].update(count=45))
audit.require(before==json.dumps([model,report],sort_keys=True),"unchanged geometry")
count=16
if "details" in packet:
    for key in ("ties","linearTies"):
        changed={**packet,key:{**packet[key],"scheduleHash":"unrelated"}}
        try:
            audit.audit(model,changed)
        except ValueError:
            count+=1
        else:
            raise AssertionError(key)
print(json.dumps({"test":"rc34-detail-independent","negative":count,"result":result},indent=2))
