import {deriveStories} from '../../core/storyModel.js';
import {STORY_TOLERANCE} from '../../core/storyLevels.js';
import {inferLoadCaseFamily,normalizeLoadCaseMetadata} from '../../loads/loadCaseMetadata.js';
import {frameInventory,ensure} from '../engine/frameInput.js';

export const gravity=9.80665;
export const sum=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);
export const same=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));
export const nonnegative=x=>Number.isFinite(x)&&x>=0;
export function fields(row,allowed) {
 ensure(row&&typeof row==='object'&&!Array.isArray(row),'PROJECT_LOAD_INPUT');
 for(const key of Object.keys(row))ensure(allowed.includes(key),'PROJECT_LOAD_FIELD',key);
}

// Input pressures apply to a slab inclusive of its own weight. Only the
// concrete below that slab is added for beams. A column is split at its ends,
// including the portion at a support that does not enter elevated floor mass.
function setStrips(row,floor,beams,basis,put) {
 const axis=floor.axis??'all';
 ensure(['x','y','all'].includes(axis),'PROJECT_STRIP_AXIS',row.z);
 const selected=beams.filter(m=>axis==='all'||same(Math.abs(m.localAxes.x[axis==='x'?0:1]),1));
 const total=sum(selected,m=>m.length);
 ensure(total>0,'PROJECT_SUPPORTING_BEAMS_REQUIRED',row.z);
 const areas=new Map(),ids=new Set(selected.map(m=>m.id));
 if(floor.strips===undefined){
  for(const m of selected)areas.set(m.id,{area:row.area*m.length/total});
 }else{
  ensure(Array.isArray(floor.strips),'PROJECT_STRIPS_REQUIRED',row.z);
  for(const strip of floor.strips){
   fields(strip,['memberId','area','variable']);
   const id=strip.memberId;
   ensure(ids.has(id)&&!areas.has(id)&&nonnegative(strip.area)&&strip.area>0,'PROJECT_STRIP_TARGET',id);
   areas.set(id,strip);
  }
 }
 ensure(same(sum([...areas.values()],s=>s.area),row.area),'PROJECT_STRIP_AREA',row.z);
 row.distribution=floor.strips?'declared':'length';
 row.axis=axis;
 row.strips=beams.map(m=>{
  const area=areas.get(m.id)?.area??0;
  const variable=area?(areas.get(m.id).variable??row.variablePressure):0;
  ensure(nonnegative(variable)&&(!variable||row.variableCase),'PROJECT_VARIABLE_PRESSURE',m.id);
  const {id:memberId,length}=m;
  const slab=m.fc?basis.slab:0;
  if(slab)ensure(slab<m.h/1000&&same(Math.abs(m.localAxes.y[2]),1),'PROJECT_BEAM_SLAB',memberId);
  const stemLine=m.unitWeight*(m.area-m.b*slab/1000);
  const deadLine=stemLine+row.deadPressure*area/length,variableLine=variable*area/length;
  const line=(name,w)=>put(['line',memberId,name],{case:name,type:'udl',member:memberId,dir:'-z',w});
  line(basis.deadCase,deadLine);
  if(variableLine)line(row.variableCase,variableLine);
  return {memberId,length,area,variable,deadLine,variableLine,stemLine,unitWeight:m.unitWeight};
 });
 row.beams=sum(row.strips,s=>s.stemLine*s.length);
 row.variable=sum(row.strips,s=>s.variableLine*s.length);
 row.dead=row.columns+row.beams+row.area*row.deadPressure;
 row.effectiveWeight=row.dead+row.variable*row.massFactor;
 row.mass=row.effectiveWeight/gravity;
}

