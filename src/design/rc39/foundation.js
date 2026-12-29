// Six-support C39 study. Independent mat alternatives, never generated
// as isolated footings, added to the input Book, or approved for design.
import {frameHash} from '../rc31/analysis.js';
import {studyCases} from '../rc31/rc35Models.js';
import {frame35,solve35} from '../rc31/rc35Frame.js';
import {blocked37} from '../rc31/rc37Scope.js';
import {baseSection,development} from '../rc31/rc34BaseStrength.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {pressurePlane} from '../rc31/rc34Pressure.js';
import {cage39} from './cage.js';
import {plate39,soil39} from './foundationField.js';

const {abs,min,max,hypot,sqrt}=Math,mm=.001;
function need(ok,why){if(!ok)throw Error('RC39_MAT_'+why)}
const close=(a,b)=>abs(a-b)<1e-8;
const fc=40,fy=400,matBar={designation:'D19',diameter:.0191,area:.0002865};
// Independent construction allowances. The 13 mm depth sensitivity for
// strength does not replace the tighter detailing limit within the ties.
const t=.005,jig=.003,group=.010,depth=.013,tip=.050,end=.050,cover=.075,endCover=.140;
const ties=cage39(),levels=ties.embed.map(d=>d*mm),tieDepth=2*ties.diameter*mm;
const shifts=[[0,0],[1,1],[1,-1],[-1,1],[-1,-1]];
const placement=(posts,ex,ey)=>posts.map(p=>({...p,x:p.x+ex*group,y:p.y+ey*group}));
const clearance=max(.025,matBar.diameter,4*.020/3);

function source(model){
 const foundations=model.designDetails.foundations,[f]=foundations;
 const pier=foundations.map(v=>{
  const {nodeId:id,columnMemberId:member}=v,n=model.nodes.find(r=>r.id===id);
  const column=model.members.find(m=>m.id===member),s=baseSection(model,v);
  const d=model.designDetails.reinforcement.find(r=>r.memberId===member&&r.start===0);
  const fck=i=>resolveMaterialRecord(model,i)?.strength?.concrete?.fck;
  need(/^N0[01][012]$/.test(id)&&member==='C1'+id.slice(2)&&n.support==='fixed'&&
   close(n.x,Number(id[2])*4.6)&&close(n.y,Number(id[3])*3.4)&&n.z===0&&
   fck(column.matId)===fc&&fck(v.materialId)===fc&&s.density===2.4&&
   d.barProductGrade==='SD400S'&&d.stirrups.diameter===ties.diameter*mm&&
   close(v.columnWidth,ties.width*mm)&&v.foundationType==='isolated'&&v.B===v.L&&v.aggregateMaxSize===.02&&
   v.shrinkageRestraint==='ordinary-not-severely-restrained'&&
   v.reactionBasis==='superstructure-only'&&v.reactionVerticalReference==='footing-top'&&
   v.reactionMomentReference==='column-center'&&v.footingWeightCaseId==='D'&&
   ['B','thickness','columnWidth','columnEmbedmentLength','columnDevelopmentAbove']
    .every(k=>v[k]===f[k])&&s.bars.length===16&&s.bars.filter(b=>b.designation==='D29').length===4&&
    s.bars.every((b,i)=>b.designation===ties.columns[i].designation&&
     close(b.x,ties.columns[i].y*mm)&&close(b.y,ties.columns[i].z*mm)),'SUPPORT');
  return {id,member,x:n.x-2.3,y:n.y-3.4,s};
 });
 need(pier.length===6&&new Set(pier.map(p=>p.id)).size===6,'PIERS');
 return {f,pier};
}

