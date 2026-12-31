import {deductOverlap} from './overlap.js';
import { distributePanel, areaProps, project, xy } from './strips.js';
import { precastLoads } from './precast.js';

const zero=()=>[0,0,0,0,0,0];
const lift=(v,c)=>Object.fromEntries(Object.entries(v).map(([k,x])=>[k,x*c]));
const target=(n,k)=>n.loads[k]??=zero();
const keys=['E','D','L','W'];
const blank=()=>({E:0,D:0,L:0,W:0});
export const combinations = {
  service:{E:1,D:1,L:1},
  strength:{E:1.2,D:1.2,L:1.6},
  dead:{E:1.4,D:1.4},
  erection:{E:1.2,W:1.6}
};

function clip(p,i,b,s) {
  const out=[];
  for (let j=0,k=p.length-1;j<p.length;k=j++) {
    const a=p[k],d=p[j], A=(a[i]-b)*s>=0, D=(d[i]-b)*s>=0;
    if (A!==D) out.push(a.map((v,h)=>v+(d[h]-v)*(b-a[i])/(d[i]-a[i])));
    if (D) out.push(d);
  }
  return out;
}
function intersection(rings,a,b,width,coverage) {
  const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy);
  const f=([x,y])=>[((x-a[0])*dx+(y-a[1])*dy)/L,((y-a[1])*dx-(x-a[0])*dy)/L];
  return rings.reduce((total,ring,i)=>{
    let p=ring.map(f);
    for (const [j,d,s] of [[0,0,1],[0,L,-1],[1,-width/2,1],[1,width/2,-1]]) p=clip(p,j,d,s);
    const area=poly=>Math.abs(poly.reduce((v,[x,y],j)=>{
      const [u,t]=poly[(j+1)%poly.length];return v+x*t-y*u;
    },0))/2;
    const factor=i?-1:1;
    if(!coverage)return total+factor*area(p);
    // In a sloping beam, the common depth with a flat slab is piecewise
    // linear. Split at all four contact changes and integrate the depth
    // over each clipped polygon using its first moment.
    const {z,t,h}=coverage,d=a[2]-z,slope=(b[2]-a[2])/L;
    const share=x=>Math.max(0,Math.min(0,x)-Math.max(-t,x-h))/t;
    if(Math.abs(slope)<1e-10)return total+factor*area(p)*share(d);
    const cuts=[0,...[-t,0,h-t,h].map(x=>(x-d)/slope).filter(x=>x>0&&x<L),L].sort((u,v)=>u-v);
    for(let j=1;j<cuts.length;j++){
      const s=cuts[j-1],e=cuts[j];
      const q=clip(clip(p,0,s,1),0,e,-1);
      if(e-s<1e-12||q.length<3)continue;
      const first=share(d+s*slope),last=share(d+e*slope);
      let A=0,X=0;
      for(const [k,[x,y]] of q.entries()){
        const [u,v]=q[(k+1)%q.length],cross=x*v-y*u;
        A+=cross;X+=cross*(x+u);
      }
      total+=factor*Math.abs(first*A/2+(last-first)*(X/6-s*A/2)/(e-s));
    }
    return total;
  },0);
}

function loadsFor(g,s,ref) {
  const action=g.zones.find(v=>v.id===s.zone);
  if (!action) throw new Error('바닥 하중 누락 · '+s.id);
  const pc=ref?.kind==='slab'?precastLoads(ref):null;
  const {wet,finish,soil,live,designLive,work}=action;
  if (![wet,finish,soil,live,designLive,work].every(v=>Number.isFinite(v)&&v>=0)) throw new Error('하중값 확인 · '+s.zone);
  const E=pc?pc.wetKPa:wet;
  if (!(E>0)) throw new Error('슬래브 자중 확인 · '+s.id);
  const D=finish+soil;
  return {zone:action.id,mark:s.mark,thickness:s.depth??ref?.depthMm??action.depth,
    plank:pc?.selfKPa,values:{E,D,L:live,W:work},designLive,soil,finish,
    service:E+D+live,ultimate:1.2*(E+D)+1.6*live,local:1.2*(E+D)+1.6*designLive};
}

