// An audit sidecar for a complete RC31 run. Never rewrites the source rows,
// grants code compliance, assigns a safety factor or signs a ground review.
import {stableHash} from '../../core/stableHash.js';
import {REQUIRED_FOUNDATION_CHECKS} from '../evaluation/practicalEvaluation.js';
import {checkApplicability} from '../evaluation/checkApplicability.js';
import {groundReviewScope} from '../foundation/groundReview.js';
import {frameHash} from './analysis.js';
import {baseSection,baseStrength,requireBase as need,matchBase as match} from './rc34BaseStrength.js';
import {basePairs,baseWidths,baseOverturning,baseAssembly,baseLimits,baseContactLimit,gap} from './rc34BasePlan.js';

const ref=x=>x.id+'@'+x.version;
const same=(a,b)=>stableHash(a)===stableHash(b);
const groundIds=['ground-review','settlement','differential-settlement'];
const required=[...REQUIRED_FOUNDATION_CHECKS,'foundation-plan-clearance','foundation-differential-settlement'];
const check=(row,name)=>row.checks.find(x=>x.checkId==='foundation-'+name);
const unique=(values,fn)=>new Set(values.map(fn)).size===values.length;

// Subordinate evidence only. A demonstrated bound cannot by itself clear
// the corresponding umbrella check, even when all 108 cases meet the bound.
function strengthEvidence(rows,s,requiredMm) {
  const facts=[
    ['punching','14 20 22 4.11.1-2, 4.11.7','biaxial-zero-flexure-lower-bound',
      r=>r.punching.ratio<=1 && r.punching.interaction!==null && r.punching.interaction<=1,
      'perimeter-and-transfer-method-review'],
    ['column-transfer','14 20 70 4.2.3, 14 20 22 4.6, 14 20 52 4.1','six-action-static-field',
      r=>r.transfer.ratio<=1,'combined-field-validation-and-interface-preparation'],
    ['overturning','11 50 05 1.9','four-edge-equilibrium-full-contact',
      r=>r.qMin>0 && r.edgeMoment>0,'site-stability-criteria-and-load-basis'],
    ['plan-clearance','project','registered-rectangles-only',
      r=>r.minGapMm>=requiredMm,'survey-excavation-and-placement-tolerance']
  ];
  const checks=facts.map(([name,basis,scope,meets,pending])=>({
    checkId:'foundation-'+name,basis,scope,met:rows.filter(meets).length,pending
  }));
  const {b,d,rho,ld,frontKPa,sideKPa,extensionRatio,below,above,minimumSteelRatio,developmentRatio,
    bearing,shear,coreArea}=s;
  return {checks,scopeCount:rows.length,allBoundsMet:rows.filter(r=>facts.every(v=>v[3](r))).length,
    punching:{b,d,rho,ld,frontKPa,sideKPa,extensionRatio,flexuralCredit:0},
    transfer:{below,above,minimumSteelRatio,developmentRatio,bearingKPa:bearing,shearKPa:shear,coreArea}};
}

