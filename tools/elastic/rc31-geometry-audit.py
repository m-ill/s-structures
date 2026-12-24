"""Check selected RC31 straight-bar coordinates and schedule geometry in standard Python.

Use unedited CLI or browser v2 output, followed by rc31-schedules.mjs. The
optional output is a new folder. This checks the fixed three-storey trial,
not code compliance, available hook space, construction or fabrication.
"""

import argparse
import csv
import json
import runpy
from collections import Counter
from itertools import combinations
from math import dist, floor, isclose
from pathlib import Path

reader = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
book_model, unique = reader["book_model"], reader["unique"]


def dump(folder, name, rs):
    with (folder / name).open("x", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rs[0]), quoting=csv.QUOTE_ALL)
        w.writeheader()
        w.writerows(rs)


def same(a, b):
    assert isclose(float(a), float(b), abs_tol=0.000006, rel_tol=1e-12), (a, b)


def indexed(rows, key):
    result = {key(r): r for r in rows}
    assert len(result) == len(rows), "Duplicate identifier in audit data"
    return result


def bar_layers(row, detail):
    """Validate the selected steel schedule, including the individual layer indices."""
    steel = detail["bars"]
    assert detail["start"] == 0 and detail["end"] == 1
    assert row["주근 강종"] == detail["barProductGrade"]
    assert row["횡근 강종"] == detail["stirrupProductGrade"]
    groups = Counter(b["designation"] for b in steel)
    assert row["보완 종근"] == " / ".join(f"{count}-{grade}" for grade, count in groups.items())
    for side, end, start in (("시작", "start", "Start"), ("끝", "end", "End")):
        assert row[side + " 형상"] == detail[end + "FabricationShape"]
        extension = detail[end + "Extension"] - detail["endSetback" + start]
        same(row[side + " 순연장 mm"], 1000 * extension)
    expected = set(range(1, len(steel) + 1))
    if detail["memberId"].startswith("C"):
        assert not detail.get("barLayerGroups")
        return {n: "column" for n in expected}
    layers = {}
    for group in detail["barLayerGroups"]:
        position, numbers = group.split(":")
        for n in map(int, numbers.split("/")):
            assert n not in layers and position
            layers[n] = position
    assert layers.keys() == expected
    return layers


def transverse(row, detail, tie, prefix):
    for name, col in [
        ("첫 간격 시작 mm", "FirstStart"),
        ("첫 간격 끝 mm", "FirstEnd"),
        ("갈고리 꼬리 mm", "HookTail"),
    ]:
        same(row[name], 1000 * detail[prefix + col])
    same(row["간격 mm"], 1000 * tie["spacing"])
    same(row["다리 수"], tie["legs"])
    # This fixture uses only the D10 hoop from the pinned bar catalog.
    same(tie["diameter"] * 1000, 9.53)
    same(tie["area"] * 1e6, 71.33)
    assert row["횡근"] == tie.get("designation", "D10") == "D10"
    assert row["폐쇄 방식"] == detail["tieClosure" if prefix == "tie" else "jointTieClosure"]
    pairs = detail["crossTieBarPairs" if prefix == "tie" else "jointCrossTieBarPairs"]
    assert row["보조띠철근 번호쌍"] == " / ".join(pairs)


def grid(h, s, left, right):
    assert s > 0 and min(left, right) >= 0
    n = 1 + round((h - left - right) / s)
    assert n > 1
    same(h * 1000, 1000 * (left + right + (n - 1) * s))
    return n


def pairs(b, links, offsets, outside, row=None):
    assert len(links) == len(offsets)
    if row is not None:
        values = row["보조띠철근 오프셋 mm"].removeprefix("'").split(" / ")
        for reported, value in zip(values, offsets, strict=True):
            same(reported, 1000 * float(value))
    assert len(set(links)) == len(links)
    for pair, plane in zip(links, offsets):
        i, j = map(int, pair.split(":"))
        assert i != j and min(i, j) > 0 and max(i, j) <= len(b)
        left, r = b[i - 1], b[j - 1]
        assert min(abs(left[c] - r[c]) for c in ["y", "z"]) < 1e-6, (left, r)
        assert -outside[0] <= float(plane) <= outside[1]
    return len(links)


