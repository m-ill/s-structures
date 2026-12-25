// Rebuild all 100 conditions from the frozen app. The four OpenSees
// reports are independent inputs. No solver decisions come from a snapshot.
// node --no-maglev tools/elastic/rc35-opensees-compare.mjs compare TRIAL FOLDER NEW.json
// node --no-maglev tools/elastic/rc35-opensees-compare.mjs check TRIAL FOLDER SNAPSHOT.json
// node --no-maglev tools/elastic/rc35-opensees-compare.mjs test TRIAL FOLDER
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {RC35_FRAMES,studyFrame,studyCases} from '../../src/design/rc31/rc35Models.js';
import {columnMoments,frame35,motion,solve35} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {physicalEnds,storyResults} from '../../src/design/rc31/rc35Stories.js';
import {peakValues,scan35,segment} from '../../src/design/rc31/rc35Intervals.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';

const {abs,max}=Math,axes=['My','Mz'];
const hash=s=>createHash('sha256').update(s).digest('hex');
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const key=(r,...fields)=>JSON.stringify([r.comboId,r.offset,...fields.map(f=>r[f])]);
const digest=a=>hash(JSON.stringify(a.sort()));
const source=new URL('../../verification/evidence/rc35/additional.json',import.meta.url);
const extraSha=hash(readFileSync(source));
// Absolute numerical tolerances only. A classification disagreement,
// including a change of end, first zero, or Q applicability, always fails.
const tol={floorKN:1e-7,floorKNm:1e-7,driftM:1e-10,rotationRad:1e-10,index:1e-11,
 axialKN:1e-7,columnKNm:1e-7,endKNm:1e-7,peakKNm:1e-7,boundaryM:1e-7,
 stationM:1e-7,stationKNm:1e-7,transfer:1e-7,endKN:1e-7};
const version='OpenSees 3.8.0';

function table(rows,n,...fields){
 assert.equal(rows.length,n,'coverage '+fields.join('/'));
 const data=new Map(rows.map(r=>[key(r,...fields),r]));
 assert.equal(data.size,n,'duplicate '+fields.join('/'));
 return item=>{
  const id=key(item,...fields),row=data.get(id);
  assert.ok(data.delete(id),'missing '+id);
  return row;
 };
}
function inventory(trial,[a,b,stations,transfer]){
 for(const [r,kind]of [[a,'sway'],[b,'sway'],[stations,'stations'],[transfer,'transfer']]){
  assert.equal(r.trial,trial,'physical trial');
  assert.equal(r.sourceHash,RC35_FRAMES[trial],'frame identity');
  assert.equal(r.version,'rc35-opensees-'+kind+'-v1');
  assert.equal(r.solver,version);
  assert.equal(r.engineeringQualification,'NOT_ESTABLISHED');
  assert.equal(r.methodReviewRequired,true);
  assert.equal(r.designTransferAllowed,false);
 }
 assert.equal(stations.mesh,8);
 assert.equal(stations.additionalSha256,extraSha);
 const parts=[[a,'uniform8',34],[b,'additional',66]].map(([r,route,n])=>{
  assert.equal(r.route,route);
  assert.equal(r.summary.combinations,n);
  assert.deepEqual(r.summary.meshes,{'8/8':n});
  return {combo:table(r.combinations,n),story:table(r.stories,6*n,'story','direction'),
   column:table(r.columns,36*n,'story','direction','memberId','axis')};
 });
 return {parts,condition:table(stations.combinations,100),
  axis:table(stations.rows,7800,'memberId','axis'),transfer,stations};
}

function compareReleases(frame,model,analysis,row,cmp){
 const find=tableRelease(row.release);
 for(const floor of model.diaphragms){
  const r=find.get(floor.id);
  assert.ok(r,'missing diaphragm');
  const positions=floor.nodeIds.map(id=>frame.map.get(id));
  const mean=axis=>positions.reduce((s,n)=>s+n[axis],0)/positions.length;
  // The app moment is about the first diaphragm node. OpenSees reports
  // the resultant about the geometric centre of the six column lines.
  const d=positions[0].d,[fx,fy,mz]=analysis.release.slice(d,d+3);
  cmp('floorKN',fx,r.Fx);cmp('floorKN',fy,r.Fy);
  cmp('floorKNm',mz-mean('dx')*fy+mean('dy')*fx,r.Mz);
 }
}
function tableRelease(rows){
 const map=new Map(rows.map(r=>[r.floor,r]));
 assert.equal(rows.length,3);assert.equal(map.size,3);
 return map;
}

