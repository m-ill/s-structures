# RC35 기둥 하단과 독립기초 검산

이 자료는 3층 예제 4개를 고정단으로 해석한 결과다. 원래 18조합, 지진 편심 16조합, [추가 하중 66조합](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/additional.json)의 각 고정점에서 한 번에 얻은 6성분을 사용했다. 원래 기초판은 3,178 × 3,178 × 585 mm, 기둥 6개, 기초 사이 15쌍이다. 현장 지반자료가 없어 지내력·침하·부등침하와 활동·전도 안전율은 확정하지 않았다. 실제 설계, 제작, 시공을 승인하지 않는다. [기준의 적용 범위](RC35-basis.md)와 [OpenSees 해석 조건](RC35-sway.md)을 함께 참조한다.

## 작용점과 부호

[반력 검산](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-support.mjs)은 기초가 골조에 가하는 전역 반력 `[Rx,Ry,Rz,Mx,My,Mz]`를 기초판 상단 기둥 중심에서 기록한다. 단위는 kN 및 kN·m이고 +Z가 위쪽이다. 골조가 기초에 가하는 힘과 모멘트의 부호는 반대다. 이 예제에서 상향 기둥의 국부 x, y, z축은 각각 전역 Z, X, Y축이므로 하단 6성분 벡터를 0부터 세어 1, 2, 0, 4, 5, 3 순서로 읽는다.

- 입력 모델은 기둥 자중을 양단 절점에 절반씩 둔다. 고정점에 직접 재하된 `D × 24 × A × H / 2`를 절점하중 기록과 대조하고, 하단 부재 압축력에 한 번만 더해 Rz를 얻는다. 기둥 단면적 A는 m², 높이 H는 m이다.
- 전체 외력은 절점하중과 각 보 등분포하중의 합력으로 적산한다. 직접 2차해의 모멘트 평형은 각 기둥의 압축축력과 횡변위차에 의한 `P × (−Δy, Δx, 0)`를 포함한다. 주 확대법은 원래 1차 반력에 [별도 전달계](../../src/design/rc31/rc35Transfer.js)의 증분을 더하고 층별 구속력과 모멘트까지 평형을 맞춘다. 확대 증분 자체에는 반 자중을 추가하지 않는다.
- 지반면으로 옮길 때 [기초 하중 집계](../../src/design/foundation/footingLoadLedger.js)와 같은 기준을 썼다. 판 두께 h, 기초 중심 대비 기둥 위치 x·y라면 `Mx' = Mx − h·Ry + y·Rz`, `My' = My + h·Rx − x·Rz`, `Mz' = Mz + x·Ry − y·Rx`이다. N에는 판 자중 `D × 2.4 × 9.80665 × h × B × L`을 더한다. 판 자중의 작용점은 기초 중심에 남는다.
- 전면 접촉을 가정한 모서리 최저압은 `[N − 6(|My'|/B + |Mx'|/L)]/(B·L)`이다. 음수이면 [압축전용 접촉계산](../../src/design/foundation/compressionContact.js)으로 다시 풀고 [삼각형 적분](../../src/design/rc31/rc34Pressure.js)으로 수직력과 두 모멘트를 대조한다. 이 가정에는 지반의 인장 저항이 없다. 전단·비틀림을 지반이 감당하는지는 별도 검토가 필요하다.

## 독립 대조와 원래 기초의 접촉

OpenSees 3.8.0에서 8분할 1차해, 직접 2차해, 층 이동을 구속했다가 푼 1차해와 54자유도 전달계의 고정점 반력을 직접 읽었다. 기둥별 유효길이, 임계축력과 축력은 [SciPy 검산](RC35-length.md)과 대조했다. 모델별로 100 × 6 × 6 = 3,600성분을 1차, 직접 2차, 전달 증분, 1차와 증분의 합에서 대조했다. 네 번째 값은 앞선 값의 합이다. 합산 검산을 포함한 57,600성분에서 최대 절대차는 힘 6.15×10⁻¹¹ kN, 모멘트 8.36×10⁻¹¹ kN·m 이내였다. 계산 대조 한도는 각각 10⁻⁷이며 공학적 허용오차로 쓰지 않는다.

