import {centres36} from '../../design/rc31/rc36Centres.js';
const ink='#123249',steel='#507087',xColor='#156f68',yColor='#b35427',rule='#a6bac5';
const svg=(h,name,s)=>'<svg xmlns="http://www.w3.org/2000/svg" style="width:100%;display:block" viewBox="0 0 680 '+h+
 '" role="img" aria-label="'+name+'">'+s+'</svg>';
function path(d,c=steel,w=2){
 return '<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linejoin="round"/>';
}
function text(x,y,t,n=12,c=ink,a='start'){
 return '<text x="'+x+'" y="'+y+'" font-size="'+n+'" text-anchor="'+a+'" fill="'+c+'">'+t+'</text>';
}
const rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="2" fill="'+c+'"/>';

export function frameDiagram36(){
 let elevation='',plan='';
 for(const [i,y]of [213,141,81,21].entries()){
  elevation+=path('M56 '+y+'h272',i?ink:rule,i?6:1);
  if(i)elevation+=text(45,y+4,i+'층',11,ink,'end')+text(337,y+(i===1?39:33),i===1?'3.6 m':'3.0 m');
 }
 for(const x of [56,192,328]){
  elevation+=path('M'+x+' 21V213',steel,7)+rect(x-17,211,34,7,ink);
 }
 elevation+=text(124,236,'3.4 m',12,steel,'middle')+text(260,236,'3.4 m',12,steel,'middle');
 for(const x of [473,602])plan+=path('M'+x+' 22v190',steel,4);
 for(let j=0;j<3;j++){
  const y=212-j*95;
  plan+=path('M473 '+y+'h129',xColor,6)+text(538,y+(j===2?22:-9),'BX1'+j,11,xColor,'middle');
  for(const x of [473,602])plan+=rect(x-9,y-9,18,18,ink);
 }
 plan+=text(538,239,'4.6 m',12,ink,'middle')+text(625,70,'BY111',11,steel)+text(625,165,'BY110',11,steel);
 return svg(253,'Y방향 골조 입면과 1층 보 평면',elevation+path('M402 8V235',rule,1)+plan);
}

export function cageDiagram36(t){
 const bars=centres36('C201',13).map(([y,z])=>[164+365*y,140-365*z]);
 let s=rect(41,17,246,246,'#eef3f6')+
  '<rect x="58" y="34" width="212" height="212" rx="17" fill="none" stroke="'+ink+'" stroke-width="4"/>';
 for(const h of t.hooks){
  const [a,b]=h.bars.map(i=>bars[i-1]);
  s+=path('M'+a.join(' ')+'L'+b.join(' '),h.axis==='X'?xColor:yColor,2.6);
  s+=h.axis==='X'?text(28,a[1]+4,h.label,12,xColor,'end'):text(a[0],282,h.label,12,yColor,'middle');
 }
 for(const [x,y]of bars)s+='<circle cx="'+x+'" cy="'+y+'" r="4" fill="'+ink+'" stroke="white" stroke-width="0.8"/>';
 s+=text(333,41,'C201 · 675 × 675 mm',16)+text(333,68,'D19 주근 16개 · 피복 40 mm',13,steel);
 for(const [i,h]of t.hooks.entries()){
  const c=i<3?xColor:yColor,y=102+i*26;
  s+=path('M334 '+(y-4)+'h23',c,3)+text(370,y,h.label,13,c)+
   text(421,y,'B'+h.bars[0]+' ↔ B'+h.bars[1],13)+text(554,y,(h.offset>0?'+':'')+h.offset+' mm',13,c);
 }
 return svg(295,'기둥 주근과 연결철근 대응. 갈고리와 굽힘은 생략한 개념도',s);
}

export function shearDiagram36(){
 const x=n=>120+n*470,limit=x(1);
 let s='';
 for(const i of [0,.2,.4,.6,.8,1]){
  s+=path('M'+x(i)+' 32V209',rule,1)+text(x(i),229,i.toFixed(1),12,steel,'middle');
 }
 const data=[[.9206814,.9527418,1.0008389],[.8973825,.9294434,.9775335]];
 for(const [i,p]of ['공칭','+2 mm','+5 mm'].entries()){
  const y=48+i*57;
  s+=text(22,y+13,p,14);
  for(const [k,c]of [steel,xColor].entries()){
   const v=data[k][i];
   s+=rect(120,y+18*k,(x(v)-120),12,v>1?yColor:c)+text(606,y+11+18*k,v.toFixed(5),12,v>1?yColor:ink);
  }
 }
 return svg(242,'기본 38단과 39단 대안의 비틀림 공제 후 최대 전단비',
  text(120,19,'위 · R36 기본 38단',13,steel)+text(310,19,'아래 · C201과 C211만 39단',13,xColor)+
  text(limit,19,'한계 1.0',12,yColor,'middle')+s+path('M'+limit+' 32v177',yColor,1.5));
}
