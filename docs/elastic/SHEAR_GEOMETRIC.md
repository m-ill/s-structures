# 전단변형을 반영한 탄성 기하강성

## 선택과 적용 범위

`analysisSettings.elasticGeometricStiffness`를 `timoshenko-consistent-v1`으로 지정하면 Direct 2차해석과 선형좌굴의 전단변형 활성 등단면 보에 아래 식을 적용한다. 전단변형 여부는 전체 설정과 부재별 재지정으로 정한다. 미지정 상태로 돌아갈 때는 설정 키를 삭제한다. 다른 값은 모델 검증에서 `BAD_SHEAR_DEFORMATION_SETTING`, 저수준 조립에서 `ELASTIC_GEOMETRIC_STIFFNESS_UNSUPPORTED`로 거부한다.

- 키가 없는 기존 모델은 기존 기하강성 및 경고를 유지한다. 전단변형을 끈 휨부재는 Euler–Bernoulli 식을 쓰고 축력 전용 부재는 기존 트러스 식을 쓴다.
- 전단변형을 켠 부재는 두 방향의 유효 전단면적이 모두 필요하다. 단면 형상에 근거한 값과 사용자가 지정한 값을 허용한다. 형상 근거가 없는 `0.9A-engineering-fallback`은 해당 방향의 전단면적을 지정할 때까지 `TIMOSHENKO_KG_SHEAR_AREA_REQUIRED`로 차단한다.
- 전단변형 활성 부재의 변단면과 분포 탄성기초는 각각 `TIMOSHENKO_KG_TAPER_UNSUPPORTED`, `TIMOSHENKO_KG_FOUNDATION_UNSUPPORTED`로 중단한다. 부재 누락, 전단 설정 충돌, 유효하지 않은 계수에도 사유 코드와 부재 ID를 반환한다.
- 축력은 기존 경로가 계산한 부재별 대표값이다. 부재 안에서 축력이 크게 바뀌거나 부호가 달라질 때는 하중점과 변화 구간을 기준으로 나누어 수렴을 확인한다. 이 식은 소변위 탄성 보의 횡변위 기울기 에너지에 한정한다. 재료 비선형, 추종하중, 비틀림 좌굴에 대한 검증을 제공하지 않는다.

## 요소식과 부호

$L$은 강체 단부를 뺀 유효 길이, $r=x/L$, $S=GA_s$, $\phi=12EI/(SL^2)$이다. 국부 휨 자유도를 $q=[v_i,\theta_i,v_j,\theta_j]^T$로 둔다.

| 횡변위 | 휨강성 | 전단강성 | 0부터 센 국부 자유도 | 회전 부호 |
| --- | --- | --- | --- | --- |
| 국부 y | $EI_z$ | $GA_y$ | 1, 5, 7, 11 | $+\theta_z$ |
| 국부 z | $EI_y$ | $GA_z$ | 2, 4, 8, 10 | $-\theta_y$ |

현의 기울기 $d=(v_j-v_i)/L$, 평균 회전 $m=(\theta_i+\theta_j)/2$, 회전차 절반 $h=(\theta_j-\theta_i)/2$를 둔다. [정적 변위 형상함수](../../src/solver/frame/beamInterpolation.js)의 도함수는 다음과 같다. 전단변형이 있으면 단면 회전과 횡변위 기울기가 서로 다르다.

$$
v'=d+\frac{m-d}{1+\phi}(1-6r+6r^2)+h(2r-1).
$$

세 다항식은 $0\le r\le1$에서 직교하며 제곱 적분값이 각각 $1,1/5,1/3$이다. 따라서 한 평면의 기하강성은 아래 이차형식으로 정해진다.

