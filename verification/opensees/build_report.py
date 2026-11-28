"""Build the web and XeLaTeX editions from the archived inputs and OpenSees run."""
import collections
import html
import json
import math
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
REPORT = HERE.parents[1] / "reports/opensees"
ESC = html.escape
STATUS = ("통과", "차이", "부분 대조", "원문값만", "미검증", "대상 외")


def numeric(value):
    return "—" if value is None else format(value, ".9g")


def compare(row, run):
    key = row.get("id", "")
    if "/" in key:
        op = run["plates"][key]["alpha"]
    else:
        op = run["rows"].get(key, row.get("published"))
    actual = row["actual"]
    delta = actual - op if actual is not None and op is not None else None
    absolute = key == "SP1-05"
    error = abs(delta) if absolute and delta is not None else (
        100 * abs(delta / op) if delta is not None and op else None)
    if error is not None:
        limit = float(row["limit"].split("%")[0])
        within = error < limit if "미만" in row["limit"] else error <= limit
        status = "통과" if within else "차이"
    else:
        status = "원문값만" if op is not None and "published" in row else "미검증"
    return dict(op=op, delta=delta, error=error, status=status,
                basis=("원문 공란" if op is None else "원문 기재") if "published" in row
                else "직접 실행" if op is not None else "미실행",
                unit="%p" if absolute else "%")


def case_status(case):
    rows = case["rows"]
    states = {r["comparison"]["status"] for r in rows}
    if "차이" in states:
        return "차이"
    if "통과" in states:
        return "통과" if states == {"통과"} and not case.get("note") else "부분 대조"
    if "원문값만" in states:
        return "원문값만"
    return "미검증" if rows else "대상 외"


def describe(case):
    if case.get("note"):
        return case["note"]
    pending = [r for r in case["rows"] if r["comparison"]["status"] == "미검증"]
    if pending:
        return next((r["reason"] for r in pending if r.get("reason")), "해당 관측량의 OpenSees 대조 실행 기록 없음")
    return "동일 단위 관측량의 허용기준 대조"


def data():
    cases = json.loads((REPORT / "cases.json").read_text("utf8"))
    run = json.loads((HERE / "results.json").read_text("utf8"))
    for case in cases:
        for row in case["rows"]:
            row["comparison"] = compare(row, run)
        case["status"] = case_status(case)
    return cases, run


def reason(row):
    if row["comparison"]["basis"] == "원문 공란":
        return "원문 해당 행의 OpenSees 열에 수치가 제시되지 않음"
    if row.get("reason"):
        return row["reason"]
    if row["comparison"]["basis"] == "미실행":
        return "해당 조건과 관측량의 OpenSees 실행 기록 없음"
    return ""


def cells(row):
    c = row["comparison"]
    error = numeric(c["error"]) + c["unit"] if c["error"] is not None else "—"
    label = row["limit"].replace("%", "%p") if c["unit"] == "%p" else row.get("limit", "—")
    return [row["name"] + " (" + row["unit"] + ")", row["page"], numeric(c["op"]),
            numeric(row["actual"]), numeric(c["delta"]), error, label, c["status"]]


HEAD = ["관측량 (단위)", "원문 PDF / 인쇄 · 표", "OpenSees", "S-Structures", "차이 S−O", "오차", "허용기준", "판정"]
INTRO = "차이 = S-Structures − OpenSees. 절대상대오차 = 100 × |차이 / OpenSees|. SP1 자기일관성은 두 오차율의 차이(%p). 허용기준은 원문 항목별 기준을 적용. 미세 차이에는 보관값의 유효자리 반올림이 포함됨."
NOTES = {"통과":"모든 대상 행이 허용기준 이내","부분 대조":"확인한 행과 남은 항목이 함께 있음","차이":"허용기준 초과 행 있음",
         "원문값만":"원문 OpenSees 값 확보 · 동일 모델 재해석 보류","미검증":"대응하는 OpenSees 실행값 또는 동일 입력 미확보","대상 외":"OpenSees 비교 항목 없음"}


def tex_text(s):
    # Preserve ordinary Korean and translate symbols absent from the text font.
    mapping = {"\\":r"\textbackslash{}", "%":r"\%", "#":r"\#", "_":r"\_", "&":r"\&",
               "{":r"\{", "}":r"\}", "$":r"\$", "^":r"\textasciicircum{}", "~":r"\textasciitilde{}"}
    for i, ch in enumerate("₀₁₂₃₄₅₆₇₈₉"):
        mapping[ch] = "$_{" + str(i) + "}$"
    return "".join(mapping.get(ch, ch) for ch in str(s))


