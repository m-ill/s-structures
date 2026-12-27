# RC37 두 해석기 검산

저장소 루트에서 실행한다. Python 3.11 이상이면 경량 검증이 가능하다. 전체 재해석은 OpenSees 3.8.0과 SciPy 1.17.0을 각각 사용할 수 있는 두 인터프리터에서 수행한다. 출력 폴더와 파일은 새 이름이어야 한다.

## 경량 검증

아래 PowerShell 명령에서 $published는 R35의 fields.csv와 summary.json이 함께 들어 있는 폴더다. 기본 18조합에서 702개 모멘트장을 복원해 두 해석기의 기존 구간과 대조한다. 이 절차는 독립 해석기를 실행하지 않는다.

~~~
$tool = 'tools/elastic/rc37-solver.py'
python -B $tool --test
node tools/elastic/rc37-book.mjs --book R35 new-r35
python -B $tool --trial R35 --book new-r35/test-book.json --verify $published
~~~

## 전체 재현

$ops와 $sci에 두 인터프리터 경로를 지정한다. 기본 18조합을 포함해 100조건을 계산한다. R35는 직접법을, J37은 직접법과 횡변위에 의한 단부모멘트 확대법을 검산한다. 확대법은 잠긴 층과 자유로운 층의 해석값 차이에서 횡변위 성분을 분리하고 접합부를 다시 평형시킨다.

~~~
$env:OPENBLAS_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$tool = 'tools/elastic/rc37-solver.py'
foreach ($trial in 'R35','J37') {
  $dir = "solve-$trial"
  node tools/elastic/rc37-book.mjs --book $trial $dir
  if ($LASTEXITCODE) { throw 'Book' }
  if ($trial -eq 'J37') {
    node tools/elastic/rc37-book.mjs --verify J37 $dir
    if ($LASTEXITCODE) { throw 'J37 schedule' }
  }
  $base = @($tool,'--trial',$trial,'--book',"$dir/test-book.json")
  & $ops -B @base --solver opensees --out "$dir/opensees.json"
  if ($LASTEXITCODE) { throw 'OpenSees' }
  & $sci -B @base --solver scipy --out "$dir/scipy.json"
  if ($LASTEXITCODE) { throw 'SciPy' }
  python -B @base --check "$dir/opensees.json" "$dir/scipy.json" --export "$dir/export"
  if ($LASTEXITCODE) { throw 'Cross-check' }
}
~~~

모델 해시와 fixtureVersion을 고정한다. 두 해석기 원시 JSON은 로컬 재현용이다. 플랫폼에 따라 최하위 자릿수와 원시 해시가 다를 수 있다. R35의 과거 100조건 동일성은 1·2차 양축 양단 모멘트·6분력 지점반력·직접해 구간을 정렬해 직렬화한 값으로 비교한다. 검산은 실제 좌표와 물리량, 구간 교집합을 대조한다.

J37의 [횡구속 배치표](RC37-passages.md)는 골조 파일과 한 쌍으로 검증한다. 두 외부 해석기에는 골조만 입력한다. 외부 해석 결과의 일치가 정착이나 시공성을 입증하지 않는다. 동일한 OpenSees 3.8.0과 SciPy 1.17.0 결과를 Python 3.11.9와 3.12.11에서 후처리했다. 기존의 3.11 요약과 3.12 요약 사이에 기초 접촉 면적비 및 힘 잔차 4개 값의 수치 차이가 있었다. 면적비의 최대 절대차는 1.12×10⁻¹⁶ 미만이고 힘 잔차의 차이는 3×10⁻²⁶ kN 미만이다. 두 경로의 부분 접촉 건수와 구조 판정은 동일했다.

## 원장과 판정 범위

