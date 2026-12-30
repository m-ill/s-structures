# RC36 외부해석 검산

**기존 692건은 모두 재현된다.** 기둥 자중을 높이에 걸쳐 분포시켜도 기본 18조합의 같은 위치·같은 축 초과는 그대로다. 보춤을 바꾼 R36 시험안은 100조합의 기둥 단부 5% 초과가 0건이다. 이 시험안에서 부재 내부까지 포함한 기본 18조합의 같은 위치·같은 축 초과는 **700건**으로 늘었다. 두 결과를 함께 남기며 설계 채택 또는 기존 NG 해제는 하지 않는다.

## 판정과 범위

- 한 건은 **부재와 조합의 한 쌍**이다. 편심을 바꾸면 별도 조합으로 센다. 구간은 축별로 양의 길이를 가진 초과 구간을 센다. 한 쌍에 여러 구간이 생길 수 있다. 순경간 열은 접합부 패널 밖에 초과 구간의 일부라도 있는 쌍을 센다.
- 직접 탄성 2차 해석을 같은 조합·부재·위치에서 1차 해석과 대조한다. 축별 모멘트 크기를 `a`, `b`라 하면 `b − f a > 10⁻⁹ (1 + max(a,b))`를 검사한다. kN·m 수치에 적용하는 오차 허용량은 코드와 동일하다. 기둥 단부는 `f = 1.05`, 부재 전 구간은 `f = 1.4`다. 1차 영점에서도 이 부등식을 검사하고, 분모가 수치허용량 이하면 비율 표기만 생략한다.
- 같은 단면에서 동시에 발생한 `hypot(My, Mz)`도 진단용으로 비교한다. 축마다 따로 얻은 최대값을 합치지 않는다. 합성벡터 기준은 축별 1.4 검사를 대체할 수 없다. 강도 상관도나 배근 내력과도 구분한다. [KDS 14 20 20 4.4.2(2)·4.4.5(2)](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2020) 및 [적용 범위와 하중조합](RC35-basis.md)을 참조한다.
- 3층 공개 연구용 골조의 24절점, 6개 고정지점, 층별 강체 격막, 보 21개와 기둥 18개를 사용한다. 기본 18조합에 동반하중 등 42조합, 지진 20조합의 양쪽 편심 40개를 더한 100조합을 R35와 R36에 적용한다. 두 시험안 모두 재료와 기둥 치수를 유지하며 R36의 보춤은 같은 층에서도 달라진다. 직접해는 각 부재의 실제 중심선 길이와 단면을 사용한다. 일률적인 층별 순길이나 유효길이계수는 입력하지 않는다.

| 골조 | 조합 | 성분 초과 쌍 | 그중 순경간 | 성분 구간 | 합성 초과 쌍 | 합성 구간 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| detail | 18 | 692 | 690 | 1,186 | 422 | 680 |
| R35 | 18 | 692 | 690 | 1,184 | 422 | 678 |
| R36 | 18 | 700 | 698 | 1,222 | 408 | 664 |
| R35 | 100 | 3,868 | 3,846 | 6,574 | 2,290 | 3,688 |
| R36 | 100 | 3,896 | 3,876 | 6,714 | 2,236 | 3,634 |

표는 원래 집중 자중 모델이다. 기본 18조합의 보 초과 쌍은 세 모델 모두 378건이다. 기둥은 detail·R35가 314건, R36이 322건이다. 각 검산에서 기하, 조합·편심, 부재, 축 또는 벡터, 구간 순번, 패널에 대한 위치를 먼저 맞추고 경계 좌표의 차이를 구했다.

## 기둥 단부와 횡구속 반례

| 골조 | 계산한 단부·축 | 5% 초과 | 그중 같은 방향 층전단력 0 | 수치상 1차 영점 | 집중 자중 최대비 | 분포 자중 최대비 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| detail 18조합 | 1,296 | 8 | 6 | 60 | 1.342159 | 1.334861 |
| R35 100조합 | 7,200 | 8 | 8 | 264 | 1.118816 | 1.119667 |
| R36 100조합 | 7,200 | 0 | 0 | 72 | 1.045036 | 1.045701 |

