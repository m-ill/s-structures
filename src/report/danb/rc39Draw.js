// C39 explanatory projections. Coordinates are from the checked layout,
// never from a scaled copy of a previous report. No fabrication export.
import {esc} from './reportKit.js';
import {dims39,detail39} from '../../design/rc39/model.js';
import {beamPaths39,jointBeams39} from '../../design/rc39/anchor.js';
import {cage39,cagePaths39,cageStations39} from '../../design/rc39/cage.js';

const ink='#172f48',teal='#00766c',blue='#295da2',rust='#9d4022',gray='#4e657a';
const rule='#adbfcc',paper='#f4f8fa',white='#fff';
const {min,max,abs}=Math;
const n=x=>{if(!Number.isFinite(x))throw Error('RC39_DRAW_VALUE');return Number(x.toFixed(2))};
const mm=m=>n(1000*m);
const label=(s,x,y,size=14,color=ink,anchor='middle',weight=600)=>
 '<text x="'+n(x)+'" y="'+n(y)+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+color+
 '" text-anchor="'+anchor+'">'+esc(s)+'</text>';
const box=(x,y,w,h,fill=paper,border=rule)=>
 '<rect x="'+n(x)+'" y="'+n(y)+'" width="'+n(w)+'" height="'+n(h)+'" fill="'+fill+'" stroke="'+border+'"/>';
const dot=(x,y,r,fill=ink,stroke='none',width=1)=>'<circle cx="'+n(x)+'" cy="'+n(y)+'" r="'+n(r)+
 '" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+n(width)+'"/>';
const commands=points=>'M'+points.map(p=>p.map(n).join(' ')).join('L');
const stroke=(d,c,w,dash='')=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+n(w)+
 '" stroke-linejoin="round"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
const path=(points,c,w=1,dash)=>stroke(commands(points),c,w,dash);
const line=(x,y,X,Y,c=rule,w=1,dash)=>path([[x,y],[X,Y]],c,w,dash);
const guide=(x,y,X,Y)=>line(x,y,X,Y,'#8fa6b6',1,'5 4');
const signed=x=>(x>0?'+':'')+n(x);
function dimension(x,end,y,text,c=gray){
 const m=(x+end)/2,r=String(text).length*4+7;
 return line(x-3,y+4,x+3,y-4,c)+line(end-3,y+4,end+3,y-4,c)+
  line(x,y,m-r,y,c)+line(m+r,y,end,y,c)+label(text,m,y+5,13,c);
}
function sheet(title,subtitle,right,meta,body,note,warn){
 const desc=[title,subtitle,right,meta,note,warn].join(' · ');
 const h=(x,s)=>box(x,7,4,16,teal,'none')+label(s,x+11,21,16,ink,'start',750);
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 768 336" width="100%" role="img" aria-label="'+
  esc(desc)+'" style="display:block;width:100%;height:auto;font-family:inherit;font-variant-numeric:tabular-nums">'+
  '<title>'+esc(title+' · '+right)+'</title><desc>'+esc(desc)+'</desc>'+box(0,0,768,336,white,'none')+
  h(6,title)+label(subtitle,311,21,13,gray,'end')+h(336,right)+label(meta,760,21,13,gray,'end')+
  line(5,31,763,31)+line(323,38,323,300,'#d2dee6')+body+line(5,307,763,307)+
  label(note,6,327,14,ink,'start')+label(warn,760,327,14,rust,'end',700)+'</svg>';
}
function sizes(floor){
 if(![1,2,3].includes(floor))throw Error('RC39_DRAW_STOREY');
 return dims39[floor-1];
}

