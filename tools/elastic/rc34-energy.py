"""Energy-norm sensitivity of the fixed RC34 example. Python 3.11+, NumPy and SciPy.

Example:
  python tools/elastic/rc34-energy.py --book detail-book.json --compare detail-review.json \
      --report energy-check.json --refine

Each mesh uses the reported member axial forces of the first-order and Direct
analyses separately. The largest algebraic eigenvalue of (Kg, K) gives an
energy-norm bound for a fixed axial-force field and fixed external load.
This does not replace KDS story Q or bound any individual moment component.
"""

import argparse
import json
import math
from pathlib import Path
import runpy

import numpy as np
from scipy.linalg import cholesky, eigh
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import eigsh, LinearOperator, splu


def check(test, message):
    if not test:
        raise ValueError(message)


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), "duplicate JSON key")
    return obj


def element(k0, L, div):
    """Integrate gradient and elastic energies. Positive Kg means compression.

    k0 is the independently reconstructed *full-span* elastic matrix.
    The exact unloaded Timoshenko interpolation has constant shear V,
    theta(x)=theta0+a*x-V*x²/(2EI) and v'(x)=theta(x)+V/S.
    Solve for a and V from the end kinematics, then integrate v'².
    Three Gauss points integrate the fourth-degree polynomial exactly.
    """
    length = L / div
    K, G = np.zeros((12, 12)), np.zeros((12, 12))
    for j in (0, 3):
        ids = [j, j + 6]
        K[np.ix_(ids, ids)] = k0[np.ix_(ids, ids)] * div
    for v, r, sign in [(1, 5, 1), (2, 4, -1)]:
        # The two opposite end rotations create pure bending. The
        # transverse force flexibility then isolates the shear deformation.
        ei = (k0[r, r] - k0[r, r + 6]) * L / 2
        shear = L / (1 / k0[v, v] - L**3 / (12 * ei))
        check(ei > 0 and shear > 0, "elastic parameters")
        ids = np.ix_([v, r, v + 6, r + 6], [v, r, v + 6, r + 6])
        start = np.array([0.0, sign, 0.0, 0.0])
        dtheta = np.array([0.0, -sign, 0.0, sign])
        dv = np.array([-1.0, 0.0, 1.0, 0.0])
        shape = np.array(
            [[length, -(length**2) / (2 * ei)], [length**2 / 2, length / shear - length**3 / (6 * ei)]]
        )
        a, V = np.linalg.solve(shape, np.array([dtheta, dv - length * start]))
        root = math.sqrt(3 / 5)
        for xi, wi in [(-root, 5 / 9), (0.0, 8 / 9), (root, 5 / 9)]:
            x, w = length * (1 + xi) / 2, length * wi / 2
            curvature = a - V * x / ei
            slope = start + a * x - V * x**2 / (2 * ei) + V / shear
            K[ids] += w * (ei * np.outer(curvature, curvature) + np.outer(V, V) / shear)
            G[ids] += w * np.outer(slope, slope)
        rigid = np.array([0.0, sign, length, sign])
        check(
            abs(rigid @ G[ids] @ rigid - length) < 1e-10
            and np.linalg.norm(K[ids] @ rigid, ord=np.inf) < 1e-7,
            "rigid rotation",
        )
    return K, G


