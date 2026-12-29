"""C38 physical audit. Run from repository root with a new rc38-native output."""
import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import runpy

# Reuse only Book identity, case inventory, archive decoding and interval keys.
R = runpy.run_path("tools/elastic/rc38-solver.py")
A, need = R["A"], R["need"]


def inputs(folder):
    model = A["model_from"](folder, "C38")
    _, cases = A["required"](model)
    native = json.loads((folder / "native.json").read_bytes(), object_pairs_hook=A["BOOK"]["unique"])
    data = Path("verification/evidence/rc38/solvers.json").read_bytes()
    need(hashlib.sha256(data).hexdigest() == R["ARCHIVE"], "archive")
    pkt = json.loads(data)
    need(native["sourceHash"] == pkt["sourceHash"] == R["SOURCE"] and
         native["cases"].keys() == cases and len(cases) == 100, "source or combinations")
    for mode, rows in R["intervals"](native, model).items():
        need(R["V"]["key_hash"](rows) == pkt["keySHA256"][mode], "interval identities")
    left = R["read_payload"](pkt["opensees"])
    right = [a+b for a, b in zip(left, R["read_payload"](pkt["scipyDelta"]), strict=True)]
    runs = dict(native=native, opensees=R["unroll"](left, native, cases, model),
                scipy=R["unroll"](right, native, cases, model))
    factors = {c["id"]: c["factors"] for c in model["loadCombinations"] if c["type"] == "strength"}
    extra = json.loads(A["W"]["EXTRA"].read_bytes())
    all_cases = {A["key"](c["comboId"], c["offset"]): c["factors"] for c in extra}
    for k in sorted(cases - all_cases.keys()):
        all_cases[k] = factors[k.split("|")[0]]
    need(all_cases.keys() == cases, "case inventory")
    return model, all_cases, runs


def resultant(xyz, force):
    x, y, z = xyz
    a, b, c = force[:3]
    return [a, b, c, y*c-z*b, z*a-x*c, x*b-y*a]


def loading(model, key, factors, xyz, beams):
    g, w, terms = defaultdict(float), defaultdict(float), []
    for r in model["loads"]:
        v = factors.get(r["case"], 0) * (1 if r["dir"][0] == "+" else -1)
        if not v:
            continue
        j = "xyz".index(r["dir"][1])
        if r["type"] == "nodal":
            p, v = xyz[r["node"]], v*r["P"]
            if j == 2:
                g[r["node"]] -= v
        else:
            need(r["type"] == "udl" and j == 2, "vertical UDL")
            a, b, length = beams[r["member"]]
            p = [(i+j)/2 for i, j in zip(xyz[a], xyz[b])]
            w[r["member"]] -= v*r["w"]
            v *= length*r["w"]
        f = [0., 0., 0.]
        f[j] = v
        term = resultant(p, f)
        if r["case"].startswith("E"):
            # Floor plan 5.0 by 7.2 m, distinct from the column grid.
            term[5] += int(key.split("|")[1])/100*(5*f[1]-7.2*f[0])
        terms.append(term)
    return g, w, [math.fsum(t) for t in zip(*terms)]


def roots(first, second, q, length):
    """Recover open exceedance intervals from end cuts and signed quadratics."""
    i, j = first
    u, v = second
    g = q*length**2/2
    cuts = {0., 1.}
    for x in (1-1e-9, -1+1e-9):
        for y in (1.4, -1.4):
            a, b, c = -g*(x+y), x*(v-u+g)+y*(j-i+g), x*u+y*i-1e-9
            if not a and b:
                cuts.add(-c/b)
            if a and b*b >= 4*a*c:
                d = -.5*(b+math.copysign(math.sqrt(b*b-4*a*c), b))
                if d:
                    cuts.update((d/a, c/d))
    t = sorted(k for k in cuts if 0 <= k <= 1)
    out = []
    for lo, hi in zip(t, t[1:]):
        z = (lo+hi)/2
        m = (1-z)*i+z*j+g*z*(1-z)
        n = (1-z)*u+z*v+g*z*(1-z)
        if (1-1e-9)*abs(n)-1.4*abs(m) > 1e-9:
            if out and out[-1][1] == lo*length:
                out[-1][1] = hi*length
            else:
                out.append([lo*length, hi*length])
    return out


