"""RC36 independent variable-axial-force Timoshenko column solution.

The model has rigid diaphragms and square columns without lateral span
loads. Integrate the differential equations in fractional coordinates,
then condense directly to the four physical end degrees of freedom.
"""

from pathlib import Path
import runpy

import numpy as np
import scipy
from scipy.integrate import solve_ivp
from scipy.linalg import solve

W = runpy.run_path(str(Path(__file__).with_name("rc36-external-weight.py")))
V, need, near = W["V"], W["need"], W["near"]
ORDER = 16


def maximum(a):
    return float(np.max(np.abs(a)))


def transfer(H, EI, S, mean, weight, metrics):
    """v, theta, V and M in each bending plane, positive P in compression.

    t = x / H,  P = mean + weight * (1/2 - t)
    (S-P) v_t = H(S theta + V),  theta_t = H M / EI
    V_t = 0,  (S-P) M_t = -H S (V + P theta)
    """
    base = mean + weight / 2
    need(
        np.all((mean >= weight / 2) & (weight >= 0) & (base / S < 0.001) & (H * H * base / EI < 0.05)),
        "outside tested series range",
    )
    # Coefficients map the four initial data to each state. No matrix
    # comes from OpenSees or from an application second-order solve.
    v, theta, M = np.zeros((3, ORDER + 1, len(H), 4))
    v[0, :, 0], theta[0, :, 1], M[0, :, 3] = 1.0, 1.0, 1.0
    H, EI, S, P, w = (a[:, None] for a in (H, EI, S, base, weight))
    for j in range(ORDER):
        V0 = np.array([0.0, 0.0, 1.0, 0.0]) if not j else 0.0
        d = (j + 1) * (S - P)
        v[j + 1] = (H * (S * theta[j] + V0) - j * w * v[j]) / d
        theta[j + 1] = H * M[j] / ((j + 1) * EI)
        prev = theta[j - 1] if j else 0.0
        M[j + 1] = (-H * S * (V0 + P * theta[j] - w * prev) - j * w * M[j]) / d
    xy = np.stack((v.sum(axis=0), theta.sum(axis=0)), axis=1)
    transform = np.tile(np.eye(4), (len(H), 1, 1))
    target = transform[:, 2:] - xy[:, :, :2] @ transform[:, :2]
    transform[:, 2:] = np.linalg.solve(xy[:, :, 2:], target)
    # Row convention is [-Vi, -Mi, Vj, Mj].
    moments = np.einsum("dij,ijk->dik", M, transform)
    k = np.stack((-transform[:, 2], -transform[:, 3], transform[:, 2], moments.sum(axis=0)), axis=1)
    near(metrics, "columnSymmetry", maximum(k - k.swapaxes(1, 2)), 1e-7)
    near(metrics, "lastMomentCoefficient", maximum(moments[-1]), 1e-12)
    return k, moments


def check_ivp(H, EI, S, mean, weight, q, M, k, metrics):
    """Independent Runge-Kutta integration of a single physical column."""
    V, moment = (k @ q)[[2, 1]]

    def rhs(t, state):
        _, theta, m = state
        p = mean + weight * (0.5 - t)
        return (H * (S * theta + V) / (S - p), H * m / EI, -H * S * (V + p * theta) / (S - p))

    out = solve_ivp(
        rhs,
        (0.0, 1.0),
        [q[0], q[1], -moment],
        method="DOP853",
        t_eval=np.linspace(0.0, 1.0, 17),
        atol=1e-14,
        rtol=1e-13,
    )
    need(out.success, "Runge-Kutta convergence")
    near(metrics, "ivpEndM", out.y[0, -1] - q[2], 1e-11)
    near(metrics, "ivpEndRad", out.y[1, -1] - q[3], 1e-11)
    near(metrics, "ivpMomentKNm", maximum(out.y[2] - np.polynomial.polynomial.polyval(out.t, M)), 1e-9)