// Exterior corner Nf12. The X beam enters from the left, Y from below.
// Display a single upper reinforcing mat and one adjacent cage station
// in plan, and all five pairs at their true z coordinates in elevation.
export function jointDiagram39({floor=1,detail,nx=1,ny=2}={}){
 const [,hx,,hy]=sizes(floor);
 const g=detail?.geometry?.columns?detail.geometry:cage39();
 const B=g.width,cover=g.cover,H=max(hx,hy);
 const beams=jointBeams39(B,cover,nx,ny,floor);
 const rows=(detail?.stations??cageStations39()).filter(p=>p.zone==='panel'&&p.floor===floor);
 const origin=(rows[0].z+rows.at(-1).z)/2;
 const upper=beams.filter(b=>b.index>=8);
 const k=228/B,cx=158,cy=153;
 const plan=([,x,y])=>[cx+k*x,cy-k*y];
 // Every hook shown in this plan is parallel to the XY plane. Express
 // true centreline circles as SVG arcs, including the reflected hand.
 const trace=p=>{
  let data=commands([plan(p.primitives[0].start)]);
  for(const t of p.primitives){
   const end=plan(t.end);
   if(t.kind==='line')data+='L';
   else{
    if(abs(t.sweep)>=Math.PI||abs(t.u[0])+abs(t.v[0])>1e-8)throw Error('RC39_DRAW_ARC');
    const [x,y]=plan(t.center),[a,b]=plan(t.start),r=n(k*t.radius);
    const turn=(a-x)*(end[1]-y)-(b-y)*(end[0]-x);
    data+='A'+r+' '+r+' 0 0 '+(turn>0?1:0)+' ';
   }
   data+=end.map(n).join(' ');
  }
  return data;
 };
 let s=box(cx-114,cy-114,228,228)+guide(cx-126,cy,cx+126,cy)+guide(cx,35,cx,277);
 for(const t of cagePaths39(rows.at(-1).reverse))
  s+=stroke(trace(t),t.role==='hoop'?teal:'#88b8b4',t.diameter*k);
 const counts=new Map(),vertical=new Map();
 for(const b of g.columns){
  counts.set(b.designation,(counts.get(b.designation)??0)+1);
  vertical.set(b.y,max(b.diameter,vertical.get(b.y)??0));
  const pt=plan([0,b.y,b.z]);
  s+=dot(...pt,b.diameter*k/2,ink);
  if(b.diameter>25.4)s+=dot(...pt,1.2,white);
 }
 const marks=[...counts].sort().reverse().map(([name,n])=>n+name).join(' + ');
 for(const b of upper)s+=stroke(trace(b),b.axis==='X'?blue:rust,b.diameter*k,b.axis==='Y'?'8 3':'');
 for(const x of upper.filter(t=>t.axis==='X'))for(const y of upper.filter(t=>t.axis==='Y')){
  const pt=plan([0,y.points[0][1],x.points[0][2]]);
  s+=dot(...pt,4.1,white,ink,1.3)+dot(...pt,1.65);
 }
 const tail=upper[0].primitives.at(-1);
 const lo=min(tail.start[2],tail.end[2]),hi=max(tail.start[2],tail.end[2]);
 const [critical]=g.columns.filter(b=>b.z>=lo&&b.z<=hi).map(b=>({
  designation:b.designation,gap:abs(tail.start[1]-b.y)-(upper[0].diameter+b.diameter)/2-10
 })).sort((a,b)=>a.gap-b.gap);
 const [a,t]=plan(tail.end),out=nx?292:24;
 s+=path([[a,t],[out,t],[out,t-18]],blue,1.4)+label('90°',out,t-22,14,blue)
  +label('X →',21,cy+5,14,blue)+label('↑ Y',cx,285,14,rust)
  +label('상단 꼬리 '+n(tail.length)+'  ·  '+marks,158,301,13);
 // Preserve the actual separation of the two D16 tie planes.
 const mid=538,base=156,z=.291,px=v=>mid+z*v,py=v=>base-z*v;
 const left=px(-B/2),right=px(B/2);
 s+=box(left,py(H/2),z*B,z*H)+guide(left-4,base,right+4,base);
 for(const [x,d] of vertical)s+=line(px(x),py(H/2),px(x),py(-H/2),'#d3dee6',d*z);
 for(const r of rows){
  for(const t of cagePaths39(r.reverse,r.z-origin)){
   const Y=py(t.plane);
   s+=line(px(t.bounds.min[1]),Y,px(t.bounds.max[1]),Y,'#61a59e',t.diameter*z);
  }
 }
 for(const b of beams){
  const isX=b.axis==='X',y=b.points[0][0],Y=py(y),c=isX?blue:rust;
  if(isX&&b.index%2===0)s+=line(nx?left-5:px(b.bounds.min[1]),Y,nx?px(b.bounds.max[1]):right+5,Y,c,b.diameter*z);
  if(!isX){
   s+=line(px(b.bounds.min[1]),Y,px(b.bounds.max[1]),Y,c,2,'5 3');
   s+=dot(px(b.points[0][1]),Y,b.diameter*z/2,c,white,.7);
  }
  if(b.index%2===0)s+=label(signed(y),isX?left-10:right+10,Y+4.6,13.5,c,isX?'end':'start');
 }
 const pitch=n(rows[1].z-rows[0].z);
 s+=label('X 높이',left-10,287,13,blue,'end')+label('Y 높이',right+10,287,13,rust,'start')+
  label('절점 기준  ·  D16 후프 '+rows.length+'단  @ '+pitch,mid,287,13);
 return sheet(floor+'층 접합부 평면','N'+floor+nx+ny+' · '+B+'각','보 주근 높이','X 실선 / Y 단면 · mm',
  s,'직교 결속 5열 × 4곳  ·  D13과 '+critical.designation+' 순간격 '+n(critical.gap)+' mm  (각 5 mm 이동)','상세 검토용 · 제작 보류');
}
// Local projections of the first closure and the first nine stations.
// Only the beam axis is enlarged in the side view.
export function beamDiagram39({floor=1,axis='X'}={}){
 if(!['X','Y'].includes(axis))throw Error('RC39_DRAW_AXIS');
 const [B,H]=sizes(floor).slice(axis==='X'?0:2);
 const {bars,hoops,ties,schedule:r}=beamPaths39(axis,detail39.colB,B,H,floor);
 const q=216/H,mid=135,cy=154,at=y=>cy-y*q;
 const section=([,y,z])=>[mid+q*z,at(y)];
 const w=B*q,x0=mid-w/2,x1=mid+w/2;
 const d=hoops[0].diameter;
 let s=box(x0,46,w,216)+guide(mid,39,mid,270);
 s+=path(hoops[0].points.map(section),teal,q*d);
 for(const p of ties[0])s+=path(p.points.map(section),blue,q*p.diameter);
 for(const [i,b]of bars.entries()){
  const Y=at(b.y),R=b.diameter*q/2;
  s+=dot(mid+q*b.z,Y,R,ink);
  if(i%2===0){
   s+=line(x1+4,Y,x1+20,Y)+label(signed(b.y),x1+26,Y+4.6,13.5,gray,'start')
    +label('2'+b.designation,x0-13,Y+4.6,13.5,ink,'end');
  }
 }
 s+=label('주근 높이 · 절점 기준 mm',154,287,13);
 const face=380,scale=2*q,right=face+scale*(r.first+8.7*r.s);
 // A circular bend seen edge-on lies on one vertical line. Preserve
 // both end points and every reversal without repeating the full mesh.
 const to=(p,offset)=>{
  const points=[];
  for(const [x,y]of p.points){
   const u=face+scale*(offset+x),v=at(y),a=points.at(-2),b=points.at(-1);
   if(a&&a[0]===b[0]&&b[0]===u&&(b[1]-a[1])*(v-b[1])>=0)points.pop();
   points.push([u,v]);
  }
  return points;
 };
 s+=box(face-26,39,26,230,'#e5edf1','none')+box(face,46,right-face,216)+
  line(face,38,face,271,ink,1.7)+guide(right,38,right,270);
 for(let i=0;i<9;i++){
  const shift=r.first+i*r.s,phase=i%2;
  s+=path(to(hoops[phase],shift),teal,q*d);
  for(const [j,t]of ties[phase].entries())s+=path(to(t,shift+r.offsets[j]),blue,q*d);
 }
 for(const [i,b]of bars.entries())if(i%2===0)
  s+=line(face-20,at(b.y),right,at(b.y),ink,q*b.diameter);
 const A=face+r.first*scale,arc=hoops[0].bounds.max[0];
 s+=path([[face,51],[A,51],[A,59]],rust,1.5)+label(r.first,face-6,55,13,rust,'end')+
  label('기둥면',face,286,13)+label('후프 '+r.n+'조  ·  폐합 단차 '+n(arc)+'  ·  연결철근 3본씩',
   (face+right)/2+20,286,13);
 return sheet(floor+'층 '+axis+'보 단면',B+' × '+H+' mm','지지부 측면 · 길이 2배','첫 9조 / 공칭 간격 '+n(r.s)+' mm',
  s,'D10 후프  ·  연결철근 90° / 135° 교대  ·  지그 오차 2 mm 이내','설치 후 총변위 5 mm 이내 · 제작 보류');
}

