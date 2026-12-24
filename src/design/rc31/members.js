import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {REBAR_CATALOG_ID, rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';
import {resolveSectionRecord} from '../../materials/registry.js';
import {perimeterBarLayout} from '../rc/perimeterBarLayout.js';
import {fitSpatialHoopBars} from '../rc/fitSpatialHoopBars.js';

const size = diameter => rebarCatalogProduct({diameter}).diameterMm / 1000;
const sourceNote = '3층 합성 골조의 시험용 배근안. 독립 설계 검토 및 제작 승인 별도.';
const kds = 'KDS-142020-2022', detailing = 'KDS-142050-2022';
const catalog = {barCatalogId:REBAR_CATALOG_ID,barProductGrade:'SD400',barMaterialId:'SD400@1',
  stirrupCatalogId:REBAR_CATALOG_ID,stirrupProductGrade:'SD500',stirrupMaterialId:'SD500@1'};

function geometry(m, member) {
  const section = resolveSectionRecord(m, member.secId);
  const [a,b] = [member.n1,member.n2].map(id => m.nodes.find(n => n.id===id));
  if(section?.shape!=='RECT'||!a||!b) throw new Error('RC31_RECTANGULAR_MEMBER_REQUIRED');
  return {B:section.params.B/1000, H:section.params.H/1000, length:Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)};
}

function cage({B,H,length}, {column,x,cover,main,sideBar,sidePairs,faceCount,hoop,spacing,closureSeparation,rc34Layout,rc34Plane}) {
  const tieDiameter=size(hoop), insideRadius=2*tieDiameter;
  const {bars,pairs,barLayerGroups}=perimeterBarLayout([{diameter:size(main)*1000}],
    {B,H,cover,tieDiameter,insideRadius,yCount:column?faceCount:2,zCount:column?faceCount:2+sidePairs});
  if(!column) for(const b of bars.slice(4)) {
    b.diameter=size(sideBar)*1000;
    b.z=Math.sign(b.z)*(B/2-cover-tieDiameter-size(sideBar)/2);
  }
  // RC34 trial only. Move the topmost side pair together. The 3 mm
  // shift keeps the bent hoop contact path below 150 mm and avoids the
  // panel ties in the 660 mm column model. Recheck every altered model.
  if(rc34Layout && !column && x) {
    const topSide = Math.max(...bars.slice(4).map(b=>b.y));
    for(const b of bars.slice(4))if(b.y===topSide)b.y+=.003;
  }
  const pitch = rc34Layout&&!column?length/(x?70:52):length/Math.ceil(length/spacing-1e-9);
  const plane = rc34Layout?(column?.019:rc34Plane):.025;
  const fields={cover,bars,stirrupDiameter:hoop,stirrupSpacing:pitch*1000,stirrupLegs:2,
    stirrupForm:'closed-rectangular-two-leg',tieClosure:'standard-135',tieClosureCorner:'+y+z',
    tieClosureSeparation:column?closureSeparation:main<=13?.026:.022,tieBendInsideRadius:insideRadius,tieHookTail:Math.max(6*tieDiameter,.075),
    tieFirstStart:pitch/2,tieFirstEnd:pitch/2,topAnchorBolts:false,
    confinementStandard:detailing,confinementSystem:column?'ordinary-tied-column':'ordinary-flexural-member',
    crossTieBarPairs:pairs,crossTieHookSides:pairs.map(()=>'left'),
    crossTiePlaneOffsets:pairs.map((_,i)=>String(column&&i<faceCount-2?-plane:plane)),
    ...(!column?{barLayerGroups,sideBarTermination:'straight'}:{})};
  const normalized = {...fields,bars:bars.map(b=>({...b,diameter:b.diameter/1000})),
    stirrups:{diameter:tieDiameter,spacing:pitch}};
  const fit=fitSpatialHoopBars(normalized,{B,H});
  if(fit.status!=='OK')throw new Error(`RC31_${column?'COLUMN':x?'X':'Y'}_${fit.reason}`);
  fields.bars=fit.bars.map(b=>({...b,diameter:b.diameter*1000}));
  return fields;
}

function ends(member,{column,x,main,cover,columnWidth,roofDepth,length,footingEmbedment,allStraight,columnHoop,roofEndExtension}) {
  // Elements end at joint centre lines. Reinforcement dimensions are measured
  // from physical support faces. Through bars continue at zero offset.
  const fields={anchorageStandard:'KDS-142052-2024',anchorageMode:column||allStraight?'straight-tension':'hook-tension',
    barPosition:column?'other':'top',barCoating:'uncoated',lapRequired:false,barStockLength:12,
    anchorageStartCriticalX:column?0:columnWidth/2,
    anchorageEndCriticalX:length-(column?roofDepth/2:columnWidth/2)};
  for(const side of ['start','end']){
    const start=side==='start';
    const terminal=column?member.id[1]===(start?'1':'3'):x||member.id.at(-1)===(start?'0':'1');
    const hooked=terminal&&!column&&!allStraight;
    fields[side+'FabricationShape']=hooked?'L90':'straight';
    fields[start?'endSetbackStart':'endSetbackEnd']=terminal?cover:0;
    fields[side+'Extension']=terminal?(column?(start?footingEmbedment+cover:roofEndExtension)
      :columnWidth/2-.04-size(columnHoop)+cover):0;
    if(hooked){
      fields[side+'BendInsideRadius']=3*size(main);
      fields[side+'HookTailLength']=12*size(main);
    }
  }
  return fields;
}

