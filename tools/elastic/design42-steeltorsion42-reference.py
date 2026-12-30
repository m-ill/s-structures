"""Independent Decimal oracle for elastic design. Standard library, synthetic data only."""
import argparse
import json
import math
import subprocess
from decimal import Decimal as D, getcontext
from pathlib import Path

getcontext().prec = 50
PI = D("3.1415926535897932384626433832795028841971693993751")
worst = {}


def cosh(x):
    return (x.exp() + (-x).exp()) / 2


def sinh(x):
    return (x.exp() - (-x).exp()) / 2


def read(x):
    return D(str(x))


def compare(k, value, expected):
    error = abs(float(value) - float(expected)) / max(1, abs(float(expected)))
    if not math.isfinite(error) or error >= 1e-9:
        raise ValueError((k, value, expected, error))
    worst[k] = max(worst.get(k, 0), error)


def green(case):
    """Integrate the continuous Green function, dimensionless abscissas, kN and m."""
    spec = case["spec"]
    b, tf, h = [read(spec[k]) / 1000 for k in ("b", "tf", "h")]
    iw = (tf * b ** 3 / 12) * (h - tf) ** 2 / 2
    a = (D(205) * iw / (79 * read(case["J"]))).sqrt()
    X = [read(x) / a for x in case["breaks"]]
    T = [read(x) for x in case["torques"]]
    left = case["warping"] in ("restrained", "fixed-free")
    right = case["warping"] in ("restrained", "free-fixed")
    p, dp = (sinh, cosh) if left else (cosh, sinh)
    q, dq = (sinh, cosh) if right else (cosh, sinh)
    end = X[-1]
    W = sinh(end) if left == right else cosh(end)
    for d in case["samples"]:
        x = read(d["x"]) / a
        # Integral of each half of G(x,s) against the piecewise constant T(s).
        v = sum(T[i] * (dp(min(x, X[i + 1])) - dp(X[i]))
                for i in range(len(T)) if X[i] < x)
        w = sum(T[i] * (dq(end - max(x, X[i])) - dq(end - X[i + 1]))
                for i in range(len(T)) if X[i + 1] > x)
        u = (q(end - x) * v + p(x) * w) / W
        B = a * (dq(end - x) * v - dp(x) * w) / W
        Tw = read(d["T"]) - u
        compare("Tsv", d["sv"], u)
        compare("Tw", d["w"], Tw)
        compare("B", d["b"], B)
        compare("sigmaW", d["n"], 6 * abs(B) / (b * b * tf * (h - tf) * 1000))
        compare("tauW", d["t"], D("1.5") * abs(Tw) / (b * tf * (h - tf) * 1000))
    return len(case["samples"])


def tube(row):
    """KDS 14 31 10 §4.4.3.1 resistance and §4.4.3.2 threshold."""
    s = row["s"]
    b, h, t, length, fy, E, T = [read(s[k]) for k in ("b", "h", "t", "length", "fy", "E", "T")]
    if s["shape"] == "PIPE":
        C = PI * (h - t) ** 2 * t / 2
        f6 = D("1.23") * E * (h / (length * 1000)).sqrt() * (t / h) ** D("1.25")
        f7 = D(".6") * E * (t / h) ** D("1.5")
        f = min(D(".6") * fy, max(f6, f7))
        eq = "0.60Fy" if f == D(".6") * fy else "4.4-6" if f6 >= f7 else "4.4-7"
    else:
        if s["fabrication"] in ("unknown", "erw"):
            t *= D(".93")
        C = 2 * t * ((h - t) * (b - t) - (4 - PI) * (D("1.5") * t) ** 2)
        width = max(h, b) / t - (2 if s["fabrication"] == "built-up" else 3)
        k = (E / fy).sqrt()
        if width > 260:
            if row["r"] is not None or row["c"] is not None:
                raise ValueError(row)
            return "unsupported"
        if width <= D("2.45") * k:
            eq, f = "4.4-8", D(".6") * fy
        elif width <= D("3.07") * k:
            eq, f = "4.4-9", D("1.47") * fy * k / width
        else:
            eq, f = "4.4-10", D(".458") * PI ** 2 * E / width ** 2
    c = D(".9") * C * f / 1000000
    compare("Fcr", row["f"], f)
    compare("phiTn", row["c"], c)
    compare("ratio", row["r"], abs(T) / c)
    if row["x"] != (abs(T) > c / 5) or row["eq"] != eq:
        raise ValueError((row, eq, c))
    return eq


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--node", default="node")
    args = cli.parse_args()
    js = Path(__file__).resolve().with_suffix(".mjs")
    doc = json.loads(subprocess.check_output([args.node, str(js), "--json"]))
    samples = sum(green(case) for case in doc["cases"])
    branches = {}
    for row in doc["direct"]:
        branch = tube(row)
        branches[branch] = branches.get(branch, 0) + 1
    counts = (len(doc["cases"]), samples, len(doc["direct"]), len(branches))
    if counts != (480, 5040, 1200, 7):
        raise ValueError(counts)
    print(json.dumps({"suite": "steel-torsion-decimal", "ok": True,
                      "greenCases": counts[0], "greenSamples": samples, "tubeCases": counts[2],
                      "branches": branches, "maxScaledError": worst}))
