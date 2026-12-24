"""One-command cross-check for continuous RC34 moment envelopes.

Use --run RUN --fit FIT --offset660 DETAIL_OFFSETS --offset675 C675_OFFSETS
and --expect EXPECTED.json and/or --report NEW.json. The two C675 input
artifacts are produced by the trial and eccentric-case tools. See the
accompanying Markdown file for the full input contract.

All calculations are for the given examples only. Retain every individual
case result, including each of the 692 member-case failures per model.
"""

import argparse
from collections import Counter
from itertools import groupby
import json
import math
from pathlib import Path
import runpy

SIGNED = runpy.run_path(str(Path(__file__).with_name("rc34-scipy-signed.py")))
BASE = SIGNED["EN"]
need = BASE["need"]
EPS = BASE["EPS"]


def faces(f, n, axis):
    """Position markers only, under a centred section assumption.

    Beams use the column centre to face offset. A column uses the depth
    of the adjoining beams in its bending plane, except at the fixed base.
    No rigid offsets, clear-span substitution or force changes are applied.
    """
    L = f.data[n][3]
    if n in f.beams:
        (width,) = {f.data[k][4] for k in f.columns}
        return width / 2, L - width / 2
    beam_axis = "BY" if axis == "My" else "BX"
    offsets = []
    for side in ("n1", "n2"):
        node = f.members[n][side]
        if node in f.fixed:
            offsets.append(0.0)
            continue
        (depth,) = {
            f.data[k][4]
            for k in f.beams
            if k.startswith(beam_axis) and node in (f.members[k]["n1"], f.members[k]["n2"])
        }
        offsets.append(depth / 2)
    need(sum(offsets) < L, "joint depth exceeded column length")
    return offsets[0], L - offsets[1]


def region(start, end, left, right):
    need(start < end and left < right, "invalid window")
    if left <= start and end <= right:
        return "inside"
    if end < left or start > right:
        return "endZone"
    return "acrossFace"


def peak_examples(windows):
    if not windows:
        return []
    peak = max(x["peak"]["signedExcessKNm"] for x in windows)
    rows = sorted(
        (w for w in windows if peak - w["peak"]["signedExcessKNm"] <= 1.0e-8),
        key=lambda w: (w["member"], w["axis"], w["sign"], w["startM"]),
    )
    return [
        dict(
            member=r["member"],
            axis=r["axis"],
            sign=r["sign"],
            startM=r["startM"],
            endM=r["endM"],
            xM=r["peak"]["xM"],
            signedFirstKNm=r["peak"]["firstKNm"],
            signedSecondKNm=r["peak"]["secondKNm"],
            absoluteSecondKNm=r["peak"]["absoluteSecondKNm"],
            secondCases=r["peak"]["secondCases"],
            sameCases=r["peak"]["simultaneous"],
        )
        for r in rows
    ]


def position(f, rows):
    windows = rows["windows"]
    inside, counts, by_member = [], Counter(), Counter()
    for w in windows:
        n, axis = w["member"], w["axis"]
        a, b = faces(f, n, axis)
        tag = region(w["startM"], w["endM"], a, b)
        counts[tag] += 1
        if tag == "inside":
            by_member["beams" if n in f.beams else "columns"] += 1
            inside.append(w)
    need(sum(counts.values()) == len(windows), "location count")
    return dict(
        inside=counts["inside"],
        endZone=counts["endZone"],
        acrossFace=counts["acrossFace"],
        insideByMember=dict(by_member),
        insidePeaks=peak_examples(inside),
    )


def by_case(pairs):
    return {case: [k for _, k in members] for case, members in groupby(sorted(pairs), lambda v: v[0])}