각 칸은 600건 중 부분 접촉 건수와 전면 접촉식의 최저압(kPa)이다. 마지막 열은 주 확대법의 압축전용 최소 접촉면적비다.

| 모델 | 1차 | 직접 2차 | 주 확대법 | 접촉면적비 |
| --- | ---: | ---: | ---: | ---: |
| [상세](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/support-detail.json) | 8 / −1.2034 | 8 / −1.2716 | 8 / −1.3541 | 99.6915% |
| [S40](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/support-S40.json) | 8 / −1.5028 | 8 / −1.5736 | 8 / −1.6597 | 99.5413% |
| [C675](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/support-C675.json) | 8 / −1.9993 | 8 / −2.0695 | 12 / −2.1536 | 99.2553% |
| [R35](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/support-R35.json) | 8 / −1.9736 | 8 / −2.0433 | 8 / −2.1278 | 99.2723% |

R35의 부분 접촉은 모두 `MIN-EX` 또는 `MIN-EY`의 ±5% 편심에서 나왔다. 주 확대법에서 Rz는 151.441~549.383 kN, 최대 수평합력 54.557 kN, 최대 굽힘합모멘트 137.935 kN·m이다. 각각의 최대를 합친 가상 반력을 사용하지 않았다. 최대 총압 103.5275 kPa는 강도조합 결과이므로 사용하중 허용지내력과 직접 비교하지 않는다.

## 기초판 너비와 배근의 영향

200 mm는 이 예제의 `footprintClearance` 입력값이다. 원래 최소 이격은 222 mm다. 중심 간격은 전역 X방향 4,600 mm, Y방향 3,400 mm다. 주 확대법에서는 명목 이격을 만족하는 최대 정사각형 3,200 mm에서도 전면식 최저압이 −1.7271 kPa다. Y방향 길이 3,178 mm를 유지하며 X방향 너비만 1 mm 단위로 늘렸을 때 최저압이 처음 양수가 되는 너비는 3,629 mm다. 각 축에서 불리한 방향으로 10 mm 이동시키면 3,745 mm다. 이 경계는 해당 모델의 수직 접촉만 설명한다.

[기초판 상세 대조](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-footings.mjs)는 R35 반력만 사용한다. Y방향 길이 3,178 mm, 두께 585 mm, 피복 90 mm, 기둥근 매입 400 mm를 유지했다. 바닥을 넓히더라도 상부 골조의 기초 상단은 계속 고정된다는 가정이다. 이전 모델의 확폭안 계산 결과는 가져오지 않는다.

| R35 기초판 X방향 폭 | 직접해 최저압(kPa) | 주 확대법 최저압(kPa) | 배근 검토 |
| --- | ---: | ---: | --- |
| 3,178 mm | −2.04334 | −2.12775 | 원배근, 일부 부분 접촉 |
| 3,650 mm | 0.15884 | 0.08586 | 기존 간격 등분포, 중앙대 분포 NG 및 주근 간섭 |
| 3,750 mm | 0.54369 | 0.47274 | 기존 간격 등분포, 중앙대 분포 NG |
| 3,775 mm | 0.63623 | 0.56578 | 상하부 중앙대 배근 비교 |
| 3,775 mm, 축당 ±10 mm | 0.19039 | 0.12021 | 네 모서리 재생성 및 고정 철근망 위치 비교 |

- 3,650 mm와 3,750 mm는 원래 철근의 지름과 지정 간격을 유지하고 폭만 바꾼 비교다. 폭 3,750 mm에서 분포 검사기가 처음 검출한 하부 검토비는 1.02537, 상부를 포함한 최대 검토비는 1.08424이다. 3,650 mm에서는 주근과 기초 상부근의 외곽이 실제로 겹친다.
- 3,775 mm안은 [기본 중앙대 배근 계산](../../src/design/foundation/footingBarLayout.js)을 따로 적용한다. B방향 하부 D13 95 mm, 상부 D16 142 mm를 유지한다. L방향 하부는 D13 지정 간격 110 mm로 총 47개 중 중앙대 43개, 상부는 D16 지정 간격 220 mm로 총 24개 중 중앙대 22개다. 중앙대 안팎의 실제 간격은 지정값과 다르다. 최대 분포비 0.999174는 여유가 작다.
- 축당 ±10 mm는 현장 공차가 정해졌다는 뜻이 없다. 기초 위치가 서로 반대 방향으로 이동해도 예제의 최소 수평 이격은 202 mm다. 철근망을 다시 생성한 경우 네 모서리의 최소 교차 이격 여유는 8.418 mm, 명목 위치에 제작한 철근망을 고정한 경우 4.785 mm다. 두 값 모두 철근 외면 사이 거리에 [예제의 순간격 조건](../../src/design/rc/kdsSpacing.js)을 적용한 뒤의 여유다. 고정 철근망에서는 위치와 분포만 비교했다. 두께·절단길이 오차, 갈고리·겹침 상세, 굴착, 지하수, 인접 기초 영향과 지반–구조 상호작용은 별도 확인 대상이다.