class Assembly:
    def __init__(self, f, rows, weights, metrics):
        self.f, self.rows, self.metrics = f, rows, metrics
        self.H, self.EI, self.S = [
            np.array([r[k] for r in rows]) for k in ("centerM", "frameEIKNm2", "shearKN")
        ]
        self.W = np.array([weights[r["member"]] for r in rows])
        self.K0 = f.F.T @ f.K @ f.F
        self.conversion = {}
        self.ids, self.sign, self.axial, self.B = [], [], [], []
        self.linear, _ = transfer(self.H, self.EI, self.S, 0 * self.W, 0 * self.W, metrics)
        for j, row in enumerate(rows):
            c = row["member"]
            nodes, kel, R, *_ = f.data[c]
            local = R @ f.F[nodes]
            axis = row["localAxis"]
            if axis == "Mz":
                ids, sign = [1, 5, 7, 11], np.ones(4)
            else:
                need(axis == "My", "column axis")
                ids, sign = [2, 4, 8, 10], np.array([1.0, -1.0, 1.0, -1.0])
            check = sign[:, None] * kel[np.ix_(ids, ids)] * sign
            near(metrics, "linearStiffness", maximum(self.linear[j] - check), 1e-7)
            self.conversion[c, axis] = j
            self.ids.append(ids)
            self.sign.append(sign)
            self.axial.append(kel[0] @ local)
            self.B.append(sign[:, None] * local[ids])
        self.B, self.axial = np.array(self.B), np.array(self.axial)
        self.Bflat = self.B.reshape(-1, self.K0.shape[0])

    def direct(self, p, u0, first, factor, *, ivp=False, lock=False):
        f = self.f
        metrics = self.metrics
        initial = solve(f.F.T @ f.F, f.F.T @ u0, assume_a="pos")
        near(metrics, "axialInputKN", maximum(self.axial @ initial - p), 1e-8)
        rhs = self.K0 @ initial
        weights = self.W * factor
        free = np.ones(len(initial), dtype=bool)
        held = np.array([1, 2, 22, 23, 43, 44])
        if lock:
            # Verify the floor-centre translation and rotation basis directly.
            for j in (1, 2, 3):
                nodes = [k for k in f.idx if k.startswith("N" + str(j))]
                Y, Rz = (np.mean([f.F[f.idx[k][i]] for k in nodes], axis=0) for i in (1, 5))
                need(
                    len(nodes) == 6 and np.array_equal([Y, Rz], np.eye(63)[held[2 * j - 2 : 2 * j]]),
                    "diaphragm Y and Rz coordinates",
                )
            free[held] = False

        def equilibrium(matrix):
            x = np.zeros_like(initial)
            x[free] = solve(matrix[np.ix_(free, free)], rhs[free], assume_a="pos")
            near(metrics, "activeEquilibrium", maximum((matrix @ x - rhs)[free]), 1e-7)
            return x

        for _ in range(12):
            k, moments = transfer(self.H, self.EI, self.S, p, weights, metrics)
            dk = k - self.linear
            T = self.K0 + self.Bflat.T @ (dk @ self.B).reshape(self.Bflat.shape)
            active = equilibrium(T)
            new_p = self.axial @ active
            change = maximum(new_p - p)
            if change < 1e-10:
                break
            p = new_p
        near(metrics, "axialIterationKN", change, 1e-10)
        delta = f.F @ active - u0
        # End forces here exclude the two vertical half weights; those
        # are restored for lower and upper axial values and reactions.
        forces = {c: v + f.data[c][1] @ f.data[c][2] @ delta[f.data[c][0]] for c, v in first.items()}
        q = self.B @ active
        coefficients = np.einsum("dij,ij->id", moments, q)
        correction = np.einsum("ijk,ik->ij", dk, q)
        for j, r in enumerate(self.rows):
            c, axis = r["member"], r["localAxis"]
            forces[c][self.ids[j]] += self.sign[j] * correction[j]
            a, b = (forces[c][4], -forces[c][10]) if axis == "My" else (-forces[c][5], forces[c][11])
            near(
                metrics,
                "transferEndKNm",
                max(abs(coefficients[j, 0] - a), abs(sum(coefficients[j]) - b)),
                1e-8,
            )
        residual = np.zeros_like(u0)
        for member, (nodes, _, R, *_) in f.data.items():
            residual[nodes] += R.T @ (forces[member] - first[member])
        near(metrics, "jointEquilibrium", maximum((f.F.T @ residual)[free]), 1e-7)
        if lock:
            x = equilibrium(self.K0)
            delta = f.F @ x - u0
            m = {
                c: float((first[c] + f.data[c][1] @ f.data[c][2] @ delta[f.data[c][0]])[4]) for c in f.columns
            }
            return [
                dict(reactions=(self.K0 @ x - rhs)[held].reshape(3, 2).tolist(), myI=m),
                dict(
                    reactions=(f.F.T @ residual)[held].reshape(3, 2).tolist(),
                    myI={c: float(forces[c][4]) for c in f.columns},
                ),
            ]
        if ivp:
            j = int(np.argmax(p))
            check_ivp(
                self.H[j], self.EI[j], self.S[j], p[j], weights[j], q[j], coefficients[j], k[j], metrics
            )
        return forces, coefficients, f.F @ active


