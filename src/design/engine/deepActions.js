import {validDeepBeam} from './deepInput.js';

// kN, kN m, m. Small relative tolerance is for floating-point equilibrium,
// never a design allowance or a way to suppress a significant load case.
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
const short=(mm,h)=>mm<=4*h+32*Number.EPSILON*Math.max(mm,4*h);
const axisKeys=axis=>axis==='y'?['Vy','Mz','Vz','My']:['Vz','My','Vy','Mz'];
// Force samples cannot distinguish some load patches from an ideal UDL.
// Retain a small, regenerable classification on the native start cut.
export function deepLoadShape(input){
 let uniform=false,point=null;
 for(const l of input.spanLoads){
  if(l.type==='moment'||l.type==='distributed-linear')return 'other';
  if(!l.q?.some(v=>v!==0))continue;
  if(l.type==='udl'&&(l.shape??'uniform')==='uniform')uniform=true;
  else if(l.type==='point'&&l.a>0&&l.a<input.L&&(point===null||point===l.a))point=l.a;
  else return 'other';
 }
 if(point!==null)return uniform?'mixed':'point';
 return uniform?'uniform':'none';
}
export function beamClearMm(s){
 return (s.clearLength??s.length)*1000-
  (s.clearLength===undefined&&s.deepBeam&&s.deepBeam.load!=='cantilever-uniform'?s.deepBeam.supportMm:0);
}
export function deepInputIssue(s){
 if(s.deepBeam===undefined)return null;
 const v=s.deepBeam;
 if(s.kind!=='beam'||!validDeepBeam(v))return 'DESIGN_DEEP_INVALID';
 const clear=s.length*1000-(v.load==='cantilever-uniform'?0:v.supportMm);
 if(clear<10-1e-8||Math.abs(beamClearMm(s)-clear)>1e-5)return 'DESIGN_DEEP_SPAN';
 return null;
}

// KDS 14 20 20 4.2.4(1)② concerns a *region* between a point load
// and a support. The solver records the two faces of a jump separately.
function pointLoads(rows,V,L){
 const pairs=new Map(),out=[];
 for(const d of rows)if(d.x>0&&d.x<L&&['left','right'].includes(d.side)){
  if(!pairs.has(d.x))pairs.set(d.x,{});
  pairs.get(d.x)[d.side]=d;
 }
 for(const [x,{left,right}] of pairs)if(left&&right&&!near(left[V],right[V]))
  out.push({x,left,right,P:right[V]-left[V]});
 return out;
}

const missing=reason=>({reason});
function resolveModel(s,axis,rows,jumps){
 const {load,supportMm,loadMm}=s.deepBeam,L=s.length;
 const [V,M,W,Q]=axisKeys(axis);
 if(rows.some(r=>![r.N,r.T,r[W],r[Q]].every(v=>near(v,0))))return missing('DEEP_MULTIAXIAL_ACTIONS');
 const i=rows.find(r=>near(r.x,0)),j=rows.find(r=>near(r.x,L));
 if(!i||!j)return missing('DEEP_CUTS_REQUIRED');
 const sign=s.deepBeam.loadedFace==='negative'?-1:1;
 const R=-sign*i[V],S=sign*j[V],cantilever=load==='cantilever-uniform';
 const point=load==='midpoint'||load==='point';
 if(!near(j[M],0)||!cantilever&&!near(i[M],0))return missing('DEEP_END_MOMENT_UNSUPPORTED');
 if(i.axes==='member-local'){
  if(i.deepLoadShape==='mixed')return missing('DEEP_MIXED_LOAD_MODEL_REQUIRED');
  if(i.deepLoadShape!==(point?'point':'uniform'))return missing('DEEP_LOAD_SHAPE_REQUIRED');
 }else if(!point&&![.25,.5,.75].every(f=>rows.some(r=>near(r.x,f*L))))return missing('DEEP_CUTS_REQUIRED');
 if(point?jumps.length!==1:jumps.length)return missing('DEEP_LOAD_SHAPE_REQUIRED');
 const a=point?jumps[0].x:L/2,P=point?sign*jumps[0].P:0;
 if(!(R>0)||(!cantilever&&!(S>0))||cantilever&&!near(S,0)||point&&P<=0||
  load==='midpoint'&&!near(a,L/2))return missing('DEEP_LOAD_SHAPE_REQUIRED');
 const q=(R+S-P)/L;
 if(point&&!near(R+S,P))return missing('DEEP_MIXED_LOAD_MODEL_REQUIRED');
 if(q<0&&!near(R+S,P))return missing('DEEP_LOAD_SHAPE_REQUIRED');
 if(point&&Math.min(a,L-a)*2000<=supportMm+loadMm)return missing('DEEP_PLATES_OVERLAP');
 for(const d of rows){
  const x=d.x,after=x>a||x===a&&d.side!=='left';
  const v=-R+q*x+(after?P:0);
  const m=cantilever?-q*(L-x)**2/2:R*x-q*x*x/2-P*Math.max(0,x-a);
  if(!near(d[V],sign*v)||!near(d[M],sign*m))return missing('DEEP_EQUILIBRIUM_REQUIRED');
 }
 // Cantilever x=0 is the support face. The reaction line is a further
 // half node width inside the support. For simple spans x=0,L are axes.
 const left=cantilever?(1000*L+supportMm)/2:point?1000*a:250*L;
 const sides=[{at:i,side:'i',reaction:R,armMm:left}];
 if(!cantilever)sides.push({at:j,side:'j',reaction:S,armMm:point?1000*(L-a):250*L});
 return {sides,udlKNm:Math.max(0,q),pointKN:P,pointM:point?a:null,
  source:i.axes==='member-local'?'solver-loads':'declared-actions'};
}

