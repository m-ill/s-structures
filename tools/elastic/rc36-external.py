"""RC36 offline comparison for two public three-storey frames or one verified trial.

Run OpenSeesPy and SciPy in separate interpreters. No service, native
launcher or application output is used to solve either frame. See
docs/elastic/RC36-external.md. Units kN, m, kN.m and rad.
"""

import argparse
from collections import Counter
import csv
import hashlib
import io
import json
import math
from pathlib import Path
import runpy


HERE = Path(__file__).resolve().parent
TRIALS = ("detail", "R35")
TRIAL_SHA = "ef92aed23881260dc311ac841a9a1a0e537eda34cfe4f437346aa99f40bf6894"
STUDIES = {"R36": TRIAL_SHA, "R36S": "13c413b916f24a21cfe64b597c3d1f48c26a9235881d16907185b62c29ff369d"}
REFERENCES = {
    "detail": ("rc34-kds-candidate-v1", "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948"),
    "R35": ("rc35-column-study-v1", "2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59"),
}
KINDS = ("My", "Mz", "vector")
HEADER = ("trial", "combo", "member", "kind", "index", "startM", "endM", "area")
EPS = 1e-9


def need(ok, message):
    if not ok:
        raise ValueError(message)


def adjacent(name):
    return runpy.run_path(str(HERE / name))


def scope(trial_sha=None):
    if trial_sha is None:
        return TRIALS
    match = tuple(k for k, sha in STUDIES.items() if trial_sha == sha)
    need(len(match) == 1, "verified trial SHA-256 required")
    return match


def model_from_book(books, trial, trial_sha=None):
    need(trial in scope(trial_sha), "unexpected trial")
    version, source = REFERENCES.get(trial, ("rc34-column-study-v1", trial_sha))
    return adjacent("rc31-book.py")["book_model"](book_path(books, trial), {"sourceHash": source}, version)


def bisect(fn, a, b):
    fa, fb = fn(a), fn(b)
    need(fa * fb < 0, "expected bracket")
    for _ in range(60):
        mid = (a + b) / 2
        f = fn(mid)
        if mid == a or mid == b or not f:
            return mid
        if (f > 0) == (fa > 0):
            a = mid
        else:
            b = mid
    return (a + b) / 2


def norm_info(curve, t, h):
    """Bounds on norm changes and slope variation over [t-h,t+h].

    The supplied curvature bound is on the vector, including both axes.
    The norm need not be differentiable at the origin. Never rely on
    monotonicity in a cell that may contain a zero of either vector.
    """
    y, z, dy, dz, k = curve(t)
    need(k >= 0 and all(map(math.isfinite, (y, z, dy, dz, k))), "invalid field")
    m, v = math.hypot(y, z), math.hypot(dy, dz)
    change = h * (v + 0.5 * k * h)
    if not change:
        return m, 0.0, 0.0, 0.0
    if m <= change:
        return m, change, 0.0, math.inf
    # |(||r||)''| <= ||r''|| + ||r'||² / ||r|| away from zero.
    variation = h * (k + (v + k * h) ** 2 / (m - change))
    return m, change, (y * dy + z * dz) / m, variation


def vector_zones(first, second):
    """Open intervals where ||M2|| exceeds 1.4 ||M1|| plus the app tolerance.

    At a violation, ||M2|| is the larger norm. A derivative enclosure
    isolates crossings, even for opposite signs or shifted neutral points.
    No fixed grid, component flag or denominator floor is used.
    """

    def margin(t):
        return (1 - EPS) * math.hypot(*second(t)[:2]) - 1.4 * math.hypot(*first(t)[:2]) - EPS

    events = {0.0, 1.0}
    stack = [(0.0, 1.0)]
    visits = 0
    while stack:
        visits += 1
        need(visits <= 8192, "unresolved vector threshold")
        a, b = stack.pop()
        t, h = (a + b) / 2, (b - a) / 2
        m, v, s, d = norm_info(first, t, h)
        n, w, r, e = norm_info(second, t, h)
        excess = (1 - EPS) * n - 1.4 * m - EPS
        if abs(excess) > (1 - EPS) * w + 1.4 * v or v == w == 0:
            continue
        if abs((1 - EPS) * r - 1.4 * s) > (1 - EPS) * e + 1.4 * d:
            fa, fb = margin(a), margin(b)
            if fa * fb < 0:
                events.add(bisect(margin, a, b))
            if not fa:
                events.add(a)
            if not fb:
                events.add(b)
            continue
        need(a < t < b, "unresolved vector contact")
        stack.extend(((a, t), (t, b)))
    cuts = sorted(events)
    return [(a, b) for a, b in zip(cuts, cuts[1:]) if margin((a + b) / 2) > 0]


