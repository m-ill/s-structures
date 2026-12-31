import {resolveRigidDiaphragms} from '../../core/diaphragmGroups.js';
import {buildMassSourceTrace} from '../../loads/loadsV2.js';
import {normalizeLoadCaseMetadata} from '../../loads/loadCaseMetadata.js';
import {computeSeismicBaseShear} from '../loadDerivationTrace.js';
import {ensure} from '../engine/frameInput.js';
import {gravity,fields,sum,same,nonnegative} from './loadsGravity.js';

// Resolve the weights again through the native load-to-mass path. Check
// every floor as well as total weight (including the lump at the base).
function floorMass(model,loads,{rows,factors,fixed}) {
 const combos=Array.from(factors,([name,factor])=>({case:name,factor})).filter(c=>c.factor);
 const source={includeNodeMass:false,gravity,combos};
 const trace=buildMassSourceTrace({...model,loads},source);
 ensure(!trace.ignored.length&&same(trace.totalMass*gravity,sum(rows,r=>r.effectiveWeight)+fixed),'PROJECT_MASS_BALANCE');
 const mass=new Map(trace.rows.map(n=>[n.node,n.mass]));
 const nodes=new Map(model.nodes.map(n=>[n.id,n])),groups=resolveRigidDiaphragms(model);
 for(const row of rows){
  const floor=row.nodeIds.map(id=>({id,mass:mass.get(id)??0,x:nodes.get(id).x,y:nodes.get(id).y}));
  ensure(row.mass>0&&same(sum(floor,n=>n.mass),row.mass),'PROJECT_FLOOR_MASS',row.z);
  const ids=new Set(row.nodeIds);
  row.rigid=groups.some(g=>g.nodeIds.length===ids.size&&g.nodeIds.every(id=>ids.has(id)));
  const center=k=>floor[0][k]+centroid(floor,k,row.mass);
  row.massCenter={x:center('x'),y:center('y')};
  row.nodes=floor;
 }
 return source;
}

// Subtract a common datum before taking either centroid. For a portal with
// y = 0.1 at every node, (0.1 + 0.1 + 0.1) / 3 would create fictitious
// eccentricity and a near-zero denominator for the rigid-floor correction.
function centroid(nodes,k,mass) {
 return sum(nodes,n=>(n[k]-nodes[0][k])*(mass?n.mass:1))/(mass??nodes.length);
}

// On a rigid floor uniform translation plus an eccentric correction preserves
// the moment of the floor force at the actual mass centroid. On flexible
// floors use each node's mass directly. Keep full precision through the solve.
function shares(row,family,axis) {
 const nodes=row.nodes,coord=axis==='x'?'y':'x';
 const origin=nodes[0][coord],center=centroid(nodes,coord);
 const target=family==='E'?centroid(nodes,coord,row.mass):center;
 const offset=n=>n[coord]-origin-center,den=sum(nodes,n=>offset(n)**2);
 const weights=nodes.map(n=>family==='E'&&!row.rigid?n.mass/row.mass:
  1/nodes.length+(den?offset(n)*(target-center)/den:0));
 ensure(same(sum(weights,w=>w),1)&&same(weights.reduce((v,w,i)=>v+(nodes[i][coord]-origin)*w,0),target),
  'PROJECT_LATERAL_MOMENT',row.z);
 return {weights,line:origin+target,method:family==='W'?'uniform':row.rigid?'rigid-centroid':'nodal-mass'};
}

// Signed APPLIED forces. Cut just below each storey, moments about (0,0,z)
// on that cut. The base vector uses the floor datum, not world elevation 0.
function distribution(rows,pattern,key,put) {
 const {caseId,axis,family,sign}=pattern;
 const x=axis==='x';
 for(const row of rows){
  const {weights,line,method}=shares(row,family,axis),force=sign*row[key];
  row.lateral.push({caseId,force,line,method});
  weights.forEach((share,i)=>{
   const P=share*force,node=row.nodeIds[i];
   put(['lateral',caseId,node],{case:caseId,type:'nodal',node,dir:(P<0?'-':'+')+axis,P:Math.abs(P)});
  });
 }
 let shear=0,moment=0,torsion=0;
 for(let i=rows.length-1;i>=0;i--){
  const load=rows[i].lateral.at(-1);
  shear+=load.force;
  moment+=(x?1:-1)*shear*rows[i].height;
  torsion+=(x?-1:1)*load.force*load.line;
  Object.assign(load,{shear,moment,torsion});
 }
 pattern.base=x?[shear,0,0,0,moment,torsion]:[0,shear,0,moment,0,torsion];
}