- R35 fields.csv는 SciPy 연속해 39부재 × 18조합이다. 부재 n1에서 n2로 측정한 위치를 x m, t=x/lengthM이라 둔다. faceIM과 faceJM은 양쪽 패널 경계의 n1 기준 좌표다. 기둥 접합부에는 전체 패널 높이의 절반을 적용하고 고정기초에는 0을 적용한다. 방향별 장주 순길이와 구분한다.
- m1과 m2는 각각 1차와 직접 2차다. My는 부재력의 i단 부호를 유지하고 j단을 반전한다. Mz는 i단을 반전하고 j단 부호를 유지한다. qKNm은 하향 양의 분포하중 kN/m다. 양단값 i, j에서 M=(1−t)i+tj를 계산하고 보 Mz에만 qKNm × lengthM² × t(1−t)/2를 더한다. 기둥 2차에만 M=[i sin((1−t)wave)+j sin(t wave)]/sin(wave)를 쓴다. wave는 무차원 각도다. OpenSees는 ElasticTimoshenkoBeam 8분할과 실제 절점 모멘트를 사용하고 2차 해석에 -geomNonlinear를 명시한다.
- 같은 조합·부재·위치에서 |M2|−1.4|M1|이 1e−9(1+max(|M1|,|M2|)) kN·m보다 크면 초과다. 합성은 각 차수의 같은 위치에서 hypot(My,Mz)를 구한 뒤 판정한다. 성분 초과 구간은 양의 길이를 요구하며 물리단·지지면은 각각의 단면값으로 판정한다. 절대 최대점은 한 차수의 극값 위치에서 다른 차수도 동시에 평가한다. 이 검산으로 기존 초과 구간을 해제하지 않는다.
- 기본 18조합에서는 첫 차수의 절대 최대가 1e−9 kN·m 이하인 축의 미세한 부호 변화를 영점 개수에서 제외한다. 원장의 부호와 크기는 그대로 보존한다. 해석기 간 물리단 1차와 2차 모멘트 허용차는 각각 1e−8과 1e−6 kN·m, 지지면 2차는 1e−3 kN·m다. 직접해 구간 경계의 두 해석기 간 허용차는 기본 18조건 1e−5 m, 전체 100조건 2e−5 m다. 경계가 가까워도 교집합이 없으면 실패한다.
- 기초는 강도조합 100개 × 6지점의 상향 반력을 기준으로 한다. 계수 기초자중은 D ρ × 9.80665 × B L h이고 저면의 Mx와 My는 mx−h ry와 my+h rx다. 압축 영역의 면적과 힘 및 모멘트 적분을 대조한다. 지반 허용지내력과 침하는 추정하지 않는다.

두 해석기는 같은 입력과 모델 가정을 공유한다. 구조 안전성이나 KDS 적합성을 승인하지 않으며 지반과 시공 상세의 외부 검토는 남아 있다.


## 두 모델의 구간 교집합

두 원시 결과 폴더를 보존했다면 OpenSees 인터프리터에서 아래 명령을 실행한다. 각 폴더에는 test-book.json, opensees.json, scipy.json이 필요하다.

~~~
& $ops -B $tool --cross solve-R35 solve-J37 --out cross.json
~~~

동일 조합·편심·부재에서 같은 축의 구간끼리 비교한다. 각 구간쌍의 min(끝점)−max(시점) 중 가장 큰 값을 mm로 기록한다. 양수는 겹치는 폭, 음수는 간격의 음수값이다. 한 축 구간이 다른 축 구간을 통과하는 것만으로는 겹침으로 세지 않는다. 집계별 키는 combo|offsetPercent|member 뒤에 LF를 붙인 ASCII 행을 정렬해 SHA-256을 계산했다.

기본 18조합에서 두 모델 모두 기존 692쌍을 유지한다. 그중 498쌍은 두 해석기 모두 모델 사이의 같은 축 구간이 중첩되고 192쌍은 모두 비중첩이다. 2쌍은 판정이 달라진다. 전체 100조건에서는 3,868쌍 중 각각 2,952쌍, 912쌍, 4쌍이다. 해석기 간 차이가 있는 네 곳의 조합과 두 모델만 4·8·16·32분할로 다시 해석했다. 4·8분할에서는 양수이고 16·32분할 및 연속해에서는 음수다. 이 차이는 같은 위치에서의 모델 간 교집합 분류에만 해당하며, 각 모델의 초과 쌍을 없애지 않는다.


## 변경된 J37 배근의 재검산

최종 J37 모델 SHA-256은 ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69이다. 굽힘 상세 변경에 맞추어 18개 기둥과 21개 보의 주근 중심을 조정했다. 바로 전 J37과 모델을 비교한 결과 바뀐 항목은 designDetails.reinforcement의 bars에서 y 좌표 132개와 z 좌표 153개였다. 외부 탄성해석에 사용하는 재료, 단면, 축선, 강성, 하중, 패널면, 격막, 지점은 같다. 굽힘반지름과 횡보강 시공성은 해당 상세표에서 따로 확인한다.

두 해석기에 최종 모델의 100조건을 각각 다시 입력했다. 앞선 J37과 비교하면 각 해석기의 원시 결과는 모델 해시를 제외하고 모두 일치한다. 1.4배를 초과한 부재·조합 수는 기본 18조합에서 직접법 692쌍, 확대법 474쌍이고 전체 100조건에서 각각 3,868쌍과 2,824쌍이다. 두 방법 모두 지지면과 물리단부의 1.4배 초과는 0건이다. 전체 100조건의 기둥 단부 5% 초과는 직접법 8건, 확대법 48건이고 기초 부분접촉은 각각 600건 중 8건이다. 위치별 결과를 부재 전체의 적합 판정으로 확대하지 않는다.