export function floorGravity(model,basis,cases,put) {
 const requireCase=(id,families)=>{
  const c=cases.get(id);
  ensure(c&&families.includes(inferLoadCaseFamily(c)),'PROJECT_GRAVITY_CASE',id);
  return id;
 };
 const {deadCase,unitWeight,slab,roofHead=0,floors}=basis;
 ensure(nonnegative(unitWeight)&&unitWeight>0&&nonnegative(slab)&&nonnegative(roofHead),'PROJECT_WEIGHT_INPUT');
 const stories=deriveStories(model);
 ensure(stories.length&&floors?.length===stories.length&&Array.isArray(floors),'PROJECT_FLOORS_REQUIRED');
 const factors=new Map([[requireCase(deadCase,['D']),1]]),byNode=new Map();
 ensure(normalizeLoadCaseMetadata(cases.get(deadCase)).variant==='default','PROJECT_DEAD_VARIANT',deadCase);
 const rows=stories.map(s=>{
  const floor=floors[s.index-1];
  fields(floor,['z','area','dead','superimposed','variableCase','variable','axis','strips','massFactor']);
  const {z,area,variableCase=null,variable=0,massFactor=0}=floor;
  const net=floor.superimposed!==undefined;
  ensure(net?floor.dead===undefined&&nonnegative(floor.superimposed):floor.dead!==undefined,
   'PROJECT_DEAD_PRESSURE_BASIS',s.index);
  const dead=net?floor.superimposed+unitWeight*slab:floor.dead;
  ensure(Number.isFinite(z)&&Math.abs(z-s.topZ)<=STORY_TOLERANCE&&s.height>0&&
   nonnegative(area)&&area>0&&nonnegative(dead)&&nonnegative(variable)&&nonnegative(massFactor)&&
   massFactor<=1&&(!massFactor&&!variable||variableCase),'PROJECT_FLOOR_INPUT',s.index);
  if(variableCase!==null){
   requireCase(variableCase,['L','Lr','S','R']);
   ensure(!factors.has(variableCase)||factors.get(variableCase)===massFactor,'PROJECT_MASS_FACTOR_CASE',variableCase);
   factors.set(variableCase,massFactor);
  }
  const row={story:s.index,z:s.topZ,height:s.height,area,deadPressure:dead,variableCase,
   superimposed:net?floor.superimposed:null,slabPressure:net?unitWeight*slab:null,
   variablePressure:variable,massFactor,columns:0,columnLoads:[],nodeIds:s.nodeIds,lateral:[]};
  for(const id of s.nodeIds){
   ensure(!byNode.has(id),'PROJECT_STORY_AMBIGUOUS',id);
   byNode.set(id,row);
  }
  return row;
 });
 const {members,steelMembers,excluded}=frameInventory(model);
 ensure(!excluded.some(r=>r.channel!=='links'),'PROJECT_WEIGHT_SCOPE',excluded);
 const beamRows=rows.map(()=>[]);
 let fixed=0;
 for(const m of [...members,...steelMembers]){
  const {id,n1,n2,length,localAxes}=m;
  m.unitWeight=m.fc?unitWeight:m.density*gravity;
  const a=byNode.get(n1),b=byNode.get(n2);
  if(m.kind==='beam'){
   ensure(a&&a===b&&same(localAxes.x[2],0),'PROJECT_BEAM_LEVEL',id);
   beamRows[a.story-1].push(m);
   continue;
  }
  ensure(same(Math.abs(localAxes.x[2]),1)&&Math.abs((a?.story??0)-(b?.story??0))===1,
   'PROJECT_COLUMN_LEVEL',id);
  const line=m.area*m.unitWeight;
  for(const node of [n1,n2]){
   const row=byNode.get(node);
   const lump=(part,P)=>{
    put([part,id,node],{case:deadCase,type:'nodal',node,dir:'-z',P});
    if(row){
     row.columns+=P;
     row.columnLoads.push({memberId:id,node,part,P,unitWeight:m.unitWeight});
    }else fixed+=P;
   };
   lump('column',line*length/2);
   if(roofHead&&row===rows.at(-1))lump('head',line*roofHead);
  }
 }
 rows.forEach((row,i)=>setStrips(row,floors[i],beamRows[i],basis,put));
 return {rows,factors,fixed,dead:sum(rows,r=>r.dead)+fixed};
}
