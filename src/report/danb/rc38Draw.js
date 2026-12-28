// True model coordinates in the plan, longitudinal section and oblique
// preview. Diagrams are views, never a replacement for the arc schedule.
import {cage38,columns38} from '../../design/rc31/rc38Paths.js';
import {esc} from './reportKit.js';
const ink='#172f48',green='#00766c',blue='#2f67b5',amber='#ad5b0f',rule='#b4c3ce';
const palette=[green,blue,amber];
const n=x=>Number(x.toFixed(2));
const tag=(txt,x,y,size=12,color=ink,anchor='middle',weight=600)=>
 '<text x="'+n(x)+'" y="'+n(y)+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+color+'" text-anchor="'+anchor+'">'+esc(txt)+'</text>';
const stroke=(points,w,color,extra='')=>'<path d="M'+points.map(p=>p.map(n).join(' ')).join('L')+'" stroke="'+color+
 '" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round" fill="none" '+extra+'/>';
const line=(x,y,X,Y,color=rule,w=1,extra='')=>stroke([[x,y],[X,Y]],w,color,extra);
const dot=(x,y,r,color,attr='')=>'<circle cx="'+n(x)+'" cy="'+n(y)+'" r="'+n(r)+'" fill="'+color+'" '+attr+'/>';
const rect=(x,y,w,h,fill,color='none')=>'<rect x="'+n(x)+'" y="'+n(y)+'" width="'+n(w)+'" height="'+n(h)+'" fill="'+fill+'" stroke="'+color+'"/>';
export const drawing=(w,h,title,content)=>'<svg role="img" aria-label="'+esc(title)+'" viewBox="0 0 '+w+' '+h+
 '" width="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:auto;font-family:inherit"><title>'+
 esc(title)+'</title>'+content+'</svg>';
const dash='stroke-dasharray="4 5"';
let cached;
function cage(){return cached??=cage38();}
export function plan38(focus=-1,oblique=false){
 const g=cage(),colors=palette.map((c,i)=>i===focus||focus<0?c:'#becbd2');
 const to=([h,x,y])=>oblique?[220+.285*x-.165*y,193-.126*x-.161*y-.34*h]:[220+.415*x,203-.415*y];
 let s='';
 if(!oblique){
  s=rect(54,37,332,332,'#f5f8fa','#8fa3b4')+rect(70.6,53.6,298.8,298.8,'none','#c9d3d9')+
   line(40,203,402,203,rule,.9,dash)+line(220,33,220,377,rule,.9,dash)+
   line(54,12,54,32)+line(386,12,386,32)+line(54,19,173,19)+line(267,19,386,19)+tag('800 mm',220,24,14)+
   tag('X',410,208,13)+tag('Y',234,49,13)+line(31,37,31,163)+line(31,238,31,369)+
   line(25,37,50,37)+line(25,369,50,369)+tag('800',30,208,14);
 }else{
  for(const b of columns38(g))s+=stroke([-150,150].map(h=>to([h,b.y,b.z])),7,'#a0b3c3');
  s+=tag('한 단의 중심선과 주근',220,22,14,ink);
 }
 for(const [i,p]of g.hoops.entries())s+=stroke(p.points.map(to),n(p.diameter*(oblique?.28:.415)),colors[i]);
 for(const [i,b]of columns38(g).entries()){
  const pt=to([oblique?150:0,b.y,b.z]);
  s+=dot(...pt,oblique?3.5:5.3,ink);
  if(!oblique&&focus>=0&&[i<4,i>=4&&i<12,i>=12][focus])s+=dot(...pt,10,'none','stroke="'+colors[focus]+'" stroke-width="1.5"');
 }
 for(const [i,label]of ['D22 외곽','D10 팔각','D10 마름모'].entries()){
  s+=line(49+123*i,395,65+123*i,395,palette[i],5)+tag(label,74+123*i,400,13,ink,'start');
 }
 return drawing(440,415,'기둥 800각 · D25 주근 16본 · 세 후프 투영',s);
}

export function elevation38(p,active=-1){
 const {h,H,X,Y}=p,at=v=>370-332*v/h;
 let s=rect(133,38,144,332,'#f5f8fa','#8fa3b4')+tag('X 보',48,24,14,blue)+
  tag('패널 '+h,205,24,14)+tag('Y 보',358,24,14,amber);
 for(const x of [148,262])s+=line(x,38,x,370,'#94a6b4',5);
 for(const [i,z]of H.entries()){
  const y=at(z),selected=active===i,c=selected||active===-1?green:'#80969f';
  if(selected)s+=rect(126,y-15,158,30,'#d4efe8');
  s+=line(139,y,271,y,c,6)+rect(173,y-9,64,18,selected?'#00564f':'white',c)+
   tag(z.toFixed(2),205,y+4,12,selected?'white':c);
 }
 for(const [i,z]of X.entries()){
  const y=at(z);
  s+=line(82,y,253,y,blue,4.4)+dot(94,y,4.8,blue)+tag(z.toFixed(2),72,y+4,12,blue,'end');
 }
 for(const [i,z]of Y.entries()){
  const y=at(z);
  s+=line(157,y,325,y,amber,4)+dot(312,y,4.8,amber)+tag(z.toFixed(2),335,y+4,12,amber,'start');
 }
 s+=tag('X 보 밑면에서의 높이  ·  mm',205,400,13);
 return drawing(410,415,'패널 6단과 X·Y방향 보 주근의 기준 높이',s);
}

