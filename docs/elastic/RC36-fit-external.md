# FIT36 외부 해석 재검증

[배근 검산 별책과 전체 판정](RC36-fit.md) · [R36 기준 검산](RC36.md) · [해석기별 일치 기록](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc36/fit-external.json)

보 주근의 높이를 조정한 FIT36 입력을 기존 OpenSees와 SciPy 어댑터에 각각 새로 전달해 100조건을 풀었다. 해석기별로 이전 ALT3 원시 파일의 SHA-256을 [공개 요약](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc36/ALT3-summary.json)과 먼저 맞췄다. 조합별 양단 모멘트와 지점반력, 잔차, 직접 10,130구간 및 확대 6,206구간의 정규화 해시가 각각 일치했다. 기둥 단부 5% 초과는 직접 16건·확대 24건, 전체 물리 단부 1.4배 초과는 각각 0건이다. 배근·정착·전단 내력 및 설계 적합성은 별도로 검토한다.

## 재현

저장소 루트에서 새 작업 경로를 사용한다. Node.js 24, OpenSeesPy 3.8.0.0을 쓸 수 있는 Python 3.12와 SciPy 1.17.0·NumPy가 있는 Python 3.11 기준이다. Linux에서는 각 `py -3.x`를 해당 환경의 실행 파일로 바꾼다.

```powershell
$d = 'tmp/fit36-new'
$tool = 'tools/elastic/rc36-fit-external.py'
node tools/elastic/rc36-fit-model.mjs --book $d
if ($LASTEXITCODE) { throw 'FIT36 Book failed' }
$fitArgs = @('--book',"$d/test-book.json",'--dir',"$d/results")
py -3.12 -B $tool @fitArgs --solve opensees
if ($LASTEXITCODE) { throw 'OpenSees failed' }
py -3.11 -I -B $tool @fitArgs --solve scipy
if ($LASTEXITCODE) { throw 'SciPy failed' }
py -3.11 -I -B -S $tool @fitArgs --check
if ($LASTEXITCODE) { throw 'FIT36 comparison failed' }
```

`--solve`는 해당 모델의 해시를 확인하고 지정한 폴더에 새 결과를 만든다. `--check`는 파이썬 표준 라이브러리로 두 원장의 모델명·원본 해시·해석기 버전과 조합을 확인한다. 해석기명, 모든 조합 결과, 잔차, 직접·확대 구간에서 모델명만 제외한 수치 및 식별자를 배열 순서대로 유지한다. 객체 키만 정렬하여 압축 JSON과 마지막 LF를 해시한다. 반올림하지 않는다. 기존 ALT3 원장이 있는 경우 `--check --reference DIR`로 그 원장의 원본 SHA와 정규화 SHA도 대조할 수 있다. 생성한 `fit-summary.json`은 저장소에서 `fit-external.json`으로 제공한다.

해석기 간 대조에는 동일 구간의 양의 교집합, 양끝 위치 허용차, 단부 판정, 양단 모멘트와 기초 반력 차를 사용한다. 같은 해석기에서 이전 수치와 비교하는 정규화 해시는 정확히 일치해야 한다. 운영체제나 수치 라이브러리 차이로 끝자리만 달라도 해시 비교가 실패할 수 있다. 이 경우 동일성 판정을 보류하고 환경과 수치 차이를 별도로 검토한다.
