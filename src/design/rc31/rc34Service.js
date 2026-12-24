import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {stableHash} from '../../core/stableHash.js';
import {frameHash} from './analysis.js';
import {serviceField,serviceChord,serviceCheck as check} from './rc34ServiceField.js';
import {serviceCrack} from './rc34ServiceCrack.js';

const ids=['D-ONLY','SLS-DL','SLS-G'];
const same=(a,b)=>stableHash(a)===stableHash(b);
const finite=Number.isFinite;
const vector=(v,n)=>(Array.isArray(v)||ArrayBuffer.isView(v)) && v.length===n && Array.from(v).every(finite);
const positive=x=>finite(x) && x>0;
function one(items,fn) {
  const found=items.filter(fn);
  check(found.length===1,'UNIQUE');
  return found[0];
}

function column(model,m) {
  const [a,b]=[m.n1,m.n2].map(id=>one(model.nodes,x=>x.id===id));
  const d=one(model.designDetails.reinforcement,x=>x.memberId===m.id);
  const sec=resolveSectionRecord(model,m.secId),p=sec.properties;
  const c=resolveMaterialRecord(model,m.matId),steel=resolveMaterialRecord(model,d.barMaterialId);
  const B=sec.params.B/1000,L=b.z-a.z,{E,G}=c.elastic,Es=steel.elastic.E;
  const fc=c.strength.concrete.fck,fy=steel.strength.steel.Fy,ft=d.crackEffectiveTensileStrength;
  check(a.x===b.x && a.y===b.y && [L,B,E,G,Es,fc,p.J,ft].every(positive) && Es>E && fy===400 &&
    sec.shape==='RECT' && sec.params.B===sec.params.H && m.type==='frame' && m.localAxis.roll===0 &&
    m.releases.i==='rigid' && m.releases.j==='rigid' && !m.taper && !m.customProps &&
    !model.loads.some(x=>x.member===m.id),'SQUARE_COLUMN');
  check(d.memberRole==='compression-member' && d.start===0 && d.end===1 && d.lapRequired===false &&
    d.serviceBoundary==='chord' && d.concreteWeight==='normal' && d.serviceBaselineComboId===ids[0] &&
    d.serviceCrackingComboId===ids[1] && d.serviceSustainedComboId===ids[0] && d.nonstructuralDamageSensitive===false &&
    d.reinforcementForm==='single-deformed' && d.crackControlStandard==='KDS-142030-2021-appendix' &&
    d.crackSpecialRequirements==='ordinary-no-special-water-or-appearance' && d.crackWidthEnvironment==='dry' &&
    d.temperatureReinforcementRequired===false && d.crackEvaluationFactor===1.7 &&
    d.crackSustainedLoadReference?.trim() && d.crackTensileStrengthReference?.trim(),'SCOPE');
  const bars=d.bars.map(({area,y,z,diameter})=>{
    const cover=B/2-Math.max(Math.abs(y),Math.abs(z))-diameter/2;
    check(finite(y) && finite(z) && [area,diameter,cover].every(positive),'BAR');
    return {area,y,z,diameter,cover};
  });
  check(bars.length>0 && bars.length<=100 && bars.reduce((s,b)=>s+b.area,0)<B*B &&
    bars.every((a,i)=>bars.slice(i+1).every(b=>Math.hypot(a.y-b.y,a.z-b.z)>(a.diameter+b.diameter)/2)),'BARS');
  return {L,B,E:E*1000,G:G*1000,J:p.J,Es:Es*1000,fc,fy,ft,bars};
}