위 단부에서 1.4 초과는 모두 0건이다. 자중 분포를 바꾸어도 단부 5% 초과 위치는 같다. R36의 최대비는 `MAX-EX-N` 기둥 C101의 My, j단에서 1차 −0.02176384, 2차 집중 −0.02274399, 분포 −0.02275847 kN·m로 나온다. 7,200개 부등식을 검사하고 최대비는 분모가 유효한 7,128개에서 구했다. `Vu = 0`인 방향의 Q는 정의되지 않는다. 이 경우에도 단부 검사를 유지한다.

횡구속 여부가 결과에 끼치는 영향을 보기 위해 별도 실험에서 층별 공통 X 이동은 자유로 두고 층중심 Y와 Rz만 고정했다. 바닥의 수직변위와 휨 회전은 고정하지 않았다. OpenSees는 격막 조건을 X 동등변위와 Y·Rz 구속으로 바꾸고 층별 반력을 합산했다. SciPy는 격막 중심 자유도에서 Y·Rz를 제거한 뒤 잔차로 반력을 구했다.

- R35의 `MAX-EX-N`은 Y방향 외력이 0이다. 1·2·3층에 필요한 Y 구속 반력은 1차에서 −0.147746, −0.181446, +0.409597 kN이다. 2차에서 각각 −0.147742, −0.181453, +0.409598 kN과 추가 비틀림 +0.016021, +0.032197, −0.000888 kN·m가 필요하다.
- C111 My i단은 원래 −0.053934 → −0.057468 kN·m다. 인위적으로 구속하면 +0.022719 → +0.022732 kN·m로 부호도 달라진다. C301 My i단은 −0.004885 → −0.005463에서 +0.126422 → +0.126424 kN·m로 달라진다.
- 같은 실험에서 R36 `MAX-EX-N` 2층의 1차 구속 비틀림은 −6.110126 kN·m다. 5% 초과 0건은 이 조합 집합에서의 단부 결과다. 실제 횡구속 경로, 장주 판정, KDS 적용 여부는 별도 검토해야 한다.

## 기둥 자중의 분포와 평형

입력의 기둥별 양단 자중 36건과 지붕의 0.06 m 상당 고정하중 6건을 절점별로 검증했다. 기둥 자중 36건만 재배치한다. 계수 자중 `W = 24 A H fD`를 높이 `H`에 균등 분포시키고 OpenSees에서 각 부분 요소의 두 절점에 절반씩 준다. 보 하중과 지붕 하중, 지진력, 정적 편심, 기초 위치는 유지한다. 이 정적 민감도 시험에서는 질량행렬이나 지진응답을 새로 산정하지 않는다.

총중량과 세 축에 대한 자중의 1차 모멘트를 비교한다. 층전단력과 층중심 비틀림, 상단·평균·하단의 압축력 합계, 각 지점의 6개 반력 및 전체 힘·모멘트 평형을 검사한다. 2차 평형은 각 분할요소에서 압축력에 부재축과 변위차의 외적을 곱한 항까지 합산한다. 중간 절점에 자중이 걸리므로 기둥 전체에 한 개의 축력과 한 개의 변위차만 사용하면 항을 누락한다.

압축력을 양으로 두고 아래에서 위로 `t = x/H`라 할 때 연속식은 `P(t) = P평균 + W(1/2 − t)`다. 분할해는 각 요소 중앙에서 이 프로파일을 확인하고 양끝의 반 요소 하중을 복원한다. 1차에서는 양단 집중 자중 모델과 평균 압축력 및 지점반력이 같다. 2차에서는 압축력 분포가 기하강성과 횡변위를 바꾸어 반력도 달라진다.

