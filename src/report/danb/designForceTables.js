import {fmt,label,ratio} from './designLabels.js';

const at=c=>c.at?.comboId??'—';
const pair=(a,b,n=2)=>fmt(a,n)+' / '+fmt(b,n);
const load=w=>w.inactive?'해당 축 무하중':w.load==='point'?'단순·집중':label(w.load);
const source=w=>w.source==='solver-loads'?'모델 하중':w.source==='declared-actions'?'입력 설계력':'—';
const face=w=>!w.loadedFace?'—':(w.loadedFace==='negative'?'−':'+')+w.axis;

export function deepTables(checks){
  const data=checks.filter(({c})=>c.deepBeam).map(({row,c})=>[row.id,c,c.deepBeam,c.deepBeam.stm]);
  const active=data.filter(([,,w])=>!w.inactive);
  const truss=active.filter(([,,,t])=>t);
  return [
    ['깊은 보 전단과 집중하중 구역','KDS 14 20 22 · kN, mm',
      ['부재','축','조합','선별','순경간','하중 경로','재하면','근거','Vu','상한','φVn'],
      data.map(([id,c,w])=>[id,w.axis,at(c),label(w.trigger),fmt(w.clearMm,1),load(w),face(w),source(w),
        fmt(w.demandKN),w.inactive?'—':fmt(w.phiLimitKN),fmt(c.phiVn)]),
      '재하면은 부재 국부축 기준입니다. 상한은 단면 전단의 상한값입니다. 하중 경로가 확인돼야 스트럿·타이·절점의 한도를 반영한 φVn을 표시합니다. 무하중 방향은 강도 검증에서 제외합니다.'],
    ['복부 철근과 적용 상세','면적 mm² · 간격 mm',
      ['부재','축','경로','Av / 최소','Avh / 최소','수직 / 수평 간격','간격 한도','교차 지수','상태','추가 확인'],
      active.map(([id,c,w,t])=>[id,w.axis,label(w.web),pair(w.Av,w.minAv),pair(w.Avh,w.minAvh),
        pair(w.spacing,w.horizontalSpacing),fmt(w.maxSpacing,2),fmt(t?.crossing,6),label(c.status),
        [...new Set([...(w.unresolved??[]),...(w.failed??[])])].map(label).join(' · ')||'—']),
      '면적과 간격 한도는 분포근 경로 기준입니다. 교차근을 선택하면 경사 스트럿을 가로지르는 보강의 지수·각도·유효 길이를 따로 검토합니다. 복부근 정착과 횡안정은 별도 항목입니다.'],
    ['스트럿·타이와 절점','KDS 14 20 24 · kN',
      ['부재','축','지점','θ °','지레팔 mm','스트럿 / 강도','타이 / 강도','반력 / 절점 한도','강도비'],
      truss.map(([id,c,w,t])=>[id,w.axis,label(t.side),fmt(t.thetaDeg,2),fmt(t.leverMm,2),
        pair(t.strutKN,t.phiStrutKN),pair(t.tieKN,t.phiTieKN),pair(t.reactionKN,t.phiNodeKN),ratio(c.forceRatio)]),
      '스트럿과 타이는 각 축력, 절점 한도는 등가 수직반력 기준입니다. 강도비에는 단면 전단 상한도 적용합니다. 정착과 복부 보강이 부족하면 강도비가 1 이하여도 불충족입니다.'],
    ['타이 정착과 재하 조건','가정값 포함 · mm',
      ['부재','지점 폭','등분포 kN/m','집중 kN','정착 구간','Ktr','소요 / 확보','고정면 휨 / 최소 kN·m'],
      truss.map(([id,,,t])=>[id,fmt(t.supportMm),fmt(t.udlKNm),fmt(t.pointKN),label(t.anchor),
        fmt(t.Ktr),pair(t.requiredMm,t.providedMm),pair(t.momentKNm,t.minMomentKNm)]),
      '동일 폐쇄근은 정착 구간에서도 입력한 횡보강이 같은 조건으로 유효하다고 가정합니다. 지점 폭·절점 형상·실제 순정착 길이와 국부 +y 방향의 타설 상부 가정을 도면과 대조하세요.']
  ];
}

