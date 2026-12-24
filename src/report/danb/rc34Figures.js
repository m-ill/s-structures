import {clipPolygon} from '../../core/polygonMoments.js';
import {pressurePlane} from '../../design/rc31/rc34Pressure.js';
import {esc} from './reportKit.js';
import {footingBarLayout} from '../../design/foundation/footingBarLayout.js';

const ink='#14344b',warm='#ad501d',cool='#08786f',dim='#4e6b80';
const px=n=>Number(n.toFixed(3));
const mm=n=>px(1000*n);
const text=(x,y,t,size=12,color=ink)=>'<text x="'+x+'" y="'+y+'" text-anchor="middle" font-size="'+size+
 '" fill="'+color+'">'+esc(t)+'</text>';
const line=(x,y,u,v,color,width=1)=>'<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" stroke="'+color+'" stroke-width="'+width+'"/>';
const rect=(x,y,w,h,fill,stroke='none')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'" stroke="'+stroke+'"/>';
const dot=(x,y,r,fill)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'"/>';
const svg=(title,h,body)=>'<svg viewBox="0 0 686 '+h+'" width="100%" role="img" aria-label="'+esc(title)+
 '" xmlns="http://www.w3.org/2000/svg" style="display:block;margin:7px auto"><title>'+esc(title)+'</title>'+body+'</svg>';

function cage(shape,phase,x,y,scale,numbers){
 const {B,H,bars,hoop,diameter}=shape;
 const pos=p=>[px(x+p[2]*scale),px(y-p[1]*scale)];
 function path(element,color){
  const paths=element.primitives.map(p=>{
   if(p.kind==='line')return [p.start,p.end];
   if(p.kind!=='arc')throw Error('RC34_SHAPE_PRIMITIVE');
   const n=Math.max(4,Math.ceil(Math.abs(p.sweep)*16));
   return Array.from({length:n+1},(_,i)=>{
    const a=i*p.sweep/n;
    return p.center.map((v,j)=>v+p.radius*(p.u[j]*Math.cos(a)+p.v[j]*Math.sin(a)));
   });
  });
  return '<path d="'+paths.map(points=>'M'+points.map(v=>pos(v).join(',')).join('L')).join(' ')+
   '" stroke="'+color+'" stroke-width="'+px(scale*diameter)+'" stroke-linecap="round" fill="none"/>';
 }
 let html=rect(x-scale*B/2,y-scale*H/2,B*scale,H*scale,'#f4f7f9',dim)+path(hoop,ink);
 for(const ct of shape.phases[phase])html+=path(ct,ct.planeOffset<0?warm:cool);
 for(const [i,bar] of bars.entries()){
  const [bx,by]=pos([0,bar.y,bar.z]);
  html+=dot(bx,by,bar.diameter*scale/2,ink);
  if(!numbers)continue;
  if(B!==H){
   html+=text(x+Math.sign(bar.z)*(B*scale/2+11),by+3,i+1,10,dim);
   continue;
  }
  const outer=Math.abs(bar.y)>.35*H;
  html+=text(bx+(outer?0:Math.sign(bar.z)*40),by+(outer?-Math.sign(bar.y)*37:0)+3,i+1,10,dim);
 }
 return html;
}

export function columnDrawing(shape){
 return svg('기둥 횡보강 홀수단 및 짝수단',366,
  text(171,16,'홀수단 · 135°에서 90°')+text(515,16,'짝수단 · 90°에서 135°')+
  cage(shape,0,171,188,398,true)+cage(shape,1,515,188,398,true)+
  text(343,357,'후프 중심선 기준  ·  갈색은 음의 단차, 청록색은 양의 단차  ·  숫자는 주근 번호',11,dim));
}

export function beamDrawing(x,y){
 const scale=315/Math.max(x.H,y.H);
 return svg('X·Y 보 교대 배근 단면',368,[x,y].map((s,i)=>{
  const label=(i?'Y':'X')+'보  '+mm(s.B)+' × '+mm(s.H)+' mm';
  const center=171+344*i;
  return text(center,17,label)+[0,1].map(j=>{
   const x=center+(j?78:-78);
   return cage(s,j,x,185,scale,true)+text(x,362,j?'짝수단':'홀수단',11,dim);
  }).join('');
 }).join(''));
}