def mixed(text, formula, plain):
    return "".join(formula(s[2:-2]) if s.startswith(r"\(") else plain(s)
                   for s in re.split(r"(\\\(.*?\\\))", text))


def mathml(cases):
    eqs = []
    for c in cases:
        eqs += [c.get("law", "")]
        eqs += re.findall(r"\\\((.*?)\\\)", c.get("derivation", ""))
        eqs += [r.get("math", "") for r in c["rows"]]
    eqs = list(dict.fromkeys(filter(None, eqs)))
    source = "\n\n".join("$$\n" + re.sub(r"\{\\rm\s+([^{}]*)\}", r"\\mathrm{\1}", s)
                         + "\n$$" for s in eqs)
    out = subprocess.run(["pandoc", "-f", "markdown", "-t", "html5", "--mathml", "--wrap=none"],
                         input=source, capture_output=True, text=True, encoding="utf8", check=True)
    blocks = re.findall(r"<math\b.*?</math>", out.stdout, re.S)
    if len(blocks) != len(eqs):
        raise ValueError("MathML generation failed: " + out.stderr)
    return dict(zip(eqs, [re.sub(r"<annotation\b.*?</annotation>","",b,flags=re.S) for b in blocks]))


def step_text(step):
    p, e, expected = step["baseShear"], step["elasticDisplacement"], step["expectedDisplacement"]
    return (f"{step['step']}단계 · P = {p:.6g} kip · M = {step['baseMoment']:.6g} kip·in · "
            f"탄성 {e:.8g} in + 힌지 24 × {(expected-e)/24:.8g} rad = {expected:.8g} in · "
            f"S-Structures {step['controlDisplacement']:.8g} in · 자기일관성 오차 {step['errorPct']:.6g}%")


def groups(cases):
    return [(s, [c for c in cases if c["status"] == s]) for s in STATUS]


def row_source(case):
    return " · ".join(s for _,s in case.get("sources", [])[:1])


def html_report(cases, run, maths):
    def image(path, caption):
        return f'<figure><img src="{ESC(path)}" alt="{ESC(caption)}"><figcaption>{ESC(caption)}</figcaption></figure>'
    out = ['''<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenSees 대조 검증보고서 | S-Structures</title><link rel="stylesheet" href="report.css"><script defer src="report.js"></script></head><body><main><header><p>S-Structures · 해석 엔진 검증</p><h1>OpenSees 대조 검증보고서</h1><nav><a href="report.pdf">PDF 내려받기</a> · <a href="report.tex">LaTeX 원본</a> · <a href="../../verification/opensees/run.py">OpenSees 입력·실행 코드</a> · <a href="../../verification/opensees/results.json">원출력 JSON</a></nav></header>''',
           f"<p>S-Structures af1eadc · OpenSees {ESC(run['version'])} · 검토 대상 {len(cases)}건</p><table><thead><tr><th>판정</th><th>건수</th><th>항목</th><th>확인 범위</th></tr></thead><tbody>"]
    for s, group in groups(cases):
        links = " ".join(f'<a href="#{c["id"]}">{c["id"]}</a>' for c in group)
        out.append(f"<tr><th>{s}</th><td>{len(group)}</td><td>{links or '—'}</td><td>{NOTES[s]}</td></tr>")
    out += ["</tbody></table><p>"+INTRO+"</p>"]
    out += ["<p><b>"+c["id"]+"</b> · "+ESC(describe(c))+"</p>" for c in cases if c["status"] in ("부분 대조","미검증")]
    out += ['<p>쪽·표는 제공받은 KSEA 검증보고서의 관측 위치. 벤치마크의 OpenSees 열은 이번 실행값, 실건물의 OpenSees 열은 원문 기재값.</p>','<label>검토 항목 <select id="case-picker">']
    out += [f'<option value="{c["id"]}">{c["id"]} · {ESC(c["title"])}</option>' for c in cases]
    out.append('</select></label>')
    for c in cases:
        out.append(f'<article id="{c["id"]}"><h2>{c["id"]} · {ESC(c["title"])}</h2><p class="status">{c["status"]} · {ESC(describe(c))}</p>')
        out.append('<h3>원래 형상과 해석 조건</h3><div class="model">')
        if c.get("figure"):
            out.append(image(c["figure"], c["caption"]))
        out.append('<ul>'+''.join('<li>'+ESC(s)+'</li>' for s in c["conditions"])+'</ul></div>')
        if c.get("law"):
            out.append('<h3>적용식과 근거</h3><div class="equation">'+maths[c["law"]]+'</div><p>'+
                       mixed(c["derivation"], lambda x: maths[x].replace('display="block"','display="inline"'), ESC)+'</p>')
            for url, label in c["sources"]:
                out.append('<p class="source">'+(f'<a href="{ESC(url)}">{ESC(label)}</a>' if url else ESC(label))+'</p>')
        if c.get("steps"):
            steps = c["steps"]
            out.append('<h3>SP1 하중 단계</h3><label>기저 전단력 <select id="step-picker">')
            for s in steps:
                out.append(f'<option value="{s["step"]}">{s["baseShear"]:.6g} kip</option>')
            out.append('</select></label>')
            for s in steps:
                op = next(row for row in run["steps"] if row["step"] == s["step"])
                out.append(f'<p data-step="{s["step"]}">'+ESC(step_text(s))+f' · OpenSees {op["inches"]:.8g} in</p>')
        if c["rows"]:
            out.append('<h3>관측량별 결과</h3><div class="scroll"><table><thead><tr>'+''.join('<th>'+v+'</th>' for v in HEAD)+'</tr></thead><tbody>')
            for r in c["rows"]:
                v = cells(r)
                out.append('<tr>'+''.join('<td>'+ESC(cell)+'</td>' for cell in v)+'</tr>')
                label = r.get("id") or r["name"]
                brief = r.get("substitution") or reason(r) or describe(c)
                out.append(f'<tr><td colspan="8" class="detail"><details><summary title="{ESC(brief)}">ⓘ {ESC(label)} · 계산 근거 · {r["comparison"]["basis"]}</summary>')
                if r.get("math"):
                    out.append('<div class="equation">'+maths[r["math"]]+'</div>')
                out.append('<p>'+ESC(brief)+'</p>')
                if r.get("math") and row_source(c):
                    out.append('<p class="source">'+ESC(row_source(c))+'</p>')
                if reason(r) and reason(r) != brief:
                    out.append('<p>'+ESC(reason(r))+'</p>')
                if r["comparison"]["basis"]=="직접 실행":
                    out.append('<p><a href="../../verification/opensees/results.json">OpenSees 원출력 · '+ESC(label)+'</a></p>')
                out.append('</details></td></tr>')
            out.append('</tbody></table></div>')
        if c.get("screen"):
            out.append(image(c["screen"],c["screenCaption"]))
        out.append('</article>')
    (REPORT/"index.html").write_text("\n".join(out+["</main></body></html>"]), "utf8")


