# 골조 단면과 배근 대안 비교

현재 모델을 그대로 두고 설계 조건을 바꿔 가며 검토한다. **충족**은 선택한 검토 범위의 결과다. 구조물 전체의 안전성, 최종 설계 승인, 시공용 배근표는 별도다. 모든 결과에 `designTransferAllowed=false`를 기록한다.

## 웹앱에서 시작하기

1. [일반구조설계](https://m-ill.github.io/s-structures/index.html)에서 **단면·배근**을 누른다. 현재 모델, RC 예제, 저장 파일 중 하나를 고른다. 원본은 변경하지 않는다.
2. 자중을 확인한다. 내장 자중이 켜져 있으면 변경 단면으로 다시 산정한다. 꺼져 있으면 원래 고정하중에 자중이 들어 있는지 확인한 뒤 **차이만 반영**하거나 **새로 가산**한다. 차분 방식은 고정하중 케이스, 콘크리트 단위중량, 슬래브 제외 두께, 기둥 분배 방식을 입력할 수 있다. 고정하중 합계 검사는 자중이 실제 포함됐다는 증명이 아니다. 혼합 또는 중복된 자중은 모델에서 먼저 정리한다.
3. 사용자 조합은 강도 또는 사용으로 직접 지정한다. RC는 강도 조합, 강재 예비 검토와 상대변위는 사용 조합이 필요하다. 형상, 배근 또는 둘 모두의 변경을 선택한다. 입력 검토만 할 수도 있다.
4. RC 주근과 띠, 골재, 피복, 시공 여유, 환경, 보 단부 간격 및 변위 한계를 확인한다. 같은 그룹명은 하나의 배치로 탐색한다. 부재 잠금은 형상과 배근을 묶어 고정한다. 부재력과 상대변위는 잠금과 관계없이 다시 계산한다.
5. 필요하면 **목표별 대안 교차검토**를 켠다. 균형, 콘크리트량, 금속 중량으로 따로 탐색하고 비용을 선택하면 단가 기준 탐색을 추가한다. 같은 입력에서 각 대안을 다시 해석한 뒤 처음 요청한 목표로 평가한다.
6. **검토 실행** 후 부재명을 눌러 전후 단면과 지배 조합, 위치, 동시 설계력을 확인한다. **검토 기록**에는 미검토·제외 범위, 후보 수, 되돌린 변경과 간격 충돌이 남는다.
7. **단비 계산서**에서 인쇄·PDF 또는 글꼴을 포함한 HTML을 만든다. **검토안 사본**은 선택 항목을 충족한 골조에서 기존 연결 상세가 없고 저장·재개방 대조를 통과해야 활성화된다. 입력과 기록에는 프로젝트 데이터가 포함된다.

## 로컬 도구 및 에이전트 입력

Node.js 24에서 아래 명령의 출력 경로는 새 폴더여야 한다. 다른 프로그램이나 외부 AI 서비스에 입력을 보내지 않는다.

```sh
node tools/elastic/design-project.mjs --example review-demo
node tools/elastic/design-project.mjs review-demo/input.json review-repeat
```

`input.json`, `review.json`, `summary.json`, `members.csv`, `danb.html`을 기록한다. 검증 가능한 경우에만 `review.book.json`도 쓴다. 실행 성공은 파일 작성 성공이다. 후속 도구는 `status`, `missing`, `copyLimit`, `truncated`, `after.ng`, `after.unchecked`를 함께 확인한다. 과거 검토 기록을 열어도 입력만 읽고 새 계산을 요구한다. 식별값은 우발적 변경을 감지하는 수단이며 전자서명 기능은 없다.

```js
import {runDesign, verifyDesign, DESIGN_VERSION} from './src/design/engine/index.js';
const request = {
  version: DESIGN_VERSION, model,
  analysis: { selfWeight: 'delta', deadCaseId: 'D', columnWeight: 'udl' },
  settings: { mode: 'both', goal: 'balanced', compareGoals: true, step: 50, span: 1,
    deflectionLimit: 250, maxTrials: 12, maxIterations: 3 },
  seed: { fy: 400, fyt: 400, cover: 45, aggregate: 20, tolerance: 5 },
  catalog: { beam: { diameter: [19, 22, 25], spacing: [75, 100, 125] } }
};
const result = runDesign(request);
verifyDesign(result, request);
```

위 예시는 원래 자중이 D에 포함된 경우다. `model`은 정규화한 S-Structures 모델이다. `selfWeight`는 `native`, `delta`, `add` 중 하나다. 내장 자중이 꺼진 모델의 CLI 입력에는 반드시 처리 방식을 명시한다. `analysis.comboTypes`는 사용자 조합 ID별 `strength` 또는 `service`를 받는다. `members`에는 부재별 `id`와 선택 항목 `group`, `locked`, `locks`, `seed`, `clearLength`를 줄 수 있다. 잠금 키에는 `b`, `h`, `diameter`, `top`, `bottom`, `side`, `tie`, `spacing`, `cover` 또는 강재 `sectionId`가 있다. 실제 모델에 연결된 균일 배근은 자동 잠금한다. 복합 상세는 묵시적으로 치환하지 않는다.

| 구분 | 단위와 규칙 |
|---|---|
| b, h, cover, aggregate, spacing, tolerance | mm. 피복은 외곽 띠까지, 간격은 띠의 중심 간격 |
| diameter, tie | KS 철근 호칭 숫자. 실제 지름과 공칭면적은 제품표에서 조회 |
| top, bottom, side | 상·하부 총 개수와 모서리를 제외한 측면당 추가 개수 |
| fc, fy, fyt | MPa. 각각 콘크리트, 주근, 횡철근 |
| length, clearLength, x | m. 부재 길이, 순경간, 국부축 측점 |
| N, Vy, Vz, T, My, Mz | kN 및 kN·m. 해석기 국부축 동시력, 압축 N 음수 |
| deflectionLimit, maxMovementMm | 상대변위 분모 L/n과 사용 조합 절점 변위 한계 mm |
| goal | balanced, concrete, steel, cost. 비용은 prices에 concrete 원/m³, rebar 및 steel 원/kg 입력 |

외부 설계력은 `model` 대신 `actionScope: 'strength-cuts-mm-m-kN-MPa'`와 `schedule`을 준다. 각 행에 `id`, `kind`(beam 또는 column), 형상·재료·배근·길이, `comboIds`와 `demands`가 필요하다. 측점은 조합 ID `comboId`, `x`, `side`(left, right 또는 point)와 6성분을 모두 갖춰야 한다. 누락 조합, 중복 측점, 전부 0인 부재는 거부한다. 서로 다른 조합의 절댓값을 섞지 않는다. 이 방식은 주어진 설계력에 대한 대안 비교이며 단면 변경 후 원래 구조의 재해석이 필수다.

## 자동 변경과 재해석을 읽는 법

- `settings.compareGoals`의 기본값은 꺼짐이다. 골조 모델의 변경 검토에서만 켤 수 있다. 여러 목표를 비교하면 계산량이 늘어난다. `comparison.trials`의 `searchScore`는 각 탐색의 자체 점수다. `summary.objective`는 공통 목표로 다시 산정한 비교값이다. `eligible`과 `selected`를 구분한다. 새 판정이 모두 충족된 골조만 다른 탐색 결과로 교체한다. 충족한 대안이 없으면 처음 요청한 탐색의 결과와 미해결 내역을 유지한다. 서로 다른 골조에서 유리한 부재만 골라 합치지 않는다.
- 단면 축소로 자중이 줄면 종전 부재력에 의한 국부 판정만으로는 유효한 대안을 놓칠 수 있다. 앞서 검토한 골조가 충족 상태이고 통상 탐색으로 더 개선되지 않을 때, 강도 또는 여유율만 걸린 가벼운 RC 후보를 한 반복에 전체에서 최대 두 개까지 추가 해석한다. 자중이 실제로 감소하고 재분배까지 반영해 검토를 통과해야 채택한다.
- `history[].attempts[]`에서 `phase`가 `weight`인 기록은 이전 부재력으로 걸린 검토비 `localPeak`, 다시 해석한 그룹의 단면강도·여유율 중 최대 검토비 `actualPeak`, 직전 안 대비 전체 자중 증감 `deltaKN`(kN)을 담는다. 계산이 실패한 경우에는 누락값과 거절 이유를 확인한다. `truncated`는 후보 선별 또는 추가 해석 수의 제한을 알린다.

## 검토와 탐색의 한계

- 일반 각주형 직사각형 RC 보·기둥과 강재 H·BOX·PIPE를 대상으로 한다. 원래 모델의 총단면 강성으로 해석하고 허용된 모델에서 직접 2차 해석을 지원한다. 제외된 부재와 미검토 사항을 따로 남긴다. 변위는 사용 조합 표본이다. 균열 유효강성, 재령·지속하중·시공순서를 반영한 장기 처짐과 건물 전체의 내진 성능은 인증하지 않는다.
- RC는 실내 보통중량, 한 면 한 줄, 같은 호칭의 주근과 외곽 띠를 사용한다. 공칭 및 안쪽 이동 위치에서 축력·양축 휨, 전단 양방향, 비틀림 한계와 배근을 검토한다. 피복·순간격·띠 간격에 불리한 여유를 적용한다. 임의의 비대칭 오차 전부와 정착·이음·조인트·보조띠·기초·지반은 별도다. 사본의 가정 철근 인장강도 1.15 fy는 재료 입력용이며 이 판정에 사용하지 않는다.
- 보 균열 제어 간격은 환경을 선택한 경우에 한해 양면 휨철근과 깊이 900 mm 초과 보의 표피철근을 검토한다. 간편 응력 2fy/3과 건조 280, 그 외 210을 사용한다. 휨 반전을 고려해 두 측면의 전체 높이에 균등 배치하고 위·아래 절반에 각각 추가 측근을 두는 것은 프로그램의 보수적 가정이다. 상세 간격식의 통과가 균열폭이나 수밀성 확인을 대신하지 않는다. 노출 환경은 프로젝트별로 판단한다.
- 강재는 사용 조합 허용응력과 세장비·탄성 횡좌굴 예비 비교다. 국부좌굴, 강재 비틀림, 접합과 강도기준의 최종 검토는 별도다.
- 후보는 유한 목록이다. 기본 치수 증감은 최초 단면 기준, 같은 배치끼리 그룹화한다. 그룹당 후보 상한은 25만 조합이다. 비용과 내력 추정치로 정밀 검토 순서를 정한다. 새 불충족·미검토 또는 기존 문제 악화가 생기면 변경 묶음을 되돌리고 부분안을 재검토한다. 채택안의 자중과 부재력은 최초 모델부터 다시 계산해 대조한다. 선별, 반복 한도와 그룹별 개선 방식 때문에 전역 최적해를 보장하지 않는다.
- 균형 목표는 초기 콘크리트 체적과 금속 합계 중량에 대한 비율의 평균이다. 철근량은 주근과 가정한 후크를 포함한 띠의 비교 물량이다. 정착·이음·손실·가공 등 발주 수량과 공사비는 별도다.

## 근거와 시험

[실제자료 비교와 한계](https://github.com/m-ill/s-structures/blob/main/docs/checks/PROJECT_DESIGN.md) · [도입 전 체크포인트](https://github.com/m-ill/s-structures/blob/main/docs/checks/RC40-checkpoint.md)

적용한 조항의 판본은 [KDS 14 20 20](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2020%3A2022-01-11), [KDS 14 20 22](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2022%3A2022-01-11), [KDS 14 20 30](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2030%3A2021-02-18), [KDS 14 20 50](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2050%3A2022-01-11), [KDS 14 20 80](https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2080%3A2024-01-25)에서 확인한다. 해당 사업의 발주 조건과 적용판을 별도로 확인한다.
