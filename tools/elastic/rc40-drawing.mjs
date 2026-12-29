// Continuous hook geometry, shared by the print sheet and the small
// offline field viewer. SVG coordinates are reflected about the X-axis.
import {cage,columns} from './rc40-cage.mjs';
const n=x=>+x.toFixed(4),xy=p=>n(p[1])+' '+n(-p[2]);
function path(p){
 const arc=q=>{
  const d=q.u[1]*q.v[2]-q.u[2]*q.v[1],r=n(q.radius);
  return 'A'+r+' '+r+' 0 0 '+(q.sweep*d<0?1:0)+' '+xy(q.end);
 };
 return 'M'+xy(p.primitives[0].start)+p.primitives.map(t=>t.kind==='arc'?arc(t):'L'+xy(t.end)).join('');
}
export function planSVG(reverse=false,locations=[]){
 const paint={hoop:'#0b5266',center:'#037b65',edge:'#ae552b'};
 const ties=cage(undefined,reverse);
 const lines=ties.map(t=>'<path data-part="'+t.role+'" stroke="'+paint[t.role]+'" d="'+path(t)+'"/>').join('');
 const seats=locations.map(({point:[x,y],to,listed})=>to?
  '<line x1="'+n(x)+'" y1="'+n(-y)+'" x2="'+n(to[0])+'" y2="'+n(-to[1])+'" stroke="#a12e57" stroke-width="10"/>':
  '<circle cx="'+n(x)+'" cy="'+n(-y)+'" r="9" stroke="#172d40" stroke-width="3" fill="'+(listed?'#fff':'#ffd35f')+'"/>').join('');
 const dots=columns().map(b=>'<circle cx="'+b.x+'" cy="'+(-b.y)+'" r="'+b.diameter/2+'"/>').join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-464 -464 928 928" role="img" aria-label="'+
  (reverse?'짝수':'홀수')+' 단의 실제 900각 기둥 단면과 두 높이 D16 투영">'+
  '<rect x="-450" y="-450" width="900" height="900" fill="#f6f9fa" stroke="#60798c" stroke-width="3"/>'+
  '<path d="M-450 0H450M0 -450V450" fill="none" stroke="#adbdc8" stroke-width="2" stroke-dasharray="10 10"/>'+
  '<g fill="none" stroke-width="15.9" stroke-linejoin="round">'+lines+'</g><g fill="#162d42">'+dots+'</g><g data-part="seats">'+seats+'</g></svg>';
}

const label=(x,y,v,color='#17374d',anchor='start')=>'<text x="'+x+'" y="'+y+'" fill="'+color+
 '" text-anchor="'+anchor+'" font-size="12">'+v+'</text>';
const wrap=(y,s)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 690 '+y+'" style="width:100%;display:block;margin:10px 0">'+s+'</svg>';
export function ratiosSVG(a,b){
 const x=103,w=330;
 let out=label(5,15,'층별 최대비')+label(x,15,'0')+label(x+w,15,'한계 1.0','#973b29','middle')+
   label(565,15,'■ 원안','#788d9d')+label(620,15,'■ C40','#006659');
 for(let i=0;i<3;i++){
  const y=23+i*37;
  out+=label(8,y+17,(i+1)+'층');
  for(const [j,q] of [a[i],b[i]].entries()){
   const color=j?'#117568':'#869ba7';
   out+='<rect x="'+x+'" y="'+(y+14*j)+'" rx="1.5" width="'+n(w*q)+'" height="11" fill="'+color+'"/>'+
    label(565+j*57,y+18,q.toFixed(4),j?'#00574d':'#485c68');
  }
 }
 return wrap(140,out+'<path d="M433 21V134" fill="none" stroke="#973b29" stroke-width="1.2" stroke-dasharray="4 2"/>');
}
export function elevationSVG(){
 let out=label(3,16,'접합부별 상대 높이')+label(180,16,'■ D16 두 중심면','#0f6a61')+
  label(342,16,'■ X보 주근','#aa551e')+label(478,16,'■ Y보 주근','#52679d')+label(673,16,'mm','#465e72','end');
 for(let i=0;i<3;i++){
  const x=26+i*224,p=[327.5,323.8,325.8][i],q=[386.6,383.65,386.25][i];
  const y=z=>n(111-z*.199);
  out+='<rect x="'+x+'" y="26" width="185" height="170" fill="#f5f8fa"/>';
  const beam=(zs,xx,color)=>zs.map(z=>'<circle cx="'+xx+'" cy="'+y(z)+'" r="2" fill="'+color+'"/>').join('');
  for(const z of [-q,-p,-198.75,-66.25,66.25,198.75,i===2?331.25:p,i===2?401:q]){
   for(const v of [-7.95,7.95])out+='<path d="M'+(x+8)+' '+y(z+v)+'h169" stroke="#0f6a61" stroke-width="1.6"/>';
  }
  const a=[277.95,273.55,274.85][i],b=[265.25,260.85,262.15][i],c=i?145.95:145.35,d=i?130.05:129.45;
  out+=beam([-a,-c,-7.95,c,a],x+47,'#aa551e')+beam([-b,-d,7.95,d,b],x+139,'#52679d')+
   label(x+92,214,(i+1)+'층 · 기준 '+[3600,6600,9600][i],'#324a61','middle');
 }
 return wrap(220,out);
}