// Mat plan and a strip through the controlling exterior column. The
// strength check uses mean bottom depth plus its adverse tolerance.
// Positions in the foundation result are in metres.
export function raftDiagram39(result){
 const g=result?.geometry??result;
 if(!g?.bottom||g.layers?.length!==2)throw Error('RC39_DRAW_MAT');
 const {B,L,h,column:C,bar,placement:v,layers:[X,Y],bottom:b}=g;
 const k=min(239/B,222/L),cx=160,cy=162;
 const tx=x=>cx+k*x,ty=y=>cy-k*y;
 const left=tx(-B/2),right=tx(B/2),top=ty(L/2),bottom=ty(-L/2);
 let s=box(left,top,B*k,L*k)+dimension(left,right,42,mm(B));
 s+=stroke(X.lines.map(p=>commands([[tx(-X.cut/2),ty(p)],[tx(X.cut/2),ty(p)]])).join(''),'#aac9c6',.56);
 s+=stroke(Y.lines.map(p=>commands([[tx(p),ty(-Y.cut/2)],[tx(p),ty(Y.cut/2)]])).join(''),'#b5c6da',.56);
 for(const [i,x]of Y.axes.entries())for(const [j,y]of X.axes.entries()){
  const px=tx(x),py=ty(y),r=C*k/2;
  s+=box(px-r,py-r,r*2,r*2,ink,ink)+dot(px,py,1.9,white);
  const hook=i?right:left;
  s+=line(px+(i?r:-r),py,hook+(i?5:-5),py,ink)+
   label('N0'+i+j,hook+(i?9:-9),py+4.5,13,ink,i?'start':'end');
 }
 s+=label('한 면 '+bar.designation+'  ·  X '+X.count+'본 / Y '+Y.count+'본',cx,294,13);
 const outerX=max(...Y.axes),outerY=max(...X.axes);
 const alongX=B/2-outerX<=L/2-outerY+1e-9;
 const [along,across,origin]=alongX?[X,Y,outerX]:[Y,X,outerY];
 const selected=along.lines.reduce((a,b)=>abs(b-along.axes.at(-1))<abs(a-along.axes.at(-1))?b:a);
 const strip=t=>alongX?[tx(t),ty(selected)]:[tx(selected),ty(t)];
 s+=path([-along.cut/2,along.cut/2].map(strip),teal,2.2);
 const scale=360/(g.overhang+C/2+.23),face=353,post=face+scale*(C/2+.12),end=post+scale*g.overhang;
 const y=110,edge=y+h*scale,Yat=t=>y+t*scale,Xat=t=>post+t*scale;
 const tip=end-scale*(g.endCover+v.end),critical=tip-scale*b.available,required=critical+scale*b.required;
 const high=y-50;
 s+=box(face,y,end-face,edge-y)+box(post-C*scale/2,high,C*scale,y-high,'#e5edf1',ink)+
  guide(post,high-6,post,edge+7)+label('기둥 '+mm(C),post,high+27,14)+
  label('두께 '+mm(h)+'  ·  하부 '+bar.designation,end,high+14,14,ink,'end')+
  label('끝 피복 '+mm(g.endCover)+' + 오차 '+mm(v.end),end,high+36,13,gray,'end');
 for(const h of [along.top,along.bottom]){
  const c=h===along.bottom?teal:gray;
  s+=line(face,Yat(h),tip,Yat(h),c,bar.diameter*scale);
 }
 for(const h of [across.top,across.bottom])for(const pos of across.lines){
  const x=Xat(pos-origin);
  if(x>face&&x<end)s+=dot(x,Yat(h),bar.diameter*scale/2,blue);
 }
 const first=235,last=266;
 s+=line(critical,y-5,critical,last+7,rust,1.3,'4 3')+line(tip,Yat(along.bottom),tip,first+6)+
  line(required,first+12,required,last+5)+
  dimension(critical,tip,first,'확보 '+mm(b.available),teal)+
  dimension(critical,required,last,'필요 '+mm(b.required),ink)+
  label('검토선',critical-8,y+scale*h/2+4,13,rust,'end')+
  label('연장 여유  ·  평균 깊이 '+mm(b.margin)+' / 최심층 '+mm(b.deepestMargin)+' mm',
   end,297,14,min(b.margin,b.deepestMargin)>=0?teal:rust,'end');
 return sheet('전면기초 검토안',mm(B)+' × '+mm(L)+' mm','외곽 기둥 · 하부근 연장',(alongX?'X':'Y')+'방향 / mm',s,
  '필요 길이 = 두께 '+mm(h)+' + 정착 '+mm(b.ld)+' mm  ·  망 지그 ±'+mm(v.horizontal)+' / 기둥군 ±'+mm(v.group),'지반 확인 필요 · 제작 보류');
}