def curve(y, z):
    """Bound the curvature of a two-component polynomial on [0,1]."""
    dp = np.polynomial.polynomial.polyder
    k = float(np.sum(np.hypot(dp(y, 2), dp(z, 2))))
    entries = [tuple(map(float, p[::-1])) for p in (y, z, dp(y), dp(z))]

    def at(t):
        def value(p):
            x = 0.0
            for a in p:
                x = a + t * x
            return x

        return (*map(value, entries), k)

    return at


def zones(system, member, first, second, coefficients, udl, response):
    frame = system.f
    length = frame.data[member][3]
    if member in frame.columns:
        a, b, c, d = W["actions"](first[member], first[member])
        pairs = (
            ([a, b - a], [c, d - c]),
            tuple(coefficients[system.conversion[member, axis]] for axis in W["AXES"]),
        )
        fields = []
        for y, z in pairs:
            fields.append((curve(y, np.zeros_like(y)), curve(np.zeros_like(z), z), curve(y, z)))
        intervals = [V["vector_zones"](x, y) for x, y in zip(*fields)]
    else:
        need(abs(second[member][0]) < 1e-8, "axial beam action")
        f, g = (response["fields"](x[member], length, udl[member], 0.0) for x in (first, second))
        intervals = [[(a, b) for a, b, *_ in response["intervals"](x, y)] for x, y in zip(f, g)]
        intervals.append(V["vector_zones"](V["continuum"](f, 0.0), V["continuum"](g, 0.0)))
    return [[(float(a) * length, float(b) * length) for a, b in blocks] for blocks in intervals]


def snapshot(frame, first, second, u, weights, dead, distributed):
    columns, support = {}, {}
    for k in frame.columns:
        v = second[k]
        amount = weights[k] * dead
        columns[k] = W["profile"](
            v[0], amount if distributed else 0.0, W["actions"](first[k], first[k]), W["actions"](v, v)
        )
        base = frame.members[k]["n1"]
        if base in frame.fixed:
            # Lumped: the original support load remains applied at the base.
            # Distributed: the same half is now included at P(0).
            out = v[[1, 2, 0, 4, 5, 3]].copy()
            out[2] += amount / 2
            support[base] = out.tolist()
    return dict(
        columns=columns,
        supports=support,
        displacements={k: u[indices].tolist() for k, indices in frame.idx.items()},
    )


def run(books, trial_sha=None):
    lib = V["adjacent"]("rc35-length.py")
    response = lib["RESPONSE"]
    result = dict(
        solver=scipy.__version__,
        residuals={},
        cases={},
        intervals={"distributed": []},
        locked={},
        trialSHA256=trial_sha,
    )
    metrics = result["residuals"]
    for trial in V["scope"](trial_sha):
        model = V["model_from_book"](books, trial, trial_sha)
        V["originals"](model)
        faces = V["faces"](model)
        frame = lib["F"]["Frame"](model)
        rows = V["column_rows"](lib, frame, model, trial)
        weights = W["column_weights"](model)
        if trial != "detail":
            frame.cases.update(lib["extra_cases"](frame.cases))
        system = Assembly(frame, rows, weights, metrics)
        sine = lib["Continuous"](frame, rows)
        for cid, offset, p, _, first, u0, _, udl in lib["load_states"](frame, rows):
            if trial == "detail" and offset:
                continue
            key = W["tag"](trial, cid, offset)
            need(key not in result["cases"], "duplicate case")
            dead = frame.cases[cid]["factors"]["D"]
            base, constant, ub = system.direct(p, u0, first, 0.0)
            direct, coefficients, u = system.direct(p, u0, first, dead, ivp=True)
            ref, *_ = response["direct"](frame, sine, p, u0, first)
            for k in base:
                near(metrics, "sineReference", maximum(base[k] - ref[k]), 1e-7)
            if trial != "detail" and not offset and cid in W["LOCK_CASES"]:
                result["locked"][key] = system.direct(p, u0, first, 0.0, lock=True)
            shears = {}
            for j in range(1, 4):
                fx, fy, _ = lib["SW"]["cut"](frame, frame.cases[cid], lib["SW"]["columns"](frame, j))
                shears[str(j)] = dict(My=float(fy), Mz=float(fx))
            result["cases"][key] = dict(
                lumped=snapshot(frame, first, base, ub, weights, dead, False),
                distributed=snapshot(frame, first, direct, u, weights, dead, True),
                shears=shears,
            )
            for label, solution, fields in (
                ("lumped", base, constant),
                ("distributed", direct, coefficients),
            ):
                target = result["intervals"].setdefault(label, [])
                for member in frame.members:
                    spans = zones(system, member, first, solution, fields, udl, response)
                    target.extend(V["rows"](trial, key, member, faces, spans, mixed=True))
        print("SciPy", trial, flush=True)
    return result
