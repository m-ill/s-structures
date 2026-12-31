import * as numeric from './numeric.js';
import {rotateSupport} from './restraint.js';
import { blockLDL, blockPattern } from '../../compute/sparse/blockLDL.js';
import { memberAxes, localK12, transform12, matMul, matVec, matTrans } from '../../solver/linear3dElement.js';

const zeros = n => Array(n).fill(0);
const vec = (u,e) => [...u.subarray(e.i*6,e.i*6+6), ...u.subarray(e.j*6,e.j*6+6)];
const xyz = n => [n.x,n.y,n.z];
const point = ([x,y,z]) => ({x,y,z});
const sum = (v,w) => v.map((x,i) => x+w[i]);
const dim = n => new Float64Array(n);

function assemble(v,e,x,c) {
  for (let h=0;h<6;h++) {
    v[e.i*6+h] += c*x[h];
    v[e.j*6+h] += c*x[h+6];
  }
}

// Exact rigid arms: the physical line need not meet at the master centreline.
// Work conjugacy automatically transfers the moment of an eccentric force.
function kinematics(nodes,e) {
  const i = nodes[e.i], j = nodes[e.j], a = e.a || xyz(i), b = e.b || xyz(j);
  const ax = memberAxes(point(a), point(b), { roll:e.roll || 0 }, numeric.axes);
  if (!(ax.L > 1e-5)) throw new Error('길이 오류 · '+e.id);
  const T = transform12(ax);
  for (const [s,p,n] of [[0,a,i],[6,b,j]]) {
    const [x,y,z] = p.map((v,k) => v-xyz(n)[k]);
    for (let h=s;h<s+3;h++) {
      const r = T[h], l = r[s], m = r[s+1], v = r[s+2];
      r[s+3] += y*v-z*m;
      r[s+4] += z*l-x*v;
      r[s+5] += x*m-y*l;
    }
  }
  for(const row of T) {
    rotateSupport(i.bearingLine,row,0);
    rotateSupport(j.bearingLine,row,6);
  }
  return {ax,T};
}

// Each patch holds total vertical kN, positive down, at stations a..b.
// Linear intensity = average * (1+skew*(2t-1)). a===b denotes a point.
// Three-point Gauss integrates the product with cubic Hermite functions exactly.
const g = Math.sqrt(3/5);
const gauss = [[(1-g)/2,5/18],[0.5,4/9],[(1+g)/2,5/18]];
function fixedEnd(ax, patches, key) {
  const p = zeros(12), L = ax.L;
  for (const {a,b,q,skew=0} of patches) {
    const w = q[key] ?? 0;
    if (!(a>=0 && b>=a && b<=1 && Math.abs(skew)<=1 && Number.isFinite(w))) throw new Error('부재 하중 구간 확인');
    if (!w) continue;
    for (const [t,h] of gauss) {
      const f = w*h*(1+skew*(2*t-1)), u = a+t*(b-a), v = 1-u;
      const x = f*ax.x[2], y = f*ax.y[2], z = f*ax.z[2];
      const i = v*v*(1+2*u), j = u*u*(1+2*v), r = L*u*v*v, s = -L*v*u*u;
      p[0]+=x*v; p[6]+=x*u;
      p[1]+=y*i; p[7]+=y*j; p[5]+=y*r; p[11]+=y*s;
      p[2]+=z*i; p[8]+=z*j; p[4]-=z*r; p[10]-=z*s;
    }
  }
  return p;
}