$$
q^TK_gq=N\int_0^L (v')^2 dx
=NL\left[d^2+\frac{(m-d)^2}{5(1+\phi)^2}+\frac{h^2}{3}\right].
$$

$\phi=0$에서 $N/(30L)$로 묶은 기존 행렬의 계수 $36,3,4,-1$이 복원된다. $\phi$가 매우 커도 현의 기울기와 역대칭 회전 항은 남는다. 두 단부의 같은 병진은 기여가 0이고, 현과 단부가 함께 $\theta$만큼 돌면 $NL\theta^2$가 된다.

전단계수와 요소행렬 항은 [OpenSees ElasticTimoshenkoBeam3d의 국부 강성과 기하강성](https://github.com/OpenSees/OpenSees/blob/master/SRC/element/elasticBeamColumn/ElasticTimoshenkoBeam3d.cpp#L1012-L1052)과 대조했다. 여기서 부재 축력에 의한 에너지는 위 다항식을 적분해 직접 검산한다.

[공용 조립](../../src/solver/geometricStiffness.js)에서는 두 평면의 부호를 반영한 뒤 기존 강체팔 및 국부축 변환을 적용한다. Direct는 인장 양수 $N$으로 $K_t=K_e+K_g(N)$을 구성한다. 선형좌굴은 압축 양수 $P$로 $K_eu=\lambda K_g(P)u$를 푼다. 선택한 선행조합의 압축력에 같은 하중계수를 적용한다.

## Direct 안정성 판정

[접합부 축약](../../src/solver/pdelta/connectionCondensation.js)은 탄성강성, 기하강성, 회전스프링을 합친 뒤 단부 하중과 함께 처리한다. 단부력 복원에는 부재면 회전을 사용한다. 응답을 푸는 유한요소 행렬과 [안정성을 판정하는 행렬](../../src/solver/pdelta/beamColumnStability.js)을 구별한다. 거친 분할에서는 두 값이 눈에 띄게 다를 수 있다.

일정한 압축력 $P=-N$에 대한 에너지는 다음과 같다.

$$
\Pi=\tfrac12\int_0^L \left[EI(\theta')^2+S(v'-\theta)^2-P(v')^2\right]dx .
$$

변분하면 $(S-P)v'-S\theta=Q$가 일정하고 $EI\theta''+S(v'-\theta)=0$이다. 강체 현회전을 빼고 두 단부 사이 횡변위 차를 0으로 두면 $b^2=PL^2/[EI(1-P/S)]$, $t=b/2$, $s=\sin(t)/t$, $g=(s-\cos t)/t^2$에 대해 대칭·역대칭 단부 회전의 강성은 다음과 같다.

$$
k_+=\frac{EI}{L}\frac{2s}{g+\phi s/3},\qquad
k_-=\frac{EI}{L}\frac{2\cos t}{s}.
$$

회전 블록의 대각과 비대각은 각각 $(k_++k_-)/2$, $(k_+-k_-)/2$이다. 무축력 극한은 $k_+=6EI/[L(1+\phi)]$, $k_-=2EI/L$이다. 작은 $t$에는 급수를, 인장에는 쌍곡함수를 쓴다. 이 해석식으로 단부와 전체 구속계의 안정성을 별도로 검사한다. 양단 이동과 회전을 모두 구속해도 내부 모드 $b=2\pi$에 도달하면 중단한다.

`pdelta.includeTensionKg=false`를 지정하면 두 정식화 모두 응답 계산과 임계하중 탐색에서 인장 기하강성을 제외한다. 압축과 인장이 함께 작용한 이전 결과에 제외 표식 `stability.critical.includeTensionKg=false`가 없으면 임계하중을 다시 계산한다.

## 선형좌굴 결과 사용

선형좌굴은 요소 행렬의 고유치이므로 압축 부재를 세분해 하중계수와 모드 형상을 확인한다. `TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED`가 이 검토를 안내한다. 전단변형을 반영하는 압축 부재에 회전 해제가 있으면 내부 자유도가 소거되는 문제를 피하도록 `TIMOSHENKO_KG_BUCKLING_RELEASE_UNSUPPORTED`로 중단한다. 첫 모드가 부재의 양단고정 내부 임계하중에 도달하거나 요청한 모드 중 하나라도 $\lambda P\ge S$라면 `TIMOSHENKO_KG_BUCKLING_REFINEMENT_REQUIRED`로 차단한다.

전단변형 일관식을 사용하는 좌굴의 기본 반복상한은 180회다. 8분할 4모드 시험에서 기본값으로 잔차 허용치 $10^{-7}$를 만족했고, 60회로 제한하면 `BUCKLING_RESIDUAL_NOT_CONVERGED`로 중단했다.

## 검산과 재현

전체 소스 저장소에서 `node --test tests/elastic-shear-geometric.mjs`로 검산 코드를 실행한다. 이 시험 파일은 실행 ZIP에 포함되지 않는다. 형상함수 미분의 3점 Gauss 적분, 두 휨축의 회전 부호, 압축·인장, 전단변형이 작거나 큰 극한, 회전스프링과 핀, 강체팔, 구속변위, 수렴 실패, 기존 계산 경로를 확인한다.

전단을 고려한 기둥의 임계하중에는 [Engesser 식을 설명하는 SSRC 논문](https://files.ssrcweb.org/proceedings/2016/strong-axis-flexural-buckling-of-cellular-and-castellated-members.pdf#page=3)의 전단강성 보정과 같은 관계를 쓴다. 단부 조건에 따른 파수와 아래 수치는 이 문서의 에너지식에서 구했다.

검산용 기둥은 $L=4$ m, $EI=16{,}000$ kN·m², $S=12{,}000$ kN이다. 연속체 임계하중은 $P_{cr}=EI b^2/(L^2+EI b^2/S)$이다. 고정–핀의 첫 비영근은 $\tan b=b/(1+\phi b^2/12)$에서 구한다.

| 단부 조건 | $b$ | 연속체 임계하중 (kN) |
| --- | --- | --- |
| 고정–자유 | $\pi/2$ | 2,046.588257 |
| 핀–핀 | $\pi$ | 5,415.518756 |
| 고정–핀 | 4.181138863 | 7,115.650904 |
| 고정–고정 | $2\pi$ | 9,202.711220 |

고정–자유 기둥에 압축력 1,000 kN과 끝단 횡력 $H=10$ kN을 적용했다. $a=1-P/S$, $k=\sqrt{P/(aEI)}$일 때 끝단 변위의 정해는 $H[\tan(kL)/(ak)-L]/P$이다. Direct 임계하중 탐색은 2,046.587944 kN을 얻었다. 다음 표는 응답과 선형좌굴이 요소 수에 따라 어떻게 바뀌는지 보여 준다.

| 요소 수 | 끝단 횡변위 크기 (mm) | 선형좌굴 계수 × 1,000 kN |
| --- | --- | --- |
| 1 | 31.530055 | 2,113.695345 |
| 4 | 31.884429 | 2,050.340126 |
| 16 | 31.906884 | 2,046.820915 |
| 32 | 31.908005 | 2,046.646399 |
| 연속체 | 31.908379 | 2,046.588257 |

[복원 3층 입력 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/tools/p21/browser-pilot-input.mjs)의 RC 기둥 `rcsq400`과 보 `rc3050`은 모두 $A_y=A_z=5A/6$이다. 두 단면의 유효 전단면적은 각각 약 0.133333 m²와 0.125 m²이며 39개 부재의 입력과 조립을 검사한다. 복원 모델은 이전 원본과의 일치 여부를 입증하지 않는다.

## 기록 확인

이전에 전개한 해석 모델을 직접 전달하면 현재 기하강성 설정과 대조한다. 일관식을 선택했을 때는 원본 입력의 식별값도 같아야 한다. Direct 포락 계산에 전달한 기존 성공 기록의 기하강성 설정이나 혼합 축력의 인장 제외 표식이 맞지 않으면 해당 조합을 다시 푼다. 이미 실패한 계산은 실패 기록을 유지한다.

설정이 명시된 경우 조립 요약, Direct 조합별 `tangent`, `result.pDelta`, 좌굴의 `geometricStiffness`에 `elasticGeometricStiffness`를 기록한다. 요약의 `timoshenkoConsistentCount`는 조립에 참여한 전단변형 부재 수다. 전단을 끈 부재, 트러스, 조립에서 제외한 인장 부재가 전체라면 0이 될 수 있다. 1차 해석과 별도 비선형 조립의 원래 정식화 표시는 그대로 유지한다.