def leaders(abs_group, signed_group):
    g = signed_group
    need(
        abs_group["allCases"] == g["individual"]
        and abs_group["allAxes"] == g["axes"]
        and abs_group["allIntervals"] == g["intervals"]
        and abs_group["physicalEndIntervals"] == g["physicalEnds"]
        and abs_group["firstZeroIntervals"] == g["hasZero"],
        "different individual tests",
    )
    sole = set(g["leaders"]) - set(g["onlyShared"])
    need(
        len(sole) == g["uniqueWinner"]
        and len(sole) + len(g["onlyShared"]) == g["leading"]
        and not g["peakLeaderDifferences"]
        and not g["contactOnly"]
        and g["alsoSignedExceeded"] == g["leading"]
        and g["smallestLeaderCellM"] > 1.0e-8,
        "controller coverage, width or signed peak identity",
    )
    return dict(
        individualRows=g["individual"],
        beamRows=abs_group["beamCases"],
        columnRows=abs_group["columnCases"],
        axes=g["axes"],
        intervals=g["intervals"],
        firstZeroIntervals=g["hasZero"],
        physicalEndIntervals=g["physicalEnds"],
        absoluteControllers=abs_group["controls"],
        maxAbsoluteShare=abs_group["maxShare"]["share"],
        minAbsoluteGapKNm=abs_group["minGap"]["gapKNm"],
        signedControllers=g["leading"],
        soleSomewhere=len(sole),
        onlyShared=len(g["onlyShared"]),
        signedSoleByCase=by_case(sole),
        signedOnlySharedByCase=by_case(g["onlyShared"]),
    )


def summarize(f, absolute, signed):
    env, ss = absolute["envelope"], signed["signedEnvelope"]
    groups = {tag: leaders(absolute["individual"][tag], g) for tag, g in signed["byOrigin"].items()}
    need(env["memberAxes"] == 78 and env["activeAxes"] == 57 and env["tinyMaxKNm"] < EPS, "axis scope")
    ratios = [
        {key: w[key] for key in ("member", "axis", "xM", "firstKNm", "secondKNm", "firstTies", "secondTies")}
        for w in env["ratioTies"]
    ]
    simultaneous = [r["peak"]["simultaneous"] for r in signed["windows"]]
    need(all(rows for rows in simultaneous), "no owner at directional peak")
    owner_check = dict(
        allOwnExceeded=sum(all(x["ownExceeded"] for x in hits) for hits in simultaneous),
        allOwnFirstTiny=sum(all(x["firstTiny"] for x in hits) for hits in simultaneous),
        anyOpposite=sum(any(x["opposite"] for x in hits) for hits in simultaneous),
        maxAbsOwnFirstKNm=max(abs(x["firstSignedKNm"]) for hits in simultaneous for x in hits),
    )
    return dict(
        cases=absolute["cases"],
        divisions=absolute["divisions"],
        cellsPerAxis=absolute["commonCellsPerAxis"],
        byOrigin=groups,
        absolute=dict(
            axes=env["memberAxes"],
            tinyBeamMyAxes=env["tinyAxes"],
            tinyMaxKNm=env["tinyMaxKNm"],
            maxRatio=env["maximumRatio"]["ratio"],
            maxRatioExamples=ratios,
            activeMinFirstKNm=env["minimumFirst"]["firstKNm"],
            activeMinMarginKNm=env["minimumMargin"]["marginKNm"],
            intervals=env["exceedingIntervals"],
        ),
        signed=dict(
            intervals=ss["count"],
            byType=ss["byType"],
            sameCaseAtPeaks=owner_check,
            leaders=sum(z["signedControllers"] for z in groups.values()),
            soleSomewhere=sum(z["soleSomewhere"] for z in groups.values()),
            onlyShared=sum(z["onlyShared"] for z in groups.values()),
            leaderCountsAtPeaks={str(k): v for k, v in ss["peakLeaderCounts"].items()},
            includesEmptyFirst=ss["includesEmptyFirst"],
            emptyFirstAtPeak=ss["emptyFirstAtPeak"],
            intervalLengthSumM=ss["lengthM"],
            emptyFirstLengthSumM=ss["emptyFirstWidthM"],
            minimumWidthM=ss["minimumWidthM"],
            maximumWidthM=ss["maximumWidthM"],
            peaks=peak_examples(signed["windows"]),
            positions=position(f, signed),
        ),
    )


def signature(f, signed):
    winners = {k: (v["leaders"], v["onlyShared"]) for k, v in signed["byOrigin"].items()}
    windows = Counter()
    for row in signed["windows"]:
        n, axis = row["member"], row["axis"]
        location = region(row["startM"], row["endM"], *faces(f, n, axis))
        windows[n, axis, row["sign"], location] += 1
    return winners, windows