function kernel(nodes,e,stage,keys) {
  const {ax,T} = kinematics(nodes,e);
  const {E,G,A,Iy,Iz,J,release=[]} = stage==='early' ? e.early ?? e.section : e.section;
  if (![E,G,A,Iy,Iz,J].every(x => x>0 && Number.isFinite(x))) throw new Error('유효 단면 없음 · '+e.id);
  const k = localK12(E,G,A,Iy,Iz,J,ax.L);
  const p = keys.map(key => fixedEnd(ax,e.patches || [],key));
  // Static condensation on physical ends before applying the offsets.
  for (const j of release) {
    if (![4,5,10,11].includes(j) || !(k[j][j]>0)) throw new Error('해제 자유도 확인 · '+e.id);
    for (let a=0;a<12;a++) {
      if (a===j) continue;
      const h = k[a][j]/k[j][j];
      for (let b=0;b<12;b++) k[a][b] -= h*k[j][b];
      for (const v of p) v[a] -= h*v[j];
    }
    for (const row of k) row[j] = 0;
    k[j].fill(0);
    for (const v of p) v[j] = 0;
  }
  // Two pins eliminate transverse tangent stiffness in this bending
  // plane exactly. A tiny numerical remainder would hide a mechanism.
  for (const [j,k0] of [[5,1],[4,2]]) if (release.includes(j) && release.includes(j+6)) {
    for (const index of [k0,k0+6]) {
      k[index].fill(0);
      for (const row of k) row[index]=0;
    }
  }
  const tt = matTrans(T);
  // A physical stub fully inside a rigid region transmits its loading
  // with no elastic deformation under master translation or rotation.
  if (e.rigid && e.i===e.j) for (const row of k) row.fill(0);
  return {i:e.i,j:e.j,T,k,p,kg:matMul(tt,matMul(k,T)),tt};
}

function balance(nodes,v,include) {
  const sum = zeros(6), norm = zeros(6);
  for (let i=0;i<nodes.length;i++) {
    const {x,y,z} = nodes[i];
    const r = sum.map((_,j) => include(i*6+j) ? v[i*6+j] : 0);
    const [a,b,c] = r;
    r[3] += y*c-z*b;
    r[4] += z*a-x*c;
    r[5] += x*b-y*a;
    for (let h=0;h<6;h++) { sum[h] += r[h]; norm[h] += Math.abs(r[h]); }
  }
  return {sum,norm};
}

function solveCase(nodes,K,F,key,h) {
  const n = nodes.length*6;
  const b = dim(n);
  for (let i=0;i<nodes.length;i++) {
    const load = nodes[i].loads?.[key];
    if (load) {
      b.set(load,6*i);
      rotateSupport(nodes[i].bearingLine,b,6*i);
    }
  }
  for (const e of K) assemble(b,e,matVec(e.tt,e.p[h]),-1);
  const u = F.solve(b);
  function residual() {
    const r = b.slice();
    for (const e of K) assemble(r,e,matVec(e.kg,vec(u,e)),-1);
    return r;
  }
  const du = F.solve(residual());
  for (let i=0;i<n;i++) u[i]+=du[i];
  const r = residual(), reactions = dim(n);
  let err = 0, peak = 0, deflection = 0, correction = 0;
  for (let i=0;i<n;i++) {
    if (F.dof[i]===-1) reactions[i] = -r[i];
    else err = Math.max(err,Math.abs(r[i]));
    peak = Math.max(peak,Math.abs(b[i]));
    if (i%6===2) deflection = Math.max(deflection,Math.abs(u[i]));
    correction = Math.max(correction,Math.abs(du[i]));
  }
  const ends = K.map(e => sum(matVec(e.k,matVec(e.T,vec(u,e))),e.p[h]));
  for(const [i,node] of nodes.entries())if(node.bearingLine)
    for(const a of [u,b,reactions])rotateSupport(node.bearingLine,a,6*i,true);
  const applied = balance(nodes,b,()=>true), support = balance(nodes,reactions,()=>true);
  const gap = sum(applied.sum,support.sum);
  const rel = Math.max(err/Math.max(1,peak), ...gap.map((v,i) => Math.abs(v)/Math.max(1,applied.norm[i]+support.norm[i])));
  if (!(rel<1e-6)) throw new Error('평형 검증 실패 · '+key+' · '+rel);
  return {key,u,reactions,ends,info:{key,applied:applied.sum,support:support.sum,gap,rel,err,correction,maxNodalUzMm:deflection*1000}};
}

