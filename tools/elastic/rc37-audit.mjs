// Offline CI replay of the two public RC37 inputs. Run from the repository root.
// No solver packages, downloads, temporary Books or large raw result files.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const rc=name=>import(pathToFileURL(resolve('src/design/rc31/'+name+'.js')));
const {scopePair37,runScope37,moment37}=await rc('rc37Scope');
const {studyFrame,studyCases,RC35_FRAMES}=await rc('rc35Models');
const {trial37,J37}=await rc('rc37Model');
const {frame35,solve35,columnMoments}=await rc('rc35Frame');
const {physicalEnds}=await rc('rc35Stories');
const {vector36}=await rc('rc36Fields');
const {scan35}=await rc('rc35Intervals');
const {supportChecks}=await rc('rc35Contact');
const {endMoment}=await rc('rc34EndMoment');
const {frameHash}=await rc('analysis');
const {abs,max,min,hypot}=Math;
const eq=assert.deepStrictEqual;
const engines=['opensees','scipy'],axes=['My','Mz'],models=['R35','J37'];
const hash=s=>createHash('sha256').update(s).digest('hex');
const lines=values=>hash([...values].sort().join('\n')+'\n');
const seal={
 'R35/fields.csv':'caa3329db248c447c7c0bab889b24f321a62cba5d525f05a07b679350ab472c3',
 'R35/summary.json':'f3de5a2c4dace526f79c6680403dc3fc76500dc900cd4badf9da65c3b54da732',
 'J37/summary.json':'c0c4834053c9d0d434d6342bd182f2026a9a8bc8d08f34cca8f4df00c6cd5035',
 'cross.json':'767d51ceb24eeab3403f71d49ca62bce37ab573af6973a753832d64a8ed092bc'
};
const bytes=Object.fromEntries(Object.keys(seal).map(f=>[f,readFileSync('verification/evidence/rc37/'+f)]));
const evidence={
 R35:JSON.parse(bytes['R35/summary.json']),J37:JSON.parse(bytes['J37/summary.json']),
 cross:JSON.parse(bytes['cross.json']),csv:bytes['R35/fields.csv'].toString('utf8')
};
const caseId=r=>r.combo+'|'+100*r.offset;
const key=r=>caseId(r)+'|'+r.member;
function near(a,b,tolerance=1e-10){
 assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<=tolerance,
  'numeric mismatch: '+a+' vs '+b+' limit '+tolerance);
}
function put(map,k,v){
 assert.ok(!map.has(k),'duplicate '+k);
 map.set(k,v);
}
function natural(row){
 return row.offset===0&&basic.has(row.combo);
}
const frames={R35:studyFrame('R35'),J37:trial37()};
const basic=new Set(frames.R35.loadCombinations.filter(r=>r.type==='strength').map(r=>r.id));
const sources={R35:RC35_FRAMES.R35,J37};
const dependency=hash(readFileSync('verification/evidence/rc35/additional.json'));
function solverPin(filename,name){
 const matches=readFileSync('tools/elastic/'+filename,'utf8').split(/\r?\n/).filter(s=>s.startsWith(name+' = '));
 eq(matches.length,1);
 return JSON.parse(matches[0].split(' = ')[1]);
}

function inputCheck(d){
 eq(d.cross.schema,'rc37-cross-v1');
 for(const tag of models){
  const item=d[tag],ref=d.cross.inputs[tag];
  eq(item.schema,tag==='R35'?'rc37-r35-direct-v1':'rc37-j37-direct-sway-v1');
  eq(item.trial,tag);
  eq(item.sourceHash,sources[tag]);
  eq(ref.sourceHash,sources[tag]);
  eq(item.additionalSha256,dependency);
  for(const engine of engines){
   const run=item.solverRuns[engine];
   eq(ref.rawSHA256[engine],run.rawSHA256);
   eq(run.version,engine==='opensees'?'3.8.0':'1.17.0');
   assert.match(run.rawSHA256,/^[0-9a-f]{64}$/);
   for(const metric of [run.residuals,run.fieldChecks,...(tag==='J37'?[run.swayResiduals]:[])]){
    assert.ok(Object.keys(metric).length>0);
    for(const error of Object.values(metric)) near(error,0,1e-6);
   }
  }
 }
 eq(d.R35.fields,{file:'fields.csv',rows:702,sha256:hash(d.csv),solver:'scipy'});
 for(const part of [d.R35,d.J37,d.cross]){
  eq(part.designTransferAllowed,false);
  eq(part.sourceCasesReclassified,0);
  eq(part.engineeringQualification,'NOT_ESTABLISHED');
 }
}