def column(first, second, length, p, exact, ends, width, modulus=30008000):
    # Square column from the sealed Book, E in kN/m². Axial force comes from
    # tributary gravity and the beam end shears above this column.
    ei = .70*modulus*width**4/12
    s = modulus/2.4*width**2*5/6
    need(0 < p < s, "compression range")
    if exact:
        wave = length*math.sqrt(p/(ei*(1-p/s)))
    else:
        # Condense chord and rotation modes. At each internal node
        # M(j-1)+M(j+1) = 2 cos(wave/8) M(j) by rotation continuity.
        h = length/8
        phi = 12*ei/(s*h*h)
        a = 1/(12*ei/h/(1+phi)-p*h/(5*(1+phi)**2))-1/(p*h)
        b = 1/(4*ei/h-p*h/3)
        wave = 16*math.atan(math.sqrt(-b/a))
    need(0 < wave < math.pi, "wave range")

    def value(t):
        return (second[0]*math.sin((1-t)*wave)+second[1]*math.sin(t*wave))/math.sin(wave)

    def excess(x):
        t = x/length
        l = min(7, int(8*t))
        u = 8*t-l
        after = value(t) if exact else (1-u)*value(l/8)+u*value((l+1)/8)
        before = (1-t)*first[0]+t*first[1]
        return (1-1e-9)*abs(after)-1.4*abs(before)-1e-9

    need(excess(sum(ends)/2) > 0, "column midpoint")
    return max(abs(excess(x)) for x in ends)


def supports(case, mode, gravity, total, xyz, lengths, note):
    shifts = {}
    terms = [total]
    r = case[mode]["supports"]
    need(r.keys() == {n for n in xyz if n.startswith("N0")}, "support count")
    for node, forces in r.items():
        need(len(forces) == 6 and all(map(math.isfinite, forces)), "support values")
        e = "C1"+node[2:]
        my, ny, mz, nz = case[mode]["ends"][e]
        fx, fy, fz, mx, ry, _ = forces
        demand = sum(gravity["N"+str(i)+node[2:]] for i in range(4))
        note("verticalKN", fz-demand)
        note("cutKNm", mx-my, ry+mz)
        length = lengths[e]
        dx, dy = fx-(nz-mz)/length, fy-(ny-my)/length
        if mode == "direct":
            p = demand-gravity[node]
            shifts[node] = (dx*length/p, dy*length/p)
        else:
            note("horizontalKN", dx, dy)
        terms.append([a+b for a, b in zip(resultant(xyz[node], forces), [0.]*3+forces[3:], strict=True)])
    if mode == "direct":
        u, v = shifts["N000"]
        rz = (shifts["N010"][1]-v)/xyz["N010"][0]
        for node, (a, b) in shifts.items():
            x, y, _ = xyz[node]
            note("rigidM", a-u+rz*y, b-v-rz*x)
    # Direct Mx, My require upper chord shifts. Amplified loads require
    # floor transfer actions. Neither is in this replay packet.
    indices = {"first": range(6), "direct": (0, 1, 2, 5), "sway": (2,)}
    for j in indices[mode]:
        note("globalKN" if j < 3 else "globalKNm", math.fsum(t[j] for t in terms))