| 집중 자중과 분포 자중 간 최대 절대차 | detail 18 + R35 100 | R36 100 |
| --- | ---: | ---: |
| 1차 지점반력, kN | 5.23×10⁻¹² | 5.12×10⁻¹² |
| 1차 절점변위, m | 2.09×10⁻¹⁶ | 2.25×10⁻¹⁶ |
| 2차 지점반력, kN | 0.00213549 | 0.00216432 |
| 2차 지점모멘트, kN·m | 0.00039766 | 0.00029807 |
| 2차 기둥단부모멘트, kN·m | 0.00727538 | 0.00719419 |
| 2차 절점변위, m | 8.81×10⁻⁸ | 9.11×10⁻⁸ |
| 공통 초과 구간의 경계 이동, mm | 0.447635 | 0.834089 |

1차 값은 OpenSees에서 분할별로 비교한 상한이며 2차 값은 같은 연속식에서 자중 형태만 바꾼 차이다. 표의 세 골조에서 분포안의 층전단과 비틀림 평형 잔차는 각각 1.92×10⁻¹⁰ kN, 5.94×10⁻¹⁰ kN·m 이하다.

**자중 분포 민감도**가 드러난 곳은 R35의 −5% 편심 `MAX-EX-N` C202와 `MAX-EX-P` C212다. 합성 초과 구간이 각각 i단에서 1.388046715~1.388624559 m에 하나씩 생겼다. 폭은 약 0.578 mm다. R35 전체 100조합의 합성 초과는 2,292쌍, 3,690구간으로 늘고 성분 초과는 유지된다. 기본 18조합과 R36 전체에서는 이 변화가 없다.

## 해석기와 수치해 검증