def polynomial(y, z):
    (a, b, c), (u, v, w) = y, z
    curvature = 2 * math.hypot(c, w)

    def at(t):
        return (a + t * (b + t * c), u + t * (v + t * w), b + 2 * t * c, v + 2 * t * w, curvature)

    return at


def continuum(pair, wave):
    """The same wave applies to both axes of each square column."""
    y, z = pair
    # A component has at most one extremum in a wave shorter than pi.
    # For beams the second derivatives are constant.
    if wave:
        k = wave**2 * math.hypot(max(y.peaks), max(z.peaks))
    else:
        k = math.hypot(y.slope(1.0) - y.slope(0.0), z.slope(1.0) - z.slope(0.0))

    def at(t):
        return y.value(t), z.value(t), y.slope(t), z.slope(t), k

    return at


def mesh_vectors(op, first, second, member):
    span = first["spans"][member]
    mesh = len(first["segments"][member])
    need(len(second["segments"][member]) == mesh, "unequal mesh")
    spans = []
    for j in range(mesh):
        p, q = (polynomial(*(op["polynomial"](f, member, k, j) for k in KINDS[:2])) for f in (first, second))
        for left, r in vector_zones(p, q):
            # The element boundary has no concentrated bending moment.
            if spans and left == 0 and spans[-1][1] == j:
                need(
                    (1 - EPS) * math.hypot(*q(0)[:2]) - 1.4 * math.hypot(*p(0)[:2]) > EPS,
                    "unresolved vector knot",
                )
                spans[-1] = (spans[-1][0], j + r)
            else:
                spans.append((j + left, j + r))
    return [(a * span / mesh, b * span / mesh) for a, b in spans]


def faces(model):
    """Geometric panel boundaries used for reporting, not k times lu."""
    joints = {r["nodeId"]: r for r in model["designDetails"]["connections"]}
    coords = {r["id"]: tuple(r[k] for k in "xyz") for r in model["nodes"]}
    out = {}
    for m in model["members"]:
        k, a, b = m["id"], m["n1"], m["n2"]
        dimension = "jointPanelHeight" if k.startswith("C") else "jointWidth"
        i = joints[a][dimension] / 2 if a in joints else 0.0
        j = joints[b][dimension] / 2
        length = math.dist(coords[a], coords[b])
        need(0 <= i < length - j < length, "invalid panel faces")
        out[k] = i, length - j, length
    need(len(joints) == 18 and len(coords) == 24 and len(out) == 39, "frame inventory")
    need(all(r["jointWidth"] == r["jointDepth"] for r in joints.values()), "square panels required")
    return out


def region(boundaries, left, r, *, mixed=False):
    i, j, length = boundaries
    need(0 <= left < r <= length + 1e-12, "invalid interval")
    if r <= i:
        return "i"
    if left >= j:
        return "j"
    if mixed:
        return ("i+" if left < i else "") + "span" + ("+j" if r > j else "")
    need(i <= left and r <= j, "interval crosses a panel face")
    return "span"


def rows(trial, cid, member, geometry, fields, *, mixed=False):
    need(len(fields) == len(KINDS), "missing field")
    for kind, spans in zip(KINDS, fields):
        previous = 0.0
        for i, (left, r) in enumerate(spans, 1):
            need(previous <= left, "overlapping intervals")
            yield trial, cid, member, kind, i, left, r, region(geometry[member], left, r, mixed=mixed)
            previous = r