class Mesh:
    def __init__(self, frame, div):
        self.div = div
        self.size = 63 + 6 * len(frame.members) * (div - 1)
        n = self.size
        rows, cols, K, G, member = [], [], [], [], []
        cursor = 63
        for index, (_, data) in enumerate(frame.data.items()):
            ids, k0, R, L, *_ = data
            k, g = element(k0, L, div)
            left = np.zeros((6, n))
            left[:, :63] = frame.F[ids[:6]]
            for j in range(div):
                right = np.zeros((6, n))
                if j == div - 1:
                    right[:, :63] = frame.F[ids[6:]]
                else:
                    right[:, cursor : cursor + 6] = np.eye(6)
                    cursor += 6
                # Only original floor joints are subject to rigid diaphragms.
                both = np.vstack((left, right))
                select = np.flatnonzero(np.any(both, axis=0))
                B = R @ both[:, select]
                rows.extend(np.repeat(select, len(select)))
                cols.extend(np.tile(select, len(select)))
                K.extend((B.T @ k @ B).ravel())
                G.extend((B.T @ g @ B).ravel())
                member.extend([index] * len(select) ** 2)
                left = right
        check(cursor == n, "DOF inventory")
        self.indices = (np.array(rows), np.array(cols))
        self.weights = np.array(G)
        self.member = np.array(member)
        stiffness = self.assemble(np.array(K))
        # Removing unloaded internal DOFs must reproduce the 63-DOF elastic
        # frame, even though geometric stiffness changes with refinement.
        condensed = stiffness[:63, :63].toarray()
        if div > 1:
            cross = stiffness[63:, :63].toarray()
            condensed -= cross.T @ splu(stiffness[63:, 63:]).solve(cross)
        self.elastic_error = float(
            np.max(np.abs(condensed - frame.reduced)) / np.max(np.abs(frame.reduced))
        )
        check(self.elastic_error < 1e-10, "elastic condensation mismatch")
        self.scale = diags(1 / np.sqrt(stiffness.diagonal()), format="csc")
        self.K = (self.scale @ stiffness @ self.scale).tocsc()
        self.dense = self.K.toarray()
        cholesky(self.dense, lower=True)
        self.solve = splu(self.K).solve
        self.inverse = LinearOperator((n, n), matvec=self.solve, dtype=float)

    def assemble(self, values):
        A = coo_matrix((values, self.indices), shape=(self.size, self.size)).tocsc()
        return ((A + A.T) * 0.5).tocsc()

    def geometric(self, compression):
        Kg = self.assemble(self.weights * compression[self.member])
        return (self.scale @ Kg @ self.scale).tocsc()

    def energy(self, compression):
        A = self.geometric(compression)
        n = self.size
        if n == 63:
            _, vectors = eigh(A.toarray(), self.dense, subset_by_index=[n - 1, n - 1])
        else:
            start = np.sin(np.arange(n, dtype=float) + 1.0)
            _, vectors = eigsh(A, k=1, M=self.K, Minv=self.inverse, which="LA", v0=start, tol=1e-12)
        u = vectors[:, 0]
        u = u / math.sqrt(u @ (self.K @ u))
        rho = float(u @ (A @ u))
        r = A @ u - rho * (self.K @ u)
        residual = math.sqrt(abs(r @ self.solve(r))) / rho
        # The Rayleigh quotient is a lower witness. A separate positive
        # definite factorization checks a nearby upper bound on the mesh.
        # This is floating-point evidence, not a certified interval proof.
        upper = rho + 1e-10
        check(0 < rho < upper < 1 and residual < 1e-8, "unstable or unresolved fixed-load state")
        cholesky(upper * self.dense - A.toarray(), lower=True, overwrite_a=True)
        return dict(
            rho=rho,
            amplification=1 / (1 - rho),
            relativeResidual=residual,
            checkedUpper=upper,
            amplificationUpper=1 / (1 - upper),
        )


def axial_states(frame, packet, source):
    result, meshes = {}, {}
    for method in ("linear", "direct"):
        run = packet[method]
        responses = {r["id"]: r for r in run["responses"]}
        check(
            run["sourceHash"] == source and len(responses) == len(run["responses"]) == 21,
            "axial response coverage",
        )
        for combo in frame.cases:
            row = responses[combo]
            check(
                row["mesh"]["converged"] and row["mesh"]["divisions"] in (4, 6, 8),
                "expected a converged axial response",
            )
            meshes[combo, method] = row["mesh"]["divisions"]
            forces = {m["id"]: m["N"] for m in row["forces"]}
            check(
                len(row["forces"]) == len(forces)
                and forces.keys() == frame.members.keys()
                and all(type(v) in (int, float) and math.isfinite(v) for v in forces.values())
                and all(forces[k] < 0 for k in frame.columns)
                and all(abs(forces[k]) < 1e-8 for k in frame.beams),
                "signed axial field",
            )
            result[combo, method] = np.array([-forces[k] for k in frame.data])
    check(len(result) == 36, "axial states")
    return result, meshes


def calculate(frame, states, divisions):
    summary = {}
    runs = {}
    beams = np.array([k in frame.beams for k in frame.data])
    beam_peak = max(float(np.max(abs(s[beams]))) for s in states.values())
    zero_difference = 0.0
    for div in divisions:
        mesh = Mesh(frame, div)
        current = {}
        for key, compression in states.items():
            value = mesh.energy(compression)
            current[key] = value
            if div == 1:
                without = mesh.energy(np.where(beams, 0.0, compression))
                zero_difference = max(zero_difference, abs(value["rho"] - without["rho"]))
        peak = max(current, key=lambda k: current[k]["rho"])
        summary[div] = dict(
            dofs=mesh.size,
            elasticRelativeDifference=mesh.elastic_error,
            solutions=len(current),
            controls=dict(comboId=peak[0], method=peak[1]),
            maxRho=current[peak]["rho"],
            maxAmplification=current[peak]["amplification"],
            maxAmplificationUpper=current[peak]["amplificationUpper"],
            maxEigenResidual=max(x["relativeResidual"] for x in current.values()),
        )
        runs[div] = current
    changes = {}
    for a, b in zip(divisions, divisions[1:]):
        changes[f"{a}to{b}"] = dict(
            maxRhoAbsolute=max(abs(runs[b][k]["rho"] - runs[a][k]["rho"]) for k in states),
            maxRhoRelative=max(abs(runs[b][k]["rho"] / runs[a][k]["rho"] - 1) for k in states),
            maxAmplificationAbsolute=max(
                abs(runs[b][k]["amplification"] - runs[a][k]["amplification"]) for k in states
            ),
        )
    result = dict(
        meshes=summary,
        changes=changes,
        maxBeamAxialKN=beam_peak,
        maxRhoChangeOmittingBeamAxialAtOne=zero_difference,
    )
    return runs, result