function compareStory(s,stories,c,frame,a,rows,cmp,five){
 const r=rows.story(s),j=s.direction==='X'?0:1;
 assert.equal(r.linearMesh,8);assert.equal(r.directMesh,8);
 assert.equal(r.zeroShear,s.Q===null);
 for(const k of ['overFive','overLimit'])assert.equal(r[k],s[k]);
 for(const k of ['sumPu','Vu','weight'])cmp('floorKN',s[k],r[k]);
 cmp('floorKN',s.sumPu-s.weight/2,r.sumPuTop);
 cmp('floorKN',s.sumPu+s.weight/2,r.sumPuBottom);
 const [x,y]=stories.filter(v=>v.story===s.story);
 cmp('floorKNm',c.offset*(5*y.Vu-7.2*x.Vu),r.torque);
 const drift=(u,m)=>motion(frame,u,m.n2)[j]-motion(frame,u,m.n1)[j];
 const cols=s.columns.map(v=>frame.slots.get(v.memberId).m);
 const center=u=>cols.reduce((v,m)=>v+drift(u,m),0)/cols.length;
 const mean=center(a.first.u);
 cmp('driftM',mean,r.deltaTotalCenter);
 cmp('driftM',mean-center(a.horizontal.u),r.deltaGravityCenter);
 for(const k of ['height','delta0','delta0Center','deltaGravity','deltaTotal'])cmp('driftM',s[k],r[k]);
 cmp('rotationRad',s.delta0Rotation,r.delta0Rotation);
 const pos=m=>frame.nodes.get(m.n2)['yx'[j]];
 cols.sort((m,n)=>pos(m)-pos(n));
 assert.equal(r.delta0Edges.length,2);
 for(const i of [0,1])cmp('driftM',drift(a.horizontal.u,cols[i?5:0]),r.delta0Edges[i]);
 const q=p=>s.Q===null?null:s.delta0*p/(s.height*abs(s.Vu));
 for(const [k,val]of Object.entries({Q:s.Q,Qcenter:s.Qcenter,deltaS:s.qFactor,
   Qtop:q(s.sumPu-s.weight/2),Qbottom:q(s.sumPu+s.weight/2)})){
  if(val===null)assert.equal(r[k],null,'undefined '+k);
  else cmp('index',val,r[k]);
 }
 assert.equal(r.Q===null?null:r.Q<=.05,s.byQ);
 for(const col of s.columns){
  const v=rows.column({...s,...col});
  assert.equal(v.linearMesh,8);assert.equal(v.directMesh,8);
  assert.deepEqual(col.overFive,v.overFive);assert.deepEqual(col.overLimit,v.overLimit);
  for(const i of [0,1])if(col.overFive[i])five.push([c.comboId,c.offset,col.memberId,col.axis,'ij'[i]].join('|'));
  const forces={first:col.P,directBase:col.P,direct:col.Pdirect,locked:col.Plocked,sway:col.Psway,
   gravity:col.P-col.Plateral,lateral:col.Plateral};
  for(const [name,P]of Object.entries(forces)){
   const expected=v[name],moments=col[name==='directBase'?'first':name];
   assert.equal(expected.M.length,2);assert.equal(expected.P.length,2);
   for(const i of [0,1]){
    cmp('axialKN',P,expected.P[i]);cmp('columnKNm',moments[i],expected.M[i]);
   }
  }
 }
}