def originals(model):
    combos = {c["id"]: c for c in model["loadCombinations"] if c["type"] == "strength"}
    need(len(combos) == 18, "only the 18 original strength combinations")
    return combos


def column_rows(lib, frame, model, trial):
    if trial in TRIALS:
        return lib["geometry"](frame, model)
    # R36 varies beam depth within a storey; the old alignment-chart
    # hypothesis of a uniform clear length does not apply to this trial.
    # Direct stiffness uses each actual centreline and no k or lu.
    sections = {r["id"] + "@" + str(r["version"]): r for r in model["sections"]}
    rows = []
    for c in frame.columns:
        member = frame.members[c]
        _, _, _, height, h, E, _ = frame.data[c]
        dims = sections[member["secId"]]["params"]
        need(dims["B"] == dims["H"] and dims["B"] / 1000 == h, "square column required")
        for axis, local in (("X", "Mz"), ("Y", "My")):
            rows.append(
                dict(
                    member=c,
                    axis=axis,
                    localAxis=local,
                    centerM=height,
                    frameEIKNm2=0.70 * E * h**4 / 12,
                    shearKN=(5 / 6) * E * h * h / 2.4,
                )
            )
    need(len(rows) == 36, "column inventory")
    return rows


def scipy_fields(books, trial, trial_sha=None):
    library = adjacent("rc35-length.py")
    response = library["RESPONSE"]
    model = model_from_book(books, trial, trial_sha)
    geometry = faces(model)
    frame = library["F"]["Frame"](model)
    parameters = column_rows(library, frame, model, trial)
    system = library["Continuous"](frame, parameters)
    need(set(frame.cases) == set(originals(model)), "case identity")
    for cid, offset, p, _, first, displacement, _, udl in library["load_states"](frame, parameters):
        if offset:
            continue
        second, waves, *_ = response["direct"](frame, system, p, displacement, first)
        for member in frame.members:
            length = frame.data[member][3]
            wave = waves[member]
            a = response["fields"](first[member], length, udl[member], 0.0)
            b = response["fields"](second[member], length, udl[member], wave)
            zones = [
                [(u * length, v * length) for u, v, *_ in response["intervals"](x, y)] for x, y in zip(a, b)
            ]
            zones.append(
                [(u * length, v * length) for u, v in vector_zones(continuum(a, 0.0), continuum(b, wave))]
            )
            yield from rows(trial, cid, member, geometry, zones, mixed=trial in STUDIES)


def opensees_fields(op, trial, cid, geometry, first, second, *, mixed=False):
    for member in geometry:
        spans = [
            [(left, r) for left, r, *_ in op["stations"](first, second, member, kind)[0]]
            for kind in KINDS[:2]
        ]
        spans.append(mesh_vectors(op, first, second, member))
        yield from rows(trial, cid, member, geometry, spans, mixed=mixed or trial in STUDIES)


def book_path(books, trial):
    if trial in STUDIES:
        return books / "test-book.json"
    need(trial in TRIALS, "unexpected trial")
    return books / ("book-" + trial) / ("detail-book.json" if trial == "detail" else "test-book.json")


def opensees(books, trial, trial_sha=None):
    app = adjacent("rc35-sway.py")
    op = app["OP"]
    need(op["ops"].version() == "3.8.0", "OpenSees 3.8.0 required")
    model, _ = app["read_model"](book_path(books, trial).parent, trial, trial_sha)
    geometry = faces(model)
    for cid, case in originals(model).items():
        first, second = [
            op["solve"](model, case, 8, direct, mixed_beams=trial != "detail") for direct in (False, True)
        ]
        for order, values in enumerate((first, second)):
            residual = app["SHIFT"]["equilibrium"](model, case, values, bool(order))
            need(max(residual.values()) < 1e-6, "equilibrium")
        yield from opensees_fields(op, trial, cid, geometry, first, second)