def compare_app(single, app, source):
    check(app["sourceHash"] == source and app["designTransferAllowed"] is False, "energy source")
    rows = {r["comboId"]: r for r in app["rows"]}
    check(len(rows) == len(app["rows"]) == 18, "application inventory")
    errors = {}
    for (c, method), v in single.items():
        target = rows[c][method]
        check(target["stable"] is True, "application stability")
        for name in ("rho", "amplification"):
            x = target[name]
            check(type(x) in (int, float) and math.isfinite(x), "nonfinite application value")
            diff = abs(x - v[name])
            check(diff < 1e-10 and diff / v[name] < 1e-8, "energy mismatch")
            errors[name] = max(errors.get(name, 0.0), diff)
            rel = name + "Relative"
            errors[rel] = max(errors.get(rel, 0.0), diff / v[name])
    brief = app["summary"]
    check(
        brief["dofs"] == 63
        and brief["solutions"] == 36
        and brief["stable"] is True
        and abs(brief["maxRho"] - max(v["rho"] for v in single.values())) < 1e-10
        and abs(brief["maxAmplification"] - max(v["amplification"] for v in single.values())) < 1e-10,
        "application energy summary",
    )
    return dict(solutions=36, maxDifferences=errors)


def verify(args):
    # Reuse only the independent input validator, physical axes, rigid-floor
    # projection and elastic constants. No application matrix is an input.
    helper = runpy.run_path(str(Path(__file__).with_name("rc34-influence.py")))
    model, source = helper["read_book"](args.book)
    frame = helper["Frame"](model)
    packet = json.loads(args.compare.read_bytes(), object_pairs_hook=unique)
    check(packet["sourceHash"] == source, "Book and review disagree")
    states, meshes = axial_states(frame, packet, source)
    divisions = [1, 4, 6, 8] if args.refine else [1, 4]
    runs, summary = calculate(frame, states, divisions)
    summary["reportedMeshCounts"] = {
        div: list(meshes.values()).count(div) for div in sorted(set(meshes.values()))
    }
    if set(meshes.values()) <= set(divisions):
        matching = [runs[meshes[k]][k] for k in states]
        summary["reportedMeshMaxRho"] = max(v["rho"] for v in matching)
        summary["reportedMeshMaxAmplification"] = max(v["amplification"] for v in matching)
    result = dict(
        version="rc34-energy-v1",
        sourceHash=source,
        designTransferAllowed=False,
        methodReviewRequired=True,
        summary=summary,
        scope="Elastic energy norm with fixed axial forces for each mesh. No local moment or Q bound.",
        upperCheck="Rayleigh quotient plus 1e-10, shifted-matrix Cholesky in floating point.",
    )
    if "energy" in packet:
        result["application"] = compare_app(runs[1], packet["energy"], source)
    elif args.require_energy:
        raise ValueError("application energy results missing")
    if args.rows:
        result["rows"] = {
            div: [
                dict(comboId=c, linear=results[c, "linear"], direct=results[c, "direct"])
                for c in frame.cases
            ]
            for div, results in runs.items()
        }
    text = json.dumps(result, indent=2, allow_nan=False)
    if args.report:
        with args.report.open("x", encoding="utf-8", newline="\n") as output:
            print(text, file=output)
    else:
        print(text)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path, required=True)
    parser.add_argument("--compare", type=Path, required=True, help="RC34 detail review JSON")
    parser.add_argument("--report", type=Path, help="new output JSON")
    parser.add_argument("--rows", action="store_true", help="include all cases")
    parser.add_argument(
        "--refine", action="store_true", help="also subdivide each member into six and eight elements"
    )
    parser.add_argument(
        "--require-energy", action="store_true", help="fail when the app energy check is missing"
    )
    verify(parser.parse_args())