[상세 요약](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/footings-R35.json)의 8안에서 1차·직접 2차·주 확대법으로 100조합 × 6기초의 반력을 각각 검토했다. 14,400건에서 정착, 철근 분포, 두께, 순간격, 기둥 전달, 뚫림전단, 휨, 1방향전단, 철근량과 합력 위치를 대조했다. 원안은 이 10항목을 충족하지만 부분 접촉이 남는다. 3,650 mm와 3,750 mm안은 각각 1,800건에서 철근 분포가 부적합하다. 3,775 mm안은 명목과 네 모서리를 합쳐 9,000건의 90,000개 수치가 계산 범위 내 조건을 충족했다. 최대 뚫림전단 검토비는 0.972154, 최대 휨 검토비는 0.305977이었다. 합력 위치는 지반의 전도 안전율을 증명하지 않는다.

### 치수 민감도

기초 중심 위치 ±10 mm와 별개로 폭·길이·두께의 양끝값을 동시에 적용했다. 각각 32개 치수·위치 조합에서 철근을 다시 배치하고 3 × 100 × 6 × 32 = 57,600건의 전면 접촉식을 확인했다. 아래 값은 **모서리 계산**이며, 전체 공차 범위의 승인이나 위 10항목의 재검증을 의미하지 않는다.

| 각 치수 변동 | 이격 최소(mm) | 전면식 최저압(kPa) | 0 이하 | 배근 간섭 | 최대 분포비 |
| --- | ---: | ---: | ---: | ---: | ---: |
| ±2 mm | 200 | 0.062229 | 0 | 0 / 32 | 0.999803 |
| ±5 mm | 197 | −0.024799 | 4 | 8 / 32 | 0.999623 |

3,780 × 3,173 × 580 mm, 두 축 −10 mm 위치에서 자동 생성한 상부 중앙대 철근 수는 21개다. 가운데 철근이 기둥 주근과 겹친다. 분포비만 확인하면 이 간섭을 놓친다.

## 치수 오차를 추가로 고려한 R35 비교안

3,775 mm안에서 발견한 간섭과 부분 접촉의 재발 여부를 [추가 시험안](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc35/tolerance-R35.json)에서 확인했다. 기초판을 3,765 × 3,175 × 593 mm로 설정하고 B방향 상부 D16의 지정 간격을 141.5 mm로 변경했다. 나머지 철근 지름과 지정 간격은 3,775 mm안과 같다. 명목 철근 수는 상부 B·L 방향 22개와 24개, 하부 32개와 48개다. L방향 중앙대에는 상부 22개, 하부 44개가 배치된다. 하부 L방향은 치수 변화에 따른 재생성 시 47개 또는 48개다.

| 치수와 기둥 위치(mm) | 직접해 최저압(kPa) | 주 확대법 최저압(kPa) | 분포비 | 뚫림전단 검토비 |
| --- | ---: | ---: | ---: | ---: |
| 3,765 × 3,175 × 593, (0, 0) | 0.679602 | 0.608638 | 0.998166 | 0.976116 |
| 3,760 × 3,170 × 588, (−10, −10) | 0.085982 | 0.015106 | 0.999966 | 0.981378 |
| 3,770 × 3,170 × 598, (−10, +10) | 0.265719 | 0.194801 | 0.998526 | 0.997944 |

