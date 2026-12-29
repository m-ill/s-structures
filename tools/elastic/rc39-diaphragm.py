"""Optional independent HiGHS check of the C39 governing linear objectives.

Consumes the JSON produced by rc39-diaphragm.mjs --check --output <file>.
SciPy is not part of the application or required by the Node regression.
"""
import argparse
import json
from pathlib import Path


def check(condition, name):
    if not condition:
        raise ValueError(name)


def run(data):
    import numpy as np
    from scipy.optimize import linprog

    check(data["source"] == "012047c881846560bce017b1b48305055979a6cbea8e3952b6f3baddac3946f1"
          and data["designTransfer"] is False and data["conditional"] is True, "C39 identity")
    # Absolute face actions, no cycle parametrization or polygon enumeration.
    # Six nodes per floor. A column of A maps each signed face action
    # to equal and opposite changes in the corresponding end reactions.
    A = np.zeros((18, 42))
    for floor in range(3):
        edges = [(0, 3), (1, 4), (2, 5), (0, 1), (1, 2), (3, 4), (4, 5)]
        for n, (i, j) in enumerate(edges):
            span = 3.7 if n < 3 else 2.5
            idx = floor*14+2*n
            A[floor*6+i, idx:idx+2] = 1/span
            A[floor*6+j, idx:idx+2] = -1/span
    check(np.linalg.matrix_rank(A) == 15, "cycle rank")
    keys = {f"{r}/{i}/{tag}" for r in ("direct", "sway") for i in (1, 2, 3)
            for tag in ("shear", "twist", "beamTwist", "endMoment")}
    check(set(data["witness"]) == keys, "coverage")
    worst = 0
    count = 0
    for key, w in data["witness"].items():
        route, floor, name = key.split("/")
        item = data["routes"][route][int(floor)-1]
        x = np.array(w["faces"])
        c = np.array(w["objective"])
        check(x.shape == (21, 3) and c.shape == (43,) and np.isfinite(x).all()
              and np.isfinite(c).all() and np.isfinite(w["value"]), "shape")
        reference = x[:, :2].ravel()
        u = np.repeat(x[:, 2], 2)
        b = A@reference
        check((abs(reference) < u).all(), "inadmissible reference")
        opt = -np.inf
        for sign in (-1, 1):
            goal = -sign*c[1:]
            sol = linprog(goal, A_eq=A, b_eq=b, bounds=np.c_[-u, u], method="highs",
                          options={"dual_feasibility_tolerance": 1.e-10,
                                   "primal_feasibility_tolerance": 1.e-10})
            check(sol.success, key)
            lo, hi, eq = sol.lower.marginals, sol.upper.marginals, sol.eqlin.marginals
            worst = max(worst, np.max(abs(A@sol.x-b)), np.max(abs(sol.x)-u),
                        np.max(abs(A.T@eq+lo+hi-goal)), np.max(hi), np.max(-lo),
                        abs(sol.fun-b@eq-u@(hi-lo)))
            opt = max(opt, sign*(c[0]+c[1:]@(sol.x-reference)))
            count += 1
        worst = max(worst, abs(opt-w["value"]))
        if name == "endMoment":
            check(opt <= item["singleMoment"]+1.e-7, "interior allowance")
        else:
            worst = max(worst, abs(opt-item[name]))
    check(count == 48 and worst < 1.e-6, "constraint, dual or objective mismatch")
    return {"programs": count, "maxResidual": float(worst), "designTransfer": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    arg = parser.parse_args()
    print(json.dumps(run(json.loads(arg.evidence.read_text(encoding="utf-8")))))