export function clearance38(g){
 const k=4.15,x=102,y=75,r=k*9.53/2,R=k*22.2/2,b=x+r+k*g.main.lower+R;
 const i=x+r,j=b-R;
 let s=dot(x,y,r,blue)+dot(b,y,R,green)+tag('D10',x,y+4,12,'white')+tag('D22',b,y+5,15,'white')+
  line(i,y,i,142)+line(j,y,j,142)+line(i,129,j,129,ink)+line(i-4,135,i+4,123,ink)+line(j-4,135,j+4,123,ink)+
  tag(g.main.lower.toFixed(3)+' mm',(i+j)/2,152,13)+
  dot((i+j)/2,y,10*k,'#fbedd7','stroke="'+amber+'" stroke-dasharray="4 3"')+tag('G20',(i+j)/2,y+4,13,amber)+
  line(373,24,373,144)+tag('공칭 순간격',402,52,15,ink,'start')+
  tag('26.810  ≥  26.667 mm',402,82,20,green,'start',750)+
  tag('공칭 여유  +0.143 mm',402,115,14,amber,'start');
 return drawing(650,172,'지배 위치에서 직경을 뺀 거리와 골재 기준',s);
}

export function moments38(row,axis,x){
 const {length:L}=row,{first,total,w}=row.fields[axis];
 function value(v){
  const u=x*(v.length-1)/L,i=Math.max(0,Math.min(v.length-2,Math.floor(u)));
  return v[i]+(u-i)*(v[i+1]-v[i])+w*x*(L-x)/2;
 }
 const a=value(first),b=value(total);
 return {a,b,excess:Math.abs(b)-1.4*Math.abs(a)};
}
const scaleValue=v=>Math.abs(v)<.000001?0:Math.abs(v)>=1?v.toFixed(2):v.toPrecision(3);
export function chart38(row,axis='Mz',zone=null,position=null){
 const zones=row.zones.filter(r=>r.axis===axis),L=row.length;
 const width=zone?zone.end-zone.start:0;
 const x0=zone?Math.max(0,zone.start-.45*width):0,x1=zone?Math.min(L,zone.end+.45*width):L;
 const left=88,right=666,top=42,bottom=232,mid=(top+bottom)/2;
 const px=x=>left+(right-left)*(x-x0)/(x1-x0);
 const abscissa=Array.from({length:181},(_,i)=>x0+(x1-x0)*i/180);
 if(zone)abscissa.push(zone.start,zone.x,zone.end,zone.witness.x);
 const pts=abscissa.sort((a,b)=>a-b).map(x=>({x,...moments38(row,axis,x)}));
 const max=Math.max(1e-8,...pts.flatMap(p=>[Math.abs(p.a),Math.abs(p.b)]));
 const py=y=>mid-(mid-top-7)*y/max;
 let s=rect(left,top,right-left,bottom-top,'#f7f9fb');
 for(const x of [row.lo,row.hi])if(x>x0&&x<x1)s+=line(px(x),top,px(x),bottom,'#7f93a7',1,dash);
 for(const z of zones)if(z.end>x0&&z.start<x1){
  const a=px(Math.max(x0,z.start)),b=px(Math.min(x1,z.end));
  s+=rect(a,top,Math.max(1.6,b-a),bottom-top,'#ffdfbf');
  if(!zone)s+=dot((a+b)/2,top+5,3.5,'#be561c');
 }
 for(const y of [-max,0,max]){
  s+=tag(scaleValue(y),left-10,py(y)+4,13,'#496279','end')+line(left,py(y),right,py(y),y?rule:'#71889b',.8);
 }
 for(const [i,key]of ['a','b'].entries())s+=stroke(pts.map(p=>[px(p.x),py(p[key])]),i?2.8:2.2,i?green:blue,i?'':dash);
 if(position!=null&&position>=x0&&position<=x1){
  const p=moments38(row,axis,position),x=px(position);
  s+=line(x,top,x,bottom,'#793a12',1.4)+dot(x,py(p.a),4,blue)+dot(x,py(p.b),4,green);
 }
 for(let i=0;i<=4;i++){
  const x=x0+i*(x1-x0)/4;
  s+=tag(zone?(1000*x).toFixed(width<.0001?5:2):x.toFixed(3),px(x),253,12,ink,i===0?'start':i===4?'end':'middle');
 }
 s+=tag(axis+' (kN·m)',10,22,14,ink,'start')+line(263,17,290,17,blue,2.2,dash)+
  tag('1차',299,22,14,blue,'start')+line(362,17,388,17,green,2.7)+tag('2차 전체',398,22,14,green,'start')+
  rect(502,10,21,14,'#ffdfbf')+tag('1.4배 초과',533,22,14,'#8d4112','start')+
  tag('i단 기준 거리  ('+(zone?'mm':'m')+')',377,276,13);
 return drawing(695,286,row.member+' '+axis+' 모멘트와 연속 초과 구간',s);
}