function compareField(c,frame,a,group,axisRow,cmp,zones,totals,over){
 for(const e of frame.elements){
  const memberId=e.m.id,action=a.direct.end.get(memberId);
  const field=e.col?columnMoments(e,a.direct):null;
  let failed=false;
  for(const axis of axes){
   const expected=axisRow({...c,memberId,axis});
   assert.equal(expected.group,group);
   cmp('boundaryM',e.L,expected.length);
   const w=e.col||axis==='My'?0:a.loads.udl.get(memberId);
   const one=physicalEnds(a.first.end.get(memberId),axis),two=physicalEnds(action,axis);
   const values=field?.[axis]??two;
   const scan=scan35(e.L,one,values,w);
   assert.equal(expected.ends.length,2);assert.equal(expected.peaks.length,2);
   assert.equal(expected.intervals.length,scan.zones.length,'interval count');
   const signed=(v,sign)=>max(0,...(e.col?v:peakValues(segment(...v,e.L,w)).map(p=>p.value)).map(x=>x*sign));
   for(const i of [0,1]){
    const r=expected.ends[i],end=i?'j':'i',peak=expected.peaks[i],sign=i?-1:1;
    assert.equal(r.end,end);assert.equal(r.overLimit,scan.ends[i]);
    cmp('endKNm',one[i],r.first);cmp('endKNm',two[i],r.second);
    const p=signed(one,sign),q=signed(values,sign);
    assert.equal(peak.sign,sign);assert.equal(peak.overLimit,endMoment(p,q,1.4).exceeds);
    cmp('peakKNm',p,peak.first);cmp('peakKNm',q,peak.second);
    if(peak.overLimit)totals.signedPeaksOverLimit++;
    if(r.overLimit){
     const f=Array.from(action.slice(6*i,6*i+4),x=>i?x:-x);
     f.push(...axes.map(ax=>physicalEnds(action,ax)[i]));
     assert.equal(r.actions.length,6);
     f.forEach((x,k)=>cmp(k<3?'endKN':'endKNm',x,r.actions[k]));
     over.push({comboId:c.comboId,offset:c.offset,memberId,axis,end,first:r.first,second:r.second});
     totals.endsOverLimit++;totals[e.col?'columnEnds':'beamEnds']++;
    }else assert.ok(!Object.hasOwn(r,'actions'));
   }
   if(scan.zones.length){totals.axes++;failed=true;}
   for(const [i,z]of scan.zones.entries()){
    const r=expected.intervals[i];
    const physical=z.start<=1e-12&&scan.ends[0]||z.end>=e.L-1e-12&&scan.ends[1];
    assert.equal(r.firstZero,z.zero,'interval zero');assert.equal(r.physicalEnd,physical);
    assert.ok(r.start>=0&&r.end>r.start&&r.end<=e.L+1e-12&&r.start<=r.x&&r.x<=r.end&&r.maxExcess>0);
    cmp('boundaryM',z.start,r.start);cmp('boundaryM',z.end,r.end);
    cmp('stationM',z.x,r.x);cmp('stationKNm',z.amount,r.maxExcess);
    cmp('stationKNm',z.before,r.first);cmp('stationKNm',z.after,r.second);
    zones.push([c.comboId,c.offset,memberId,axis,i+1,z.zero,physical].join('|'));
    totals.intervals++;totals.firstZeroIntervals+=Number(z.zero);
    totals.physicalIntervals+=Number(physical);totals.otherIntervals+=Number(!physical&&!z.zero);
   }
  }
  if(failed){totals.cases++;totals[e.col?'failedColumns':'failedBeams']++;}
 }
}

function verifyTransfer(trial,t,rows,cmp){
 const payload={trial,sourceHash:RC35_FRAMES[trial],rows,designTransferAllowed:false};
 assert.equal(t.sha256.input,hash(JSON.stringify(payload)+'\n'),'54 DOF input digest');
 assert.equal(t.sha256.additional,extraSha);
 assert.match(t.sha256.length,/^[0-9a-f]{64}$/);
 assert.equal(t.dofs,54);assert.equal(t.columnElements,'axial only');
 assert.equal(t.frameSection,'KDS 4.4-8');assert.equal(t.combinations,100);
 assert.equal(t.memberComponents,46800);
 for(const k of ['deltaS','lengthDeltaS'])assert.equal(t.counts[k],600);
 assert.equal(t.counts.columnPuKN,1800);
 for(const stage of ['total','increment'])for(const unit of ['KN','KNm']){
  assert.equal(t.counts[stage+'Column'+unit],10800);
  assert.equal(t.counts[stage+'Beam'+unit],12600);
 }
 const fields={columnAxialKN:[0,6],columnMomentKNm:[4,5,10,11],
  beamMomentKNm:[4,5,10,11],beamShearKN:[1,2,7,8],beamTorsionKNm:[3,9]};
 for(const [name,indices]of Object.entries(fields)){
  const r=t.maxSignedChanges[name],column=name.startsWith('column');
  assert.ok(indices.includes(r.index)&&r.memberId.startsWith(column?'C':'B'));
  let maximum=0;
  for(const row of rows)for(const [id,v]of Object.entries(row.change))
   if(id.startsWith(column?'C':'B'))for(const i of indices)maximum=max(maximum,abs(v[i]));
  const report=rows.find(row=>key(row)===key(r));
  cmp('transfer',report.change[r.memberId][r.index],r.signed);
  cmp('transfer',maximum,abs(r.signed));
 }
 assert.deepEqual(Object.keys(t.counts).sort(),Object.keys(t.errors).sort());
 for(const k of Object.keys(t.counts)){
  const cap=k.endsWith('deltaS')||k==='lengthDeltaS'?tol.index:1e-6;
  assert.ok(Number.isInteger(t.counts[k])&&t.counts[k]>0&&Number.isFinite(t.errors[k])&&
   t.errors[k]>=0&&t.errors[k]<=cap,'54 DOF comparison '+k);
 }
 return {dofs:54,axialComparisons:t.counts.columnPuKN,deltaComparisons:t.counts.deltaS,
  componentsPerStage:t.memberComponents,sha256:t.sha256};
}