function stages(model,run,sets) {
  const stages=ids.map((id,i)=>{
    const combo=one(model.loadCombinations,c=>c.id===id && c.enabled!==false);
    const factors=[{D:1},{D:1,L:1},{D:1,L:1,S:1}][i];
    const r=one(run.responses,x=>x.id===id),n=r.mesh?.divisions;
    check(combo.type==='service' && same(combo.factors,factors) && r.mesh?.converged===true &&
      Number.isInteger(n) && n>=2 && n<=20 && typeof r.profileHash==='string' && r.profileHash.length===64,'MESH');
    const raw=sets?.[id];
    if(sets){
      check(raw?.method==='direct' && raw.combo?.id===id && raw.combo.type==='service' &&
        same(raw.combo.factors,factors) && Number.isInteger(r.iterations) && r.iterations>0,'DIRECT');
      const fixed=model.nodes.filter(x=>x.support==='fixed');
      check(fixed.length===6 && r.reactions.length===6,'SUPPORTS');
      for(const {id:node} of fixed){
        const reaction=one(r.reactions,x=>x.node===node);
        check(['rx','ry','rz','rmx','rmy','rmz'].every(k=>finite(reaction[k]) &&
          reaction[k]===raw.reactions?.[node]?.[k]),'BASE');
      }
    }
    const disp=sets?raw.disp:r.displacements;
    check(model.nodes.filter(x=>x.support==='fixed').every(({id})=>
      vector(disp?.[id],6) && disp[id].every(x=>x===0)),'FIXED');
    return {id,r,n,raw,disp};
  });
  check(stages.every(x=>x.n===stages[0].n && x.r.profileHash===stages[0].r.profileHash),'MESH_MISMATCH');
  return stages;
}

function recover(run,sources,m,s) {
  const fields=sources.map(({n,r,raw,disp})=>{
    const f=one(r.forces,x=>x.id===m.id);
    const end=raw?raw.memberResults?.[m.id]?.end:f.end;
    const a=disp[m.n1],b=disp[m.n2];
    check(vector(a,6) && vector(b,6) && vector(end,12) && f.N<0,'ACTIONS');
    const field=serviceField({...s,n},a,b,!!raw);
    const residual=Math.max(...end.map((x,i)=>Math.abs(x-field.end[i])));
    const components=['N','Vy','Vz','Tq','My','Mz'];
    check(residual<1e-7 && components.every((k,j)=>{
      const left=j===4?end[j]:-end[j],right=j===4?-end[j+6]:end[j+6];
      return finite(f[k]) && Math.min(Math.abs(f[k]-left),Math.abs(f[k]-right))<1e-7 &&
        Math.abs(Math.abs(f[k])-Math.max(Math.abs(left),Math.abs(right)))<1e-7;
    }),'EQUILIBRIUM');
    return {...field,residual};
  });
  const base=fields[0],live=serviceChord(fields[1],base,false).boundMm;
  return fields.map((field,i)=>{
    const row=key=>one(run.rows,r=>r.entityId===m.id && r.comboId===ids[i] && r.checkId===key);
    const source=row('rc-deflection'),width=row('rc-serviceability');
    const chord=serviceChord(field),increment=serviceChord(field,base);
    const hermite=serviceChord(field,base,false).boundMm;
    const demandMm=Math.max(live,hermite),deltaMm=Math.abs(source.demand*1000-demandMm);
    // Validate the recorded arithmetic only. The existing floor benchmark
    // is not a criterion for this independent column displacement calculation.
    const recorded=r=>positive(r.capacity) && finite(r.demand) && r.demand>=0 && finite(r.ratio) &&
      Math.abs(r.demand/r.capacity-r.ratio)<1e-10 && r.status===(r.ratio>1?'NG':'OK');
    check([source,width].every(r=>r.review===true && r.incomplete===false && r.codeStatus==='NOT_ESTABLISHED') &&
      recorded(source) && deltaMm<1e-8,'DEFLECTION_SOURCE');
    const result={chord,increment,sourceDemandMm:demandMm,deltaMm,endResidual:field.residual,
      sourceDeflectionStatus:source.status,shearDifferenceMm:increment.boundMm-hermite,
      shorteningMm:field.shorteningMm,swayMm:field.swayMm};
    if(i===0){
      const crack=serviceCrack(s,field);
      const errorMm=Math.abs(width.demand-crack.widthBoundMm);
      check(recorded(width) && width.status==='OK' &&
        width.capacity===crack.dryLimitMm && crack.widthBoundMm<=crack.dryLimitMm && errorMm<1e-8,'CRACK_SOURCE');
      result.crack={...crack,errorMm,assumedTensileMPa:s.ft};
    } else check(width.status==='N_A' && width.reason==='CRACK_WIDTH_OWNED_BY_SUSTAINED_COMBINATION' &&
      [width.ratio,width.demand,width.capacity].every(x=>x===null),'COMPANION');
    return result;
  });
}

