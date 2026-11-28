# OpenSees 대조 검증

[S-Structures 검증보고서](../../reports/opensees/index.html) · [PDF](../../reports/opensees/report.pdf)

- 비교 입력은 `models/`, `plate-inputs.json` 및 실행기의 단위·경계조건 정의에 수록한다.
- `results.json`에는 OpenSees 엔진 버전, 관측량별 원출력, SP1의 하중 단계, 판 요소망 42조건의 중앙 처짐과 계수를 저장한다.
- S-Structures 계산 기록은 `af1eadcc80d98b4e72a260dd2d56e50ddff67384` 검증본이다. 원문 표의 관측 위치와 원자료 유효자리를 `reports/opensees/cases.json`에 보존했다.
- 원문 PDF의 SHA-256은 `fa92ed823f698dc36ab142f9ed13b7139eb815c19ff712bc3e8c4f163b45cc6f`이다. 건물 사례의 OpenSees 값은 원문에 기재된 값이다.
- PLATE의 48분할 결과는 SB5·SB6 최종망과 중복된다. 벤치마크 행과 망별 조건은 따로 집계한다.
- SB3와 SB2는 OpenSees 평면응력 사각요소, P3S2는 강화 변형률 사각요소, 판은 ShellMITC4로 대조한다. SB7은 분담길이에 따른 절점 지반스프링, PD1은 PDelta 좌표변환을 사용한다. SH1은 단축 골격곡선과 제하에 HystereticSM을 적용한다.

## 재생성

저장소 루트에서 OpenSeesPy가 설치된 Python 3.12로 실행한다. 기록된 Windows 실행 엔진은 3.8.0이다. HTML 수식 생성에는 Pandoc, PDF에는 XeLaTeX와 맑은 고딕 또는 Noto Sans CJK KR이 필요하다.

```sh
python verification/opensees/run.py
python verification/opensees/build_report.py
cd reports/opensees
xelatex -no-shell-escape report.tex
xelatex -no-shell-escape report.tex
```