function collect(tag){
 const foundation=supportChecks(frames[tag]);
 const tables=Object.fromEntries(['direct','sway'].map(m=>[m,{rows:new Map(),bases:new Map()}]));
 function observe({method,rows,c,state}){
  const t=tables[method];
  for(const r of rows) put(t.rows,key(r),r);
  for(const p of foundation.check(c,state)) put(t.bases,caseId(rows[0])+'|'+p.nodeId,p);
 }
 return {tables,observe};
}

function inventory(tag,rows){
 const identities=[],five=[],forty=[],regions={};
 let vectors=0;
 for(const r of rows){
  const add=(kind,spans)=>{
   for(const [i,z] of spans.entries()){
    const area=z.end<=r.lo?'i':z.start>=r.hi?'j':
     (z.start<r.lo?'i+':'')+'span'+(z.end>r.hi?'+j':'');
    identities.push([tag,caseId(r),r.member,kind,i+1,area].join(','));
    if(kind==='vector'){
     vectors++;
     regions[area]=(regions[area]??0)+1;
    }
   }
  };
  const pair=axes.map(axis=>{
   const {first,total,w}=r.fields[axis];
   add(axis,r.zones.filter(z=>z.axis===axis));
   for(const [i,x] of [0,r.length].entries()){
    const {one,two,exceeds}=moment37(r,axis,x);
    const name=key(r)+'|'+axis+'|'+'ij'[i];
    if(exceeds)forty.push(name);
    if(r.role==='COMPRESSION'&&endMoment(one,two,1.05).exceeds)five.push(name);
   }
   return {axis,first,mesh:total,udl:w};
  });
  const spans=vector36(r.length,...pair,'mesh');
  eq(r.vector,spans.length>0);
  add('vector',spans);
 }
 return {identity:lines(identities),vector:vectors,vectorRegions:regions,
  columnFive:five.length,allForty:forty.length,columnFiveKeys:five.sort(),allFortyKeys:forty.sort()};
}

function derive(tag,method,table,scope){
 eq(table.rows.size,3900);
 eq(table.bases.size,600);
 const result={...table,scope,method,tag};
 for(const [name,stats] of [['original18',scope.basic],['extended100',scope.all]]){
  const rows=[...table.rows.values()].filter(r=>name==='extended100'||natural(r));
  const numbers=inventory(tag,rows);
  eq(numbers.columnFive,stats.over5);
  eq(numbers.allForty,stats.endOver);
  if(name==='original18'){
   delete numbers.columnFiveKeys;
   delete numbers.allFortyKeys;
  }
  result[name]={...numbers,cases:stats.pairs/39,component:stats.intervals,memberCases:stats.over,
   clearSpanCases:stats.clear,columnCases:stats.columns,beamCases:stats.beams,vectorMembers:stats.vector};
 }
 return result;
}

