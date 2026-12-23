import {resolveSectionRecord,resolveMaterialRecord} from '../../materials/registry.js';
import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
import {jointCrossTieTopology} from '../connection/jointCrossTieTopology.js';
import {kdsJointHoopQuantity} from '../connection/kdsJointHoopQuantity.js';
import {evaluateKdsSection} from './kdsStrength.js';

// Additional dimensional screens for continuous rectangular cages. Ordinary
// tie requirements and the actual-path assembly checks remain in force.
function screen(model,member,d,section,length,tuples,prepared) {
  const checks=[],beam=d?.memberRole==='flexural-member';
  const base={checks,methodReviewRequired:true,designTransferAllowed:false,
    qualification:'special-frame-member-geometry-and-nominal-reinforcement-only',
    codeReferences:getKcscRuleSources(['142080']).map(r=>({...r,clause:beam?'4.4.1; 4.4.2; 4.4.3':'4.5.1; 4.5.3; 4.5.4'})),
    separateReview:['material ductility and certificates','capacity-design shear','inelastic deformation',
      'seismic hook alternation and fabrication','member-to-joint cage interfaces']};
  const nc=reason=>({...base,status:'NOT_CHECKED',reason,ratio:null});
  const test=(id,provided,limit,unit,minimum=false,evidence={})=>{
    const ratio=minimum?limit/provided:provided/limit;
    const valid=[provided,limit,ratio].every(v=>Number.isFinite(v)&&v>=0);
    checks.push({id,provided,limit,unit,relation:minimum?'minimum':'maximum',...evidence,
      ratio:valid?ratio:null,status:!valid?'NOT_CHECKED':ratio>1+1e-10?'NG':'OK'});
  };
  const B=section.params.B/1000,H=(section.params.H??section.params.B)/1000;
  const fc=resolveMaterialRecord(model,member.matId)?.strength?.concrete?.fck;
  const steel=resolveMaterialRecord(model,d?.barMaterialId),fy=steel?.strength?.steel?.Fy;
  const fyt=resolveMaterialRecord(model,d?.stirrupMaterialId||d?.barMaterialId)?.strength?.steel?.Fy;
  if(!d||!(fc>0&&fy>0&&fyt>0)||d.start!==0||d.end!==1||d.concreteWeight!=='normal'||
    !Number.isFinite(d.barStockLength)||d.barStockLength<=0||
    d.lapRequired!==false||d.tieClosure!=='standard-135'||!d.bars?.length||!d.stirrups||
    member.taper||(!beam&&d.memberRole!=='compression-member'))
    return nc('SPECIAL_FRAME_FULL_UNSPLICED_RECTANGULAR_CAGE_REQUIRED');
  const [i,j]=[member.n1,member.n2].map(id=>model.nodes.find(n=>n.id===id));
  if(!i||!j||(beam?i.z!==j.z:i.x!==j.x||i.y!==j.y))
    return nc('SPECIAL_FRAME_MEMBER_ORIENTATION_REQUIRED');
  const {diameter,spacing,area}=d.stirrups;
  const db=Math.min(...d.bars.map(b=>b.diameter));
  test('seismic-hook-tail',d.tieHookTail,Math.max(.075,6*diameter),'m',true);
  test('tie-yield-strength',fyt,500,'MPa');
  test('concrete-strength',fc,21,'MPa',true);
  if(beam){
    const support=[member.n1,member.n2].map(nodeId=>{
      const attached=model.members.filter(m=>m.n2===nodeId&&m.id!==member.id);
      const below=attached.filter(m=>{
        const a=model.nodes.find(n=>n.id===m.n1),b=model.nodes.find(n=>n.id===m.n2);
        return a&&b&&a.x===b.x&&a.y===b.y&&a.z<b.z;
      });
      const p=below.length===1?resolveSectionRecord(model,below[0].secId)?.params:null;
      return p?.B===p?.H&&p?.B>0?p.B/1000:null;
    });
    if(!support.every(v=>v>0))return nc('SPECIAL_FRAME_SQUARE_BEAM_SUPPORTS_REQUIRED');
    const clear=length-(support[0]+support[1])/2;
    test('beam-axial-load',Math.max(0,...tuples.map(t=>-t.N)),fc*B*H*100,'kN');
    test('beam-width',B,.25,'m',true);
    test('beam-width-to-depth',B/H,.3,'ratio',true);
    test('beam-width-at-support',B,Math.min(...support)+1.5*H,'m');
    const axisBars=d.bars.filter(b=>b.y===0);
    if(axisBars.length&&!(axisBars.length===2&&axisBars[0].z*axisBars[1].z<0&&
      axisBars[0].area===axisBars[1].area))return nc('SPECIAL_FRAME_CENTER_BAR_PARTITION_REQUIRED');
    const depths=[],moments=[];
    for(const sign of [-1,1]){
      // At most one of an equal, opposite pair on the midplane is assigned
      // to each half. Never count a bar on both faces.
      const face=sign>0?'top':'bottom';
      const group=d.bars.filter(b=>sign*b.y>0||b.y===0&&sign*b.z>0);
      if(!group.length)return nc('SPECIAL_FRAME_BOTH_FACES_REQUIRED');
      const As=group.reduce((v,b)=>v+b.area,0);
      const depth=H/2+group.reduce((v,b)=>v+sign*b.y*b.area,0)/As;
      const extreme=Math.max(...group.map(b=>sign*b.y));
      depths.push(depth);
      test('beam-continuous-face-bars',group.filter(b=>Math.abs(b.y*sign-extreme)<1e-9).length,2,'bars',true,{face});
      test('beam-minimum-face-steel',As*1e6,1.4*B*depth/fy*1e6,'mm2',true,
        {face,effectiveDepth:depth,midplaneBars:axisBars.length/2});
      test('beam-maximum-face-ratio',As/(B*depth),.025,'ratio',false,{face});
      const strength=evaluateKdsSection({B,H},d.bars,{fc,fy,Es:steel.elastic.E},{N:0,My:0,Mz:sign});
      if(!strength.nominal)return nc('SPECIAL_FRAME_BOTH_MOMENT_CAPACITIES_REQUIRED');
      moments.push(Math.hypot(strength.nominal.My,strength.nominal.Mz));
    }
    // Reversal symmetry is checked in both directions and at all locations
    // since the same complete cage extends over the member.
    test('beam-reversal-capacity',Math.min(...moments),.5*Math.max(...moments),'kN.m',true);
    test('beam-continuous-capacity',Math.min(...moments),.25*Math.max(...moments),'kN.m',true);
    test('beam-clear-span',clear,4*Math.max(...depths),'m',true);
    test('beam-hoop-spacing',spacing,Math.min(Math.min(...depths)/4,8*db,24*diameter,.3),'m');
    const positions=prepared?.stirrupDistribution?.positions;
    if(!positions?.length)return nc('SPECIAL_FRAME_BEAM_HOOP_STATIONS_REQUIRED');
    for(const [index,width] of support.entries()){
      const gaps=positions.map(x=>(index?length-x:x)-width/2).filter(v=>v>=0&&v<=clear);
      if(!gaps.length)return nc('SPECIAL_FRAME_BEAM_FACE_TIE_REQUIRED');
      test('beam-first-hoop',Math.min(...gaps),.05,'m',false,{end:index?'end':'start'});
    }
  }else{
    test('column-dimension',Math.min(B,H),.3,'m',true);
    test('column-aspect',Math.min(B,H)/Math.max(B,H),.4,'ratio',true);
    const rho=d.bars.reduce((n,b)=>n+b.area,0)/(B*H);
    test('column-minimum-ratio',rho,.01,'ratio',true);
    test('column-maximum-ratio',rho,.06,'ratio');
    test('column-unconfined-cover',d.cover,.1,'m');
    // Share the KDS 4.5.4 core and directional requirements with the joint
    // calculation. No joint confinement reduction or approved credit here.
    const required=kdsJointHoopQuantity({B,H,cover:d.cover,diameter,spacing,longitudinalDiameter:db,fck:fc,fy:fyt,area});
    const topology=jointCrossTieTopology(prepared,required);
    if(topology.status!=='OK'||!required.directions?.length||!(area>0)||
      ![prepared.crossTies.assembly,prepared.crossTies.contactCoverage,prepared.crossTies.actualPathAssembly]
        .every(r=>r?.status==='OK'&&!r.incomplete))return nc('SPECIAL_FRAME_CROSS_TIE_CONTACT_REQUIRED');
    test('column-horizontal-support-spacing',topology.nominalHx,.35,'m');
    const sx=Math.max(.10,Math.min(.15,.10+(.35-topology.nominalHx)/3));
    test('column-hoop-spacing',spacing,Math.min(B/4,H/4,6*db,sx),'m');
    for(const req of required.directions){
      const legs=2+Math.min(...topology.phases.map(p=>p.directions.find(t=>t.steelDirection===req.steelDirection).ties.length));
      test('column-nominal-hoop-area',legs*area*1e6,req.requiredArea*1e6,'mm2',true,
        {direction:req.steelDirection,legs,hc:req.hc,governingEquation:req.governingEquation,qualifiedSeismicCredit:false});
    }
  }
  const failures=checks.filter(c=>c.status==='NG'),missing=checks.some(c=>c.status==='NOT_CHECKED');
  const reason=failures.length?'SPECIAL_FRAME_'+failures[0].id.replaceAll('-','_').toUpperCase():
    missing?'SPECIAL_FRAME_CRITERION_INPUT_REQUIRED':null;
  return {...base,reason,status:failures.length?'NG':missing?'NOT_CHECKED':'OK',incomplete:missing,
    ratio:Math.max(...checks.map(c=>c.ratio??0))};
}