function ledger(model,native,pier){
 const result=[],ids=new Set(),cases=studyCases(model,true);
 need(native.sourceHash===frameHash(model)&&Object.keys(native.cases).length===cases.length,'SOURCE');
 const nodes=new Map(model.nodes.map(v=>[v.id,v]));
 const spans=new Map(model.members.map(e=>{
  const p=nodes.get(e.n1),q=nodes.get(e.n2);
  return [e.id,hypot(p.x-q.x,p.y-q.y,p.z-q.z)];
 }));
 for(const {model:m,comboId,offset,combo} of cases){
  const key=comboId+'|'+Math.round(offset*100),D=combo.factors.D;
  need(D>0&&native.cases[key]&&!ids.has(key),'CASE');ids.add(key);
  const total=[0,0,0,0];
  for(const r of m.loads){
   const j='xyz'.indexOf(r.dir[1]),k=combo.factors[r.case]??0;
   need(j>=0&&(r.type==='nodal'||(r.type==='udl'&&j===2)),'LOAD');
   const q=k*(r.dir[0]==='-'?-1:1)*(r.type==='nodal'?r.P:r.w*spans.get(r.member));
   total[j]+=q;
   if(j!==2){
    const n=nodes.get(r.node);
    total[3]+=q*(j?n.x-2.3:3.4-n.y);
   }
  }
  for(const method of ['direct','sway']){
   const {supports,ends}=native.cases[key][method]??{},left=[...total];
   need(supports&&ends&&Object.keys(supports).length===6,'REACTIONS');
   const posts=pier.map(p=>{
    const F=supports[p.id],e=ends[p.member];
    need(F?.length===6&&F.every(Number.isFinite)&&F[2]>0&&
     e?.length===4&&e.every(Number.isFinite)&&close(e[0],F[3])&&close(e[2],-F[4]),'CUT');
    if(method==='sway'){
     const h=spans.get(p.member);
     need(close((e[3]-e[2])/h,F[0])&&close((e[1]-e[0])/h,F[1]),'CHORD');
    }
    for(let j=0;j<3;j++)left[j]+=F[j];
    left[3]+=F[5]+p.x*F[1]-p.y*F[0];
    return {...p,F};
   });
   need(close(left[2],0)&&(method!=='direct'||left.every(v=>close(v,0))),'LOAD_BALANCE');
   result.push({key,method,D,posts});
  }
 }
 need(result.length===200,'COVERAGE');
 return result;
}

// Rigid translation of frame+mesh relative to the site, plus independent
// bar errors relative to that frame. Straight unspliced mats, flat post tips.
// Along a transverse cut, keep all D19 lines outside the D25 projections.
// The end strips and every possible sliding one-metre window must contain
// at least six centres. Test the sixth successor, not just whole mat area.
function grid(axes,width,offset=jig){
 const p=[.096,.388,.4605,.533,.6055,.720];
 const lines=axes.flatMap(a=>p.flatMap(x=>[a-x,a+x]));
 function fill(start,end){
  const n=Math.ceil((end-start)/.159);
  for(let i=1;i<n;i++)lines.push(start+i*(end-start)/n);
 }
 for(let j=1;j<axes.length;j++)fill(axes[j-1]+p.at(-1),axes[j]-p.at(-1));
 for(const sign of [-1,1]){
  const a=axes.at(-1)+p.at(-1),b=width/2-.210;
  const n=Math.ceil((b-a)/.154);
  for(let i=1;i<=n;i++)lines.push(sign*(a+i*(b-a)/n));
 }
 lines.sort((a,b)=>a-b);
 const gaps=lines.slice(1).map((x,i)=>x-lines[i]);
 const window=max(lines[5]+width/2+offset+group,width/2-lines.at(-6)+offset+group,
  ...lines.slice(6).map((x,i)=>x-lines[i]+2*offset));
 return {lines,window,minPitch:min(...gaps),pitch:max(...gaps)};
}