function discrepancy(section,r){
 const {wholeLengthMax:q,absoluteErrors:error}=section;
 for(const method of ['first',r.method]){
  const name=method[0].toUpperCase()+method.slice(1);
  const col=q[method+'Column'],beam=q[method+'Beam'];
  eq(max(col.errorKNm,beam.errorKNm),error['wholeLength'+name+'KNm']);
  near(error['end'+name+'KNm'],0,1e-6);
  near(error['face'+name+'KNm'],0,method==='direct'?1e-3:1e-7);
  for(const e of [col,beam]){
   const row=r.rows.get(e.case+'|'+e.member);
   assert.ok(row&&axes.includes(e.axis)&&e.xM>=0&&e.xM<=row.length&&e.errorKNm>=0);
   eq(row.role==='COMPRESSION',e===col);
   if(e!==col||method!=='direct'){
    near(e.errorKNm,0,1e-7);
    continue;
   }
   // Check the reported interior maximum of the mesh/continuous
   // discrepancy. The derivative vanishes inside this mesh chord.
   const element=frame35(frames[r.tag]).elements.find(v=>v.m.id===e.member);
   const {E,G,Iz}=element.properties,S=G*element.shear.shearAreaY;
   const w=row.length*Math.sqrt(row.P/(E*Iz*(1-row.P/S)));
   const t=e.xM/row.length,total=row.fields[e.axis].total;
   const i=Math.floor(8*t),a=total[0],b=total.at(-1);
   const continuous=(a*Math.sin((1-t)*w)+b*Math.sin(t*w))/Math.sin(w);
   near(abs(continuous-moment37(row,e.axis,e.xM).two),e.errorKNm,1e-6);
   near(w*(b*Math.cos(w*t)-a*Math.cos(w*(1-t)))/Math.sin(w),8*(total[i+1]-total[i]),1e-6);
  }
 }
}
function compareRoute(d,r){
 for(const name of ['original18','extended100']){
  const {maxBoundaryErrorM,...rest}=d.intervals[name];
  eq(rest,r[name]);
  const tol=r.method==='sway'?1e-7:name==='original18'?1e-5:2e-5;
  for(const k of [...axes,'vector'])near(maxBoundaryErrorM[k],0,tol);
 }
 const {all}=r.scope;
 const a=d.allSections;
 discrepancy(a,r);
 eq(a.checks,{faceComponentChecks:all.faces,faceVectorChecks:all.faces/2,
  endComponentChecks:all.ends,endVectorChecks:all.ends/2});
 eq(a.endExceedances.length,all.endOver);
 eq(a.faceExceedances.length,all.faceOver);
 for(const [mode,errors] of Object.entries(d.intervals.endAndSupportErrors)){
  for(const error of Object.values(errors))near(error,0,mode==='first'?1e-8:1e-6);
 }
 const c=d.contact,list=[...r.bases.values()];
 eq(c.count,r.bases.size);
 eq(c.groundVerified,false);
 const partial=[...r.bases].filter(([,p])=>p.partial).map(([k])=>k).sort();
 eq(c.partialKeys,partial);
 eq(c.partial,partial.length);
 // Symmetric, tied minima may have different representative support IDs.
 near(c.minFullKPa,min(...list.map(p=>p.trialMinKPa)),1e-6);
 near(c.minFullKPa,r.bases.get(c.at)?.trialMinKPa,1e-6);
 near(c.minAreaRatio,min(...list.map(p=>p.areaRatio)),1e-7);
 near(c.maxPressureKPa,max(...list.map(p=>p.qMaxKPa)),1e-6);
 near(c.maxForceResidualKN,0,1e-7);
 near(c.maxMomentResidualKNm,0,1e-7);
}


function replayFields(csv,r){
 const elements=new Map(frame35(frames.R35).elements.map(e=>[e.m.id,e]));
 const expected=new Set(r.scope.ledger.map(key));
 const list=csv.trimEnd().split('\n');
 eq(list.shift(),'combo,member,lengthM,faceIM,faceJM,qKNm,wave,m1yi,m1yj,m1zi,m1zj,m2yi,m2yj,m2zi,m2zj');
 for(const line of list){
  const [combo,id,...text]=line.split(','),k=combo+'|0|'+id;
  assert.ok(expected.delete(k),'field coverage '+k);
  const row=r.rows.get(k),e=elements.get(id);
  eq(text.length,13);
  assert.ok(text.every(x=>x.trim()===x&&x.length&&Number.isFinite(Number(x))));
  const [L,i,j,q,w,...values]=text.map(Number);
  near(L,row.length);near(i,row.lo);near(j,row.hi);near(q,row.fields.Mz.w);
  const {G,Iz,E}=e.properties,S=G*e.shear.shearAreaY;
  near(w,e.col?L*Math.sqrt(row.P/(E*Iz*(1-row.P/S))):0,1e-8);
  for(const [axisIndex,axis] of axes.entries()){
   const {first,total}=row.fields[axis],p=2*axisIndex;
   near(values[p],first[0],1e-8);near(values[p+1],first.at(-1),1e-8);
   near(values[p+4],total[0],1e-6);near(values[p+5],total.at(-1),1e-6);
   for(const z of row.zones.filter(t=>t.axis===axis)){
    const t=z.x/L,u=axisIndex?q*z.x*(L-z.x)/2:0;
    const val=(a,b)=>a*(1-t)+b*t+u;
    const direct=w?(values[p+4]*Math.sin(w*(1-t))+values[p+5]*Math.sin(w*t))/Math.sin(w):
     val(values[p+4],values[p+5]);
    near(val(values[p],values[p+1]),0,1e-8);
    near(direct,z.after,1e-4);
   }
  }
 }
 eq(expected.size,0);
}

