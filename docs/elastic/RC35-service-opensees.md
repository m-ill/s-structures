# RC35 중력 사용하중의 지점 반력 검산

R35에 선언된 중력 사용하중 3개 조합을 [OpenSees 3.8.0](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-service-opensees.py)으로 다시 풀었다. [검산 결과](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/service-opensees-R35.json)의 1차와 직접 2차 반력 각 108성분이 앱 계산과 일치했다. 이 검산은 고정 지점의 상부 골조 반력까지만 다룬다. 실제 지반의 지내력·침하·기초 안전성과 설계 전용은 승인하지 않는다.

|조합|하중계수|6지점 Rz 합계, 두 해석 공통 (kN)|직접 2차 N000 Rz (kN)|직접 2차 N001 Rz (kN)|
|---|---|---:|---:|---:|
|D-ONLY|D|1743.544296|253.992512|363.787124|
|SLS-DL|D + L|1923.544296|290.134828|399.453868|
|SLS-G|D + L + S|1959.544296|294.753944|408.215661|

D·L·S는 각각 고정·활·적설하중이다. 위 표의 계수는 모두 1이고 편심은 0이다. 기초판 상단의 기둥 중심에서 기초가 골조에 가하는 전역 반력 [Rx, Ry, Rz, Mx, My, Mz]를 대조했다. +Z가 위쪽이며 기초에 작용하는 힘과 모멘트는 반대 부호다. [기둥 국부축과 지점 부호](RC35-support.md)를 적용했다.

기둥 하단의 D 절점하중은 24 × 0.675² × 3.6 / 2 = 19.683 kN이다. 고정점마다 이 하중이 하나씩 있고 자동 자중은 꺼져 있다. OpenSees의 절점 반력 Rz에서 하단 기둥 압축력을 빼면 이 값이 남는다. 절점 반력에는 자중을 다시 더하지 않았다. 기초판 자중과 지반면으로 옮길 때 생기는 모멘트는 별도 검토 대상이다.

## 계산과 허용차

기존 [R35 원본 검증](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-sway.py)과 [8분할 해석](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc34-opensees.py)을 이용했다. 원본 모델만 읽어 6회 해석을 마친 뒤 앱 결과를 열었다. Newton 변위증분 허용치 10⁻¹³, 최대 30회 조건에서 매 조합 1차 2회, 직접 2차 3회에 수렴했다. 직접해 모멘트 평형에는 기둥별 P × (−Δy, Δx, 0)을 포함했다.

|해석|힘 최대 절대차 (kN)|모멘트 최대 절대차 (kN·m)|
|---|---:|---:|
|1차|4.832 × 10⁻¹³|2.309 × 10⁻¹⁴|
|직접 2차|4.547 × 10⁻¹³|4.796 × 10⁻¹⁴|

단위별 절대차 한도는 반력 비교 10⁻⁸, 평형 잔차 10⁻⁷, 하단 반자중 10⁻¹⁰ kN이다. 모두 계산 대조용이다. OpenSees의 전체 평형 잔차는 힘 9.02 × 10⁻¹⁴ kN, 모멘트 7.27 × 10⁻¹³ kN·m 미만이었다. 조합 누락·중복, 부호 반전, 반자중 누락·중복 등 22개 변조 시험을 모두 검출했다.

## 재현

저장소 루트에서 Node.js 24와 OpenSeesPy 3.8.0.0이 있는 Python 3.12로 실행한다. 새 폴더를 사용한다.

```powershell
$work = 'tmp/rc35-service-replay'
New-Item -ItemType Directory -Path $work -ErrorAction Stop
$env:OMP_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = '1'
node --no-maglev tools/elastic/rc35-length-compare.mjs book R35 "$work/test-book.json"
node --no-maglev tools/elastic/rc35-service.mjs reactions "$work/reactions-R35.json"
python -B tools/elastic/rc35-service-opensees.py --book "$work/test-book.json" --app "$work/reactions-R35.json" --check verification/evidence/rc35/service-opensees-R35.json --test
```

새 결과 파일을 만들 때는 `--check`와 그 경로를 `--report "$work/opensees-R35.json"`으로 바꾼다. 기존 파일을 덮어쓰지 않는다.