function layout(pier,f,B,L){
 const column=f.columnWidth,h=.84,embedment=f.columnEmbedmentLength;
 const bar=matBar,db=bar.diameter,d=bar.area;
 const layers=[
  ['X',[-3.4,0,3.4],L,B,.255,.605],
  ['Y',[-2.3,2.3],B,L,.115,.685]
 ].map(([axis,axes,width,span,top,bottom])=>{
  const {lines,window,minPitch,pitch}=grid(axes,width),count=lines.length;
  const edge=width/2-lines.at(-1);
  need(window<=1,'STRIP');
  const lowD=min(h-top,bottom)-depth;
  const As=min(count*d/width,6*d);
  const a=As*fy/(.85*fc);
  need(edge>=endCover+end+jig+db/2&&.0033*(lowD/(a/.80)-1)>.005,'REINFORCEMENT');
  const strength=.85*As*fy*1000*(lowD-a/2);
  let plan=Infinity,plan29=Infinity;
  for(const p of pier)for(const b of p.s.bars)for(const pos of lines){
   const k=axis==='X'?'y':'x';
   const gap=abs(pos-p[k]-b[k])-(db+b.diameter)/2;
   plan=min(plan,gap);
   if(b.designation==='D29')plan29=min(plan29,gap);
  }
  const stack=bottom-top-db;
  return {axis,count,pitch,minPitch,window,window5:grid(axes,width,t).window,edge,axes,lines,cut:span-endCover*2,top,bottom,lowD,As,strength,plan,plan29,stack};
 });
 const [X,Y]=layers,cutDepth=min(X.lowD,Y.lowD);
 const zs=layers.flatMap(a=>[a.top,a.bottom]).sort((a,b)=>a-b);
 const layerGap=min(...zs.slice(1).map((v,i)=>v-zs[i]-db));
 const hoopGap=min(...zs.flatMap(z=>levels.map(a=>abs(z-a)-(db+tieDepth)/2)));
 const planGap=min(X.plan,Y.plan);
 const clear=min(layerGap,hoopGap,planGap);
 const gap29=min(X.plan29,Y.plan29)-jig-t;
 const jig3Gap=min(layerGap-2*t,hoopGap-2*t,planGap-jig-t);
 need(clear>2*t,'COLLISION');
 const minCover=min(zs[0]-db/2-depth,h-zs.at(-1)-db/2-depth,h-embedment-tip,
  min(X.edge,Y.edge)-db/2-group-jig,endCover-end-group);
 const pitch=min(X.minPitch,Y.minPitch)-2*jig;
 const parallelGap=pitch-db;
 const nearest=min(minCover+db/2,pitch/2);
 const lower=(X.bottom+Y.bottom)/2,upper=h-(X.top+Y.top)/2;
 need(h-X.bottom+depth<.3&&h-Y.bottom+depth<.3&&h-max(X.top,Y.top)-depth>.3,'CAST');
 const overhang=min(B/2-2.3,L/2-3.4)-group;
 const extensions=[lower,upper].map((d,i)=>{
  const ld=development(bar,fc,nearest,!!i),available=overhang-endCover-end-(column+d+depth)/2;
  const maxD=i?h-min(X.top,Y.top):max(X.bottom,Y.bottom);
  return {d,ld,required:h+ld,available,margin:available-h-ld,ratio:(h+ld)/available,
   deepestMargin:available-(maxD-d)/2-h-ld,
   available25:available+end-.025,ratio25:(h+ld)/(available+end-.025)};
 });
 const [bottom,top]=extensions;
 const strips=layers.map(a=>{
  const w=column+lower+2*h;
  const count=max(...a.axes.map(x=>a.lines.filter(p=>abs(p-x)<=(w+depth)/2+jig).length));
  return count*d/((w-depth)*(a.bottom-depth));
 });
 const rhoBound=max(...strips);
 need(rhoBound<=.005&&min(X.bottom,Y.bottom)-depth>.15&&
  column+lower+depth+2*h<3.4&&column+lower+depth+2*h<2*overhang,'PERIMETER');
 const minArea=.002*h,area=min(X.As,Y.As);
 const farPitch=max(X.pitch,Y.pitch)+2*jig;
 const checks={slabPitch:farPitch/.3,metreStrip:max(X.window,Y.window),bottomExtension:bottom.ratio,topExtension:top.ratio,cover:cover/minCover,
  spacing:max(clearance/jig3Gap,.0286/gap29),parallel:clearance/parallelGap,meshArea:minArea/area,maxPitch:farPitch/.45,
  faceDevelopment:max(bottom.ld,top.ld)/(overhang-column/2-endCover-end)};
 const geometry={B,L,h,column,embedment,unitWeight:pier[0].s.density*9.80665,cutDepth,
  levels:[...levels],tieDepth,bar:{...bar},endCover,layers,lower,upper,bottom,top,overhang,rhoBound,minArea,
  minCover,clearance,parallelGap,layerGap,planGap,hoopGap,
  placement:{horizontal:jig,column:t,vertical:t,group,depth,tip,end,clear5:clear-2*t,clear10:clear-.020,
   jig3Gap,jig3Pitch:farPitch,gap29,pitch5:farPitch+2*(t-jig),window5:max(X.window5,Y.window5),
   clear13:min(hoopGap-depth-t,planGap-t-jig,layerGap-2*depth)},
  grossMcr:.63*sqrt(fc)*h*h*1000/6,concreteM3:B*L*h,matLength:2*(X.count*X.cut+Y.count*Y.cut)};
 return {geometry,checks};
}