def summary(items):
    tables = {}
    for trial in sorted({r[0] for r in items}):
        data = [r for r in items if r[0] == trial]
        parts = [r for r in data if r[3] != "vector"]
        vectors = [r for r in data if r[3] == "vector"]

        def unique(block):
            return len({r[1:3] for r in block})

        tables[trial] = dict(
            component=len(parts),
            memberCases=unique(parts),
            columnCases=unique(r for r in parts if r[2].startswith("C")),
            beamCases=unique(r for r in parts if r[2].startswith("B")),
            clearSpanCases=unique(r for r in parts if "span" in r[-1]),
            vector=len(vectors),
            vectorMembers=unique(vectors),
            vectorRegions=dict(Counter(r[-1] for r in vectors)),
        )
    return tables


def serialize(items):
    s = io.StringIO(newline="")
    writer = csv.writer(s, lineterminator="\n")
    writer.writerow(HEADER)
    writer.writerows(items)
    return s.getvalue().encode("ascii")


def write_csv(solver, books, target, trial_sha=None):
    need(not target.exists(), "new output required")
    function = dict(opensees=opensees, scipy=scipy_fields)[solver]
    items = sorted(r for trial in scope(trial_sha) for r in function(books, trial, trial_sha))
    data = serialize(items)
    print(json.dumps(summary(items)), flush=True)
    with target.open("xb") as f:
        f.write(data)


IDENTITY = "b601cd92f9523e5aada6a80bd4cb8d157401d1d46a10ea48e2ecf275a7a6fa3c"


def read_csv(data, geometry, *, mixed=False):
    reader = csv.reader(io.StringIO(data.decode("ascii"), newline=""), strict=True)
    need(next(reader, None) == list(HEADER), "bad interval header")
    values = {}
    previous = {}
    for row in reader:
        trial, cid, member, kind, ix, left, right, area = row
        need(trial in geometry and member in geometry[trial] and kind in KINDS and cid.strip(), "field key")
        a, b = float(left), float(right)
        need(region(geometry[trial][member], a, b, mixed=mixed or trial in STUDIES) == area, "bad region")
        parent = trial, cid, member, kind
        i, end = previous.get(parent, (0, 0.0))
        need(str(i + 1) == ix and a >= end, "duplicate, gap or overlap")
        previous[parent] = i + 1, b
        values[(*parent, i + 1, area)] = (a, b)
    need(values, "empty interval inventory")
    return values


def key_hash(values):
    data = "".join(",".join(map(str, key)) + "\n" for key in sorted(values))
    return hashlib.sha256(data.encode("ascii")).hexdigest()


def boundary_errors(left, right):
    need(left.keys() == right.keys(), "different intervals or faces")
    result = {}
    for key, pair in left.items():
        trial, cid, member, kind, index, _ = key
        diff = max(abs(x - y) for x, y in zip(pair, right[key]))
        need(math.isfinite(diff), "nonfinite boundary error")
        sizes = result.setdefault(trial, {})
        if kind not in sizes or diff > sizes[kind]["maxErrorM"]:
            sizes[kind] = dict(maxErrorM=diff, combo=cid, member=member, index=index)
    return result


def compare(left, right, tol_m, *, same_model=False):
    result = boundary_errors(left, right)
    # A consistency check needs a common interval even if both intervals
    # are narrower than the solver tolerance. A load change may move it.
    if same_model:
        for key, (a, b) in left.items():
            start, end = right[key]
            need(max(a, start) < min(b, end), f"disjoint intervals {key}")
    for trial, table in result.items():
        for kind, value in table.items():
            need(value["maxErrorM"] <= tol_m, f"boundary mismatch {trial} {kind} {value}")
    return result