export function footingDrawing(f,assembly){
 const scale=252/f.B,y=30;
 const bars=(face,x)=>{
  const c=scale*f.cover,e=252-c,clr=face==='top'?cool:ink;
  let out=rect(x,y,252,252,'#f5f8fa',dim);
  for(const axis of ['B','L']){
   const result=footingBarLayout(f,face,axis);
   if(result.status!=='OK')throw Error('RC34_FOOTING_LAYOUT');
   for(const p of result.positions){
    const a=p*scale;
    out+=axis==='B'?line(x+c,y+a,x+e,y+a,clr,.92):line(x+a,y+c,x+a,y+e,clr,.92);
   }
  }
  const d=scale*f.columnWidth;
  return out+rect(x+126-d/2,y+126-d/2,d,d,'#fff',warm)+text(x+126,y+130,mm(f.columnWidth),11,warm);
 };
 const label=face=>['B','L'].map(axis=>{
  const bar=f.reinforcement[face+axis];
  return bar.designation+' @'+mm(bar.spacing);
 }).join(' / ');
 const top=340,w=614,k=w/f.B,h=f.thickness*k,mid=343,offset=f.columnWidth*k/2;
 let body=bars('bottom',45)+bars('top',389)+text(171,17,'하부망 · '+label('bottom'))+
  text(515,17,'상부망 · '+label('top'))+text(mid,305,'B 방향은 가로, L 방향은 세로 · 기둥 중심 정렬 · mm',11,dim)+
  rect(36,top,w,h,'#f5f8fa',dim)+rect(mid-offset,top-25,2*offset,25,'#f5f8fa',dim);
 for(const l of assembly.layers){
  const bar=f.reinforcement[l.face+l.axis],p=k*f.cover;
  const v=top+l.depth*k;
  if((l.face==='bottom')!==(l.depth>f.thickness/2))throw Error('RC34_FOOTING_LAYER_DEPTH');
  const color=l.face==='top'?cool:ink;
  if(l.axis==='B')body+=line(36+p,v,650-p,v,color,bar.diameter*k);
  else for(const u of footingBarLayout(f,l.face,l.axis).positions)body+=dot(36+k*u,v,k*bar.diameter/2,color);
 }
 for(const sign of [-1,1])body+=line(mid+sign*offset,top-24,mid+sign*offset,top+f.columnEmbedmentLength*k,warm,1);
 body+=text(mid,top+56,'주근 묻힘 '+mm(f.columnEmbedmentLength),11,warm)+
  text(mid,top+h+18,'단면  '+mm(f.B)+' × '+mm(f.thickness)+' mm · 주황선은 기둥 폭과 묻힘 범위',11,dim);
 return svg('독립기초 상하부 배근 평면 및 단면',top+h+26,body);
}

export function intervalDrawing(r,s){
 const x=45,width=596,L=s.start+s.end;
 const u=v=>x+width*v/L;
 const group=rect(x,28,width,22,'#d9eaee')+rect(x,28,u(s.start)-x,22,'#cad1d9')+
  rect(u(s.end),28,u(s.start)-x,22,'#cad1d9')+rect(u(r.start),28,u(r.end)-u(r.start),22,warm)+
  line(u(r.x),21,u(r.x),57,warm,2)+text(x,73,'i',12)+text(x+width,73,'j',12)+
  text(343,16,r.memberId+' · '+r.comboId+' · '+r.axis+' · 부재 중심선 '+mm(L)+' mm')+
  text(343,70,'회색 구역은 접합부 · 주황선은 최대 초과 위치',11,dim);
 const zero=x+width*(r.firstZeroX-r.start)/(r.end-r.start);
 return svg('초과 구간 확대도',144,group+rect(x,93,width,10,'#efd4c3')+
  line(zero,85,zero,111,ink,1.5)+text(x+12,126,mm(r.start),11,warm)+
  text(x+width-12,126,mm(r.end),11,warm)+text(343,126,'확대 구간 · 1차 영점 '+mm(r.firstZeroX)+' mm',11,dim));
}