function originalLocations(d,r){
 const stats=d.originalSections;
 eq(stats.axes,2*r.scope.basic.pairs);
 eq(stats.memberCases,r.scope.basic.pairs);
 for(const group of ['column','beam']){
  const rows=r.scope.ledger.filter(v=>(v.role==='COMPRESSION')===(group==='column'));
  const cuts=rows.flatMap(row=>row.zones);
  const g=stats.groups[group];
  eq(g.memberCases,rows.filter(v=>v.over).length);
  eq(g.firstZeroes,cuts.filter(v=>v.zero).length);
  eq(g.activeAxesWithRoot,rows.reduce((n,row)=>n+new Set(row.zones.map(z=>z.axis)).size,0));
  for(const axis of axes)eq(g['root'+axis]??0,cuts.filter(v=>v.axis===axis).length);
  for(const [k,cmp] of [['spanRoots',z=>z.overClear],['iRoots',(z,row)=>z.end<=row.lo],
   ['jRoots',(z,row)=>z.start>=row.hi]]){
   eq(g[k],rows.reduce((n,row)=>n+row.zones.filter(z=>cmp(z,row)).length,0));
  }
  const peak=r.rows.get(g.largestRootCase+'|'+g.largestRootMember);
  assert.ok(peak&&rows.some(row=>key(row)===key(peak)));
  const value=moment37(peak,g.largestRootAxis,g.largestRootXM);
  near(value.one,0,1e-8);
  near(abs(value.two),g.maximumAbsAtRootKNm,1e-4);
  near(max(...cuts.map(z=>abs(z.after))),g.maximumAbsAtRootKNm,1e-4);
  near(min(...cuts.map(z=>abs(z.after))),g.minimumAbsAtRootKNm,1e-4);
  for(const [name,f] of [['minimumWidthMM',min],['maximumWidthMM',max]]){
   near(g[name],f(...cuts.map(z=>(z.end-z.start)*1000)),.02);
  }
 }
}

function faceKey(e){
 return [e.case??caseId(e),e.member,e.side].join('|');
}
function faces(d,reference,r){
 const actual=new Map();
 for(const e of reference.scope.events)put(actual,faceKey(e),e);
 const seen=new Set();
 const changed=reference!==r;
 const evidence=changed?d.originalFaces:d.allSections.faceExceedances;
 for(const row of evidence){
  const k=faceKey(row),prior=actual.get(k);
  assert.ok(prior&&!seen.has(k),'face key '+k);
  seen.add(k);
  const member=r.rows.get(key(prior)),x=row.side==='i'?member.lo:member.hi;
  near(row.xM,x);near(prior.x,x);
  const values=axes.map(a=>moment37(member,a,x));
  const first=values.map(a=>a.one),second=values.map(a=>a.two);
  const a=hypot(...first),b=hypot(...second),extra=b-1.4*a;
  eq(values[0].exceeds,false);
  eq(values[1].exceeds,!changed);
  eq(endMoment(a,b,1.4).exceeds,!changed);
  if(changed){
   const probe=r.scope.rechecked.find(v=>faceKey(v)===k);
   assert.ok(probe&&!probe.exceeds);
   near(probe.two,second[1]);
  }else{
   eq(row.exceeded,['Mz','vector']);
   eq(row.original18,natural(prior));
  }
  for(const engine of engines){
   const v=row[engine],tol=engine==='scipy'?1e-7:1e-8;
   if(changed){
    eq(v.length,3);
    near(v[0],first[1],1e-8);near(v[1],second[1],tol);near(v[2],values[1].extra,tol);
    near(v[2],abs(v[1])-1.4*abs(v[0]),1e-12);
   }else{
    for(const j of [0,1]){
     near(v.firstKNm[j],first[j],1e-8);
     near(v.directKNm[j],second[j],tol);
     near(v.marginKNm[j],values[j].extra,tol);
    }
    near(v.marginKNm[2],extra,tol);
    near(v.marginKNm[2],hypot(...v.directKNm)-1.4*hypot(...v.firstKNm),1e-12);
   }
  }
 }
 eq(seen.size,actual.size);
}