function compare(trial,input){
 const {parts,condition,axis,stations,transfer}=inventory(trial,input);
 const model=studyFrame(trial),frame=frame35(model),K=transferSolver(frame);
 const length=effectiveLengths(frame,sections35(model));
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(x=>x.id==='D-ONLY')}).first;
 const cases=studyCases(model,true),ids=new Map(),rows=[],five=[],zones=[],over=[],groups={};
 const copy=m=>Object.fromEntries(Array.from(m,([k,v])=>[k,Array.from(v)]));
 assert.equal(cases.length,100);
 assert.deepEqual(cases.slice(34).map(({comboId,offset,combo})=>({comboId,offset,factors:combo.factors})),read(source));
 const differences={endKN:0},counts={endKN:0};
 function cmp(k,x,y){
  const delta=abs(x-y);
  assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&delta<=tol[k],k+' mismatch '+x+' '+y);
  differences[k]=max(differences[k]??0,delta);counts[k]=(counts[k]??0)+1;
 }
 let qCount=0,qMax=0,zeroShearDrift=0,fiveWithoutQ=0;
 for(const [i,c]of cases.entries()){
  const part=parts[Number(i>=34)],r=part.combo(c),expected=condition(c);
  const group=i<18?'strength':i<34?'eccentric':i<76?'extra':'extraEccentric';
  assert.equal(expected.group,group);assert.equal(r.linearMesh,8);assert.equal(r.directMesh,8);
  if(!ids.has(c.model))ids.set(c.model,frameHash(c.model));
  for(const v of [r,expected]){
   assert.equal(v.sourceHash,ids.get(c.model),'offset model');
   assert.deepEqual(v.factors,c.combo.factors);
  }
  const a=solve35(frame,c,8),stories=storyResults(frame,c,length,a,dead);
  assert.equal(stories.length,6);
  compareReleases(frame,model,a,r,cmp);
  for(const s of stories){
   compareStory(s,stories,c,frame,a,part,cmp,five);
   if(s.Q!==null){qCount++;qMax=max(qMax,s.Q);}
   else{if(s.delta0>1e-10)zeroShearDrift++;fiveWithoutQ+=s.overFive;}
  }
  const g=groups[group]??={combinations:0,checked:0,cases:0,failedColumns:0,failedBeams:0,
   axes:0,intervals:0,firstZeroIntervals:0,physicalIntervals:0,otherIntervals:0,
   signedPeaksOverLimit:0,endsOverLimit:0,columnEnds:0,beamEnds:0};
  g.combinations++;g.checked+=frame.elements.length;
  compareField(c,frame,a,group,axis,cmp,zones,g,over);
  const t=transfer35(frame,K,a,stories);
  rows.push({comboId:c.comboId,offset:c.offset,
   stories:stories.map(({story,direction,deltaS})=>({story,direction,deltaS})),
   change:copy(t.change),end:copy(t.end),extra:t.extra,base:t.base});
 }
 const transferCheck=verifyTransfer(trial,transfer,rows,cmp);
 const failed=table(stations.ends,over.length,'memberId','axis','end');
 for(const row of over)assert.deepEqual(failed(row),row);
 const total={};
 for(const [group,set]of Object.entries(groups))for(const [k,value]of Object.entries(set)){
  assert.equal(stations.groups[group][k],value,group+' '+k);
  total[k]=(total[k]??0)+value;
 }
 for(const [k,value]of Object.entries(total))assert.equal(stations.total[k],value,k);
 assert.deepEqual(Object.keys(tol).sort(),Object.keys(differences).sort());
 assert.equal(counts.axialKN,7*7200);assert.equal(counts.columnKNm,7*7200);
 assert.equal(counts.endKN,3*over.length);
 assert.equal(counts.endKNm,2*15600+3*over.length);assert.equal(counts.stationM,zones.length);
 assert.equal(counts.peakKNm,2*15600);assert.equal(counts.index,5*qCount);
 return {version:'rc35-opensees-app-comparison-v1',trial,sourceHash:RC35_FRAMES[trial],
  solver:version,mesh:8,designTransferAllowed:false,sourceRowsReclassified:0,
  engineeringQualification:'NOT_ESTABLISHED',methodReviewRequired:true,
  coverage:{storyDirections:600,columnEndPairs:7200,memberEndPairs:15600,qCount,qUnavailable:600-qCount,
   qMax,zeroShearDrift,five:five.length,fiveWithoutQ,...total},groups,
  columnFiveIdentitySha256:digest(five),intervalIdentitySha256:digest(zones),
  transfer:transferCheck,comparisons:counts,maxAbsoluteDifferences:differences};
}