// Slab edge directly at an adjacent structure. These are boundary
// resultants, never fictitious frame elements with assumed stiffness.
function boundaryLines(l) {
  return (l.cores||[]).filter(c=>c.slabBearing===true).flatMap(c=>c.polygon
    .map((p,i)=>({owner:c.id,kind:'boundary',a:xy(p),b:xy(c.polygon[(i+1)%c.polygon.length]),width:0}))
    .filter(e=>Math.hypot(e.a[0]-e.b[0],e.a[1]-e.b[1])>.001));
}
function sendToEdge(direct,e,r) {
  const t=(r.a+r.b)/2+(r.b-r.a)*r.skew/6;
  const v=direct.get(e.owner)??{area:0,mx:0,my:0};
  v.mx+=(e.a[0]+(e.b[0]-e.a[0])*t+r.offset[0])*r.area;
  v.my+=(e.a[1]+(e.b[1]-e.a[1])*t+r.offset[1])*r.area;
  v.area+=r.area;
  direct.set(e.owner,v);
}

function columnSeats(mesh,l) {
  return [...mesh.items.values()].filter(u=>u.kind==='column'&&mesh.nodes[u.j].level===l.id)
    .map(({o,j})=>({kind:'columnSeat',i:j,owner:o.id,a:xy([o.x,o.y]),b:xy([o.x,o.y]),bMm:o.b,h:o.h,roll:o.rotation}));
}
function addPanelLoad(mesh,e,{a,b,area,skew,offset},load) {
  const q=lift(load.values,area);
  const m=mesh.items.get(e.owner);
  if (e.kind==='beam') m.area=(m.area||0)+area;
  if (e.kind==='columnSeat') {
    const n=mesh.nodes[e.i],t=(a+b)/2+skew*(b-a)/6;
    const x=e.a[0]+(e.b[0]-e.a[0])*t+offset[0]-n.x;
    const y=e.a[1]+(e.b[1]-e.a[1])*t+offset[1]-n.y;
    for (const k of keys) {
      const f=target(n,k);
      f[2]-=q[k];f[3]-=y*q[k];f[4]+=x*q[k];
    }
    return;
  }
  e.patches.push({a,b,q,skew});
  if (!offset[0] && !offset[1]) return;
  const t=(a+b)/2+skew*(b-a)/6;
  // Preserve each eccentric strip's first moment at the adjacent joints.
  for (const [i,w] of [[e.i,1-t],[e.j,t]]) for (const k of keys) {
    const n=target(mesh.nodes[i],k);
    n[3]-=q[k]*w*offset[1];
    n[4]+=q[k]*w*offset[0];
  }
}

function addBeam(mesh,item,plates,ledger) {
  const {o,line,data,edges}=item;
  const faces=o.faces?.map(p=>project(line.a,line.b,xy(p)).t).sort((a,b)=>a-b)??[0,1];
  if (!(faces[1]>faces[0])) throw new Error('보 순경간 확인 · '+o.id);
  item.faces=faces;
  item.clearM=item.L*(faces[1]-faces[0]);
  item.mass={body:0,cast:0,deduction:0};
  const mid=(e,t)=>e.a.map((v,i)=>v+t*(e.b[i]-v));
  for (const e of edges) {
    const x=Math.max(e.t0,faces[0]), y=Math.min(e.t1,faces[1]);
    if (y<=x) continue;
    const a=(x-e.t0)/(e.t1-e.t0),b=(y-e.t0)/(e.t1-e.t0),len=e.len*(b-a);
    const u=mid(e,a),v=mid(e,b);
    const pc=o.material==='PC';
    const width=(pc?data.reserve??o.width:o.width)/1000;
    let deduct=0;
    // Count deck over the concrete member only once. On HCS use the
    // plank self weight over the cast web. The wet topping stays intact.
    for (const {load,rings,box,z} of plates) {
      if (Math.max(u[0],v[0])+width<box[0]||Math.min(u[0],v[0])-width>box[1]||
          Math.max(u[1],v[1])+width<box[2]||Math.min(u[1],v[1])-width>box[3]) continue;
      const t=load.thickness/1000;
      const area=intersection(rings,u,v,width,!pc&&t>0?{z,t,h:o.depth/1000}:null);
      const intensity=pc?(load.plank??0):Math.min(load.values.E,(load.thickness/1000)*mesh.weight);
      deduct+=area*intensity;
    }
    const own=data.own*len, cast=data.web*len;
    if (!Number.isFinite(deduct) || deduct>own+cast+1e-6 || deduct< -1e-6) throw new Error('콘크리트 겹침량 확인 · '+o.id);
    e.patches.push({a,b,q:{E:own+cast-deduct}});
    item.mass.body+=own;
    item.mass.cast+=cast;
    item.mass.deduction+=deduct;
    ledger.beams+=own+cast-deduct;
    if (o.line) {
      const q=lift(o.line,len);
      e.patches.push({a,b,q});
      for (const k of keys) ledger.extra[k]+=q[k]??0;
    }
  }
}