export function panelMap(joints,model){
 let shape='';
 const maximum=Math.max(...joints.map(r=>r.panel.ratio));
 for(const [j,floor] of model.stories.entries()){
  const pos=n=>[54+228*j+26*n.x,197-22*n.y];
  const nodes=new Map(model.nodes.filter(n=>n.z===floor.topZ).map(n=>[n.id,n]));
  shape+=text(114+228*j,17,floor.index+'층 · '+floor.topZ+' m',12);
  for(const m of model.members)if(nodes.has(m.n1)&&nodes.has(m.n2)){
   shape+=line(...pos(nodes.get(m.n1)),...pos(nodes.get(m.n2)),'#a8bdc9',3);
  }
  for(const n of nodes.values()){
   const v=joints.filter(s=>s.node===n.id).reduce((a,b)=>a.panel.ratio>=b.panel.ratio?a:b);
   const [x,y]=pos(n),critical=v.panel.ratio>=maximum-1e-8;
   const color=critical?warm:ink;
   shape+=rect(x-33,y-18,66,36,critical?'#fff1e8':'#f1f6f9',critical?warm:'#b5c8d4')+
    text(x,y-3,n.id+' '+v.axis,10,color)+text(x,y+12,v.panel.ratio.toFixed(4),12,color);
  }
 }
 return svg('층별 접합부 패널 검토비',246,shape+
  text(343,239,'층별 평면 · 오른쪽 X, 위쪽 Y · 두 방향 중 큰 패널 전단비 · 주황색은 최대비',11,dim));
}

export function contactCurve(data,width){
 const q=(x,rows)=>Math.min(...rows.map(r=>r.qMin-12*r.columnN*x/1000/width**3));
 const sets=[data.linearBase,data.base];
 const x=t=>66+t*28,y=p=>108-p*80;
 let h=text(30,14,'kPa',11,dim);
 for(const a of [1,.5,0,-.5]){
  h+=text(30,y(a)+4,a.toFixed(1),11,dim)+line(54,y(a),635,y(a),a===0?ink:'#d8e4ea');
 }
 for(let i=0;i<=20;i+=5)h+=text(x(i),167,i+' mm',11,dim);
 for(const [i,s] of sets.entries()){
  const color=i?warm:cool;
  const p=s.summary.contactLimitMm;
  const path=Array.from({length:81},(_,j)=>x(j/4)+','+px(y(q(j/4,s.rows)))).join(' ');
  h+='<polyline points="'+path+'" fill="none" stroke="'+color+'" stroke-width="2"/>'+
    dot(x(p),y(0),3.5,color)+text(220+263*i,14,(i?'2차':'1차')+' 접지 경계 '+p.toFixed(3)+' mm',12,color);
 }
 return svg('각 축 이동에 따른 최소 접지압',175,h);
}

export function contactPair(v,index){
 const r=v.pressure.rows[index],w=v.option.service[index];
 const B=v.option.summary.widthMm/1000,L=v.option.proposal.foundations[0].L;
 const other=pressurePlane(B,L,w.N,r.Mx,r.My);
 const scale=49,cy=105;
 const palette=['#edf7f4','#daefe9','#bde3de','#94d3cc','#70c0b8','#49ada6','#30938e','#147c77','#0a6462','#104f56'];
 const step=Math.max(r.qMaxKPa,other.qMaxKPa)/palette.length;
 let h='';
 for(const [cx,width,s] of [[162,L,r],[514,B,other]]){
  const [a,b,c]=s.planeKPa,half=width/2,edge=L/2;
  const boundary=[[-half,-edge],[half,-edge],[half,edge],[-half,edge]];
  h+=text(cx,15,(s===r?'상세 후보':'확폭 대안')+' · '+mm(width)+' × '+mm(L)+' mm',13);
  h+=rect(cx-half*scale,cy-edge*scale,width*scale,L*scale,'#f89851');
  for(let i=0;i<palette.length;i++){
   const polygon=clipPolygon(boundary,a-i*step,b,c);
   if(polygon.length<3)continue;
   const points=polygon.map(([x,y])=>px(cx+scale*x)+','+px(cy-scale*y)).join(' ');
   h+='<polygon fill="'+palette[i]+'" points="'+points+'"/>';
  }
  h+=rect(cx-half*scale,cy-edge*scale,width*scale,L*scale,'none',ink);
  h+=rect(cx+scale*(r.dxMm/1000-.33),cy-scale*(r.dyMm/1000+.33),scale*.66,scale*.66,'#fff',ink);
  h+=dot(cx-scale*r.My/(s===r?r.N:w.N),cy-scale*r.Mx/(s===r?r.N:w.N),4,ink);
  h+=text(cx,201,'접촉 '+(100*s.areaRatio).toFixed(3)+'% · 최대 '+s.qMaxKPa.toFixed(3)+' kPa',12,ink);
 }
 h+=rect(100,214,14,11,'#f89851')+text(151,224,'접촉 이탈',11)+dot(221,220,4,ink)+text(254,224,'합력점',11);
 for(const [i,c] of palette.entries())h+=rect(335+18*i,214,18,11,c);
 h+=text(317,224,'0',11)+text(559,224,(palette.length*step).toFixed(2)+' kPa',11);
 return svg('가장 작은 접촉 면적비가 나타난 조건에서 두 기초의 압축 접지압 분포',234,h);
}