function extrema(r){
 const maxes={};
 for(const row of r.rows.values()){
  for(const [order,mode] of [['first','first'],['second','total']]){
   const length=row.length;
   const y=row.fields.My[mode],z=row.fields.Mz[mode],w=row.fields.Mz.w;
   const coords=Array.from(y,(_,i)=>min(length,i*length/(y.length-1)));
   if(w){
    const x=length/2+(z[1]-z[0])/(w*length);
    if(x>0&&x<length)coords.push(x);
   }
   for(const x of coords){
    const values=axes.map(a=>moment37(row,a,x)[order==='first'?'one':'two']);
    for(const [i,k] of ['My','Mz','Vector'].entries()){
     const v=i<2?abs(values[i]):hypot(...values);
     maxes[order+k]=max(v,maxes[order+k]??0);
    }
   }
  }
 }
 return maxes;
}
function compareExtrema(data,r){
 const p=data.peaks;
 eq(p.recoveredIntervals,r.scope.all.intervals);
 eq(p.componentOverAtMax,0);eq(p.vectorOverAtMax,0);
 near(p.maxIntervalErrorM,0,1e-7);near(p.maxSecondErrorAtMaxKNm,0,1e-6);
 eq(Object.keys(p.maxima).sort(),Object.keys(r.extrema).sort());
 for(const [name,v] of Object.entries(p.maxima)){
  const row=r.rows.get(v.case+'|'+v.member);
  assert.ok(row,'unknown maximum');
  const values=axes.map(axis=>moment37(row,axis,v.xM));
  const val=prop=>name.endsWith('Vector')?hypot(...values.map(t=>t[prop])):values[name.endsWith('My')?0:1][prop];
  const first=val('one'),second=val('two');
  near(v.firstKNm,first,1e-8);near(v.secondKNm,second,1e-6);
  near(v.openseesFirstKNm,first,1e-8);near(v.openseesSecondKNm,second,1e-8);
  near(v.absKNm,abs(name.startsWith('first')?first:second),1e-6);
  near(v.absKNm,r.extrema[name],1e-6);
 }
}


function signed(a,b){
 let best=null;
 for(const left of a)for(const right of b){
  if(left.axis!==right.axis)continue;
  const mm=1000*(min(left.end,right.end)-max(left.start,right.start));
  if(!best||mm>best.mm)best={axis:left.axis,mm,r35M:[left.start,left.end],j37M:[right.start,right.end]};
 }
 return best;
}

// A column has constant P and no transverse load. Use the internal solution
// for its end actions. This predicts the continuous zone independently of
// the archived SciPy coordinates. Beams retain their uniform-load zones.
function sineZones(row,element){
 if(!element.col)return row.zones;
 const {E,G,Iz}=element.properties,L=row.length,P=row.P,S=G*element.shear.shearAreaY;
 const w=L*Math.sqrt(P/(E*Iz*(1-P/S)));
 assert.ok(w>0&&w<.5);
 return row.zones.map(z=>{
  const {first:[a,b],total}=row.fields[z.axis],c=total[0],d=total.at(-1);
  const gap=t=>(1-1e-9)*abs((c*Math.sin(w*(1-t))+d*Math.sin(w*t))/Math.sin(w))
    -1.4*abs((1-t)*a+t*b)-1e-9;
  const root=a/(a-b);
  assert.ok(a*b<0&&gap(root)>0&&gap(0)<0&&gap(1)<0);
  function limit(outside){
   let inside=root;
   for(let i=0;i<56;i++){
    const mid=(outside+inside)/2;
    if(gap(mid)>0)inside=mid;else outside=mid;
   }
   return L*(inside+outside)/2;
  }
  return {axis:z.axis,start:limit(0),end:limit(1)};
 });
}