// Plan once per candidate, before the nominal/inward and station loops.
export function deepCases(s,demands){
 const clear=beamClearMm(s),L=s.length;
 const result={cases:[],skip:[]};
 const point=s.deepBeam?.load==='point'||s.deepBeam?.load==='midpoint';
 if(!point&&!short(clear,Math.max(s.h,s.b))&&!demands.some(r=>r.side==='left'||r.side==='right'))return result;
 const combos=new Map();
 for(const row of demands){
  if(!combos.has(row.comboId))combos.set(row.comboId,[]);
  combos.get(row.comboId).push(row);
 }
 for(const axis of ['y','z']){
  const height=axis==='y'?s.h:s.b,[V,M]=axisKeys(axis);
  const whole=short(clear,height),declared=s.deepBeam?.axis===axis;
  if(whole)result.skip.push(axis);
  for(const rows of combos.values()){
   const jumps=s.kind==='beam'?pointLoads(rows,V,L):[];
   // With only total clear length known, either end might contain
   // all of the offset. Flag a possible D-region, never infer its plate.
   const setback=declared?s.deepBeam.load==='cantilever-uniform'?0:s.deepBeam.supportMm/2:
    Math.max(0,L*1000-clear);
   const nearEnd=jumps.find(p=>Math.min(p.x,L-p.x)*1000-setback<=2*height+1e-9);
   const absent=declared&&point&&jumps.length!==1;
   if(!whole&&!nearEnd&&!absent)continue;
   const trigger=whole?'clear-span':'point-zone';
   const at=rows.reduce((a,b)=>Math.abs(b[V])>Math.abs(a[V])?b:a);
   const inactive=s.kind==='beam'&&!declared&&rows.every(d=>d[V]===0&&d[M]===0&&d.T===0&&d.N===0);
   const model=inactive?{inactive}:s.kind!=='beam'?missing('DEEP_MEMBER_REQUIRES_SEPARATE_RULE'):
    !declared?missing('DEEP_LOAD_PATH_REQUIRED'):resolveModel(s,axis,rows,jumps);
   if(!whole&&model.sides){
    // Bound the loaded end. At a D/B interface a very shallow far-side
    // strut is not evidence of force transfer into the adjacent span.
    model.sides=model.sides.filter(leg=>leg.armMm-setback<=2*height+1e-9);
    model.reason='DEEP_ZONE_TRANSFER_REQUIRED';
   }
   result.cases.push({axis,at,trigger,clearMm:clear,demandKN:Math.abs(at[V]),declared,model,
    ...(nearEnd?{pointM:nearEnd.x}:{})});
  }
 }
 return result;
}