export function loadGrid(g,mesh) {
  const {nodes,edges,items,catalog}=mesh;
  const ledger={columns:0,walls:0,beams:0,area:0,openArea:0,offsetArea:0,plates:blank(),extra:blank(),open:blank(),total:blank()};
  mesh.weight=g.material.weight;
  mesh.stages=g.continuous?{section:keys}:{early:['E','W'],section:['D','L']};
  const panels=[];
  mesh.boundary=[];
  ledger.bypass=blank();
  for (const e of edges) {
    if (e.kind==='column') ledger.columns+=e.patches[0].q.E;
    if (e.kind==='wall') ledger.walls+=e.patches[0].q.E;
  }
  for (const l of g.layout.levels) {
    const supports=[...edges.filter(e=>!e.noBearing && e.level===l.id && (e.kind!=='collector'||items.get(e.owner).level!==l.id)),...boundaryLines(l),...columnSeats(mesh,l)];
    const plates=[];
    for (const s of [...l.slabs,...l.stairs||[]]) {
      const ref=['PC','HCS'].includes(s.material)?catalog.get(s.calc):undefined,load=loadsFor(g,s,ref),holds=[];
      const {rings}=areaProps(s),x=rings[0].map(p=>p[0]),y=rings[0].map(p=>p[1]);
      const box=[Math.min(...x),Math.max(...x),Math.min(...y),Math.max(...y)];
      const ground=s.bearing==='ground', direct=new Map();
      const dist=ground?{...areaProps(s),spanM:0,openArea:0,offsetArea:0,paths:[]}:
        distributePanel(s,s.role==='stair'&&s.supports?.length?supports.filter(v=>s.supports.includes(v.owner)):supports,(e,r)=>e.kind==='boundary'?sendToEdge(direct,e,r):addPanelLoad(mesh,e,r,load));
      for (const [to,v] of direct) {
        if (!(v.area>0)) continue;
        const q=lift(load.values,v.area);
        mesh.boundary.push({id:s.id+'·'+to,level:l.id,to,sourceId:s.id,x:1000*v.mx/v.area,y:1000*v.my/v.area,area:v.area,q});
        for (const k of keys) ledger.bypass[k]+=q[k];
      }
      if (direct.size) holds.push('인접 구조 경계 직접 지지 · 이음 및 받침 확인');
      delete dist.rings;
      if (ground) holds.push('지반·매트 직접 지지 · 상부 골조 하중 제외');
      else {
        if (s.role==='stair') holds.push('계단 수평 투영 등가하중 · 주변 벽에 전달, 단부·계단참 별도');
        else plates.push({rings,box,load,z:(l.z+(s.offset??0))/1000});
        ledger.area+=dist.area;
        ledger.openArea+=dist.openArea;
        ledger.offsetArea+=dist.offsetArea;
        for (const k of keys) {
          ledger.plates[k]+=dist.area*load.values[k];
          ledger.open[k]+=dist.openArea*load.values[k];
        }
        if (dist.crossArea>1e-6) holds.push('직교 방향 경계로 하중 전달 · 직교근·개구부 검토');
        if (dist.openArea>1e-6) holds.push('미연결 바닥 하중 있음');
        if (dist.offsetArea>1e-6) holds.push('단부 편심 하중의 전달 경로 확인');
        if (s.span==='XY') holds.push('두 직교 방향 분담률 확인');
      }
      if (['PC','HCS'].includes(s.material)&&!ref) holds.push('중공판 형식 확인');
      if (/hold|conflict/i.test(s.confidence)) holds.push('도면 불일치 확인');
      panels.push({id:s.id,level:l.id,ground,calc:s.calc,ref,load,holds,...dist});
    }
    for (const o of l.beams) addBeam(mesh,items.get(o.id),plates,ledger);
  }
  Object.assign(mesh,{ledger,panels});
  deductOverlap(g,mesh);
  for (const k of keys) ledger.total[k]=ledger.plates[k]-ledger.open[k]+ledger.extra[k]+
    (k==='E'?ledger.beams+ledger.columns+ledger.walls:0);
  return mesh;
}

export function verifyLoads({ledger},{results}) {
  const balance={};
  for (const [k,value] of Object.entries(ledger.total)) {
    const {support,applied}=results[k].info;
    const direct=ledger.bypass[k], diff=support[2]+direct-value;
    balance[k]={input:value,applied:-applied[2],reaction:support[2],direct,diff};
    if (!(Math.abs(diff)<1e-7*Math.max(1,Math.abs(value)))) throw new Error('총하중과 반력 불일치 · '+k);
  }
  ledger.balance=balance;
}