function crossReference(a,b){
 const members=models.map(t=>new Map(frame35(frames[t]).elements.map(e=>[e.m.id,e])));
 const all=[];
 for(const [k,x] of a.rows){
  const y=b.rows.get(k);
  eq(x.over,y.over);
  if(!x.over)continue;
  const mesh=signed(x.zones,y.zones);
  const sine=signed(...[x,y].map((v,i)=>sineZones(v,members[i].get(v.member))));
  const op=mesh?.mm>0,sci=sine?.mm>0;
  all.push({k,x,y,op,sci,mesh,sine});
 }
 const groups={};
 for(const [label,rows] of [['extended100',all],['original18',all.filter(z=>natural(z.x))]]){
  const sets={component:rows,opensees:rows.filter(z=>z.op),scipy:rows.filter(z=>z.sci),
   bothOverlap:rows.filter(z=>z.op&&z.sci),neitherOverlap:rows.filter(z=>!z.op&&!z.sci),
   sensitive:rows.filter(z=>z.op!==z.sci)};
  groups[label]=Object.fromEntries(Object.entries(sets).map(([name,set])=>[name,
   {count:set.length,keySha256:lines(set.map(z=>z.k))}]));
 }
 const tricky=all.filter(z=>z.op!==z.sci);
 eq(tricky.length,4);
 const sites=new Map();
 for(const z of tricky){
  eq(z.x.offset,0);eq(z.mesh.axis,'Mz');eq(z.sine.axis,'Mz');
  put(sites,z.k+'|Mz',{key:z.k+'|Mz',original18:natural(z.x),scipy:z.sine,opensees:{8:z.mesh}});
 }
 // For 4/16, re-solve the two affected combinations. For 32 use only
 // local interpolation on the 16-element frame state, not a new global solve.
 for(const n of [4,16]){
  const outputs=models.map(tag=>{
   const f=frame35(frames[tag]),cases=studyCases(frames[tag],true);
   const solves=new Map();
   return tricky.map(({x})=>{
    if(!solves.has(x.combo)){
     const c=cases.find(c=>c.comboId===x.combo&&!c.offset);
     solves.set(x.combo,solve35(f,c,n));
    }
    const solution=solves.get(x.combo),element=f.elements.find(t=>t.m.id===x.member);
    const first=physicalEnds(solution.first.end.get(x.member),'Mz');
    return divisions=>{
     const data=columnMoments(element,{...solution.direct,divisions});
     return scan35(element.L,first,data.Mz).zones.map(z=>({...z,axis:'Mz'}));
    };
   });
  });
  for(const [i,z] of tricky.entries()){
   const site=sites.get(z.k+'|Mz');
   for(const resolution of n===4?[4]:[16,32]){
    site.opensees[resolution]=signed(...outputs.map(v=>v[i](resolution)));
   }
  }
 }
 return {groups,sites};
}

function verifyCross(d,prediction){
 for(const [name,group] of Object.entries(prediction.groups))eq(d[name],group);
 for(const e of Object.values(d.meshResiduals))near(e,0,1e-6);
 const seen=new Set();
 for(const row of d.sensitive){
  assert.ok(prediction.sites.has(row.key)&&!seen.has(row.key),'sensitivity key '+row.key);
  seen.add(row.key);
  const ref=prediction.sites.get(row.key);
  eq(row.original18,ref.original18);
  eq(Object.keys(row.opensees),['4','8','16','32']);
  for(const n of [4,8,16,32,0]){
   const v=n?row.opensees[n]:row.scipy;
   const expected=n?ref.opensees[n]:ref.scipy;
   eq(v.axis,expected.axis);
   const projected=n===0||n===32;
   for(const label of ['r35M','j37M']){
    const [lo,hi]=v[label];
    assert.ok(lo<hi&&lo>0&&hi<3);
    for(const i of [0,1])near(v[label][i],expected[label][i],projected?2e-9:1e-10);
   }
   const mm=1000*(min(v.r35M[1],v.j37M[1])-max(v.r35M[0],v.j37M[0]));
   near(v.signedOverlapMM,mm,1e-11);
   near(v.signedOverlapMM,expected.mm,projected?2e-6:1e-7);
   eq(mm>0,n===4||n===8);
  }
  const error=i=>abs(row.opensees[i].signedOverlapMM-row.scipy.signedOverlapMM);
  assert.ok(error(32)<error(16)&&error(16)<error(8));
 }
 eq(seen.size,prediction.sites.size);
}