def compare_csv(books, paths, trial_sha=None):
    geometry = {t: faces(model_from_book(books, t, trial_sha)) for t in scope(trial_sha)}
    data = [path.read_bytes() for path in paths]
    rows_a, rows_b = [read_csv(b, geometry) for b in data]
    known = {
        "R35": IDENTITY,
        "R36": "65c8f5969e4b9abb8502b05b7bd915a4f958938447be4d6d79dd7e0f5dbcab72",
        "R36S": "4045fba9541eb8e3e3d85f0eb0b69bd6da4d58046c524ef68bf6ca96f48771ce",
    }[scope(trial_sha)[-1]]
    need(key_hash(rows_a) == known, "unexpected published case/region inventory")
    limits = compare(rows_a, rows_b, 1e-5, same_model=True)
    items = [(*key[:5], *pair, key[-1]) for key, pair in rows_b.items()]
    return dict(
        counts=summary(items),
        maxBoundaryDifferences=limits,
        intervalIdentitySHA256=key_hash(rows_a),
        trialSHA256=trial_sha,
        fileSHA256=[hashlib.sha256(b).hexdigest() for b in data],
        sourceCasesReclassified=0,
        designTransferAllowed=False,
    )


def tests():
    count = 0

    def failed(task, message):
        nonlocal count
        try:
            task()
        except ValueError as err:
            need(message in str(err), f"unexpected error {err}")
            count += 1
            return
        raise AssertionError(message)

    def check(first, second, expected):
        nonlocal count
        actual = vector_zones(first, second)
        need(
            len(expected) == len(actual)
            and all(abs(x - y) < 1e-13 for p, q in zip(expected, actual) for x, y in zip(p, q)),
            f"analytic interval mismatch {expected} {actual}",
        )
        count += 1

    zero = (0.0, 0.0, 0.0)

    def constant(a, b=0.0):
        return polynomial((a, 0.0, 0.0), (b, 0.0, 0.0))

    check(constant(0), constant(0), [])
    check(constant(1), constant(1.4), [])
    check(constant(1), constant(-1.5), [(0.0, 1.0)])
    check(constant(0), constant(0.8 * EPS, 0.8 * EPS), [(0.0, 1.0)])
    check(constant(0), constant(0.8 * EPS), [])
    check(constant(0, 100), constant(10, 100), [])
    check(constant(3, 4), constant(4, -3), [])
    # Tiny interior interval with no endpoint, midpoint or regular grid sample.
    center = 0.23456789
    r = (1e-7 * (1 - EPS) - EPS) / 1.4
    check(polynomial((-center, 1.0, 0.0), zero), constant(1e-7), [(center - r, center + r)])
    # Two separated interior intervals, all four roots independent.
    s = ((1 - EPS) * 0.02 - EPS) / 1.4
    p, q = math.sqrt(0.0625 + s), math.sqrt(0.0625 - s)
    check(polynomial((0.1875, -1.0, 1.0), zero), constant(-0.02), [(0.5 - p, 0.5 - q), (0.5 + q, 0.5 + p)])
    check(
        constant(1),
        polynomial((0.0, 1.0, 0.0), (0.0, 1.0, 0.0)),
        [((1.4 + EPS) / (math.sqrt(2) * (1 - EPS)), 1.0)],
    )
    failed(lambda: vector_zones(constant(math.nan), constant(0)), "invalid field")
    failed(lambda: vector_zones(lambda t: (0.0, 0.0, 0.0, 0.0, -1.0), constant(0)), "invalid field")
    failed(
        lambda: vector_zones(
            polynomial((1.0, 1.0, 0.0), zero),
            polynomial(((1.4 + EPS) / (1 - EPS), 1.4 / (1 - EPS), 0.0), zero),
        ),
        "unresolved",
    )
    geometry = {"R35": {"C100": (0.2, 2.6, 3.0)}}
    item = ("R35", "C", "C100", "vector", 1, 0.25, 1.0, "span")

    def get(*items):
        return read_csv(serialize(items), geometry)

    valid = get(item)
    compare(valid, valid, 1e-5)
    count += 1
    failed(lambda: get(item, item), "duplicate")
    failed(lambda: get((*item[:5], 0.1, 1.0, "span")), "panel face")
    failed(lambda: get((*item[:5], float("inf"), 1.0, "span")), "interval")
    failed(lambda: get((*item[:5], 1.0, 1.0, "span")), "interval")
    failed(lambda: get((*item[:7], "j")), "region")
    failed(lambda: get((*item[:4], 2, *item[5:])), "duplicate")
    failed(lambda: compare(valid, {}, 1e-5), "different intervals")
    failed(lambda: compare(valid, get((*item[:5], 0.2501, 1.0, "span")), 1e-5), "boundary mismatch")
    short = get((*item[:5], 0.750000, 0.750001, "span"))
    touching = get((*item[:5], 0.750001, 0.750002, "span"))
    shifted = get((*item[:5], 0.750002, 0.750003, "span"))
    failed(lambda: compare(short, touching, 1e-5, same_model=True), "disjoint intervals")
    failed(lambda: compare(short, shifted, 1e-5, same_model=True), "disjoint intervals")
    compare(short, shifted, 1e-5)  # Physical load change, not solver agreement.
    count += 1
    failed(lambda: scope("s"), "SHA-256")
    failed(lambda: scope("a" * 64), "SHA-256")
    failed(lambda: scope(REFERENCES["R35"][1]), "SHA-256")
    need(region((1.0, 4.0, 5.0), 0.5, 4.1, mixed=True) == "i+span+j", "mixed interval")
    count += 1
    helpers = adjacent("rc36-external-compare.py")
    weight = helpers["W"]
    need(
        weight["grids"](TRIAL_SHA) == (8, 16, 32) and weight["grids"](STUDIES["R36S"]) == (8, 16, 32, 64),
        "missing finer mesh",
    )
    count += 1
    failed(lambda: weight["profile"](5.0, 12.0, [], []), "profile")
    failed(lambda: weight["tag"]("R36", "C", 0.003), "unexpected key")
    failed(lambda: helpers["lock_tests"]({}, {}, "R35"), "probe cases")
    failed(lambda: helpers["ledger"]([item], {"other"}, geometry), "offset")
    failed(lambda: helpers["validate_probes"]({"geometricOn": {}}), "transformation")
    failed(lambda: helpers["validate_residuals"]({"residuals": {"x": 0.0}}, {"y"}), "residual")
    failed(lambda: helpers["validate_residuals"]({"residuals": {"x": 1.0}}, {"x"}), "residual")
    failed(
        lambda: adjacent("rc36-external-offset.py")["targets"](
            {"cases": {}, "trialSHA256": TRIAL_SHA}, "scipy"
        ),
        "wrong R36",
    )
    # A zero denominator still participates in absolute threshold tests.
    fake = weight["profile"](300.0, 50.0, [0.0, 1.0, 1.0, 1.0], [0.01, 1.05, 1.06, -1.5])
    source = {"test": {"run": {"columns": {"C100": fake}}, "shears": {"1": {"My": 0.0, "Mz": 10.0}}}}
    flags = helpers["flags"](source, "run", 1.05)
    need(len(flags) == 3 and ("test", "C100", "My", "i", True) in flags, "threshold with zero shear")
    ratios = helpers["ratios"](source, "run")
    need(ratios["numericalZeroFirst"] == 1 and ratios["maximum"]["ratio"] == 1.5, "ratio reporting")
    count += 2
    print(f"RC36 external regression checks passed ({count}, standard library only)")


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("test")
    for cmd in ("opensees", "scipy", "compare"):
        p = sub.add_parser(cmd)
        p.add_argument("books", type=Path)
        p.add_argument("--trial-sha", help="separate R36 or R36S Book under BOOKS/test-book.json")
        if cmd == "compare":
            p.add_argument("files", nargs=2, type=Path)
        else:
            p.add_argument("target", type=Path)
    args = parser.parse_args()
    if args.cmd == "test":
        tests()
    elif args.cmd == "compare":
        print(json.dumps(compare_csv(args.books, args.files, args.trial_sha), allow_nan=False))
    else:
        write_csv(args.cmd, args.books, args.target, args.trial_sha)


if __name__ == "__main__":
    cli()