const tube=t=>t?.shape==='BOX'||t?.shape==='PIPE';
export function steelTables(checks) {
  const data=checks.filter(({c})=>c.torsion).map(({row,c})=>[row.id,c,c.torsion]);
  const closed=data.filter(([,c,t])=>tube(t)&&c.id==='steel-torsion-strength');
  const strength=data.filter(([,c,t])=>tube(t)&&c.id==='steel-torsion-strength-combined');
  const h=data.filter(([,c,t])=>t.shape==='H'&&['steel-torsion','steel-torsion-strength',
    'steel-torsion-yield','steel-torsion-shear','steel-torsion-combined'].includes(c.id));
  const service=data.filter(([,c])=>c.id==='steel-torsion-combined');
  return [
    ['강관 비틀림강도','KDS 14 31 10 · 4.4.3.1',
      ['부재','조합','단면','제작','공칭 / 적용 mm','식','Fcr MPa','C mm³','상태'],
      closed.map(([id,c,t])=>[id,at(c),t.shape,label(t.fabrication),pair(t.nominalThickness,t.designThickness),
        t.branch??'—',fmt(t.Fcr,3),fmt(t.C,1),label(c.status)]),
      '비틀림 전단상수 C와 탄성해석용 비틀림상수 J를 구분합니다. 제작법이 불명확할 때 각형은 두께 0.93배, 원형은 공칭을 가정하고 제작법 확인을 보류합니다. 분할 가능 원형 단면은 길이에 따른 강도를 따로 확인하세요. 공칭 또는 조립 단면은 계산 대조용이며 적용 분류와 용접을 확인해야 합니다.'],
    ['강관 소요비틀림과 분기','강도조합 · kN·m',
      ['부재','조합','위치 m','|Tu|','φ','φTn','공칭두께 φTn','비','20% 초과','사유'],
      closed.map(([id,c,t])=>[id,at(c),fmt(c.at?.x),fmt(c.demand,5),fmt(t.phi),fmt(c.capacity,5),
        fmt(t.nominalCapacity,5),ratio(c.ratio),t.interactionRequired==null?'—':t.interactionRequired?'예':'아니오',label(c.reason)]),
      '반올림 전 값으로 판정합니다. 비틀림이 강도의 20%를 초과하는 위치에는 식 4.4-11을 적용합니다. 그 이하도 단독 비틀림강도와 축력·휨 및 전단을 비교합니다.'],
    ['강관 동시작용','동일 측점 강도조합',
      ['부재','조합','위치 m','식','축력비','휨비','전단비','비틀림비','상관식','상태'],
      strength.map(([id,c,t])=>[id,at(c),fmt(c.at?.x),t.interaction==null?'—':t.branch,ratio(t.axialRatio),ratio(t.bendingRatio),
        ratio(t.shearRatio),ratio(t.torqueRatio),ratio(t.interaction),label(c.status)]),
      '단독 비틀림 지배 위치와 다를 수 있습니다. 식 4.4-11에서 두 축 휨·전단은 각각 각형은 절댓값 합, 원형은 벡터 크기로 비교한 예비 검토입니다. 별도 전단비도 함께 확인합니다.'],
    ['H형강 비틀림과 뒴','국부 해 · kN·m, kN·m², MPa',
      ['부재','지배 항목','조합','위치 m','뒴 조건','Tsv / Tw','바이모멘트','τsv / τw','σw','상태'],
      h.map(([id,c,t])=>[id,label(c.id),at(c),fmt(c.at?.x),label(t.warping),pair(t.torqueSV,t.torqueW,4),
        fmt(t.bimoment,5),pair(t.tauSV,t.tauW,3),fmt(t.sigmaW),label(c.status)]),
      '6자유도 골조의 토크에서 부재별 뒴 응력을 복원했습니다. 뒴 미확인은 양단 자유 참고값입니다. 강도조합의 수직·전단응력은 KDS 14 31 10 4.4-12·13으로 비교합니다. 좌굴응력 4.4-14는 별도 해석이 필요합니다.'],
    ['강재 사용조합 안정 검토','단면 비교에 사용한 값 · MPa, m',
      ['부재','조합','Fa','Fb','Fv','KL/r','Fe′','증폭','Lb / Lc','추가 확인'],
      service.map(([id,c,t])=>[id,at(c),fmt(t.Fa,2),fmt(t.Fb,2),fmt(t.Fv,2),fmt(t.klr,2),
        fmt(t.FePrime,2),fmt(t.amplified,4),pair(t.Lb,t.Lc),t.stabilityReview?.map(label).join(' · ')||'—']),
      '압축 유효길이, H형강 횡비지지길이와 판폭두께비에 따라 허용응력을 제한합니다. 압축 증폭을 산정할 수 없는 경우에는 단면 응력만 참고하고 안정 검토를 보류합니다.'],
    ['비틀림 복합응력','사용조합 · 허용응력 예비 검토',
      ['부재','조합','위치 m','σN / σM','σw','τV','τsv / τw','수직비','전단비','합성비'],
      service.map(([id,c,t])=>[id,at(c),fmt(c.at?.x),pair(t.sigmaN,t.sigmaM,3),fmt(t.sigmaW),fmt(t.tauV),
        pair(t.tauSV,t.tauW,3),ratio(t.normalRatio),ratio(t.shearRatio),ratio(c.ratio)]),
      '응력은 MPa 단위입니다. 허용응력 대비 수직·전단 성분을 제곱합의 제곱근으로 비교한 프로그램 지표입니다. 강도조합의 KDS 판정과 구분합니다.']
  ];
}
