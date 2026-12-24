"""Small positive and negative checks. Supply a C675 trial test-book.json."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import tempfile

HERE = Path(__file__).resolve().parent
module = runpy.run_path(str(HERE / "rc34-c675-mechanism.py"))
np, check, run = module["np"], module["exceeding"], module["run"]
p = argparse.ArgumentParser()
p.add_argument("--book", type=Path, required=True)
arg = p.parse_args()
raw = arg.book.read_bytes()
digest = hashlib.sha256(raw).hexdigest()


def need(b, label):
    if not b:
        raise ValueError(label)


def rejected(path):
    try:
        run(path)
    except ValueError:
        return
    raise ValueError("accepted a modified input")


with tempfile.TemporaryDirectory(prefix="mechanism-check-", dir=HERE) as tmp:
    slot = Path(tmp) / "changed.json"
    for target in ("live", "section", "factors", "duplicate"):
        book = json.loads(raw, parse_float=module["BOOK"]["Literal"])
        m = book["pages"][0]["model"]
        if target == "live":
            row = next(row for row in m["loads"] if row["case"] == "L")
            row["w"] = float(row["w"]) + 0.01
        elif target == "section":
            sec = next(row for row in m["members"] if row["id"] == "C100")["secId"]
            next(row for row in m["sections"] if row["id"]+"@1" == sec)["params"]["H"] += 1
        elif target == "factors":
            next(row for row in m["loadCombinations"] if row["id"] == "MAX-EX-P")["factors"]["L"] = 0
        if target == "duplicate":
            slot.write_bytes(b'{"version":2,' + raw.lstrip()[1:])
        else:
            slot.write_text(module["BOOK"]["canonical"](book), encoding="utf8")
        rejected(slot)

need(check(np.array([1., -1., 0., 0.]), np.array([1.05, -1.05, 0., 0.]), "a") == [],
     "equality")
need(check(np.array([1., -1., 0., 1e-8]), np.array([-1.06, 1.06, 5e-8, -2e-8]), "b") ==
     [("b","My-i"), ("b","My-j"), ("b","Mz-i"), ("b","Mz-j")], "signed excess")
result = run(arg.book)
need(result["methodReviewRequired"] and not result["designTransferAllowed"] and
     not result["appliedToModel"] and result["comparedAppCases"] == 0, "review flags")
need([(r["divisions"], r["evaluated"], r["overFive"], r["overOnePointFour"])
      for r in result["runs"]] == [(d,1512,4,0) for d in (4,6,8)], "scope")
for row in result["runs"][-1]["rows"]:
    need(abs(sum(row["interactionKNm"].values()) - row["incrementKNm"]) < 1e-8,
         "force decomposition")
    need(abs(sum(row["kinematicChangeKNm"].values()) - row["incrementKNm"]) < 1e-8,
         "kinematic decomposition")
    expected = 0.916252 if row["column"].startswith("C1") else 0.819950
    need(abs(row["LHoddKNm"] / row["incrementKNm"] - expected) < 2e-5, "asymmetry contribution")
need(hashlib.sha256(arg.book.read_bytes()).hexdigest() == digest, "source modified")
print("C675 input, threshold, equilibrium, symmetry and read-only checks passed.")