// Dimensioned elevations and ratio charts use the same data as the tables.
function mini(title,H,body){
 return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 768 '+H+
  '" role="img" aria-label="'+esc(title)+'" style="display:block;width:100%;height:auto;font-family:inherit;margin:10px 0">'+
  '<title>'+esc(title)+'</title>'+box(1,1,766,H-2,paper,'#dce4ed')+body+'</svg>';
}

export function elevations39(){
 let s='';
 const xy=(i,j,z)=>[54+i*136+j*69,213+j*12-i*24-z*16.4];
 for(let j=0;j<3;j++)for(let i=0;i<2;i++){
  const a=xy(i,j,0),b=xy(i,j,9.6);
  s+=line(...a,...b,ink,4)+box(a[0]-7,a[1],14,4,gray,gray);
 }
 for(const [k,z]of [3.6,6.6,9.6].entries()){
  for(let j=0;j<3;j++)s+=line(...xy(0,j,z),...xy(1,j,z),blue,3);
  for(let i=0;i<2;i++)s+=line(...xy(i,0,z),...xy(i,2,z),teal,3);
  for(let i=0;i<2;i++)for(let j=0;j<3;j++)s+=dot(...xy(i,j,z),3,white,ink,1);
  const [x,y]=xy(1,2,z);
  s+=line(x+6,y,359,y,rule)+label('+'+z.toFixed(2),365,y+4,13,ink,'start');
  const [b,h,w,u]=dims39[k],ty=177-58*k;
  s+=label(k+1+'층',478,ty,14,ink)+label(b+' × '+h,568,ty,15,blue)+label(w+' × '+u,686,ty,15,teal)+
    line(456,ty+16,746,ty+16,rule);
 }
 s+=label('18 접합부',26,23,15,ink,'start',800)+label('m',378,23,13,gray)+
  label('층',478,29)+label('X 보  mm',568,29,14,blue)+label('Y 보  mm',686,29,14,teal)+
  line(456,40,746,40,gray)+label('기둥 18개  ·  보 21개  ·  고정 지점 6개',598,231,14,ink);
 return mini('합성 시험 골조의 경간과 층별 보 치수',260,s);
}