PREAMBLE = r"""% Compile with XeLaTeX from the reports/opensees directory.
\documentclass[11pt]{article}
\usepackage[a4paper,left=16mm,right=16mm,top=15mm,bottom=17mm]{geometry}
\usepackage{fontspec,xeCJK,amsmath,graphicx,array,longtable,colortbl,xcolor,hyperref}
\IfFontExistsTF{Arial}{\setmainfont{Arial}}{}
\IfFontExistsTF{Malgun Gothic}{\setCJKmainfont{Malgun Gothic}}{\setCJKmainfont{Noto Sans CJK KR}}
\xeCJKsetup{CJKspace=true}
\definecolor{dku}{HTML}{005596}\definecolor{tint}{HTML}{EDF4F9}
\hypersetup{colorlinks=true,urlcolor=dku,linkcolor=dku,pdftitle={S-Structures OpenSees 대조 검증보고서}}
\setlength{\parindent}{0pt}\setlength{\parskip}{3pt}\setlength{\emergencystretch}{3em}
\newcolumntype{C}[1]{>{\centering\arraybackslash}m{#1}}
\newcommand{\sect}[1]{\par\medskip{\large\bfseries\color{dku}#1}\par}
\newsavebox{\eqbox}
\newcommand{\eqn}[1]{\par\noindent\sbox{\eqbox}{$\displaystyle #1$}\ifdim\wd\eqbox>\linewidth\resizebox{\linewidth}{!}{\usebox{\eqbox}}\else\usebox{\eqbox}\fi\par}
\newcommand{\fitcell}[1]{\sbox{\eqbox}{#1}\ifdim\wd\eqbox>\linewidth\resizebox{\linewidth}{!}{\usebox{\eqbox}}\else\usebox{\eqbox}\fi}
\setlength{\tabcolsep}{2pt}
\newcommand{\banner}[1]{\colorbox{dku}{\parbox{\dimexpr\linewidth-2\fboxsep}{\color{white}\Large\bfseries #1}}}
\raggedbottom\begin{document}"""