export function floorLateral(model,basis,cases,loads,gravityRows,put,issue) {
 const {rows,factors,fixed,dead}=gravityRows;
 const {wind,seismic}=basis;
 const massSource=floorMass(model,loads,gravityRows);
 if(seismic!==undefined)fields(seismic,['x','y']);
 if(wind!==undefined){
  fields(wind,['x','y','widthX','widthY']);
  for(const v of [wind.widthX,wind.widthY])if(v!==undefined)
   ensure(nonnegative(v)&&v>0,'PROJECT_LATERAL_WIDTH');
 }
 const base=rows[0].z-rows[0].height;
 const shear=computeSeismicBaseShear(rows.map(r=>({...r,z:r.z-base})),
  {seismicCoefficientX:seismic?.x??0,seismicCoefficientY:seismic?.y??0});
 const above=shear.totalWeight;
 ensure(Number.isFinite(above)&&above>0&&Number.isFinite(shear.denominator)&&shear.denominator>0,'PROJECT_LATERAL_WEIGHT');
 const generatedCases=[...factors.keys()],patterns=[];
 const ledger={rows,fixed,dead,above,mass:above/gravity,massSource,generatedCases,patterns,
  baseOrigin:{x:0,y:0,z:base},weightedHeight:shear.denominator};
 for(const [family,input] of [['E',seismic],['W',wind]]){
  if(input)ensure(input.x>0||input.y>0,'PROJECT_LATERAL_INPUT',family);
  for(const axis of ['x','y']){
   const q=input?.[axis],key=family.toLowerCase()+axis;
   const width=axis==='x'?wind?.widthY:wind?.widthX;
   if(q!==undefined)ensure(nonnegative(q)&&(!q||family==='E'||nonnegative(width)&&width>0),'PROJECT_LATERAL_INPUT',key);
   const total=axis==='x'?shear.baseShearX:shear.baseShearY;
   for(const r of rows)r[key]=!q?null:family==='W'?q*width*r.height:
    total*r.effectiveWeight*(r.z-base)/shear.denominator;
   ledger[key]=q?sum(rows,r=>r[key]):null;
   if(!q)continue;
   if(family==='E')ensure(same(total,ledger[key]),'PROJECT_LATERAL_BALANCE',axis);
   const signs=new Set();
   for(const c of cases.values()){
    const p=normalizeLoadCaseMetadata(c);
    if(p.family!==family||p.direction!==axis)continue;
    ensure(p.variant==='default'&&!(c.sign!=null&&!p.sign),'PROJECT_LATERAL_VARIANT',c.id);
    const explicit=/^[-+]/.test(c.direction)?(c.direction.startsWith('-')?-1:1):null;
    ensure(!explicit||!p.sign||p.sign===explicit,'PROJECT_LATERAL_SIGN',c.id);
    const sign=p.sign??explicit??1;
    if(!p.sign&&!explicit)issue('LATERAL_SIGN_REVIEW','양의 방향으로 산정했습니다. 부호 및 역방향 조합을 확인하십시오.',c.id);
    ensure(!signs.has(sign),'PROJECT_LATERAL_DUPLICATE',c.id);
    signs.add(sign);
    generatedCases.push(c.id);
    const pattern={caseId:c.id,family,axis,sign,coefficient:q,...(family==='W'?{width}:{})};
    distribution(rows,pattern,key,put);
    patterns.push(pattern);
   }
   ensure(signs.size,'PROJECT_LATERAL_CASE_REQUIRED',key);
  }
 }
 return ledger;
}