export function buildRc34ServiceReview(model,direct,linear,sets) {
  const sourceHash=frameHash(model),settings=model.analysisSettings;
  check(sets && [direct,linear].every(r=>r.sourceHash===sourceHash && r.designTransferAllowed===false &&
    r.globalMethodQualified===false) && settings.shearDeformation===true && settings.includeSelfWeight===false &&
    settings.elasticGeometricStiffness==='timoshenko-consistent-v1','SOURCE');
  const cases=model.loadCases.filter(c=>c.enabled!==false && ['dead','live','snow'].includes(c.type));
  check(cases.length===3 && cases.every(c=>c.id===({dead:'D',live:'L',snow:'S'})[c.type]) &&
    new Set(cases.map(x=>x.id)).size===3 && model.loadCombinations.filter(c=>c.type==='service' && c.enabled!==false).length===3,'CASES');
  const a=stages(model,direct,sets),b=stages(model,linear);
  const members=model.members.filter(x=>x.id.startsWith('C'));
  check(members.length===18 && new Set(members.map(x=>x.id)).size===18 &&
    a[0].r.profileHash===b[0].r.profileHash,'MODEL');
  const rows=members.flatMap(m=>{
    const s=column(model,m),u=recover(direct,a,m,s),v=recover(linear,b,m,s);
    return ids.map((comboId,i)=>({memberId:m.id,comboId,sustained:i===0,crackComboId:ids[0],
      direct:u[i],linear:v[i],computed:true,reviewRequired:true,codeStatus:'NOT_ESTABLISHED'}));
  });
  const results=rows.flatMap(r=>[r.direct,r.linear]),cracks=results.flatMap(v=>v.crack?[v.crack]:[]);
  const max=fn=>Math.max(...results.map(fn));
  const summary={computed:rows.length,sustained:cracks.length/2,reviewRequired:rows.length,
    maxChordMm:max(r=>r.chord.boundMm),maxIncrementMm:max(r=>r.increment.boundMm),
    maxShorteningMm:max(r=>r.shorteningMm),maxEndResidual:max(r=>r.endResidual),
    maxDemandErrorMm:max(r=>r.deltaMm),maxShearDifferenceMm:max(r=>Math.abs(r.shearDifferenceMm)),
    maxCrackMm:Math.max(...cracks.map(c=>c.widthBoundMm)),maxCrackErrorMm:Math.max(...cracks.map(c=>c.errorMm)),
    maxTensionMPa:Math.max(...cracks.map(c=>c.maxElasticCornerMPa))};
  check(Object.values(summary).every(finite),'RESULT');
  return {version:'rc34-service-v1',sourceHash,rows,summary,designTransferAllowed:false,globalMethodQualified:false,
    basis:'KDS 14 20 30:2021 4.1, 4.2.1 Tables 4.2-1/2, Appendix 4.1.1-3. No column limit assigned.',
    field:'0.70 Ig, Timoshenko chord axis bounds, instantaneous increments from D. Hermite source comparison only.',
    crack:'D-ONLY assumed sustained, dry RC, 1.7 times upper spacing and steel strain at sampled sections.',
    pending:['COLUMN_LIMIT_AND_EFFECTIVE_STIFFNESS','OWNER_SUSTAINED_LOAD_AND_ENVIRONMENT',
      'BIAXIAL_PROJECTION_AND_STATIONS','CREEP_SHRINKAGE_TEMPERATURE_AND_ATTACHMENT']};
}