export function bandDrawing(proposal){
 const {B,L,columnWidth}=proposal.foundations[0],scale=43,cy=96;
 let h='';
 for(const [face,cx,label] of [['top',164,'상부망'],['bottom',510,'하부망']]){
  const x0=cx-B*scale/2,y0=cy-L*scale/2;
  h+=text(cx,16,label+' · X '+mm(B)+' / Y '+mm(L)+' mm',12);
  h+=rect(x0,y0,B*scale,L*scale,'#fff',ink)+rect(cx-L*scale/2,y0,L*scale,L*scale,'#e0f1ed');
  for(const mat of proposal.placement.mats.filter(s=>s.face===face)){
   const alongX=mat.axis==='B',gap=proposal.foundations[0].cover*scale;
   for(const p of mat.positions){
    const x=x0+p*scale,y=y0+(L-p)*scale;
    h+=alongX?line(x0+gap,y,x0+B*scale-gap,y,dim,.72):line(x,y0+gap,x,y0+L*scale-gap,cool,.72);
   }
  }
  h+=rect(cx-columnWidth*scale/2,cy-columnWidth*scale/2,columnWidth*scale,columnWidth*scale,'none',warm);
  const mat=proposal.placement.mats.find(s=>s.face===face&&s.axis==='L');
  const left=mat.positions.filter(p=>p<(B-L)/2).length;
  h+=text(cx,183,'중앙대 '+mm(L)+' mm · '+[left,mat.band,mat.count-mat.band-left].join(' + ')+'개',12);
 }
 return svg('X방향 폭을 늘린 기초의 상부망과 하부망 실제 배근 위치',190,h);
}

// One marker per column, even where opposite directions produce two hits.
// This plan uses the grid of the fixed public three-storey example.
export function offsetPlan(rows){
 const frame=(level,x)=>{
  const group=rows.filter(r=>r[2].startsWith('C'+level));
  const axes=[...new Set(group.map(r=>r[3]))].join(', ');
  let g=rect(x,2,328,164,'#f7fafc','#d7e1e8')+
   text(x+164,23,level+'층 기둥 · '+(axes||'단부 초과 없음')+' · '+group.length+'건',13);
  for(const a of [x+116,x+212])g+=line(a,49,a,138,dim);
  for(let j=0;j<3;j++){
   const y=138-j*44;
   g+=line(x+116,y,x+212,y,dim);
   for(let i=0;i<2;i++){
    const id='C'+level+i+j,hit=group.filter(r=>r[2]===id);
    const left=x+116+96*i,inkColor=hit.length?warm:dim;
    g+=dot(left,y,hit.length?6:4,inkColor)+text(left+(i?49:-49),y+4,id,12,inkColor);
    if(hit.length)g+=text(left+(i?49:-49),y+18,hit.some(r=>r.at(-1)==='—')?'비율 미정':Math.max(...hit.map(r=>r.at(-1))).toFixed(3)+'배',11,warm);
   }
  }
  return g;
 };
 return svg('지진 편심 단부 1.4배 초과 위치 · 좌측 1층 하단 및 우측 2층 상단',169,
  frame(1,5)+frame(2,353));
}