def stage_report(folder, stage, offset):
    frame, data = BASE["inputs"](folder, stage, offset)
    result = dict(model=stage, sourceHash=BASE["SCOPE"][stage][0], native=[], sensitivity=[])
    reference = {}
    for div in (None, 4, 6, 8):
        forces, errors = BASE["fields"](frame, data, div)
        for size in (18, 34):
            abs_data = BASE["check"](frame, data, forces, size, div is None)
            sign_data = SIGNED["inspect"](frame, data, forces, size, div is None)
            table = summarize(frame, abs_data, sign_data)
            identity = signature(frame, sign_data)
            if div is None:
                reference[size] = identity
                result["native"].append(table)
                if size == 34:
                    result["solverChecks"] = dict(
                        maxAppEndErrorKNm=errors["appEndsKNm"],
                        maxAppIntervalError=abs_data["appIntervalDifference"],
                        maxInternalJump=errors["internalForceJump"],
                        maxEnvelopeErrorKNm=max(abs_data["maxHullErrorKNm"], sign_data["maxHullErrorKNm"]),
                    )
            else:
                need(identity == reference[size], "different controller, joint position, or sign assignment")
                g = table["signed"]
                result["sensitivity"].append(
                    dict(
                        divisions=div,
                        cases=size,
                        absoluteMaxRatio=table["absolute"]["maxRatio"],
                        absoluteExceedances=table["absolute"]["intervals"],
                        absoluteControllers=sum(r["absoluteControllers"] for r in table["byOrigin"].values()),
                        signedIntervals=g["intervals"],
                        signedLeaders=g["leaders"],
                        signedInside=g["positions"]["inside"],
                        lengthSumM=g["intervalLengthSumM"],
                        sameControllerSetsAndZoneCounts=True,
                    )
                )
            print(
                stage,
                div or "app",
                size,
                table["absolute"]["maxRatio"],
                table["signed"]["intervals"],
                table["signed"]["leaders"],
                table["signed"]["positions"]["inside"],
                flush=True,
            )
    return result


def verify(actual, expected, path="report"):
    """Exact branch, ID, count and flag comparison. Tolerance only for floats."""
    need(type(actual) is type(expected), f"different type at {path}")
    if isinstance(actual, dict):
        need(actual.keys() == expected.keys(), f"different keys at {path}")
        for k in actual:
            verify(actual[k], expected[k], path + "." + k)
    elif isinstance(actual, list):
        need(len(actual) == len(expected), f"different array length at {path}")
        for i, (a, b) in enumerate(zip(actual, expected)):
            verify(a, b, path + f"[{i}]")
    elif isinstance(actual, float):
        need(
            math.isfinite(actual)
            and math.isfinite(expected)
            and math.isclose(actual, expected, rel_tol=1e-9, abs_tol=1e-8),
            f"different number at {path}",
        )
    else:
        need(actual == expected, f"different value at {path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("run", "fit", "offset660", "offset675"):
        parser.add_argument("--" + arg, type=Path, required=True)
    parser.add_argument("--expect", type=Path)
    parser.add_argument("--report", type=Path)
    a = parser.parse_args()
    if not (a.expect or a.report):
        parser.error("supply --expect and/or --report")
    if a.report and a.report.exists():
        parser.error("report must be a new path")
    expected = BASE["read"](a.expect) if a.expect else None
    result = dict(
        version="rc34-scipy-envelope-v1",
        designTransferAllowed=False,
        appliedToModel=False,
        methodReviewRequired=True,
        changesIndividualStatus=False,
        units=dict(moment="kN.m", distance="m from member i", ratio="second / first"),
        scope="Local axis, same x. Additional offsets only. No combined strength or code acceptance.",
        tolerance="Individual and envelope excess comparisons use 1e-9*(1+max(|M1|,|M2|)) kN.m.",
        models=[stage_report(a.run, "C660", a.offset660), stage_report(a.fit, "C675", a.offset675)],
    )
    text = json.dumps(result, allow_nan=False, separators=(",", ":"))
    if a.expect:
        # Compare the emitted JSON representation, including list-encoded numeric pairs.
        verify(json.loads(text), expected)
        print("Reference matches both models, both sets and all four mesh choices.")
    if a.report:
        with a.report.open("x", encoding="utf8") as stream:
            stream.write(text + "\n")


if __name__ == "__main__":
    main()