function service(f,g,row,combo,pairs,peers) {
  const r=row.reaction,set={combo,reactions:{[f.nodeId]:r}};
  need(groundReviewScope(f,g,set,row)===row.scopeHash,'GROUND_SCOPE');
  const {qmax,qmin,area}=row.contact,N=row.loadLedger.totalN;
  const factor=g.slidingSafetyFactor/g.friction;
  need(g.slidingMethod==='coulomb-service-safety-factor' && g.slidingTorsionMethod==='full-contact-affine-traction'
    && f.differentialSettlementLimit>0 && f.differentialRotationLimit>0,'SERVICE_SCOPE');
  const bearing=qmax/g.allowableBearing;
  match(bearing,check(row,'bearing')?.ratio,'BEARING');
  // Pressure-proportional translation plus a pure torque field. This is an
  // upper bound on local utilization, independent of the production field.
  const residual=r.rmz-row.contact.ex*r.ry+row.contact.ey*r.rx;
  const slidingBound=factor*(Math.hypot(r.rx,r.ry)/N+Math.abs(residual)*Math.SQRT1_2*f.B/(area**2/6*qmin));
  const compliance=g.settlementLayers.reduce((s,layer)=>{
    const [h,m,k]=layer.split(':').map(Number);
    need([h,m,k].every(x=>Number.isFinite(x) && x>0),'LAYER');
    return s+h*k/m;
  },0);
  const settlement=qmax*compliance,differential=check(row,'differential-settlement');
  match(settlement,check(row,'settlement')?.demand,'SETTLEMENT');
  need(differential?.pairs?.length===5 && f.differentialPeerIds?.length===5,'PEERS');
  let differentialRatio=0;
  for(const peer of peers) {
    if(peer===row)continue;
    const other=peer.entityId.slice('foundation:'.length);
    const pair=pairs.find(p=>p.a===f.nodeId && p.b===other || p.b===f.nodeId && p.a===other);
    const distance=Math.hypot(pair.dx,pair.dy)/1000;
    const difference=compliance*Math.abs(peer.contact.qmax-qmax);
    const ratio=Math.max(difference/f.differentialSettlementLimit,difference/distance/f.differentialRotationLimit);
    const recorded=differential.pairs.find(p=>p.peerId===peer.footingId.split('@')[0]);
    need(f.differentialPeerIds.includes(peer.footingId),'PEER_VERSION');
    match(distance,recorded?.distance,'PAIR_DISTANCE');
    match(difference,recorded?.difference,'PAIR_DIFFERENCE');
    match(ratio,recorded?.ratio,'PAIR_RATIO');
    differentialRatio=Math.max(differentialRatio,ratio);
  }
  match(differentialRatio,differential.ratio,'DIFFERENTIAL');
  return {bearing,slidingBound,settlement,differentialRatio,settlementRatio:settlement/g.settlementLimit};
}

function mechanics(row,f,s,combo,pairs) {
  const {reaction:r,contact:c,loadLedger:l}=row,B=f.B;
  need(l?.ok && c?.ok && c.contact==='full' && c.qmin>0 && r.rz>0 &&
    [r.rx,r.ry,r.rz,r.rmx,r.rmy,r.rmz].every(Number.isFinite),'FULL_CONTACT');
  const weightPressure=s.density*9.80665*f.thickness*combo.factors[f.footingWeightCaseId];
  need(weightPressure>=0 && l.columnOffsetX===0 && l.columnOffsetY===0,'LOAD_BASIS');
  const N=r.rz+weightPressure*B**2,mx=r.rmx-f.thickness*r.ry,my=r.rmy+f.thickness*r.rx;
  const q0=N/B**2,qx=-12*my/B**4,qy=12*mx/B**4,q=B*(Math.abs(qx)+Math.abs(qy))/2;
  const edgeMoment=N*B/2-Math.max(Math.abs(mx),Math.abs(my));
  for(const [key,value] of Object.entries({totalN:N,totalMx:mx,totalMy:my,totalMz:r.rmz,columnN:r.rz,
    columnMx:r.rmx,columnMy:r.rmy,uniformDownwardPressure:weightPressure}))match(l[key],value,key);
  for(const [key,value] of Object.entries({qmin:q0-q,qmax:q0+q,q0,ex:-my/N,ey:mx/N,area:B**2}))
    match(c[key],value,key);
  [q0,qx,qy].forEach((x,i)=>match(c.pressurePlane?.[i],x,'PRESSURE'));
  match(1-edgeMoment/(N*B/2),check(row,'overturning')?.ratio,'EDGE');
  const minGapMm=Math.min(...pairs.filter(p=>[p.a,p.b].includes(f.nodeId)).map(p=>gap(p,B*1000)));
  match(minGapMm,1000*check(row,'plan-clearance')?.minimumClearance,'PLAN');
  match(s.assembly.anchorageRatio,check(row,'anchorage')?.ratio,'MAT_ANCHORAGE');
  const contactLimit=baseContactLimit(B,N,r.rz,mx,my);
  const values={columnN:r.rz,weightPressure,N,mx,my,edgeMoment,minGapMm,qMin:q0-q,qMax:q0+q,contactLimit};
  if(combo.type==='strength') {
    const result=baseStrength(s,f,r,mx,my);
    const punching=check(row,'punching'),transfer=check(row,'column-transfer');
    match(result.punching.shearRatio,punching?.shearRatio,'SHEAR');
    match(s.extensionRatio,punching?.extensionRatio,'EXTENSION');
    match(result.punching.ratio,punching?.ratio,'PUNCHING');
    match(s.below,transfer?.requiredBelow,'BELOW');
    match(s.above,transfer?.requiredAbove,'ABOVE');
    Object.assign(values,result);
  }
  return values;
}

