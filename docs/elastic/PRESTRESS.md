# 중력 선행 고유치 해석과 결과 검증

## 입력과 계산

모달 또는 응답스펙트럼 케이스에 `prestressed: true`와 등록한 `gravityCombinationId`를 지정한다. 예시는 모델에 `D_ONLY` 조합이 있는 경우다.

```js
const settings = { modalModeCount: 3, prestressed: true, gravityCombinationId: 'D_ONLY' };
const result = runAnalysisCase(model, { id: 'MG', kind: 'modal', settings });
```

일반 실행과 Worker는 현재 모델의 활성 조합으로 Direct 2차해석을 다시 수행한다. 저장된 접선행렬을 재사용하지 않는다. 이름이 중복되거나 비활성인 조합, 수렴하지 않은 선행해석, 인장 전용 또는 압축 전용 부재처럼 활성집합을 검증할 수 없는 입력은 중단한다. 등록한 케이스와 호출의 중력 조합이 다르면 Worker와 고유치 어댑터는 `PRESTRESS_GRAVITY_COMBINATION_CONFLICT`를 반환한다.

Direct의 인장 양수 축력과 동일한 `pdelta.includeTensionKg` 기준으로 접선강성 Kt = Ke + Kg를 재조립한다. 인장 기하강성을 제외하더라도 해당 부재의 탄성강성과 원래 축력은 유지한다. 압축과 인장이 함께 있으면 임계하중 탐색에서도 인장 제외 여부를 대조한다.

[전단변형 일관식](SHEAR_GEOMETRIC.md)은 모델의 `analysisSettings.elasticGeometricStiffness`에 `timoshenko-consistent-v1`을 지정한 경우만 사용한다. 케이스별 설정으로 입력 모델의 정식화를 바꿀 수 없다. 전단변형을 끈 부재, 축력 전용 부재, 인장을 제외한 부재는 일관식 적용 개수에 포함하지 않는다. 설정 키가 없는 모델은 기존 정식화와 경고를 유지한다.

## AI 조회와 계산서

- 선행 모달의 `payload.prestress.basis`는 `elastic-gravity-tangent-v1`이다. 조합, 하중 및 축력 해시, 인장 포함 여부, 제외한 인장 부재 수, 기하강성 정식화와 제한 코드를 담는다. 선택 모델은 일관식 조립 개수도 기록한다. 수치가 0인 축력도 조립 행에 포함될 수 있다. 모드 형상은 질량 정규화 값이며 하중에 의한 변위로 읽지 않는다.
- 조회와 계산서는 Direct 최종 반복, 최종 축력, 재조립한 접선, 모델 설정을 대조한다. 확인할 수 없는 이력은 `EIGEN_PRELOAD_UNQUALIFIED`로 차단한다. 이전 기본 정식화 자료에 축력 해시가 없으면 모델 도메인이 일치하고 최종 반복으로 확인 가능한 경우만 허용한다. 일관식 선택이나 실제 인장 제외 이력이 있으면 다시 계산한다.
- 중력 선행 응답스펙트럼은 Kt로 모드를 구하지만 부재력 회복에는 Ke를 사용한다. 결과는 `preliminary`이고 `PRESTRESS_RSA_MEMBER_RECOVERY_UNVERIFIED`로 설계 전달을 막는다. 하중별 응답은 검토용으로 유지하고 이력은 요약만 전달한다. 이전 Worker 결과의 근거와 차단 정보가 누락되면 `PRESTRESS_TANGENT_MISMATCH`로 중단한다. 별도 [탄성 동적 계산서·AI 조회](DYNAMICS.md)는 계속 `DYNAMIC_PRESTRESS_UNSUPPORTED`를 반환한다.
- [선형좌굴](BUCKLING.md)은 압축만 반영한다. 전단변형 일관식 사용 시 `summary.shearReview`는 지배 부재, 국부 처짐 방향, 기준 압축력 P와 전단강성 GAₛ를 표시한다. 모델 단면과 재료에서 GAₛ를 다시 구해 최대 P/(GAₛ)를 확인한다. 첫 좌굴계수와 반환된 최대 좌굴계수에 대해 λP/(GAₛ)가 모두 0 이상 1 미만인지 검토한다. 비율이나 `TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED` 경고가 누락되면 조회와 계산서를 차단한다. 부재 분할에 따른 좌굴계수 수렴은 별도로 확인한다.

## 검증

저장소 루트에서 다음 명령을 실행한다.

```sh
node --test tests/elastic-prestress-consistency.mjs tests/elastic-worker-prestress.mjs tests/elastic-eigen-packet.mjs tests/elastic-eigen-access.mjs tests/elastic-buckling-basis.mjs
```

독립 예제는 길이 4 m, 끝 질량 1 t, EI = 20,000 kN·m², GAₛ = 400,000 kN인 외팔보다. 끝단 병진과 회전에 대한 처짐 기울기의 곱을 3점 가우스 구적으로 적분하고 질량 없는 끝 회전을 소거해 ω² = (Kvv − Kvθ²/Kθθ)/m을 구한다. 압축과 인장 각 100 kN, 전단변형 설정, 기하강성 정식화, 인장 포함 여부의 16가지 조합을 모달 및 응답스펙트럼과 비교한다.

| 전단변형 활성, 인장 100 kN | 첫 각진동수 (rad/s) |
| --- | ---: |
| 인장 제외 | 30.47609833 |
| 인장 포함, 기존 정식화 | 30.96318169 |
| 인장 포함, 전단변형 일관식 | 30.96280025 |

추가 시험은 압축 100 kN과 인장 50 kN이 함께 있는 모델, 사용자 단면·재료의 단위 환산, JSON 복원과 이력 손상, 실제 Node Worker의 케이스 ID 실행 및 선행 응답스펙트럼의 설계 전달 차단을 검증한다.