export function framing38(floor){
 const x=i=>111+i*135,y=j=>155-j*63;
 let s=tag(floor+'층  ·  접합부 6곳',178,12,12,ink);
 for(let i=0;i<=1;i++)s+=line(x(i),y(0),x(i),y(2),blue,7);
 for(let j=0;j<=2;j++){
  s+=line(x(0),y(j),x(1),y(j),j===1?amber:green,7);
  for(let i=0;i<=1;i++){
   s+=rect(x(i)-8,y(j)-8,16,16,ink);
   s+=tag('N'+floor+i+j,x(i)+(i?15:-15),y(j)+4,12,ink,i?'start':'end');
  }
 }
 s+=tag('4,600',178,182,12,ink)+tag('Y ↑',56,181,12,blue)+tag('X →',290,181,12,green);
 return drawing(352,192,'X 테두리보와 가운데 내부보, Y 연속 보 및 기둥 6개',s);
}

export function profiles38(g){
 let s='';
 for(const [i,b]of g.beams.entries()){
  const p=g.panels[b.floor-1],x=58+113*i,h=.181*b.H,w=.181*b.B;
  const ys=p[b.axis],color=b.axis==='X'?blue:amber;
  s+=rect(x-w/2,104-h/2,w,h,'#f3f7fa','#899eae');
  const enclosure=55+9.53*3.5-(9.53*3.5-(15.9+9.53)/2)/Math.sqrt(2);
  const yy=t=>104-.181*(t-p.h/2),half=.181*enclosure;
  const top=yy(ys.at(-1))-.181*(enclosure-55),height=yy(ys[0])+.181*(enclosure-55)-top;
  s+='<rect x="'+n(x-half)+'" y="'+n(top)+'" width="'+n(2*half)+'" height="'+n(height)+'" rx="6" fill="none" stroke="'+green+'" stroke-width="1.6"/>';
  for(const [k,v]of ys.entries()){
   const outer=k===0||k===4,d=outer?15.9:b.axis==='Y'&&k!==3?9.53:12.7;
   const z=outer?55:enclosure-(d+9.53)/2;
   for(const sign of [-1,1])s+=dot(x+sign*.181*z,yy(v),2.8,color);
  }
  s+=tag(b.floor+'F  '+b.axis,x,16,14,color)+tag(b.B+' × '+b.H,x,203,13,ink);
 }
 return drawing(681,216,'보 단면 여섯 종류와 주근 높이 · 철근 점 확대',s);
}

export function foundation38(b){
 const x=v=>335+.187*v,y=d=>32+.187*d;
 let s=rect(x(-1589),y(0),.187*3178,.187*790,'#f6f8f9',rule);
 s+=rect(x(-400),2,.187*800,30,'#f6f8f9',rule);
 for(const v of [-300,300])s+=line(x(v),2,x(v),y(620),ink,4);
 for(const depth of [68,171,274,377,480])s+=line(x(-349),y(depth),x(349),y(depth),green,3);
 for(const q of [119.5,222.5])s+=line(x(-1499),y(q),x(1499),y(q),blue,2);
 const critical=400+b.d/2;
 s+=line(x(-1499),y(b.d),x(1499),y(b.d),ink,2);
 for(const sign of [-1,1]){
  const a=x(sign*critical),edge=x(sign*1499);
  s+=line(a,20,a,202,amber,1.5,dash)+line(edge,y(b.d),edge,202,ink)+line(a,194,edge,194,amber,1.5)+
   tag('가용 '+f3(b.available),(a+edge)/2,216,13,amber);
 }
 s+=tag('800',335,19,13,ink)+tag('기초 3,178',335,215,14,ink)+
  tag('D25 상부망',x(-1120),49,12,blue)+tag('D13 하부망',x(-1100),147,12,ink)+
  tag('위험단면',x(critical)+10,25,12,amber,'start');
 return drawing(670,230,'기초 위험단면과 하부근 가용 길이 비교',s);
}
function f3(v){return v.toFixed(3);}