// Bound the interface under independent +/-5 mm position errors in both
// coordinates. Centering is an orthogonal projection. The perturbation of
// the area-weighted bar coordinate matrix has norm <= sqrt(As)*e.
function postBound(s,g,f){
 const c=g.column,e=sqrt(2)*t,E=sqrt(s.area)*e;
 const flex=(sqrt(min(s.xx,s.yy)-abs(s.xy))-E),torsion=sqrt(s.xx+s.yy)-E;
 need(flex>0&&torsion>0,'RANK');
 let core=c/2,ring=Infinity,radius=0,ld=0,spacing=Infinity;
 for(const b of s.bars){
  const half=min(...s.bars.filter(o=>o!==b).map(o=>hypot(b.x-o.x,b.y-o.y)/2))-e;
  const r=max(abs(b.x),abs(b.y)),out=min(half,c/2-r-t);
  need(out>b.diameter,'ANNULUS');
  core=min(core,r-t-out);ring=min(ring,Math.PI*(out*out-b.diameter*b.diameter));
  radius=max(radius,hypot(b.u,b.v)+2*e);
  ld=max(ld,development(b,fc,out));
  spacing=min(spacing,2*half-b.diameter);
 }
 need(core>0&&core<c/2&&spacing>0,'CORE');
 const checks={columnSteel:s.minimumSteelRatio,columnSpacing:max(.040,1.5*.0286)/spacing,
  columnDevelopment:ld/min(g.embedment-tip,f.columnDevelopmentAbove)};
 // A centred concrete square carries N. The bars supply a pure biaxial
 // couple. Disjoint rings take interface shear and clamping (mu=1, no N).
 const forces=([x,y,w,Mx,My,T])=>{
  const V=hypot(x,y),twist=abs(T)+(hypot(s.cx,s.cy)+e)*V;
  const v=V/s.area+radius*twist/torsion**2,clamp=v/.75;
  const bending=radius*hypot(Mx,My)/flex**2;
  return {postSteel:(bending+clamp)/(.65*fy*1000),
   postContact:(clamp/s.bearing+v/s.shear)*max(...s.bars.map(b=>b.area))/ring,
   postBearing:w/(s.bearing*4*core**2)};
 };
 return {checks,forces,ld,spacing};
}

function punchingBound(g){
 const lo=g.lower-depth,hi=g.lower+depth,b=g.column+lo,big=g.column+hi;
 // The counted upper bound on rho is below the KDS 0.005 floor.
 const r=.005/fc,cu=25*sqrt(r)-300*r,ft=.2*sqrt(fc);
 const ks=max(.75,min(1.1,(.3/hi)**.25)),kb=min(1.25,2*sqrt(lo/b));
 const front=750*min(ks*kb*sqrt(ft*(ft+2*fc/3))*cu,.58*fc*cu);
 const side=750*min(.63*sqrt(fc),.25*fc),limit=min(front,side);
 return ({w,m,n},q)=>{
  // Worst absolute resultant inside the largest perimeter; simultaneous
  // unbalanced moments resisted entirely by shear and perimeter torsion.
  const V=w+q*big**2,M=abs(m)+abs(n)+q*big**3/2;
  return {punchingV:V/(4*b*lo*limit),punching:(V+3*M/b)/(4*b*lo*limit)};
 };
}

function alternative({pier,f},rows,B,L){
 const {geometry:g,checks}=layout(pier,f,B,L);
 const bounds=new Map(pier.map(p=>[p.id,postBound(p.s,g,f)]));
 const punch=punchingBound(g),controlling={},loads={conditions:rows.length/2,states:rows.length,
  reactions:rows.length*pier.length,placements:0,partial:0};
 const update=(target,k,v,at,low=false)=>{
  need(Number.isFinite(v)&&(!Object.is(target,checks)||v>=0),'VALUE_'+k);
  if(!(k in target)||(low?v<target[k]:v>target[k])){target[k]=v;controlling[k]=at}
 };
 const check=(data,at)=>{for(const [k,v]of Object.entries(data))update(checks,k,v,at)};
 for(const [id,r]of bounds)check(r.checks,id);
 g.columnLd=max(...[...bounds.values()].map(a=>a.ld));
 // Optional sensitivity only. No inferred wall, pile or splice.
 g.sensitivity125={length:1.25*g.columnLd,embedded:g.embedment-tip,
  margin:g.embedment-tip-1.25*g.columnLd};
 const shear=750*sqrt(fc)/6*g.cutDepth;
 for(const {key,method,D,posts}of rows){
  const name=method+'/'+key;
  for(const p of posts)check(bounds.get(p.id).forces(p.F),name+'/'+p.id);
  for(const [ex,ey] of shifts){
   const at=name+'/'+ex+','+ey;
   const z=soil39(g,placement(posts,ex,ey),D);
   loads.placements++;
   if(z.low<=0)loads.partial++;
   need(z.low>0&&z.balance<1e-8,'FULL_CONTACT');
   const field=plate39(g,z);
   need(field.closure<1e-8,'FREE_EDGES');
   update(loads,'minGrossKPa',z.low,at,true);
   const values={maxGrossKPa:z.high,requiredFriction:z.friction,slideDemand:z.slide,
    maxResidual:z.balance,maxFreeEdgeResidual:field.closure,mxPerM:field.mx,
    myPerM:field.my,twistPerM:field.twist,oneWayPerM:field.one,stripPerM:field.strip,
    grossFlexureToMcr:max(field.mx,field.my)/g.grossMcr};
   for(const [k,v]of Object.entries(values))update(loads,k,v,at);
   check({contact:z.contact,overturn:z.overturn,oneWay:field.one/shear,stripShear:field.strip/shear,
    flexureX:field.mx/g.layers[0].strength,flexureY:field.my/g.layers[1].strength},at);
   for(const p of z.patches)check(punch(p,z.netAbs),at+'/'+p.id);
  }
 }
 need(loads.placements===1000&&Object.values(checks).every(v=>v>=0&&Number.isFinite(v)),'CHECKS');
 return {geometry:g,checks,controlling,loads,maximum:max(...Object.values(checks)),
  over:Object.keys(checks).filter(k=>checks[k]>1),status:'REVIEW_REQUIRED',groundVerified:false,...blocked37};
}