세 치수에서 앞의 10항목을 3가지 해석과 100개 조합의 6개 기초에 대조했다. 5,400건의 54,000개 수치를 확인했다. 두 번째 행은 최저압이 가장 작은 사례이고 세 번째 행은 하부철근 연장 여유가 가장 작은 사례 중 하나다. 이 세 안에서는 수치 조건을 충족했다. 모서리 전부에 10항목을 적용하지는 않았다.

- 기둥 위치 X·Y 각 ±10 mm와 폭·길이·두께 각 ±5 mm의 32개 모서리에서 전면 접촉식을 대조했다. 57,600건 중 최저압은 주 확대법의 `MIN-EY-N` −5% 편심, N002에서 0.015106 kPa였다. 여유가 매우 작다.
- 폭 3,760~3,770 mm와 길이 3,170~3,180 mm를 1 mm 단위로 조합하고 기둥 위치의 네 모서리를 적용했다. 484개 조합에서 이격 최소 200 mm, 재생성 철근망의 주근 간격 여유 최소 2.918 mm, 명목 격자의 최소 여유 2.490 mm였다. 고정 격자는 각 축의 작은 좌표 쪽 가장자리에서 같은 위치를 유지했다. 고정된 절단 길이와 말단 피복의 시공 오차는 검증하지 않았다.
- 재생성 그리드 최대 분포비는 **0.9999933**이었다. 고정 그리드는 0.999738이었다. 하부 D13의 최소 필요 연장 300 mm와 판두께를 모두 반영한 잔여 길이는 최소 1.85 mm였다. 이 값들은 지정된 격자와 극점의 계산이며 검토되지 않은 시공 오차를 흡수할 수 있다는 보장을 주지 않는다.

### 중앙대 철근 수의 제한

예제의 중앙대 자동 생성은 상부 L방향 D16을 일정 폭의 구간 중앙에 배치한다. 고정된 D19 기둥근과의 축간 거리 하한을 철근 반지름 합과 시험 순간격으로 산정하면 44.1667 mm다. [검산 코드](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc35-footings.mjs)의 `countBounds`는 중앙 철근 수 1~100개에서 길이 3,160~3,175 mm의 두 끝값을 조사한다. 특정 두 철근의 상대 좌표가 길이에 대해 일차식이므로 양쪽 끝 모두에서 해당 두 철근의 축간 거리가 하한 미만이면 중간 길이에서도 이 두 철근이 하한을 충족할 수 없다. 14개 이상에서는 22개와 24개만 이 배제 기준을 통과했다.

명목 기준 중앙대 바깥 양쪽의 철근 수 합을 n, 중앙대 철근 수를 k, 폭과 길이를 B와 L로 둔다. 이 범위에서 B − L이 상부근 끝단 축 위치 97.95 mm의 4배보다 커서 자동 생성의 `ceil(2Ln/(B−L))` 항이 `ceil(L/지정간격)` 이상이다. 폭 3,800~4,100 mm라면 n = 2일 때 k는 14~21이고 n ≥ 4일 때 k는 27 이상이다. 중심에 있는 기둥에서 양쪽 바깥 철근 수는 서로 같다. 따라서 이 폭 구간의 기존 배근 자동 생성으로는 22개·24개가 나오지 않는다.

폭을 3,700~4,100 mm로 넓혀 탐색해도 k가 22 또는 24이려면 n = 2여야 한다. k = 22이면 `4L/(B−L) > 21`이므로 분포비 `2L/(B+L) × 24/22`는 1008/1012보다 크다. k = 24에서도 분포비는 1196/1200보다 크다. 따라서 **이 자동 생성 범위에서는 0.99 이하라는 여유 목표를 달성하지 못한다**. 이는 프로그램의 해당 배치 방식과 고정한 철근·피복 조건에 대한 결론이다. 다른 상세의 가능성은 별도로 판단해야 한다.

## 재현

저장소 루트에서 Node.js 24.16으로 실행한다. 요약 비교에는 외부 해석기나 원본 설계 자료가 필요 없다. `verify`는 앱의 지점반력, 평형, 압력 및 치수 검사를 다시 수행하고 외부해석 요약의 모델과 허용범위를 검사한다. 외부 해석 자체는 아래의 `collect`에서만 실행된다.