def audit(model, cases, name, run, *, inventory=(3498, 3728, 2798), column_moduli=None):
    xyz = {n["id"]: tuple(n[j] for j in "xyz") for n in model["nodes"]}
    lengths = {e["id"]: math.dist(xyz[e["n1"]], xyz[e["n2"]]) for e in model["members"]}
    beams = {e["id"]: (e["n1"], e["n2"], lengths[e["id"]]) for e in model["members"]
             if e["id"].startswith("B")}
    sections = {s["id"] + "@" + str(s["version"]): s["params"] for s in model["sections"] if "params" in s}
    columns = [sections[e["secId"]] for e in model["members"] if e["id"].startswith("C")]
    width = columns[0]["B"]/1000
    need(width in (.8, .9) and len(columns) == 18 and
         all(p["B"] == p["H"] == width*1000 for p in columns), "square column inventory")
    peak = defaultdict(float)
    counts = defaultdict(int)

    def note(label, *errors):
        need(all(map(math.isfinite, errors)), "nonfinite")
        peak[label] = max(peak[label], *map(abs, errors))
        need(peak[label] <= 1e-8, label)

    zones = defaultdict(list)
    for mode in ("direct", "sway"):
        for _, key, e, axis, i, x, y, _ in run[mode]:
            series = zones[mode, key, e, axis]
            need(i == len(series)+1 and 0 <= x < y <= lengths[e], "interval")
            series.append([x, y])
    for key, factors in cases.items():
        case = run["cases"][key]
        g, w, total = loading(model, key, factors, xyz, beams)
        for mode in ("first", "direct", "sway"):
            ends = case[mode]["ends"]
            need(ends.keys() == lengths.keys() and all(len(row) == 4 and all(map(math.isfinite, row))
                 for row in ends.values()), "member actions")
            gravity = g.copy()
            for e, (a, b, length) in beams.items():
                shear = (ends[e][3]-ends[e][2])/length
                gravity[a] += w[e]*length/2+shear
                gravity[b] += w[e]*length/2-shear
            supports(case, mode, gravity, total, xyz, lengths, note)
            if mode == "first":
                continue
            for e, values in ends.items():
                for i, axis in ((0, "My"), (2, "Mz")):
                    first = case["first"]["ends"][e][i:i+2]
                    second = values[i:i+2]
                    data = zones.pop((mode, key, e, axis), [])
                    if mode == "direct" and e not in beams:
                        p = sum(gravity["N"+str(f)+e[2:]] for f in range(int(e[1]), 4))
                        for pair in data:
                            modulus = 30008000 if column_moduli is None else column_moduli[e]
                            need(math.isfinite(modulus) and modulus > 0, "column modulus")
                            note("columnKNm", column(first, second, lengths[e], p, name == "scipy",
                                                     pair, width, modulus))
                        counts["columns"] += len(data)
                    else:
                        expected = roots(first, second, w[e] if i else 0, lengths[e])
                        for a, b in zip(expected, data, strict=True):
                            note("rootM", a[0]-b[0], a[1]-b[1])
                        counts[mode] += len(data)
    need(not zones and counts == dict(zip(("direct", "sway", "columns"), inventory, strict=True)), "coverage")
    return dict(peak)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--check", action="store_true", required=True)
    model, cases, runs = inputs(parser.parse_args().folder)
    for name, run in runs.items():
        print(name, audit(model, cases, name, run))
    # Alter only an in-memory copy of one reaction, one coordinate at a time.
    run = runs["native"]
    case = run["cases"][next(iter(cases))]
    for mode, i, label in (("first", 2, "verticalKN"), ("sway", 0, "horizontalKN"), ("direct", 0, "rigidM")):
        base = case[mode]["supports"]["N000"]
        original = base[i]
        base[i] += 1
        try:
            audit(model, cases, "native", run)
        except ValueError as err:
            need(str(err) == label, "counterexample")
        else:
            raise ValueError("failed to detect a 1 kN support change")
        finally:
            base[i] = original
    print("C38 | 100 cases x 3 | direct 3498+2798 | sway 3728 | 3 counterexamples | NOT_ESTABLISHED")


if __name__ == "__main__":
    main()