export function withSpecialFrameConfinement(model,member,details,section,length,tuples,preparedDetails,result){
  const profiles=model.designDetails?.profiles||[];
  if(!profiles.some(p=>p.structuralSystem==='special-rc-frame'&&
    !profiles.some(newer=>newer.id===p.id&&newer.version>p.version)))return result;
  const d=details.length===1?details[0]:null;
  const extra=screen(model,member,d,section,length,tuples,preparedDetails?.reinforcement?.[`${d?.id}@${d?.version}`]);
  const failed=result.status==='NG'||extra.status==='NG';
  const incomplete=!!result.incomplete||result.status==='NOT_CHECKED'||extra.status==='NOT_CHECKED'||!!extra.incomplete;
  return {...result,specialFrame:extra,methodReviewRequired:true,designTransferAllowed:false,
    status:failed?'NG':incomplete?'NOT_CHECKED':'OK',incomplete,
    reason:result.status==='NG'?result.reason:extra.reason||result.reason,
    ratio:incomplete&&!failed?null:Math.max(result.ratio??0,extra.ratio??0),
    incompleteReasons:[...new Set([...(result.incompleteReasons||[]),...(extra.status==='NOT_CHECKED'?[extra.reason]:[])])],
    codeReferences:[...(result.codeReferences||[]),...extra.codeReferences]};
}