// Each control reuses the independently calculated frame states. Exercise
// the actual semantic checks without relying on the final file digests.
function rejectionTests(base,trial,cross){
 let count=0;
 function reject(name,source,check,alter){
  const copy=structuredClone(source);
  alter(copy);
  assert.throws(()=>check(copy),{code:'ERR_ASSERTION'},'accepted '+name);
  count++;
 }
 reject('swapped models',evidence,inputCheck,d=>{d.J37.sourceHash=d.R35.sourceHash});
 reject('shared wrong hash',evidence,inputCheck,d=>{
  d.J37.sourceHash=d.cross.inputs.J37.sourceHash='0'.repeat(64);
 });
 reject('wrong solver result',evidence,inputCheck,d=>{
  d.cross.inputs.R35.rawSHA256.scipy=d.J37.solverRuns.scipy.rawSHA256;
 });
 reject('approval',evidence,inputCheck,d=>{d.cross.designTransferAllowed=true});
 reject('reused member',evidence,d=>replayFields(d.csv,base),d=>{
  const a=d.csv.split('\n');a[1]=a[2];d.csv=a.join('\n');
 });
 reject('R35 root',evidence.R35,d=>originalLocations(d,base),d=>{d.originalSections.groups.column.largestRootXM+=.01});
 reject('R35 face',evidence.R35,d=>faces(d,base,base),d=>{
  d.allSections.faceExceedances[0].opensees.directKNm[1]*=-1;
 });
 for(const mode of ['direct','sway']){
  const run=evidence.J37[mode],r=trial[mode],compare=d=>compareRoute(d,r);
  reject('wrong pair count',run,compare,d=>{d.intervals.original18.memberCases--});
  reject('wrong interval key',run,compare,d=>{d.intervals.extended100.identity='0'.repeat(64)});
  reject('omitted contact',run,compare,d=>{d.contact.partialKeys.pop()});
  reject('wrong pressure',run,compare,d=>{d.contact.maxPressureKPa+=.01});
  if(mode==='direct')reject('wrong critical station',run,compare,d=>{d.allSections.wholeLengthMax.directColumn.xM+=.01});
  reject('wrong maximum',run,d=>compareExtrema(d,r),d=>{d.peaks.maxima.secondMy.secondKNm+=.01});
  reject('wrong beam cut',run,d=>faces(d,base,r),d=>{d.originalFaces[0].xM+=.001});
  reject('stale event value',run,d=>faces(d,base,r),d=>{d.originalFaces[0].scipy[1]*=-1});
 }
 const check=d=>verifyCross(d,cross);
 reject('cross count',evidence.cross,check,d=>{d.original18.sensitive.count++});
 reject('cross identity',evidence.cross,check,d=>{d.extended100.scipy.keySha256=d.extended100.opensees.keySha256});
 reject('omitted sensitivity',evidence.cross,check,d=>{d.sensitive.pop()});
 reject('reused sensitivity',evidence.cross,check,d=>{d.sensitive[0]=d.sensitive[1]});
 reject('wrong margin',evidence.cross,check,d=>{d.sensitive[0].scipy.signedOverlapMM*=-1});
 reject('shifted intervals at equal margin',evidence.cross,check,d=>{
  const record=d.sensitive[0].opensees[16];
  for(const label of ['r35M','j37M'])record[label]=record[label].map(x=>x+1e-4);
 });
 return count;
}

function main(){
 eq(solverPin('rc35-sway.py','R35_SHA'),sources.R35);
 eq(solverPin('rc37-solver.py','J37_SHA'),sources.J37);
 inputCheck(evidence);
 for(const name of models)eq(frameHash(frames[name]),sources[name]);
 const original=collect('R35'),proposed=collect('J37');
 const s=scopePair37(undefined,proposed.observe);
 const replay=runScope37(frames.R35,{observe:original.observe});
 eq([s.original.source,s.proposed.source],[sources.R35,sources.J37]);
 eq(replay.direct.all,s.original.direct.all);
 const base=derive('R35','direct',original.tables.direct,s.original.direct);
 const trial=Object.fromEntries(['direct','sway'].map(method=>[method,
  derive('J37',method,proposed.tables[method],s.proposed[method])]));
 for(const item of Object.values(trial))item.extrema=extrema(item);
 compareRoute(evidence.R35,base);
 replayFields(evidence.csv,base);
 originalLocations(evidence.R35,base);
 faces(evidence.R35,base,base);
 for(const [method,v] of Object.entries(trial)){
  const block=evidence.J37[method];
  compareRoute(block,v);
  compareExtrema(block,v);
  faces(block,base,v);
 }
 const cross=crossReference(base,trial.direct);
 verifyCross(evidence.cross,cross);
 eq(s.change.direct.overlap,cross.groups.original18.opensees.count);
 eq(s.change.direct.kept,cross.groups.original18.component.count);
 const rejected=rejectionTests(base,trial,cross);
 // Seal trace-only data too, including tiny off-axis values and residuals.
 for(const [name,digest] of Object.entries(seal))eq(hash(bytes[name]),digest,name);
 console.log('RC37 solve/reference agreement',s.identity,'R35/J37 pairs',s.change.direct.kept,
             'support faces',base.scope.all.faceOver,trial.direct.scope.all.faceOver,
             'sensitive',cross.sites.size,'negative tests',rejected);
}
main();
