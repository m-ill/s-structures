"""Read a synthetic RC31 Book and check its unit contract and input hash."""
import hashlib
import json
import math


def need(value, message):
    if not value:
        raise ValueError(message)


def unique(pairs):
    obj = dict(pairs)
    need(len(obj) == len(pairs), "duplicate JSON key")
    return obj


class Literal(str):
    """Original spelling of an exported floating point number."""


def canonical(x):
    # The exporter writes shortest JS number literals. Retain their spelling
    # through sorting, e.g. 0.000001 must not turn into Python's 1e-06.
    if type(x) is Literal:
        need(math.isfinite(float(x)), "non-finite number")
        return str(x)
    if isinstance(x, dict):
        return "{" + ",".join(canonical(k)+":"+canonical(x[k]) for k in sorted(x)) + "}"
    if isinstance(x, list):
        return "[" + ",".join(map(canonical, x)) + "]"
    return json.dumps(x, ensure_ascii=False, allow_nan=False)


def book_model(path, part, version):
    # Like workflowModelInput, exclude only transient analysis case metadata.
    raw = path.read_bytes()
    book = json.loads(raw, parse_float=Literal, object_pairs_hook=unique)
    need(book["format"] == "s-structures-product-book" and book["version"] == 2
         and len(book["pages"]) == 1 and book["fixtureVersion"] == version, "wrong RC31 Book")
    model = book["pages"][0]["model"]
    need(model["meta"]["projectId"] == "RC31-THREE-STOREY-V1" and
         model["units"]["moment"] == "kN.m" and model["units"]["length"] == "m" and
         model["units"]["force"] == "kN" and model["analysisSettings"]["pDeltaMethod"] == "direct",
         "wrong model, units or method")
    for case in model["analysisCases"]:
        for k in ("status", "lastRun", "staleReason"):
            case.pop(k, None)
    digest = hashlib.sha256(canonical(model).encode()).hexdigest()
    need(digest == part["sourceHash"], path.name + " and result source hashes differ")
    return json.loads(raw)["pages"][0]["model"]