def audit(folder, tables, output):
    if not __debug__:
        raise RuntimeError("This audit requires Python assertions. Remove -O and PYTHONOPTIMIZE.")

    def tab(name):
        with (tables / (name + ".csv")).open(encoding="utf-8-sig", newline="") as f:
            r = csv.DictReader(f)
            assert len(r.fieldnames) == len(set(r.fieldnames)), "Duplicate column name"
            rows = list(r)
        assert len(rows) == scope["rows"][name + ".csv"] and all(
            None not in v and None not in v.values() for v in rows
        ), name
        return rows

    scope = json.loads((tables / "scope.json").read_bytes(), object_pairs_hook=unique)
    assert scope["version"] == "rc31-elastic-pilot-v2" and scope["designTransferAllowed"] is False
    model = book_model(folder / "selected-book.json", {"sourceHash": scope["model"]}, scope["version"])
    members = indexed(model["members"], lambda v: v["id"])
    nodes = {k: tuple(v[c] for c in "xyz") for k, v in indexed(model["nodes"], lambda v: v["id"]).items()}
    details = model["designDetails"]
    sec = {v["id"]: v["params"] for v in model["sections"] if v["id"].startswith("RC31-")}
    layouts = indexed(details["reinforcement"], lambda v: v["memberId"])
    member_rows = indexed(tab("members"), lambda v: v["부재"])
    joint_rows = indexed(tab("joints"), lambda v: v["절점"])
    footing_rows = indexed(tab("footings"), lambda v: v["기초"])
    for schedule in (member_rows, joint_rows, footing_rows):
        assert all(row["설계 상태"] == "설계 이관 차단" for row in schedule.values())
    bars = indexed(tab("bars"), lambda r: (r["부재"], int(r["번호"])))
    footing_bars = indexed(tab("footing-bars"), lambda r: (r["기초"], r["상하"], r["방향"], int(r["번호"])))
    assert len(nodes) == 24 and len(members) == len(member_rows) == len(layouts) == 39
    assert (
        len(joint_rows) == len(details["connections"]) == 18
        and len(footing_rows) == len(details["foundations"]) == 6
    )
    assert joint_rows.keys() == indexed(details["connections"], lambda j: j["nodeId"]).keys()
    assert footing_rows.keys() == indexed(details["foundations"], lambda f: f["id"]).keys()
    assert len(bars) == 516 and len(footing_bars) == 624
    members_result = []
    for item_id, m in members.items():
        r = layouts[item_id]
        longitudinal = r["bars"]
        positions_by_bar = bar_layers(member_rows[item_id], r)
        t = r["stirrups"]
        d = sec[m["secId"].split("@")[0]]
        b, h = d["B"], d["H"]
        span = dist(nodes[m["n1"]], nodes[m["n2"]])
        assert member_rows[item_id]["시작"] == m["n1"] and member_rows[item_id]["끝"] == m["n2"]
        for k, v in [
            ("폭 mm", b),
            ("높이 mm", h),
            ("피복 mm", 1000 * r["cover"]),
            ("보완 합계 mm²", sum(y["area"] * 1e6 for y in longitudinal)),
        ]:
            same(member_rows[item_id][k], v)
        transverse(member_rows[item_id], r, t, "tie")
        n = grid(span, t["spacing"], r["tieFirstStart"], r["tieFirstEnd"])
        pair_count = pairs(
            longitudinal,
            r["crossTieBarPairs"],
            r["crossTiePlaneOffsets"],
            (r["tieFirstStart"], r["tieFirstEnd"]),
            member_rows[item_id],
        )
        gap = min(
            1000 * (dist((left["y"], left["z"]), (k["y"], k["z"])) - (left["diameter"] + k["diameter"]) / 2)
            for left, k in combinations(longitudinal, 2)
        )
        edge = 1e6
        for i, x in enumerate(longitudinal, 1):
            g = bars.pop((item_id, i))
            assert g["보완 규격"] == x["designation"]
            assert g["강종"] == r["barProductGrade"] and g["배근 위치"] == positions_by_bar[i]
            same(1e6 * x["area"], 1e6 * x["nominalArea"])
            for prop, k, scale in [
                ("국부 y mm", "y", 1000),
                ("국부 z mm", "z", 1000),
                ("지름 mm", "diameter", 1000),
                ("공칭면적 mm²", "area", 1e6),
            ]:
                same(g[prop], x[k] * scale)
            edge = min(
                edge, min(h / 2 - 1000 * abs(x["y"]), b / 2 - 1000 * abs(x["z"])) - 500 * x["diameter"]
            )
        assert edge + 1e-6 >= 1000 * (r["cover"] + t["diameter"]) and gap > 0, (item_id, edge, gap)
        members_result.append(
            dict(
                부재=item_id,
                시작=m["n1"],
                끝=m["n2"],
                길이_mm=round(span * 1000, 4),
                폭_mm=b,
                높이_mm=h,
                종근수=len(longitudinal),
                주근최소순거리_mm=round(gap, 6),
                표면에서종근외면_mm=round(edge, 6),
                보조띠철근쌍=pair_count,
                부재기준선상횡근위치수=n,
            )
        )

    assert not bars
    joints_result = []
    for j in details["connections"]:
        item_id = j["nodeId"]
        col = j["columnMemberId"]
        ts = j["reinforcement"]
        connected = sorted(k for k, v in members.items() if item_id in (v["n1"], v["n2"]))
        assert (
            connected == sorted(j["memberIds"]) == sorted(joint_rows[item_id]["연결 부재"].split())
            and col in connected
        )
        same(j["jointWidth"] * 1000, sec[members[col]["secId"].split("@")[0]]["B"])
        same(j["jointDepth"] * 1000, sec[members[col]["secId"].split("@")[0]]["H"])
        same(
            j["jointPanelHeight"] * 1000,
            max(sec[members[k]["secId"].split("@")[0]]["H"] for k in connected if k.startswith("B")),
        )
        transverse(joint_rows[item_id], j, ts, "joint")
        for key, field in [
            ("폭 mm", "jointWidth"),
            ("깊이 mm", "jointDepth"),
            ("패널 높이 mm", "jointPanelHeight"),
            ("피복 mm", "jointCover"),
            ("요구 순이격 mm", "jointMinimumClearance"),
        ]:
            same(joint_rows[item_id][key], 1000 * j[field])
        assert joint_rows[item_id]["기둥"] == col
        assert joint_rows[item_id]["횡근 강종"] == j["barProductGrade"]
        assert joint_rows[item_id]["정착 방식"] == j["jointAnchorageMode"]
        n = grid(j["jointPanelHeight"], ts["spacing"], j["jointFirstStart"], j["jointFirstEnd"])
        pc = pairs(
            layouts[col]["bars"],
            j["jointCrossTieBarPairs"],
            j["jointCrossTiePlaneOffsets"],
            (j["jointFirstStart"], j["jointFirstEnd"]),
        )
        joints_result.append(
            dict(
                절점=item_id,
                기둥=col,
                연결부재수=len(connected),
                부재목록=" ".join(connected),
                패널높이_mm=round(j["jointPanelHeight"] * 1000, 6),
                패널내후프위치수=n,
                보조띠철근쌍=pc,
            )
        )
    footings_result = []
    for f in details["foundations"]:
        item_id = f["id"]
        col = f["columnMemberId"]
        anch = layouts[col]["bars"]
        same(f["columnWidth"] * 1000, sec[members[col]["secId"].split("@")[0]]["B"])
        same(f["columnDepth"] * 1000, sec[members[col]["secId"].split("@")[0]]["H"])
        assert f["nodeId"] == members[col]["n1"] == footing_rows[item_id]["절점"]
        assert not f.get("columnOffsetX", 0) and not f.get("columnOffsetY", 0) and f["B"] == f["L"]
        assert col == footing_rows[item_id]["기둥"]
        assert footing_rows[item_id]["강종"] == f["barProductGrade"]
        for key, field in [
            ("B mm", "B"),
            ("L mm", "L"),
            ("두께 mm", "thickness"),
            ("피복 mm", "cover"),
            ("기둥근 매입 mm", "columnEmbedmentLength"),
            ("기둥근 접합면 위 정착 확보길이 mm", "columnDevelopmentAbove"),
        ]:
            same(footing_rows[item_id][key], 1000 * f[field])
        for face in ["bottom", "top"]:
            for ax in "BL":
                b = f["reinforcement"][face + ax]
                dia = b["diameter"]
                sp = b["spacing"]
                cover = f["cover"]
                edge = cover + dia / 2
                length = f[ax] - 2 * cover
                width = f["B" if ax == "L" else "L"]
                n = 1 + floor((width - 2 * edge) / sp + 1e-9)
                positions = [edge + i * sp for i in range(n)]
                assert width - positions[-1] >= edge - 1e-12
                for i, coord in enumerate(positions, 1):
                    v = footing_bars.pop((item_id, face, ax, i))
                    same(v["직교방향 시작단에서 거리 mm"], 1000 * coord)
                    same(v["몸통 길이 mm"], length * 1000)
                    assert v["규격"] == b["designation"]
                prefix = ("하부" if face == "bottom" else "상부") + " " + ax + " "
                assert footing_rows[item_id][prefix + "보완 규격"] == b["designation"]
                for label, num in [
                    ("보완 개수", n),
                    ("보완 간격 mm", sp * 1000),
                    ("공칭 합계 mm²", b["area"] * n * 1.0e6),
                    ("최소 중심간격 mm", sp * 1000),
                    ("최대 중심간격 mm", sp * 1000),
                ]:
                    same(footing_rows[item_id][prefix + label], num)
                # Bounds in the square, symmetric column. Report the smaller clearance of both local-axis orientations.
                clear = (
                    min(
                        abs(sx * x[k] - (y - width / 2)) - (x["diameter"] + dia) / 2
                        for k in ("y", "z")
                        for sx in (1, -1)
                        for x in anch
                        for y in positions
                    )
                    if face == "top"
                    else None
                )
                if clear is not None:
                    assert clear >= 0, (item_id, face, ax, clear)
                footings_result.append(
                    dict(
                        기초=item_id,
                        기둥=col,
                        층=face,
                        방향=ax,
                        본수=n,
                        첫중심_mm=round(edge * 1000, 6),
                        끝중심_mm=round(positions[-1] * 1000, 6),
                        시작피복_mm=cover * 1000,
                        끝피복_mm=round((width - positions[-1] - dia / 2) * 1000, 6),
                        상부근과기둥근직선부_평면최소순거리_mm=None
                        if clear is None
                        else round(clear * 1000, 6),
                    )
                )
    assert not footing_bars

    meta = dict(
        schema="rc31-selected-geometry-v1",
        ok=True,
        sourceHash=scope["model"],
        members=len(members_result),
        footings=len(footing_rows),
        scope="3층 예제 배근 좌표·표 및 직선부 기하 대조. 굽힘·이음·제작오차와 시공성 및 현장 조건은 별도 확인. 횡근 위치 수는 부재 및 패널 기준선 내의 별도 수치로 합산 금지.",
        steel=516,
        footingSteel=624,
        joints=18,
        designTransferAllowed=False,
        minimumParallelBarClearMM=min(r["주근최소순거리_mm"] for r in members_result),
        minProjectedColumnTopGridMM=min(
            r["상부근과기둥근직선부_평면최소순거리_mm"] for r in footings_result if r["층"] == "top"
        ),
    )
    if output:
        output.mkdir(exist_ok=False)
        dump(output, "bar-geometry.csv", members_result)
        dump(output, "joint-geometry.csv", joints_result)
        dump(output, "footing-geometry.csv", footings_result)
        with (output / "geometry-summary.json").open("x", encoding="utf8", newline="\n") as stream:
            stream.write(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("tables", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(args.run, args.tables, args.output), ensure_ascii=False))


if __name__ == "__main__":
    main()