export function solveFrame({nodes,edges,stages}) {
  const active = new Set();
  for (const [stage,keys] of Object.entries(stages)) {
    if (!['early','section'].includes(stage) || !Array.isArray(keys)) throw new Error('시공 상태 확인');
    for (const k of keys) {
      if (typeof k!=='string'||!k||k in Object.prototype||active.has(k)) throw new Error('중복 또는 잘못된 하중 사례');
      active.add(k);
    }
  }
  for (const n of nodes) for (const [k,v] of Object.entries(n.loads||{})) {
    if (!active.has(k) || v.length!==6 || !v.every(Number.isFinite)) throw new Error('절점 하중 확인 · '+n.id);
  }
  for (const e of edges) for (const p of e.patches||[]) {
    if (Object.keys(p.q).some(k=>!active.has(k))) throw new Error('부재 하중 사례 확인 · '+e.id);
  }
  const pattern = blockPattern(nodes,edges.filter(e=>!e.rigid)), results = {}, diagnostics = [];
  for (const [stage,keys] of Object.entries(stages)) {
    const K = edges.map(e => kernel(nodes,e,stage,keys)), F = blockLDL(nodes,K,pattern);
    const cases = keys.map((k,h) => results[k] = solveCase(nodes,K,F,k,h));
    diagnostics.push({...F.info,stage,cases:cases.map(c=>c.info)});
  }
  return {results,diagnostics};
}

// Recover all six simultaneous actions including loading between end stations.
// x from i, compression positive. With local y up, sagging gives positive Mz.
export function sectionForces(ax,q,patches,x,right=true,s=x/ax.L) {
  let p=0, m=0;
  for (const {a,b,w,skew=0} of patches) {
    if (s<a || (!right && s===a)) continue;
    const d=b-a, t=d===0 ? 1 : Math.min(1,(s-a)/d);
    const u=w*t*(1-skew*(1-t));
    p += u;
    m += ax.L*((s-a)*u-w*d*t*t*((1-skew)/2+2*skew*t/3));
  }
  return {x,N:q[0]-p*ax.x[2],Vy:q[1]-p*ax.y[2],Vz:q[2]-p*ax.z[2],T:-q[3],
    My:-q[4]-q[2]*x+m*ax.z[2],Mz:-q[5]+q[1]*x-m*ax.y[2]};
}

export function linearCombination(factors, read) {
  let value = null;
  for (const [key,c] of Object.entries(factors)) {
    if (!c) continue;
    const v = read(key);
    if (!value) value = zeros(v.length);
    for (let j=0;j<v.length;j++) value[j] += c*v[j];
  }
  if (!value || !value.every(Number.isFinite)) throw new Error('하중 조합 확인');
  return value;
}

// Include load breaks, jumps and all interior extrema of Mz (quadratic shear).
export function forceField(nodes,e,ends,factors,extra=[]) {
  const {ax} = kinematics(nodes,e);
  const patches = (e.patches||[]).map(p => ({a:p.a,b:p.b,skew:p.skew,
    w:Object.entries(factors).reduce((s,[k,v])=>s+v*(p.q[k]||0),0)})).filter(p=>p.w);
  const at = (s,r) => sectionForces(ax,ends,patches,s*ax.L,r,s);
  const breaks = [...new Set([0,.5,1,...extra,...patches.flatMap(p=>[p.a,p.b])])].sort((a,b)=>a-b);
  const rows = [];
  for (let i=0;i<breaks.length-1;i++) {
    const x = breaks[i], y = breaks[i+1];
    const a = at(x,true), b=at(y,false);
    rows.push(a);
    const m = at((x+y)/2,true);
    const cuts = new Set();
    for (const k of ['Vy','Vz']) {
      const A=2*(a[k]+b[k]-2*m[k]), B=b[k]-a[k]-A, C=a[k];
      const d=Math.sqrt(B*B-4*A*C);
      const r=-0.5*(B+(B>=0 ? d : -d));
      for (const t of [r/A,C/r,-B/(2*A)]) if (t>0 && t<1) cuts.add(x+t*(y-x));
    }
    for (const t of [...cuts].sort((a,b)=>a-b)) rows.push(at(t,true));
    rows.push(b);
  }
  return rows;
}
