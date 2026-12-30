# RC35 횡변위와 단부력의 OpenSees 대조

공개 3층 예제에서 층전단력과 횡변위, 기둥의 양단 모멘트를 추적한다. 입력은 [상세 후보·S40·C675](RC34.md)와 [R35](../../src/design/rc31/rc35Models.js)까지 4개 모델이다. 모델마다 기존 18개 강도조합, 지진 작용점 편심 16개, [추가 66개](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/additional.json)를 각각 독립 해석했다. 추가분은 중심 재하 42개와 편심 재하 24개다. 이 예제에서 사용하지 않은 작용과 현장 경계조건은 별도 검토 대상이다.

**모델마다 600개 층·방향·조합 중 264개에서 층 안정성 지수 Q를 계산했다.** 나머지 336개의 방향별 층전단력은 0이다. 그중 120개에서는 편심하중이 바닥을 회전시켜 해당 방향의 모서리가 움직였다. Q를 구할 수 없을 때는 횡구속 가정을 자동 채택하지 않는다.

## 횡구속의 두 가지 근거

[KDS 14 20 20 4.4.5](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2020%3A2022-01-13)의 기둥 단부 증가량 검사와 층별 안정성 지수 검사를 분리했다. 단부는 같은 조합·기둥·축·위치의 1차와 직접 2차 모멘트 크기를 대조한다. 층별 Q에서 횡력에 의한 변위와 중력에 의한 변위를 구분했다. [조문 4.4.5 및 4.4.7 참고](https://viewer.kds-hub.com/doc/KDS%2014%2020%2020)

| 모델 | 정의된 Q 최대 | 기둥 자중을 분포시킨 하단 가정 Q 최대 | 5% 초과 기둥 단부 | 그중 무전단 방향 | 두 분해의 최대 차이 kN·m |
| --- | ---: | ---: | ---: | ---: | ---: |
| 상세 후보 | 0.003750 | 0.004074 | 46 | 40 | 0.253852 |
| S40 | 0.003877 | 0.004210 | 28 | 16 | 0.257674 |
| C675 | 0.003795 | 0.004132 | 8 | 8 | 0.248979 |
| R35 | 0.003741 | 0.004072 | 8 | 8 | 0.251047 |

각 모델에서 비교한 기둥 단부는 100조합 × 18기둥 × 2축 × 2단부 = 7,200개다. 같은 층의 5% 초과 수와 Q의 적용성을 따로 기록했다. 횡력이 있는 방향에서 작은 Q가 관측돼도 다른 방향이나 하중조합의 횡구속 여부는 별도로 판단해야 한다.

### 층전단력과 축력

- 전역 X·Y의 `Vu`는 층 상단 바로 아래 절단면 위에 작용하는 수평력의 부호 있는 합이다. `sumPu`는 그 층 기둥 6개의 압축 축력을 합한 값이다. 기둥 단부력과 상부에 작용하는 외력의 연직·수평 합과 바닥 중심에 대한 비틀림 모멘트를 대조했다.
- 앱의 [하중 생성기](../../src/design/rc31/profile.js)는 각 기둥 자중의 절반씩을 두 절점에 놓는다. 모델에서 각 기둥의 상하단 축력은 같다. 최하단 고정점의 기둥 하중은 기초 반력에 포함하며 1층 절단면 상부에는 더하지 않는다.
- `sumPuTop`과 `sumPuBottom`은 해당 층 기둥 자중의 연속 분포를 가정한 민감도다. 자중의 계수값 W는 각 기둥의 24 kN/m³ × 단면적 × 높이 × D 계수를 합산했다. 두 추정치는 각각 `sumPu − W/2`와 `sumPu + W/2`다. 기존 절점하중에 W를 중복 적용하지 않는다.
- `delta0`는 횡력만 작용시킨 1차해에서 같은 수직선 상하 절점의 상대변위 절댓값을 구해 6곳 중 최댓값을 썼다. 이는 본 검산의 보수적인 위치 선택이다. `delta0Center`와 `delta0Rotation`은 바닥 중앙의 부호 있는 변위차와 Z축 회전차다. 전역 X방향은 ΔX − Δθ·y, Y방향은 ΔY + Δθ·x로 모서리 이동량을 복원했다. x, y의 원점은 평면 중심이다.
- `Q = delta0 × sumPu / (|Vu| × 층고)`와 중심 기준 `Qcenter`를 함께 계산했다. `Vu = 0`이면 Q와 Q를 사용한 확대계수 `deltaS`를 모두 `null`로 유지한다. Q 방식의 확대계수가 1.5를 넘을 때도 이 식을 적용하지 않는다. 별도 유효길이·임계하중 산정은 [유효길이 검산](RC35-length.md)에서 다룬다.

예를 들어 상세 후보 `MIN-EY-P`, 편심 −5%, 2층 X방향의 전단력은 0 kN이다. 지진력으로 인한 중심 이동은 수치 오차 범위였지만 회전차 −0.000019569 rad 때문에 양 모서리에서는 −0.06653 mm와 +0.06653 mm가 나왔다.

### 두 가지 모멘트 분해

4.4.7의 확대 전 성분을 검산하기 위해 같은 골조의 1차해를 두 방법으로 분리했다.

1. 각 바닥에서 X·Y 평행이동과 Z축 회전을 억제한 `locked`를 구했다. 각 절점의 연직 변위 및 X·Y축 회전은 자유다. 다음으로 본래의 강체판 골조에 구속 반력의 반대를 작용시켜 `sway`를 직접 풀었다. 바닥에 걸리는 회전 반력은 그 층의 수평력쌍으로 바꿔 합력과 모멘트를 대조했다. `locked + sway`를 전체 1차해와 비교했다.
2. 중력하중만 가한 `gravity`와 횡하중만 가한 `lateral`의 합도 전체 1차해와 비교했다. 두 해는 각각 실제 하중계수를 사용했다.

각 모델에서 두 방법의 횡변위 성분 모멘트 차이가 0.000001 kN·m를 넘는 기둥 단부는 1,368개였다. 상세 후보의 중력조합 `ULS-G2`에서 C311 상단의 My는 −0.022051 kN·m다. 첫 방법은 −0.275903 + 0.253852 kN·m로, 둘째 방법은 −0.022051 + 0 kN·m로 분리된다. 편재된 활하중으로 골조가 횡이동하므로 하중 이름만으로 구속 성분을 확정할 수 없다. 직접 2차해에는 중첩을 사용하지 않았다.

## 전체 부재의 위치별 1.4배 검사

[직접 2차 대조](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-sway-stations.py)는 각 부재를 8개 요소로 나눈 상태에서 두 해석의 같은 위치·축에 대해 4.4.2의 1.4배 한계를 검사한다. [RC34의 위치별 검사](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc34-opensees.py)와 같은 수치 허용량을 썼다. 허용량은 10⁻⁹ kN·m와 두 모멘트 중 더 큰 절댓값의 10⁻⁹배를 합한 값이다. 각 구간의 단부력과 등분포 하중으로 얻은 모멘트 다항식의 근, 도함수의 근, 구간 경계를 사용했다.

| 모델 | 위치별 NG 부재·조합 / 3,900 | 초과 구간 | 1차 영점 포함 | 기둥 단부 초과 | 보 단부 초과 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 상세 후보 | 3,872 | 6,568 | 6,556 | 12 | 0 |
| S40 | 3,872 | 6,578 | 6,574 | 0 | 4 |
| C675 | 3,868 | 6,570 | 6,566 | 0 | 4 |
| R35 | 3,868 | 6,574 | 6,574 | 0 | 0 |

18개 원 강도조합에서 네 모델 모두 위치별 초과는 692건이다. 표의 전체 100개에 이 18개가 포함된다. 두 주축의 정·부호별 부재 최대값을 각각 대조하면 초과는 0건이다. 위치별 초과 판정을 그대로 보존했다.

- 상세 후보에서 실제 기둥 단부가 한계를 넘는 경우는 기존 편심 8개와 추가 편심 4개다. 추가분은 C202·C212 상단 Y방향으로, 최대 비가 약 1.86734였다.
- S40에서 `K5_D1.2_EX_L_S0.2` 및 반대 방향 조합의 ±5% 편심으로 BY201·BY211 시작단 Mz가 한계를 넘었다. 최댓값의 비교는 0.0006111 → 0.0059609 kN·m다.
- C675에서 `K3_D1.2_S1.6_WY0.5`의 BY100·BY110 시작단, 반대 방향 조합의 BY101·BY111 끝단 Mz가 약 0.014295 → 0.029982 kN·m로 증가했다. 기둥의 단부 초과만 해소한 대안을 자동 채택하지 않는다.
- R35의 기둥과 보는 단부 1.4배 초과가 없다. 5% 증가는 X방향 지진력의 양·음 중심재하에서 C101·C111·C301·C311의 Y방향 하단 My 8개가 한계를 넘었다. 해당 층의 Y방향 전단력은 0이다. 부재 내부에서는 기둥 1,768건, 보 2,100건에 1차 모멘트 영점을 포함하는 초과 구간이 남았다.

### 연속해와의 차이

[OpenSees 8분할과 연속해의 교차검사](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-sway-continuum.py)는 [독립 연속해](RC35-length.md)의 각 단부와 초과 구간을 조합·편심·부재·축·위치 순서로 대조한다. 네 모델의 단부 62,400개와 초과 구간 26,290개에서 1.4배 판정 및 영점·단부 포함 분류가 모두 일치했다. 1차와 2차 단부 차이는 각각 5.12 × 10⁻¹² kN·m, 2.24 × 10⁻⁷ kN·m 이하였다. 초과 구간의 경계 위치 차이는 0.00545 mm 이하, 최대 초과량의 차이는 0.000102 kN·m 이하였다.

서로 다른 보간법의 대조에 사용한 경계 위치 허용량은 0.05 mm, 초과량 허용량은 0.001 kN·m다. 이 두 값은 해석 수치의 대조에만 쓰며 1.4배 판정에 쓰는 허용량은 유지했다.

## 기둥 확대모멘트가 보와 기둥 축력에 미치는 영향

[4.4.7(5)의 계산 가정](RC35-basis.md)에 따라 구속 보가 받는 추가 작용을 추적했다. [앱](../../src/design/rc31/rc35Transfer.js)과 [독립 OpenSees 검산](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-sway-transfer.py)에서 아래 절차를 사용했다.

1. 8분할 1차해에서 횡이동 성분 Ms를 분리했다. [유효길이 검산](RC35-length.md)에서 계산한 k와 순길이 lu를 받아 식 (4.4-8)의 0.4 Ec Ig, βds = 0을 가정해 각 층·방향의 ΣPc를 다시 구했다. 이 예제는 별도 지속 수평하중이 없다는 전제다. 층 기둥의 축력은 OpenSees에서 구했다. `δs = 1/(1 − ΣPu/(0.75 ΣPc))`를 앱과 유효길이 검산 양쪽에 대조했다. 이 검산에서는 Q에 따른 확대계수를 혼용하지 않는다.
2. 기둥의 양 단부에 부호가 있는 증분 `(δs − 1) Ms`와 평형 전단력을 정했다. 절점에 이 작용의 반대를 가했다. 상·하부 기둥이 만나는 절점에서는 각 층의 증분을 합했다.
3. OpenSees의 별도 선형 골조에서 18개 기둥의 축강성을 [트러스](https://openseespydoc.readthedocs.io/en/latest/src/trussEle.html)로 두고 21개 보의 휨·전단·비틀림은 Timoshenko 보로 구현했다. 기둥 휨모멘트 증분을 미리 지정했으므로 기둥 휨강성을 추가하지 않았다. 층별 수평이동과 Z축 회전을 억제해 연직 변위와 X·Y축 회전만 풀었다. 18절점 × 3 = [자유도 54개](https://openseespydoc.readthedocs.io/en/latest/src/systemSize.html)를 확인했다.
4. 보의 단부력과 기둥의 축력 변화를 구해 원래 1차 단부력에 더했다. 이 보조계에 직접 2차 증분이나 별도 기둥 중앙부 확대를 더하지 않았다. `base`는 지점 6곳의 반력을 성분별로 합한 값이다. `extra.rz`는 각 층 첫 절점 N100·N200·N300 기준의 비틀림 반력이다. 층 구속 반력을 보존하고 원점에 대한 전체 평형을 별도로 확인했다.

네 모델에서 총 400조합의 단부력 증분과 최종값을 각각 187,200성분씩 대조했다. 기둥 축력 7,200개와 확대계수 2,400개도 대조했다. 다음은 최대 절대차의 상한이다.

| 비교 대상 | 힘 kN | 모멘트 kN·m |
| --- | ---: | ---: |
| 기둥과 보의 증분 | 1.91 × 10⁻¹⁴ | 4.92 × 10⁻¹⁴ |
| 기둥과 보의 최종 단부력 | 1.98 × 10⁻¹¹ | 4.24 × 10⁻¹² |
| 기초 및 층 구속 반력 | 8.84 × 10⁻¹⁴ | 3.64 × 10⁻¹³ |

확대계수 최대 절대차는 2.23 × 10⁻¹⁶ 이하였다. 보의 최대 휨모멘트 증분 크기는 상세 후보 0.430769, S40 0.437199, C675 0.416654, R35 0.407713 kN·m였다. 별도 선형 골조로 증분 분배와 평형을 재현했다. 실제 접합부의 강성, 강체판에 필요한 추가 작용의 전달 경로, 비횡구속 가정 및 임계하중 모델의 채택은 별도 판단 대상이다.

## 대조 범위와 재현

[OpenSees의 강체판](https://opensees.github.io/OpenSeesDocumentation/user/manual/model/mp_constraint/rigidDiaphragm.html)과 [3차원 Timoshenko 보 요소 소스](https://github.com/OpenSees/OpenSees/blob/master/SRC/element/elasticBeamColumn/ElasticTimoshenkoBeam3d.cpp)를 기준으로 OpenSeesPy 3.8.0.0에서 실행했다. 2차해는 요소의 `-geomNonlinear`를 명시했다. 구속 해석에서는 원래의 강체판 다점구속을 모두 제거하고 [단점 구속](https://openseespydoc.readthedocs.io/en/latest/src/fix.html)을 적용했다. 앱의 강성행렬을 OpenSees에 전달하지 않았다.

RC34의 상세 후보·S40·C675 모델마다 34개 기준 조합에 대해 기존 앱이 사용한 4·6·8분할 결과를 대조했다. 직전 1차해와 직접법의 기둥 단부 모멘트 차이는 앱과 OpenSees 사이에서 최대 6.73 × 10⁻¹⁰ kN·m 이하였다. 별도로 8분할 고정으로 다시 풀었을 때, 기존 분할 대비 직접법 기둥 단부 모멘트 차이는 최대 7.62 × 10⁻⁷ kN·m 이하였다. 세 모델에서 5%와 1.4배 기둥 단부 판정은 모두 유지됐다. 원래 18개는 전체 1차·2차 단부력과 변위, 층 지수까지 대조했다. 편심 16개의 기존 앱 기록에는 1차해 전체 변위장이 없어 1차 반력과 1.4배 검사에 사용한 1차 단부 모멘트, 2차 전체 응답을 대조했다.

`stories`의 키는 `comboId, offset, story, direction`이다. `columns`는 여기에 `memberId`와 `axis`를 더한다. 기둥 X방향은 국부 Mz, Y방향은 국부 My다. 0부터 시작하는 국부 단부력 벡터 f에 대해 i·j단의 압축 양수 P는 `[f[0], -f[6]]`, Mz는 `[-f[5], f[11]]`, My는 `[f[4], -f[10]]`이다. `directBase`는 직접법과 분할 수가 같은 1차해이고 `first`는 별도 1차 경로의 해다. `*-stations.json`의 `rows`는 `comboId, offset, memberId, axis`로 조회한다. 초과한 단부의 `actions`는 `[N, Vy, Vz, T, My, Mz]`다. 여기서 N은 인장이 양수이므로 압축 양수 P와 부호가 반대다.

### 4개 모델 고정 8분할

Python 3.12에 OpenSeesPy 3.8.0.0과 [유효길이 검산](RC35-length.md)에 쓰는 NumPy·SciPy가 준비된 환경에서 PowerShell로 실행한다. 공개 모델로 입력을 생성하기 때문에 별도의 대형 해석 파일은 필요하지 않다. 아래 스크립트는 새 출력 폴더를 사용한다.

```powershell
$work = 'tmp/rc35-replay'
$tool = 'tools/elastic'
$extra = 'verification/evidence/rc35/additional.json'
New-Item -ItemType Directory -Path $work -ErrorAction Stop
foreach ($k in 'detail','S40','C675','R35') {
    $fit = "$work/book-$k"
    New-Item -ItemType Directory -Path $fit -ErrorAction Stop
    $book = if ($k -eq 'detail') { "$fit/detail-book.json" } else { "$fit/test-book.json" }
    node --no-maglev "$tool/rc35-length-compare.mjs" book $k $book
    $base = @('--run', $fit, '--trial', $k)
    $out = "$work/$k"
    python -B "$tool/rc35-sway.py" @base --uniform8 --report "$out-8.json" --summary "$out-8-summary.json"
    python -B "$tool/rc35-sway.py" @base --additional $extra --report "$out-additional.json" --summary "$out-additional-summary.json"
    python -B "$tool/rc35-sway-stations.py" @base --additional $extra --report "$out-stations.json" --summary "$out-stations-summary.json"
    python -B "$tool/rc35-length.py" --book $book --trial $k --extended --report "$out-all.json" --intervals "$out-all.csv"
    python -B "$tool/rc35-sway-continuum.py" --stations "$out-stations.json" --length "$out-all.json" --intervals "$out-all.csv" --report "$out-continuum.json"
    node --no-maglev "$tool/rc35-transfer.mjs" $k "$out-app.json"
    python -B "$tool/rc35-sway-transfer.py" @base --additional $extra --length "$out-all.json" --input "$out-app.json" --report "$out-full-transfer.json"
}
python -B "$tool/rc35-sway-tests.py" --folder $work --additional $extra --engine "$work/book-detail" --uniform --stations --transfer "$work/detail-app.json" "$work/detail-all.json" --compact "$work/verified.json"
```

`--transfer` 시험은 상세 후보의 편심 재하에서 확대계수 1일 때의 영응답, 두 층·방향별 단독 증분과 동시 증분의 중첩, 상반작용을 확인한다. 중복 조합이나 축, 잘못된 힘의 부호, 변조된 축력·확대계수 및 반력 기준점도 거부하는지 확인한다.

추가 조합 입력 JSON은 `comboId, offset, factors`를 갖는 배열이다. 양의 D 계수와 단일 횡하중 패턴까지 허용하며 편심은 예제 지진력에 대해 ±0.05를 허용한다. `--additional`은 원 34개를 변경하지 않고 별도로 계산한다. 임의의 조합에 대한 일반 설계 검증 기능은 제공하지 않는다. 기존 네 모델 외의 물리적 시험안은 다른 이름과 `--variant-sha256`으로 원본 해시를 명시하고, 같은 고정 골조의 `rc34-column-study-v1` Book을 별도 검산한다. 위 네 모델 요약에 합산하지 않는다.

[공개 요약](https://github.com/m-ill/s-structures/tree/main/verification/evidence/rc35)에서 `transfer-모델명.json`은 위 명령의 `*-full-transfer.json`, `continuum-모델명.json`은 `*-continuum.json`에 해당한다. 예를 들어 R35의 [접합부 증분](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/transfer-R35.json)과 [연속해 대조](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/continuum-R35.json)를 확인할 수 있다.

### 앱과 OpenSees의 100조합 대조

[앱 재계산 도구](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-opensees-compare.mjs)는 8분할 해석 결과를 `-8.json`, `-additional.json`, `-stations.json`과 대조한다. 조합·편심과 입력 모델 해시를 먼저 확인하므로 각 파일의 행 순서는 달라도 된다. 바닥 구속을 해제할 때 앱의 첫 절점 기준 모멘트를 6개 기둥의 기하 중심으로 옮긴다. 첫 절점에서 중심까지 거리를 Δx, Δy라 하면 중심 기준 모멘트는 Mz − Δx·Fy + Δy·Fx다.

네 모델에서 기둥 단부 28,800개에 대해 `first`, `directBase`, `direct`, `locked`, `sway`, `gravity`, `lateral`의 축력과 모멘트를 확인했다. 보를 합친 단부 62,400쌍과 초과 구간 26,290개의 분류가 일치했다. 단부 모멘트 차이는 8.36 × 10⁻¹¹ kN·m, 구간 경계 차이는 4.48 × 10⁻¹¹ m 이하였다. Q와 식 (4.4-13)의 δs 차이는 2.23 × 10⁻¹⁶ 이하였다. 식 (4.4-14)는 `-full-transfer.json`의 54자유도 검산 경로를 사용해 재생성한 입력 해시, 조합 수, 축력과 확대계수 대조 수, 기둥·보 증분과 최종값의 대조 수 및 최대 증분의 부호까지 확인했다.

같은 8분할 해의 계산 오차만 허용한다. 힘·모멘트·구간 위치의 절대 허용차는 각각 10⁻⁷ kN, 10⁻⁷ kN·m, 10⁻⁷ m다. 층간 변위와 회전은 10⁻¹⁰ m, 10⁻¹⁰ rad, Q와 δs(Q)는 10⁻¹¹이다. 기준은 앞선 RC34 대조와 바닥 구속 평형의 수치 오차 범위 안에서 정했다. Q 계산 가능 여부와 5%·1.4배 판정, 구간별 영점·단부 포함 여부는 모두 일치해야 한다.

위에서 만든 `$work` 폴더를 사용해 아래 명령을 실행한다. `compare`는 새 요약을 기록한다. `check`는 [공개 요약](https://github.com/m-ill/s-structures/tree/main/verification/evidence/rc35)의 조합별 집계와 식별 해시, 전송 입력의 바이트 해시를 확인한다. `test`는 모델·축 중복, 하중계수, 부호, Q 미정, 구간 경계, 증분 변조 등을 포함한 17개 부정시험을 수행한다.

```powershell
$compare = "$tool/rc35-opensees-compare.mjs"
foreach ($k in 'detail','S40','C675','R35') {
    node --no-maglev $compare compare $k $work "$work/opensees-$k.json"
    node --no-maglev $compare check $k $work "verification/evidence/rc35/opensees-$k.json"
    node --no-maglev $compare test $k $work
}
```

### RC34의 기존 분할 수 대조

[RC31 예제](RC31.md)의 `RUN`과 [RC34 추가 시험](RC34.md)의 3개 모델을 사용한다. 새 경로를 지정하며 이미 생성했던 모델·편심 결과는 해당 경로를 지정해 재사용할 수 있다. 앞의 4개 모델 고정 8분할 결과를 같은 `$work`에 둔다.

```powershell
$run = 'RUN'
foreach ($k in 'detail','S40','C675') {
    if ($k -eq 'detail') {
        $fit = $run
        $book = "$run/detail-book.json"
    } else {
        $fit = "$work/fit$k"
        node --no-maglev "$tool/rc34-restraint-trial.mjs" $run $k $fit 1
        $book = "$fit/test-book.json"
    }
    $off = "$work/offset-$k"
    node --no-maglev "$tool/rc34-offset-trial.mjs" $book $off 1
    python -B "$tool/rc35-sway.py" --run $fit --trial $k --offsets $off --report "$work/$k.json" --summary "$work/$k-summary.json"
}
python -B "$tool/rc35-sway-tests.py" --folder $work --additional $extra --engine $run --stations --compact "$work/verified-rc34.json"
```

전체 원자료와 검산 스크립트는 별도 재현용이다. 기기나 해석 환경의 반올림 차이로 오차 허용량을 만족해도 원자료 해시는 달라질 수 있다. 검산 성공은 수치 재현을 확인한 것이며 최종 횡구속 조건이나 설계 적합성을 승인하지 않는다.
