import {stableHash} from '../../core/stableHash.js';
import {record} from './rc34ReferenceData.js';

// Rebar layout coordinates can depend on browser trigonometry. Hash the
// actual FE inputs separately, and retain the full source hashes in reports.
export function inputIdentity(model){
 const {nodes,members,sections,materials,diaphragms,stories,loads,loadCases,loadCombinations,
  analysisSettings,massSources,designDetails,units,unitSystem}=model;
 return stableHash({nodes,members,sections,materials,diaphragms,stories,loads,loadCases,loadCombinations,
  analysisSettings,massSources,profiles:designDetails.profiles,units,unitSystem});
}
export function fingerprint(axes,intervals){
 const sort=rows=>rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 // Published axis values are binned only for the cross-device receipt.
 // Direct always uses the original floating-point values, including zeros.
 const bin=x=>Math.round(x*1e4);
 return {axisCount:axes.length,zoneCount:intervals.length,
  inventory:stableHash(sort(axes).map(([key,n,mesh,status])=>[key,n,mesh,status])),
  signedPeaks:stableHash(axes.map(([key,,,,...p])=>[key,...p.map(bin)])),
  boundaries:stableHash(sort(intervals).map(([key,z,end,...v])=>[key,z,end,...v.map(bin)]))};
}

export function cutIdentity(cuts){
 return stableHash(cuts.rows.map(r=>[[r.comboId,r.memberId,r.axis,r.index].join('|'),
  ...[r.N,r.Vy,r.Vz,r.T,r.My,r.Mz].map(x=>Math.round(x*1e4))]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0));
}
export function externalFingerprint(model,run){
 const axes=[],intervals=[],mesh=new Map(run.responses.map(r=>[r.id,r.mesh.divisions]));
 const ids=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 for(const row of run.rows){
  if(row.checkId!=='rc-stability'||!ids.has(row.comboId))continue;
  for(const {axis,diagnostic,peaks} of row.moments){
   const key=[row.comboId,row.entityId,axis].join('|');
   axes.push([key,diagnostic.intervals.length,mesh.get(row.comboId),row.status,
    ...['first','second'].flatMap(f=>peaks.map(p=>p[f].value))]);
   for(const [i,z] of diagnostic.intervals.entries())
    intervals.push([key+'|'+(i+1),z.firstZero,z.physicalEnd,z.start,z.end,z.maxExcess,z.x]);
  }
 }
 return {input:inputIdentity(model),...fingerprint(axes,intervals)};
}

export function matchExternal(key,model,run,cuts){
 const saved=record.stages[key],current={...externalFingerprint(model,run),actions:cutIdentity(cuts)};
 const differences=Object.keys(current).filter(k=>saved[k]!==current[k]);
 return {key,solver:record.solver,version:record.version,caseSource:run.sourceHash,current,
  matched:differences.length===0,differences,reference:structuredClone(saved),
  receipt:record.receipt,source:'OFFLINE_REFERENCE',executedHere:false,
  designTransferAllowed:false,methodReviewRequired:true};
}

export function compareOpenSees(trialModel,trial,model,direct,cuts,seismic){
 const baseline=matchExternal('trial',trialModel,trial,cuts.trial),candidate=matchExternal('detail',model,direct,cuts.detail);
 const maxima=['maxFloorRatio','maxDriftRatio','maxTheta','maxDriftRatioBound','maxEdgeTheta'];
 const seismicMatch=maxima.every(k=>Math.abs(seismic.summary[k]-record.eccentricity[k])<=1e-9)&&
  seismic.runs.length===record.eccentricity.combinations&&seismic.rows.length===record.eccentricity.storiesAndImportanceFactors;
 return {baseline,candidate,seismicMatch,matched:baseline.matched&&candidate.matched&&seismicMatch,designTransferAllowed:false,
  sensitivity:structuredClone(record.releasedDiaphragmSensitivity),eccentricity:structuredClone(record.eccentricity)};
}