function verify(expected,actual){
 // Preserve the sealed run identities. Only permit numerical roundoff
 // when comparing the two sets of successfully bounded residuals.
 for(const [k,limit]of Object.entries(tol)){
  const v=expected.maxAbsoluteDifferences[k],x=actual.maxAbsoluteDifferences[k];
  assert.ok(Number.isFinite(v)&&v>=0&&v<=limit&&abs(x-v)<=1e-9,'snapshot tolerance '+k);
  expected.maxAbsoluteDifferences[k]=x;
 }
 assert.ok(Number.isFinite(expected.coverage.qMax)&&abs(expected.coverage.qMax-actual.coverage.qMax)<=tol.index);
 expected.coverage.qMax=actual.coverage.qMax;
 assert.deepEqual(expected,actual);
}

function negatives(trial,input){
 compare(trial,input);
 const [a,b,s,t]=input,tests=[];
 function reject(name,row,field,value){
  const old=row[field];row[field]=value;
  try{assert.throws(()=>compare(trial,input),assert.AssertionError,name);tests.push(name);}
  finally{row[field]=old;}
 }
 reject('other trial',a,'trial',trial==='detail'?'R35':'detail');
 reject('other frame',b,'sourceHash','0'.repeat(64));
 reject('duplicate axis',s.rows,1,s.rows[0]);
 reject('missing column',a,'columns',a.columns.slice(1));
 reject('missing group',b,'combinations',b.combinations.slice(1));
 reject('wrong factors',a.combinations[0],'factors',{D:999});
 reject('wrong release centre',a.combinations[0].release[0],'Mz',10);
 reject('column moment',a.columns[0].locked.M,1,null);
 reject('axial sign',a.columns[0].first.P,0,-a.columns[0].first.P[0]);
 reject('unknown Q as zero',a.stories.find(r=>r.zeroShear),'Q',0);
 reject('signed peak',s.rows[0].peaks[1],'first',-1);
 const z=s.rows.find(r=>r.intervals.length).intervals[0];
 reject('zone boundary',z,'start',z.start+1e-4);
 reject('zero identity',z,'firstZero',!z.firstZero);
 reject('floor order',a.combinations[0].release[1],'floor',a.combinations[0].release[0].floor);
 reject('transfer hash',t.sha256,'input','0'.repeat(64));
 reject('transfer coverage',t.counts,'totalBeamKNm',1);
 reject('transfer sign',t.maxSignedChanges.beamMomentKNm,'signed',-t.maxSignedChanges.beamMomentKNm.signed);
 console.log(trial,tests.length,'negative controls passed');
}

const [mode,trial,folder,out,...rest]=process.argv.slice(2);
assert.ok(Object.hasOwn(RC35_FRAMES,trial)&&folder&&!rest.length&&
 (mode==='test'?!out:['compare','check'].includes(mode)&&out),'expected compare/check TRIAL FOLDER FILE or test TRIAL FOLDER');
const input=['8','additional','stations','full-transfer'].map(name=>read(join(folder,trial+'-'+name+'.json')));
if(mode==='test')negatives(trial,input);
else{
 const data=compare(trial,input);
 if(mode==='compare')writeFileSync(out,JSON.stringify(data)+'\n',{flag:'wx'});
 else verify(read(out),data);
 console.log(trial,mode,data.coverage.memberEndPairs,'end pairs,',data.coverage.intervals,'intervals');
}