function comparator({f,pier},rows){
 const {B,L,thickness:h}=f,[{s}]=pier;
 let partial=0,area=1,minTrial=Infinity,peak=0;
 for(const {posts,D}of rows)for(const {F:[x,y,w,a,b]}of posts){
  const N=w+D*s.density*9.80665*h*B*L;
  const z=pressurePlane(B,L,N,a-h*y,b+h*x);
  if(z.partial)partial++;
  minTrial=min(minTrial,z.trialMinKPa);area=min(area,z.areaRatio);peak=max(peak,z.qMaxKPa);
 }
 return {B,L,h,partial,area,minTrial,peak,extension:s.extensionRatio,
  extensionCount:pier.filter(p=>p.s.extensionRatio>1).length,appliedToModel:false};
}

export function foundation39(model,native){
 const src=source(model),rows=ledger(model,native,src.pier);
 return {sourceHash:native.sourceHash,reference:comparator(src,rows),
  ...alternative(src,rows,9.70,11.90),square:alternative(src,rows,11.90,11.90),
  open:['SERVICE_BEARING_SETTLEMENT','SOIL_FRICTION_UPLIFT','SOIL_PLATE_COMPATIBILITY',
   'RECTANGULAR_SUPPORT_STRIPS','GRID_DISTRIBUTION','CRACK_WIDTH',
   'BOUNDARY_AND_FIELD_CLEARANCE','DETAILING_RELEASE']};
}

// A separate service demand screen. No soil capacity or allowable crack
// width is assumed. Only the three service combinations in this Book.
export function serviceFoundation39(model,result){
 const {f,pier}=source(model),frame=frame35(model);
 const cases=model.loadCombinations.filter(c=>c.type==='service');
 need(result.sourceHash===frameHash(model)&&cases.length===3&&
  ['D-ONLY','SLS-DL','SLS-G'].every(id=>cases.some(c=>c.id===id)),'SERVICE');
 const E=id=>resolveMaterialRecord(model,id).elastic.E;
 const n=E(f.reinforcement.materialId)/E(f.materialId);
 const rows=cases.flatMap(combo=>{
  const run=solve35(frame,{model,combo});
  return ['first','direct'].map(method=>{
   const posts=pier.map(p=>{
    const [w,a,b,T,M,N]=run[method].end.get(p.member);
    const [load]=model.loads.filter(l=>l.node===p.id);
    need(load.case==='D'&&load.dir==='-z'&&combo.factors.D===1,'SERVICE_GRAVITY');
    return {...p,F:[a,b,w+load.P,M,N,T]};
   });
   return {key:combo.id,method,posts};
  });
 });
 function screen({geometry:g}){
  const stress=g.layers.map(({As,lowD:d})=>{
   const a=n*As,x=sqrt(a*a+2*a*d)-a;
   return 1/(1000*As*(d-x/3));
  });
  return rows.map(({key,method,posts})=>{
   let moment=0,steelMPa=0,maxGrossKPa=0;
   for(const [u,v]of shifts){
    const z=soil39(g,placement(posts,u,v),1);
    need(z.low>0&&z.balance<1e-8,'SERVICE_CONTACT');
    const a=plate39(g,z);
    moment=max(moment,a.mx,a.my);
    maxGrossKPa=max(maxGrossKPa,z.high);
    steelMPa=max(steelMPa,stress[0]*a.mx,stress[1]*a.my);
   }
   return {key,method,moment,grossRatio:moment/g.grossMcr,steelMPa,maxGrossKPa};
  });
 }
 return {rectangle:screen(result),square:screen(result.square),crackWidthVerified:false,
  groundVerified:false,...blocked37};
}