def pdf_table(head, body, widths):
    cols = "".join(r"C{\dimexpr"+f"{w:.3f}"+r"\linewidth-2\tabcolsep\relax}" for w in widths)
    def cell(value):
        match = re.fullmatch(r"([-+]?\d+\.?\d*)(?:[eE]([+-]?\d+))?(%p|%)?", str(value))
        if not match:
            return tex_text(value)
        number = float(match[1] + ("e"+match[2] if match[2] else ""))
        compact = format(number,".6g")
        if "e" in compact:
            mantissa, exponent = compact.split("e")
            compact = mantissa+r"\times10^{"+str(int(exponent))+"}"
        return r"\fitcell{$"+compact+"$"+tex_text(match[3] or "")+"}"
    top = r"\rowcolor{tint} " + " & ".join(r"\fitcell{"+tex_text(h)+"}" for h in head) + r"\\"
    return [r"{\small\renewcommand{\arraystretch}{1.4}\begin{longtable}{"+cols+"}",top,r"\endhead",
            *[" & ".join(cell(v) for v in row) + r"\\" for row in body], r"\end{longtable}}"]


def tex_report(cases, run):
    out = [PREAMBLE,r"\banner{OpenSees 대조 검증보고서}",r"\sect{S-Structures 해석 검증 · 전체 51건}",
           tex_text("S-Structures af1eadc · OpenSees "+run["version"]), r"\sect{전체 검토 현황}"]
    out += pdf_table(["판정","건수","해당 항목","범위와 사유"],
                     [[s,str(len(g)),(", ".join(c["id"] for c in g) or "—"),NOTES[s]] for s,g in groups(cases)],
                     [.135,.08,.46,.325])
    partial=[c for c in cases if c["status"] in ("부분 대조","미검증")]
    for c in partial:
        out.append(tex_text(c["id"]+" · "+describe(c))+r"\par")
    out += [r"\sect{값을 읽는 방법}",tex_text(INTRO),r"\par 쪽·표는 제공받은 KSEA 검증보고서의 관측 위치. 벤치마크 OpenSees 열은 이번 실행값, 실건물 OpenSees 열은 원문 기재값."]
    def figure(path, caption, height):
        return [r"\begin{center}\includegraphics[width=.93\linewidth,height="+height+r"mm,keepaspectratio]{"+path+r"}\\{\small "+tex_text(caption)+r"}\end{center}"]
    for c in cases:
        out += [r"\clearpage\pdfbookmark[1]{"+tex_text(c["id"]+" "+c["title"])+"}{case-"+c["id"]+"}",
                r"\banner{"+tex_text(c["id"]+" · "+c["title"])+"}",r"\textbf{"+c["status"]+"} · "+tex_text(describe(c)),
                r"\sect{원래 형상과 해석 조건}"]
        if c.get("figure"):
            out+=figure(c["figure"],c["caption"],"55")
        out += [r"\par "+tex_text(s) for s in c["conditions"]]
        if c.get("law"):
            out += [r"\sect{적용식과 유도}",r"\eqn{"+c["law"]+"}", mixed(c["derivation"],lambda x:"$"+x+"$",tex_text)]
            for url,label in c["sources"]:
                out.append(r"\par{\small "+(r"\href{\detokenize{"+url+r"}}{"+tex_text(label)+"}" if url else tex_text(label))+"}")
        if c["rows"]:
            out += [r"\sect{관측량별 결과}"] + pdf_table(HEAD,[cells(r) for r in c["rows"]],[.205,.18,.115,.115,.12,.095,.09,.08])
        seen = set()
        for r in c["rows"]:
            if r.get("math"):
                out += [r"\par\medskip\textbf{"+tex_text(r["id"]+" · "+r["name"])+"}",r"\eqn{"+r["math"]+"}",
                        r"{\small "+tex_text(row_source(c))+"}"]
            txt=reason(r)
            if txt and txt not in seen:
                out += [r"\par\textbf{보류 근거} · "+tex_text(txt)]
                seen.add(txt)
        if c.get("steps"):
            out += [r"\sect{SP1 하중 단계별 변위 분해}",tex_text("단위 kip, in. 마지막 열은 참조 총변위 대비 S-Structures 오차(%).")]
            out += pdf_table(["단계","하중","탄성","힌지 기여","참조 합계","S-Structures","오차 (%)"],
                             [[str(s["step"]),numeric(s["baseShear"]),numeric(s["elasticDisplacement"]),
                               numeric(s["expectedDisplacement"]-s["elasticDisplacement"]),numeric(s["expectedDisplacement"]),
                               numeric(s["controlDisplacement"]),numeric(s["errorPct"])] for s in c["steps"]],
                             [.07,.1,.16,.15,.18,.18,.16])
        if c.get("screen"):
            out += figure(c["screen"],c["screenCaption"],"74")
    (REPORT/"report.tex").write_text("\n".join(out+[r"\end{document}"]), "utf8")


if __name__ == "__main__":
    cases, run = data()
    html_report(cases, run, mathml(cases))
    tex_report(cases, run)
    print(dict(collections.Counter(c["status"] for c in cases)))