export function plans39(panels){
 let s='';
 for(let k=1;k<=3;k++){
  const x=256*(k-1)+13;
  s+=label(k+'층  ·  간격 하한 (mm)',x+114,25,14,ink,'middle',800);
  for(const p of panels.filter(v=>v.floor===k)){
   const a=x+62+p.nx*105,b=170-p.ny*54;
   if(!p.nx)s+=line(a,b,a+105,b,rule,2);
   if(p.ny<2)s+=line(a,b,a,b-54,rule,2);
  }
  for(const p of panels.filter(v=>v.floor===k)){
   const a=x+62+p.nx*105,b=170-p.ny*54;
   s+=dot(a,b,5,white,ink,2)+label('N'+k+p.nx+p.ny,a-11,b+5,12,ink,'end')+
    label(p.clear.toFixed(2),a+10,b+5,12,teal,'start',800);
  }
  s+=label('보–횡근 ±5  ·  '+(min(...panels.filter(v=>v.floor===k).map(v=>v.nominalTies))-10).toFixed(2),x+114,209,13,teal);
 }
 return mini('패널 간격 하한과 보–횡근의 독립 오차',224,s);
}

export function barsPlot39(title,items,unit='검토비',digits=3){
 const top=60,step=32,h=top+items.length*step;
 const maximum=max(1.06,...items.map(t=>t[1]))*1.02;
 const end=v=>247+403*v/maximum;
 let s=label(title,20,24,15,ink,'start',800)+label(unit,746,24,13,gray,'end')+
  line(18,36,750,36,rule);
 for(const [i,[key,v]]of items.entries()){
  const y=top+i*step,c=v>1?rust:teal;
  s+=label(key,20,y+5,14,ink,'start')+box(247,y-6,403,12,'#e2e9f0','none')+
   box(247,y-6,end(v)-247,12,c,'none')+label(v.toFixed(digits),745,y+5,14,c,'end',750);
 }
 s+=line(end(1),43,end(1),h-18,ink,1.4)+label('1.0',end(1),h-4,12,ink);
 return mini(title,h+4,s);
}