```powershell
$t = 'tools/elastic'
$v = 'verification/evidence/rc35'
foreach ($name in 'detail','S40','C675','R35') {
  node --no-maglev "$t/rc35-support.mjs" verify $name "$v/support-$name.json"
  node --no-maglev "$t/rc35-support.mjs" test $name
}
node --no-maglev "$t/rc35-footings.mjs" verify "$v/footings-R35.json"
node --no-maglev "$t/rc35-footings.mjs" test "$v/footings-R35.json"
node --no-maglev "$t/rc35-footings.mjs" --tolerance verify "$v/tolerance-R35.json"
node --no-maglev "$t/rc35-footings.mjs" --tolerance test "$v/tolerance-R35.json"
```

### OpenSees 대조

[유효길이 검산](RC35-length.md)에 사용한 SciPy 환경과 [골조 검산](RC35-sway.md)의 OpenSeesPy 3.8.0.0 환경을 쓴다. 기본 해석기 명령은 `python`이며 필요할 때만 `RC35_PYTHON`에 실행 파일 경로를 둔다. 예제에서는 모델 이름을 바꿔 각각 실행한다. 출력은 모두 새 파일이어야 한다.

```powershell
$name = 'R35'
$dir = "tmp/support-$name"
New-Item -ItemType Directory -Path $dir | Out-Null
$book = if ($name -eq 'detail') { "$dir/detail-book.json" } else { "$dir/test-book.json" }
node "$t/rc35-length-compare.mjs" book $name $book
py -3.11 -I -B -X utf8 "$t/rc35-length.py" --extended --trial $name --book $book --report "$dir/length.json" --intervals "$dir/intervals.csv"
node --no-maglev "$t/rc35-support.mjs" collect $name $dir "$dir/length.json" "$dir/ops.json"
node --no-maglev "$t/rc35-support.mjs" check $name "$dir/ops.json" "$v/support-$name.json"
```

`check`는 각 조합 키·하중계수·모델 식별값을 점검하고 14,400성분 모두를 새 해석과 비교한 뒤 요약을 검증한다. 새 요약을 만들려면 `check` 대신 `compare`와 새 출력 경로를 쓴다. 부정시험은 조합·편심의 누락과 중복, 반 자중 누락, 단부 부호 변경, 잘못된 증분, 지반 승인 표시 등을 거부한다.

### R35 기초판 재검산

`verify`는 14,400곳의 접촉 상태와 철근 위치를 재생성하고, 안별·해석법별 최저압 위치에서 주 검토 항목을 다시 계산한다. 아래의 `run`은 전체 항목을 재계산하므로 시간이 더 필요하다. 각 실행의 임시 결과에는 원래 조합과 편심, 반력, 검토 항목별 상태와 검토비가 남는다.

```powershell
$dir = 'tmp/r35-footings'
New-Item -ItemType Directory -Path $dir | Out-Null
foreach ($name in 'source','x3650','x3750','centred','nn','np','pn','pp') {
  node --no-maglev --single-threaded --single-threaded-gc --v8-pool-size=1 "$t/rc35-footings.mjs" run $name "$dir/$name.json"
}
node --no-maglev "$t/rc35-footings.mjs" check $dir "$v/footings-R35.json"
```

`nn`, `np`, `pn`, `pp`는 각각 X·Y축 단면 위치 이동이 (−10,−10), (−10,+10), (+10,−10), (+10,+10) mm인 경우다. 바닥판 이동과 지진 편심 적용은 별도 변수다. `check` 대신 `compare`와 새 경로를 쓰면 전체 결과로부터 새 요약을 만든다.

추가 시험안의 재현은 `--tolerance`를 사용한다.

```powershell
$dir = 'tmp/r35-footing-tolerance'
New-Item -ItemType Directory -Path $dir | Out-Null
foreach ($name in 'nominal','leastContact','shortExtension') {
  node --no-maglev --single-threaded --single-threaded-gc --v8-pool-size=1 "$t/rc35-footings.mjs" --tolerance run $name "$dir/$name.json"
}
node --no-maglev "$t/rc35-footings.mjs" --tolerance check $dir "$v/tolerance-R35.json"
```
