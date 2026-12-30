# ALT4 보 단면 시험안 외부 검산

[배근 검산 별책과 전체 판정](RC36-fit.md) · [R36 기준 검산](RC36.md) · [수치 요약](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc36/ALT4-summary.json) · [100조건 변화](https://github.com/m-ill/s-structures/blob/main/verification/evidence/rc36/ALT4-history.json)

**ALT4는 미채택 시험안이다.** [R35·ALT3와 같은 해석 조건](RC36-alt-external.md)에서 보 단면과 이에 따른 하중을 변경했다. 고정 지점에 직접 작용하는 자중을 제외한 지진중량 합계는 1,558.938984 kN, 네 방향 밑면전단력의 절댓값은 각각 233.8408476 kN이다.

## 독립 해석 결과

각 칸은 기본 18조합 / 전체 100조건 순이다. 축별 부재·조합 수와 물리 단부의 개별 축 초과 수를 구별한다.

| 계산 경로 | 축별 1.4배 | 순경간 포함 | 동시 합성 | 기둥 단부 5% | 전체 단부 1.4배 |
|---|---:|---:|---:|---:|---:|
| 직접 | 686 / 3,836 | 686 / 3,828 | 418 / 2,278 | 10 / 64 | 0 / 0 |
| 확대 | 504 / 2,932 | 472 / 2,836 | 308 / 1,768 | 8 / 76 | 0 / 0 |

OpenSees 8분할 및 SciPy 연속해의 100조건 비교에서 직접 10,042구간과 확대 7,020구간의 식별자와 단부 초과 판정이 일치했다. 합성 구간을 포함하며 모든 대응 구간은 양의 폭으로 겹쳤다. 직접 경계의 최대 차이는 0.004729 mm, 물리 단부 모멘트 최대 차이는 2.087×10⁻⁷ kN·m였다.

- 기본 직접해에서 R35의 692쌍 중 84쌍이 같은 축에서 겹쳤다. 602쌍은 위치나 축이 달라졌고 6쌍은 ALT4에서 빠졌다. ALT3의 688쌍과 대조한 결과는 각각 88쌍, 598쌍, 2쌍이었다. 추가 부재·조합은 두 대조 모두 0쌍이었다.
- ALT3에서 빠진 두 쌍은 `MAX-EX-N` C311과 `MAX-EX-P` C301이다. 전자의 1차 양단 Mz는 +38.568671/−9.247020에서 +40.889795/+1.789143 kN·m로 바뀌었다. 내부 영점 2.419834 m는 3 m 부재의 연장선 3.137272 m로 이동했다. ALT3의 폭 20.883 mm 초과 구간이 ALT4에는 없다. 두 부재 모두 ±5% 편심에서 My 초과가 남는다.
- 전체 100조건에서 ALT3 대비 직접해 12쌍이 빠지고 4쌍이 새로 발생했다. 순경간은 8쌍이 빠지고 8쌍이 추가되어 동일한 3,828쌍이다. 확대해는 32쌍이 빠지고 220쌍이 추가되었다. 기둥 단부 5% 초과는 직접 16→64, 확대 24→76건으로 늘었다. 어떤 값도 기존 설계 판정을 바꾸지 않는다.

## 재현

저장소 루트에서 비어 있는 새 디렉터리를 사용한다. OpenSeesPy 3.8.0.0이 설치된 Python 3.12와 SciPy 1.17.0·NumPy가 설치된 Python 3.11을 사용했다. Linux에서는 각 `py -3.x` 대신 해당 Python 환경의 실행 파일을 지정한다.

```powershell
$work = 'tmp/alt4-new'
$tool = 'tools/elastic/rc36-alt4-external.py'
New-Item -ItemType Directory -Path $work -ErrorAction Stop
node --no-maglev --single-threaded-gc tools/elastic/rc36-alt4.mjs --book "$work/book"
if ($LASTEXITCODE) { throw 'Book export failed' }
$study = @('--book',"$work/book/test-book.json",'--dir',"$work/results")
py -3.12 -B $tool @study --solve opensees
if ($LASTEXITCODE) { throw 'OpenSees failed' }
py -3.11 -I -B $tool @study --solve scipy
if ($LASTEXITCODE) { throw 'SciPy failed' }
py -3.11 -I -B -S $tool @study --check
if ($LASTEXITCODE) { throw 'External comparison failed' }
```

`--check` 대조에는 Python 표준 라이브러리만 쓴다. 두 솔버의 원본 JSON은 계산한 로컬 폴더에 남긴다. `summary.json`과 `opensees.csv`, `scipy.csv`를 생성한다. 두 CSV는 기본 18조합 직접해의 축별·합성 구간 1,828개를 담는다. R35와 ALT3의 보관된 기본 직접해 원장에도 대조한다. 별도로 R35·ALT3의 100조건 원본을 [기존 절차](RC36-alt-external.md)에 따라 생성했다면 `--check --history PARENT`로 두 경로의 변화를 `history.json`에 기록할 수 있다. `PARENT`에는 `R35`, `ALT3` 두 하위 결과 폴더가 필요하다. 기존 출력과 값이 다르면 덮어쓰지 않는다.