1. 원래 모델은 OpenSees 3.8.0 `ElasticTimoshenkoBeam`을 부재당 8개 사용했다. 2차 해석에서 `-geomNonlinear`를 명시한다. 별도 분포 모델은 기둥마다 8·16·32개로 나누었다. 강체 격막에서 축력이 0인 보에는 한 요소와 등분포하중에 의한 포물선 모멘트장을 사용했다. [강체 격막](https://openseespydoc.readthedocs.io/en/latest/src/rigidDiaphragm.html), [요소 문서](https://openseespydoc.readthedocs.io/en/latest/src/ElasticTimoshenkoBeam.html), [3.8.0의 요소 입력 처리](https://github.com/OpenSees/OpenSees/blob/v3.8.0/SRC/element/elasticBeamColumn/ElasticTimoshenkoBeam3d.cpp#L81-L165), [기하강성 처리](https://github.com/OpenSees/OpenSees/blob/v3.8.0/SRC/element/elasticBeamColumn/ElasticTimoshenkoBeam3d.cpp#L451-L486)를 확인했다.
2. 높이 3.6 m, 축력 5,000 kN, 횡력 20 kN인 고정단 캔틸레버를 별도로 풀었다. 이 버전의 3차원 요소를 직접 생성할 때 `Linear`와 `PDelta` 모두 위 옵션이 없으면 8분할 변위 0.871346 mm, 고정단모멘트 72 kN·m다. 옵션을 켜면 두 변환 모두 0.939223 mm, 76.696117 kN·m다. `M = H횡 L + P Δ`와 연속식 해를 대조한다. [3차원 생성자의 옵션 처리](https://github.com/OpenSees/OpenSees/blob/v3.8.0/SRC/element/elasticBeamColumn/ElasticTimoshenkoBeam3d.cpp#L197-L212)를 확인했다. 다른 요소나 직렬화 경로에 이 동작을 일반화하지 않는다.
3. SciPy에서는 같은 정적 입력으로 144개 절점 자유도를 63개 독립 자유도로 줄인다. 집중 모델의 기둥은 일정 축력 사인 해를 사용한다. 가변 축력은 `S = G As`, `V`는 일정, `v`는 횡변위, `θ`는 휨 회전으로 두고 아래 연립식을 적분한다. `EI`는 기둥 0.70, 보 0.35의 단면2차모멘트 계수를 반영한다.

   `(S − P) dv/dt = H(S θ + V)`

   `dθ/dt = H M / EI`

   `(S − P) dM/dt = −H S(V + P θ)`

   네 개의 초기 상태를 16차 급수로 전달하고 양단 횡변위와 회전에 대해 응축한다. 압축력 변화가 10⁻¹⁰ kN 미만이 될 때까지 다시 푼다. 강성 대칭, 무축력 강성, 상수 축력의 사인 해, 절점 평형, 급수 말항을 검증한다. 각 조합의 최대 평균축력 방향 하나를 [SciPy DOP853](https://docs.scipy.org/doc/scipy/reference/generated/scipy.integrate.solve_ivp.html)로 다시 적분하고 17개 위치의 모멘트를 대조한다. 압축 상태, 낮은 `P/S`와 `H²P/EI`를 전제로 한 이 골조 전용 해다.
4. 합성 크기의 변화량과 곡률로 임계값을 지나지 않는 구간을 제외하고, 단조 구간에서 경계를 이분한다. 두 축이 동시에 0에 접근하면 미분가능성을 가정하지 않고 구간을 더 나눈다. 주어진 반복 횟수 안에 경계의 접촉을 판별할 수 없거나 비유한값, 누락, 중복, 겹침 또는 구간 식별 불일치가 있으면 검산에 실패한다.

| OpenSees와 연속식의 최대 경계차, mm | detail 18 + R35 100 | R36 100 |
| --- | ---: | ---: |
| 집중 8분할 | 0.008930 | 0.005161 |
| 분포 8분할 | 0.016700 | 0.017587 |
| 분포 16분할 | 0.003953 | 0.004177 |
| 분포 32분할 | 0.001021 | 0.001037 |

위 오차는 해석기 간 비교값이다. 분포 자체의 변경 효과와 구분한다. 두 해석은 정적 입력과 강성 가정을 공유한다. 실제 건물의 하중, 지반, 횡구속 상세나 설계 적합성의 외부 인증을 제공하지 않는다.

## 별도 반례 실험 — 지진 편심의 중간 위치

R36의 지진조합 20개에서 ±5% 편심 양끝의 1차 단부모멘트를 대조했다. 이 가운데 12개 조합, 단부·축 200곳에서 양끝 부호가 반대였다. 1차 선형 중첩으로 그 사이의 영점 편심을 찾았다. 각 편심에 해당하는 실제 힘 또는 격막 모멘트로 하중을 구성하고 **2차는 매번 새로 해석**했다. 추가로 편심 거리를 가장 가까운 1 mm로 반올림하여 같은 단부를 다시 검사했다.

| 표적 | 검사한 단부·축 | 5% 초과 | 1.4 초과 |
| --- | ---: | ---: | ---: |
| 1차 영점 편심 | 200 | 200 | 200 |
| 1 mm 반올림 편심 | 200 | 104 | 52 |

영점에서는 비율을 표시하지 않는다. 1 mm로 반올림한 200개 표적은 서로 다른 조합·편심 132개에 속한다. `MIN-EY-P`의 C112 Mz i단은 편심 +241.720 mm에서 1차가 0에 접근하고 2차는 −0.006802 kN·m다. +242 mm로 바꿔도 −0.006715 → −0.013528 kN·m로 늘어난다. 400개 표적 모두 두 해석기의 초과 여부가 일치했고 2차 모멘트의 최대 차이는 1.71×10⁻⁹ kN·m 이하다.

영점을 겨냥해 고른 표본이다. 원래 100조합의 단부 결과와 별도로 관리하며 규정상 추가 조합 수나 전체 편심 범위의 실패율로 해석할 수 없다. 1 mm는 영점에서 조금 벗어난 위치를 시험하기 위해 선택했으며 실제 시공 허용오차와는 무관하다.

## 별도 기각안 R36S

[대칭 보 배치 반례](https://github.com/m-ill/s-structures/blob/main/tools/elastic/rc36-symmetric.mjs)는 R36과 다른 골조다. 단부 5% 초과가 사라진 뒤에도 부재 내부와 상세에 문제가 남는 경우를 살피기 위한 기각안이다. X방향 보의 피복 117 mm를 포함한 시험 조건을 설계에 채택하지 않는다.

- 집중 자중과 분포 자중 모두 18조합에서 성분 초과 692쌍·1,188구간, 합성 초과 414쌍·674구간이다. 100조합은 성분 초과 3,878쌍·6,624구간, 합성 초과 2,268쌍·3,702구간이다. 7,200개 기둥 단부에서 5%와 1.4 초과가 모두 0건이다. 1차가 수치상 영점인 264개를 제외하고 계산한 최대비는 집중 1.048907, 분포 1.048877이다.
- 집중 8분할과 연속식의 최대 경계차는 0.004719 mm다. 분포 8·16·32·64분할의 최대 경계차는 각각 0.099594, 0.006877, 0.004341, 0.001588 mm다. 분포 검산 허용량 0.040, 0.010, 0.003, 0.003 mm 중 **8분할과 32분할에서 실패**했다. `failedCoarseMeshes`에 두 실패를 유지하고, 64분할로 32분할과 같은 허용량을 만족하는지 확인했다. 집중·분포 모델 사이의 구간 경계 이동은 연속식 기준 최대 1.77449 mm다.
- 지진 20조합 중 10개에서 1차 단부모멘트 부호가 반전하는 편심을 찾았다. 이 중 중심에서 이미 0/0인 72곳은 `center`로 한 번만 세며 5%와 1.4 초과는 모두 0개다. 비중심 영점은 140곳, 두 기준 모두 140곳에서 초과했다. 이를 1 mm로 반올림한 140개 표적은 128개 하중상태에 해당하며 5% 초과 84개, 1.4 초과 56개다. 예를 들어 `MIN-EX-P`의 C302 Mz j단은 +7 mm 편심에서 +0.002698 → −0.025809 kN·m로 부호가 달라진다. 352개 표적 모두 외부해석기와 연속식의 판정이 일치한다.

## 재현

저장소 루트에서 **새 출력 경로**를 쓴다. 아래 명령은 Node 24, OpenSeesPy 3.8.0.0(엔진 3.8.0)을 사용할 수 있는 Python 3.12와 SciPy 1.17.0·NumPy가 설치된 Python 3.11 기준이다. 해석기 패키지는 로컬에서만 사용한다. 첫 명령은 Python 표준 라이브러리만 사용하여 합성벡터, 영점, 좁은 초과 구간과 입력 거부 사례를 검사한다. 외부 해석기를 실행하는 나머지 명령과 구분한다.

```powershell
$tool = 'tools/elastic'
$main = "$tool/rc36-external.py"
$weight = "$tool/rc36-external-weight.py"
$offset = "$tool/rc36-external-offset.py"
py -3.11 -I -B $main test

$work = 'tmp/rc36-external-new'
New-Item -ItemType Directory -Path $work -ErrorAction Stop
foreach ($name in 'detail','R35') {
    $dir = "$work/book-$name"
    New-Item -ItemType Directory -Path $dir -ErrorAction Stop
    $book = if ($name -eq 'detail') { "$dir/detail-book.json" } else { "$dir/test-book.json" }
    node --no-maglev "$tool/rc35-length-compare.mjs" book $name $book
}
$trial = "$work/trial"
$sha = 'ef92aed23881260dc311ac841a9a1a0e537eda34cfe4f437346aa99f40bf6894'
node --no-maglev "$tool/rc36-position.mjs" --book $trial
```

먼저 18조합의 각 경계를 대조한다. CSV 헤더는 `trial,combo,member,kind,index,startM,endM,area`다. `index`는 1부터 세며 `area`는 i단 패널, 순경간, j단 패널을 각각 `i`, `span`, `j`로 적는다.

```powershell
py -3.12 -B $main opensees $work "$work/opensees.csv"
py -3.11 -I -B $main scipy $work "$work/scipy.csv"
py -3.11 -I -B $main compare $work "$work/opensees.csv" "$work/scipy.csv"
py -3.12 -B $main opensees $trial "$work/trial-opensees.csv" --trial-sha $sha
py -3.11 -I -B $main scipy $trial "$work/trial-scipy.csv" --trial-sha $sha
py -3.11 -I -B $main compare $trial "$work/trial-opensees.csv" "$work/trial-scipy.csv" --trial-sha $sha
```

100조합 검산은 별도 실행한다. 각 결과의 `intervals`는 위 CSV와 같은 열 순서로 저장한다. 조합 키는 `골조|조합|편심률(정수 %)`이고 패널 경계를 가로지르는 구간은 `i+span`, `span+j` 등으로 적는다. `lumped`가 원래 집중안이다. 분포안은 OpenSees에서 `8`, `16`, `32`, 연속식에서 `distributed`다. 조합·기둥별 `columns` 배열은 1차 My i·j, Mz i·j, 2차 My i·j, Mz i·j, 2차 평균·하단·상단 압축력 순이다.

```powershell
py -3.12 -B $weight opensees $work "$work/op.json"
py -3.11 -I -B $weight scipy $work "$work/sc.json"
py -3.11 -I -B $weight compare $work "$work/op.json" "$work/sc.json" "$work/summary.json"
py -3.12 -B $weight opensees $trial "$work/t-op.json" --trial-sha $sha
py -3.11 -I -B $weight scipy $trial "$work/t-sc.json" --trial-sha $sha
py -3.11 -I -B $weight compare $trial "$work/t-op.json" "$work/t-sc.json" "$work/trial-summary.json" --trial-sha $sha
```

별도 중간 편심 시험에서는 각 해석기가 구한 집중안 단부 결과를 사용한다. `probes` 배열의 식별자는 `combo, member, axis, end, kind`다. `kind`는 영점 `zero`와 1 mm 반올림 `rounded`를 구분한다.

```powershell
py -3.12 -B $offset opensees $trial "$work/t-op.json" "$work/offset-ops.json"
py -3.11 -I -B $offset scipy $trial "$work/t-sc.json" "$work/offset-sci.json"
py -3.11 -I -B $offset compare "$work/offset-ops.json" "$work/offset-sci.json" "$work/offset-summary.json"
node --no-maglev "$tool/rc36-position.mjs" --external $work "$work/check.json"
```

R36S는 다음 명령으로 별도 재현한다. 이 버전은 분포 모델의 기둥을 64개까지 나누고, 중간 편심 실험은 `center` 표적을 별도로 분류한다.

```powershell
$sym = "$work/symmetric"
$symSha = '13c413b916f24a21cfe64b597c3d1f48c26a9235881d16907185b62c29ff369d'
node --no-maglev "$tool/rc36-symmetric.mjs" --book $sym
py -3.12 -B $main opensees $sym "$work/symmetric-opensees.csv" --trial-sha $symSha
py -3.11 -I -B $main scipy $sym "$work/symmetric-scipy.csv" --trial-sha $symSha
py -3.11 -I -B $main compare $sym "$work/symmetric-opensees.csv" "$work/symmetric-scipy.csv" --trial-sha $symSha
py -3.12 -B $weight opensees $sym "$work/s-op.json" --trial-sha $symSha
py -3.11 -I -B $weight scipy $sym "$work/s-sc.json" --trial-sha $symSha
py -3.11 -I -B $weight compare $sym "$work/s-op.json" "$work/s-sc.json" "$work/symmetric-summary.json" --trial-sha $symSha
py -3.12 -B $offset opensees $sym "$work/s-op.json" "$work/symmetric-offset-ops.json"
py -3.11 -I -B $offset scipy $sym "$work/s-sc.json" "$work/symmetric-offset-sci.json"
py -3.11 -I -B $offset compare "$work/symmetric-offset-ops.json" "$work/symmetric-offset-sci.json" "$work/symmetric-offset-summary.json"
```

비교 명령은 두 해석기가 같은 사례와 구간을 보고하는지, 수치 오차가 검산 허용량 안인지 확인한다. 원장과 요약은 로컬의 임시 경로에만 작성한다. 설계 결과를 덮어쓰거나 판정 상태를 바꾸지 않는다.