/** Use a saved Book page model and its matching reviewFrame return value.
 * Reject mismatched hashes, incomplete coverage and unsupported geometries. */
export function buildRc34BaseReview(model,run) {
  const data=run?.footingReview,combos=model.loadCombinations;
  need(data?.version==='rc31-footing-review-v1' && run.sourceHash===frameHash(model) &&
    same(data.footings,model.designDetails.foundations) && same(data.ground,model.designDetails.ground) &&
    same(combos,data.combinations) && same(combos.map(c=>c.id),run.comboIds),'STALE');
  const {footings,ground}=data,[g]=ground,[f0]=footings;
  need(combos.length===21 && combos.filter(c=>c.type==='strength').length===18 &&
    combos.filter(c=>c.type==='service').length===3 && unique(combos,c=>c.id) &&
    footings.length===6 && unique(footings,f=>f.nodeId) && model.nodes.filter(n=>n.support==='fixed').length===6 &&
    data.rows.length===126 && run.responses.length===21 && ground.length===1 &&
    g.basisStatus==='assumed' && g.bearingBasis==='gross' && g.allowableBearing>0 && g.friction>0 &&
    g.slidingSafetyFactor>=1 && g.settlementMethod==='layered-constrained-modulus' &&
    g.settlementLimit>0 && g.settlementLayers?.length,'SCOPE');
  const sections=footings.map(f=>{
    need(f.B===f0.B && f.B===f.L && f.foundationType==='isolated' && f.groundId===ref(g) &&
      !f.columnOffsetX && !f.columnOffsetY && !f.uniformOverburdenPressure && !f.uniformBuoyancyPressure &&
      f.reactionMomentReference==='column-center' && f.reactionVerticalReference==='footing-top' &&
      f.reactionBasis==='superstructure-only' && f.differentialSettlementBasis==='primary-ultimate' &&
      same(f.reinforcement.bottomB,f.reinforcement.bottomL) && same(f.reinforcement.topB,f.reinforcement.topL) &&
      ['cover','columnWidth','thickness','aggregateMaxSize','footprintClearance','columnEmbedmentLength',
       'reinforcement'].every(k=>same(f[k],f0[k])),'FOOTING_SCOPE');
    return baseSection(model,f);
  });
  need(sections.every(s=>same(s,sections[0])),'UNIFORM_DETAIL');
  const pairs=basePairs(model,footings),rows=[];
  const source=run.rows.filter(x=>x.entityId.startsWith('foundation:') && x.status!=='N_A');
  const index=new Map(source.map(x=>[[x.comboId,x.entityId,x.checkId].join('|'),x]));
  need(index.size===source.length,'DUPLICATE_CHECK');
  for(const combo of combos) {
    const peers=data.rows.filter(r=>r.comboId===combo.id);
    const expected=required.filter(id=>!checkApplicability(id,combo.type) &&
      !(id==='foundation-sliding' && combo.type==='strength'));
    const response=run.responses.find(r=>r.id===combo.id);
    need(response?.reactions?.length===6 && peers.length===6,'CONCURRENT');
    need(unique(peers,x=>x.entityId) && peers.every(x=>footings.some(f=>x.entityId==='foundation:'+f.nodeId)),
      'IDENTITY');
    for(const [i,f] of footings.entries()) {
      const row=peers.find(x=>x.entityId==='foundation:'+f.nodeId);
      const reaction=response.reactions.find(r=>r.node===f.nodeId);
      need(row?.footingId===ref(f) && row.purpose===combo.type && row.groundId===ref(g) &&
        reaction && same(reaction,{node:f.nodeId,...row.reaction}),'IDENTITY');
      need(expected.length===row.checks.length && row.checks.every(c=>expected.includes(c.checkId)),'COVERAGE');
      const aggregate=check(row,'code-compliance'),failed=[],missing=[];
      for(const c of row.checks) {
        const key=[combo.id,row.entityId,c.checkId].join('|'),src=index.get(key);
        need(src && index.delete(key) && src.status===c.status && src.ratio===(c.ratio??null) &&
          src.codeStatus===c.codeStatus && src.reason===(c.reason??null),'CHECK');
        if(c===aggregate) {
          need(same(c.missingCheckIds??[],src.missing??[]) && same(c.failedCheckIds??[],src.failed??[]),'AGGREGATE');
          continue;
        }
        if(src.incomplete || !['OK','NG'].includes(c.status) || c.codeStatus!=='CLAUSE_APPLIED')missing.push(c.checkId);
        if(['NG','FAILED'].includes(c.status))failed.push(c.checkId);
      }
      need(aggregate && ['NOT_CHECKED','NG'].includes(aggregate.status) &&
        same([...(aggregate.missingCheckIds??[])].sort(),[...missing].sort()) &&
        same([...(aggregate.failedCheckIds??[])].sort(),[...failed].sort()),'AGGREGATE');
      const out={comboId:combo.id,purpose:row.purpose,entityId:row.entityId,failed,
        aggregate:aggregate.status,missing,
        ...mechanics(row,f,sections[i],combo,pairs)};
      if(combo.type==='service') {
        need(groundIds.every(id=>check(row,id)?.status==='NOT_CHECKED'),'GROUND_PENDING');
        out.service=service(f,g,row,combo,pairs,peers);
      }
      rows.push(out);
    }
  }
  need(index.size===0,'MISSING_CHECK');
  const widths=baseWidths(f0,sections[0],pairs,rows);
  const width=widths.find(w=>w.isInput);
  const assembly=baseAssembly(f0,sections[0],width,footings.length);
  const limits=baseLimits(f0,sections[0],width,rows,assembly);
  assembly.limits=limits;
  const strength=rows.filter(r=>r.transfer),services=rows.filter(r=>r.service);
  assembly.fullContactAtOffset=assembly.qMinAtOffset>0;
  assembly.maxShearBounds=assembly.fullContactAtOffset?{
    oneWay:Math.max(...strength.map(r=>r.shearBounds.oneWay)),
    punching:Math.max(...strength.map(r=>r.shearBounds.punching))
  }:null;
  const evidence=strengthEvidence(strength,sections[0],1000*f0.footprintClearance);
  const summary={strength:strength.length,service:services.length,planPairs:pairs.length,
    externalGround:services.length*groundIds.length,aggregatePending:rows.filter(r=>r.aggregate==='NOT_CHECKED').length,
    sourceFailures:rows.reduce((s,r)=>s+r.failed.length,0),
    strengthBoundsMet:evidence.allBoundsMet,transferBoundsMet:evidence.checks[1].met,
    punchingBoundsMet:evidence.checks[0].met,
    slidingBoundsMet:services.filter(r=>r.service.slidingBound<=1).length,
    minEdgeMoment:Math.min(...rows.map(r=>r.edgeMoment)),minPressure:Math.min(...rows.map(r=>r.qMin)),
    contactLimitMm:limits.contact.limitMm,endLimitMm:limits.barEnd.limitMm,
    positionLimitMm:limits.position.limitMm,depthLimitMm:limits.depth.limitMm,
    maxInterfaceResidual:Math.max(...strength.map(r=>r.transfer.residual))};
  return {version:'rc34-base-v1',sourceHash:run.sourceHash,summary,rows,widths,strengthEvidence:evidence,
    assembly,storyOverturning:baseOverturning(model,run),designTransferAllowed:false,
    methodReviewRequired:true,siteFitVerified:false,overturningFactorVerified:false,
    units:{length:'m',force:'kN',moment:'kN.m',pressure:'kPa'},widthsAreSensitivityOnly:true};
}
