# 주차장 프로젝트의 검증 범위

[사용 절차와 입력 단위](../elastic/GARAGE_WORKFLOW.md) · [주차장 합성 예제](../../src/design/garage/example.js) · [설계 검증 워크플로](../../.github/workflows/design.yml)

## 무엇을 대조하는가

1. **하중과 구조 응답**. 분담면적, 개구부·중복 체적, 지점과 각 하중 단계의 힘·모멘트 평형을 확인합니다. 직선, 경사, 편심, 단부 회전 해제, 집중하중·분포하중, 뒤늦게 설치되는 상부 구속과 임시 작업하중을 닫힌 해와 비교합니다.
2. **원표 계산**. 표에 주어진 재료·입력·치수를 사용해 같은 값을 계산하고 인쇄 정밀도에서 대조합니다. 직접 일치, 다른 계산 가정에서의 일치, 입력 반올림 전파 범위, 차이·누락을 구분합니다. 반복 출력 및 계수 역산값은 독립 재현 건수에서 제외합니다.
3. **복원 배치의 부재력**. 골조에서 같은 부호·형식과 검토 구간을 찾습니다. 기둥 P·Mx·My는 한 조합의 같은 위치로 묶고 각 방향 전단은 해당 축력과 함께 표시합니다. 원표가 설계 그룹 포락이면 부재 하나의 절점 검증으로 해석하지 않습니다. 차이는 계산값에서 원표값을 뺀 값입니다. 분모가 0인 항목은 차이율 집계에서 제외합니다.
4. **지점과 제작 조건**. 전면적 하중으로 계산한 중심간 단순보, 순경간 자중·기둥면 검토, 양단 회전 해제 재해석을 구분합니다. 동일한 기준의 매트 강체·탄성판 응답을 나란히 표시합니다. 형식별 파일캡 대조는 자중 작용점, 축력, 모멘트를 순서대로 교체하여 매번 최댓값을 찾습니다. 도면상 수량이 바뀐 강연선은 별도 민감도에서만 비교합니다.
5. **판정과 개정 관리**. 보완 전후를 같은 위치·검토·조합별로 비교합니다. NG에서 확인 또는 미검토로 바뀐 항목은 OK에 포함하지 않습니다. 검토 대상의 대표 판정과 개별 세부 검토 수를 구분합니다. 입력·결과 변경 감지 및 재현 사본을 시험합니다. 별도 해석과 도면 가정은 자동 설계에 채택하지 않습니다.

## 로컬 시험

```sh
set -e
for test in tools/elastic/garage45*.mjs
do
  node --no-maglev --single-threaded-gc "$test"
done
```

공개 예제와 시험은 합성 데이터로 실행합니다. 원 설계 자료나 대형 해석 파일을 내려받지 않습니다. [CLI 재현 시험](../../tools/elastic/project44-cli.mjs)은 입력과 사본에서 얻은 결과 요약을 비교합니다. 주차장 테스트 외에도 기존 일반 골조·부재 설계 시험을 같이 실행합니다.

| 검사 | 확인하는 조건 |
|---|---|
| [골조](../../tools/elastic/garage45-frame.mjs)와 [부재력](../../tools/elastic/garage45-actions.mjs) | 변위·회전·반력·절단력, 희소 분해, 순차 설치, 연속 기둥과 강역 |
| [제작 부재](../../tools/elastic/garage45-precast.mjs)와 [강선 배치](../../tools/elastic/garage45-strands.mjs) | 제작·합성 단면, 도입·시공·사용응력, 수량 변경과 제작 상세의 분리 |
| [하중 가정](../../tools/elastic/garage45-span.mjs)과 [단부 해제](../../tools/elastic/garage45-release.mjs) | 비교 구간·부호·배분폭, 비대칭 및 불균일 재하 배제, 전체 재해석과 원안 보존 |
| [바닥판](../../tools/elastic/garage45-plate.mjs)과 [접합부](../../tools/elastic/garage45-cast-depth.mjs) | 개구, 구간별 배근, 시공 조건, 기둥과 보의 높이 중첩 및 정착 가능 영역 |
| [말뚝](../../tools/elastic/garage45-pile.mjs), [경계](../../tools/elastic/garage45-boundary.mjs)와 [매트](../../tools/elastic/garage45-supports.mjs) | 축력과 모멘트 동시 평형, 일렬 지지, 미확인 구속, 탄성판 및 연결 경계 대조 |
| [철근 적층 순서](../../tools/elastic/garage45-cap-layers.mjs) | 비대칭 철근의 유효깊이·방향별 강도, 재하별 반력 불변, 이력·복원과 대안 분리 |
| [중공판 전달 구간](../../tools/elastic/garage45-transfer.mjs) | 서로 다른 지름, 인쇄 구간의 열린 경계, 접착 시작점과 누락값, 대조 가설의 비채택 |
| [강선 도심 표시 정밀도](../../tools/elastic/garage45-centroid.mjs) | 단일 입력으로 기존 일치와 차이 항목 동시 재현, 서로 양립하지 않는 입력·명시 높이·자릿수 오류 배제 및 원안 보존 |
| [벽체 하부 지지](../../tools/elastic/garage45-strip.mjs) | 축선·벽 폭·오목한 경계와 중복, 시공·완성 재해석, 말뚝 반력의 평형·인발, 세분 탄성판과 독립군 분리 및 개정 무결성 |
| [경로](../../tools/elastic/garage45-path.mjs)와 [통합 시험](../../tools/elastic/garage45.mjs) | 입력 이력, 단계별 반력, 표시값 분해, 재해석·도면·계산서 및 저장 후 재현 |

[NumPy·SciPy 비교 프로그램](../../tools/elastic/garage45-independent.py)은 선택적 오프라인 검산용입니다. 절점·구속·단면·하중을 받아 강성과 하중을 다시 조립하고 희소 LU로 구한 변위·반력·부재력을 비교합니다. 같은 이상화 모델의 수치해를 확인하는 절차입니다. 원 해석 프로그램의 입력 동등성, 지반 정수 및 구조 안전성 검증은 별도로 필요합니다.

## 기술 자료

[콘크리트구조 설계기준 고시](https://www.law.go.kr/admRulInfoP.do?admRulSeq=2100000252436&chrClsCd=010202&urlMode=admRulRvsInfoR)와 [국가건설기준센터](https://www.kcsc.re.kr/)에서 프로젝트별 기준일과 조항을 확인합니다. [MIDAS 설계 옵션](https://support.midasuser.com/hc/ko/articles/30178026438553-Design-Code-Option), [벽체 설계 표기](https://support.midasuser.com/hc/ko/articles/30218184349977-Wall-Design), [말뚝 스프링](https://support.midasuser.com/hc/en-us/articles/29880843251225-Pile-Spring-Supports), [OpenSees Shell 요소](https://opensees.berkeley.edu/wiki/index.php/Shell_Element)는 해석 가정·출력 비교에 참고한 공개 자료입니다. 적용한 외부 프로그램 옵션과 원모델의 경계조건은 프로젝트별 확인 사항입니다.