function service(column) {
  return {serviceabilityMode:'instant-live-frame-envelope',serviceBoundary:'chord',serviceDeflectionAxis:'v',
    serviceDeflectionLimit:'live-floor',serviceCrackingComboId:'SLS-DL',serviceBaselineComboId:'D-ONLY',
    serviceSustainedComboId:'D-ONLY',nonstructuralDamageSensitive:false,
    crackControlStandard:column?'KDS-142030-2021-appendix':kds,crackEnvironment:'dry',
    crackSpecialRequirements:'ordinary-no-special-water-or-appearance',temperatureReinforcementRequired:false,
    ...(column?{crackWidthEnvironment:'dry',crackEffectiveTensileStrength:2,
      crackTensileStrengthReference:'시험용 유효인장강도 가정값 2 MPa. 재령별 실험값 별도.',
      crackEvaluationFactor:1.7,crackSustainedLoadReference:'시험용 장기 상시하중은 고정하중 D로 가정.'}:{})};
}

/** Stage design inputs through the ordinary model contract. Input is a new
 * baseRcFrame clone. Existing user reinforcement is never overwritten. */
export function applyMemberDetails(model, options={}) {
  if(model.designDetails?.reinforcement?.length)throw new Error('RC31_FRESH_MEMBER_MODEL_REQUIRED');
  const geometryById=new Map(model.members.map(m=>[m.id,geometry(model,m)]));
  const columnWidth=geometryById.get('C100')?.B;
  const roofDepth=Math.min(geometryById.get('BX30')?.H,geometryById.get('BY300')?.H);
  if(geometryById.size!==39||model.members.length!==39||!(columnWidth>0&&roofDepth>0)||
    model.members.some(m=>!/^(C[1-3][01][012]|BX[1-3][012]|BY[1-3][01][01])$/.test(m.id)))
    throw new Error('RC31_THREE_STOREY_FRAME_REQUIRED');
  const cages=new Map(), commands=[];
  for(const member of model.members){
    const column=member.id.startsWith('C'), x=member.id.startsWith('BX');
    const section=geometryById.get(member.id);
    const cfg={column,x,rc34Layout:options.rc34Layout===true,rc34Plane:options.rc34Plane??.022,
      main:column?19:x?(options.mainX??13):(options.mainY??13),
      faceCount:options.columnFaceCount??5,sideBar:x?(options.sideX??13):(options.sideY??10),
      allStraight:options.allStraight??true,sidePairs:x?4:3,hoop:column?(options.columnHoop??10):10,
      columnHoop:options.columnHoop??10,closureSeparation:options.closureSeparation??.018,
      cover:column?.04:options.rc34Layout===true?(x?(options.rc34CoverX??.05):(options.rc34CoverY??.043)):(x?.05:.055),
      spacing:column?.07:.075};
    const key=JSON.stringify([section,cfg]);
    if(!cages.has(key))cages.set(key,cage(section,cfg));
    commands.push({type:'reinforcement-record',id:'R-'+member.id,name:member.id+' 배근',version:1,memberId:member.id,
      start:0,end:1,sourceNote,...catalog,...cages.get(key),...service(column),
      ...ends(member,{...section,...cfg,columnWidth,roofDepth,footingEmbedment:options.footingEmbedment??.455,
        roofEndExtension:options.roofEndExtension??.48}),
      strengthStandard:kds,detailingStandard:kds,memberRole:column?'compression-member':'flexural-member',
      reinforcementForm:'single-deformed',concreteWeight:'normal',stabilityStandard:kds,
      secondOrderStiffnessStandard:kds,lateralSustainedRatio:0,
      lateralSustainedReference:'풍·지진 하중만 횡방향으로 작용하며, 지속 횡하중은 없는 시험 모형.',
      shearStandard:'KDS-142022-2022',shearScope:'ordinary-prismatic-no-opening',torsionStandard:'KDS-142022-2022',
      spacingStandard:detailing,aggregateMaxSize:.02,coverStandard:detailing,coverExposure:'indoor',
      chlorideExposure:'none',fireCoverRequired:0,abrasionCoverRequired:0,
      coverExternalReference:'실내 시험 모형. 별도 내화·마모 피복 요구는 미부과.'});
  }
  // Validate the complete schedule before publishing any rows. A rejected
  // command must not leave a partially reinforced model in the caller.
  const staged={...model,designDetails:{...model.designDetails,reinforcement:[]}};
  for(const c of commands)stage(staged,c,[]);
  model.designDetails=staged.designDetails;
  return model;
}