export function reach39(rows){
 const x=v=>266+v*.51;
 let s=label('정착 여유  ·  D29',20,26,16,ink,'start',800)+
  label('청록색은 가용 길이, 세로선은 요구 길이 (mm)',746,26,13,gray,'end');
 for(const [i,[key,v,need]] of rows.entries()){
  const y=65+i*45,c=need<=v?teal:rust;
  s+=label(key,20,y+5,14,ink,'start')+box(x(0),y-6,x(v)-x(0),12,teal,'none')+
   line(x(need),y-14,x(need),y+14,ink,2.8)+label((v>need?'+':'')+(v-need).toFixed(2),750,y+5,14,c,'end',700);
 }
 return mini('정착 소요 길이와 실제 확보 가능한 길이의 비교',rows.length*45+58,s);
}

// Normal section through the two nonintersecting bars at N100.
// Draft and revision use the same IDs as the 3-D clearance ledger.
export function change39(){
 const g=cage39(),b=jointBeams39(g.width,g.cover,0,0,1)[2];
 const s=cageStations39().filter(x=>x.floor===1&&x.zone==='panel')[1];
 const t=cagePaths39(s.reverse,s.z-3600)[6];
 const show=(x,title,bar,tie,c)=>{
  const r=b.diameter/2,R=t.diameter/2,k=2.48;
  const L=x+30,U=L+(bar-tie-10)*k,d=bar-tie-10-r-R;
  return label(title,x+8,20,14,ink,'start',700)+
   dot(L,52,k*R,teal)+dot(U,52,k*r,blue)+
   dimension(L+k*R,U-k*r,52,n(d),c)+
   label('보 '+signed(bar),x+183,45,13,ink,'start')+
   label('횡근 '+signed(tie),x+183,65,13,ink,'start')+
   label((d>80/3?'여유 ':'미달 ')+abs(d-80/3).toFixed(3),x+367,54,15,c,'end',750);
 };
 return mini('N100 · 보 주근 3과 2단 횡근 7, 각 5 mm 접근 시 순간격',86,
  show(5,'초안 · N100 보 3 / 2단 횡근 7',-141.95,-193.05,rust)+line(384,6,384,80,rule)+
  show(390,'보완 후 · 각각 5 mm 접근할 때',b.points[0][0],t.plane,teal));
}
