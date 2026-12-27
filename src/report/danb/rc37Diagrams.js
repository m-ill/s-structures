import {esc} from './reportKit.js';

const navy='#183a53',cyan='#006e70',ochre='#b85124',axis='#748892';
const draw=(w,h,alt,body)=>`<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(alt)}" viewBox="0 0 ${w} ${h}" style="display:block;width:100%;height:auto;font-variant-numeric:tabular-nums" font-family="inherit" fill="${navy}">${body}</svg>`;
const line=(a,b,x,y,c=axis,s=1,d='')=>`<path d="M${a} ${b}L${x} ${y}" stroke="${c}" stroke-width="${s}" ${d?'stroke-dasharray="'+d+'"':''}/>`;
const txt=(x,y,t,n=20,c=navy,a='middle')=>`<text x="${x}" y="${y}" text-anchor="${a}" font-weight="600" font-size="${n}" fill="${c}">${esc(t)}</text>`;
const rect=(x,y,w,h,f,c='none',s=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" stroke="${c}" stroke-width="${s}"/>`;
const pt=(x,y,r,f)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;

// Orthographic projection of the computed local y,z centre lines. The
// vertical level and offsets are shown separately in elevation.
export function plan37(proof,phase){
 const {plan}=proof;
 const X=v=>Math.round((v+420)*10)/10,Y=v=>Math.round((444-v)*10)/10;
 const path=(pts,c)=>`<polyline points="${pts.map(([u,v])=>X(u)+','+Y(v)).join(' ')}" fill="none" stroke="${c}" stroke-width="12.7" stroke-linecap="round" stroke-linejoin="round"/>`;
 let s=rect(82.5,106.5,675,675,'#f6f8f8',navy,2)+rect(122.5,146.5,595,595,'none','#bdcdd1',1.8);
 s+=line(82.5,65,757.5,65)+txt(420,51,'675 mm',27)+line(82.5,51,82.5,96)+line(757.5,51,757.5,96);
 s+=line(71,76,94,53,navy,2)+line(746,76,769,53,navy,2);
 for(const i of [5,4,3,2,1,0])s+=path(plan.phases[phase][i],i<3?cyan:ochre);
 s+=path(plan.hoop,navy);
 for(const [i,[y,z]] of plan.bars.entries()){
  const x=X(y),h=Y(z);
  const sx=i<10?(y<0?39:801):x,sy=i<10?h:(z>0?89:818);
  s+=line(x,h,sx+((x-sx)?(x>sx?23:-23):0),sy+(h>sy?15:-15),'#81969d',1.45,'5 5');
  s+=pt(x,h,12.5,'white')+pt(x,h,9.55,'#182a38')+txt(sx,sy+8,i+1,26);
 }
 return draw(840,844,'폐쇄후프와 연결철근 평면 · '+(phase?'B':'A')+'형 · 주근 번호 1~16',s);
}

export function elevation37(panel,selected=-1){
 const H=panel.lengthMm,span=688,base=759;
 const y=v=>base-span*v/H;
 let s=rect(72,71,190,688,'#f6f8f8',navy,1.8);
 s+=txt(166,44,'H '+H+' mm',25)+txt(337,44,'하단 기준',23);
 for(const x of [90,121,165,210,244])s+=line(x,60,x,770,'#9aadb2',4);
 for(const [i,v]of panel.positionsMm.entries()){
  const high=i===selected,phase=(panel.firstPhase+i)%2;
  const h=y(v),a=y(v+15.6),b=y(v-15.6);
  if(high)s+=rect(1,h-24,401,48,'#fff0c5');
  s+=line(82,h,252,h,navy,5)+line(100,a,234,a,cyan,4)+line(128,b,207,b,ochre,4);
  s+=txt(38,h+8,(phase?'B':'A')+(i+1),23,high?ochre:navy)+txt(307,h+8,v,24,navy,'start');
  s+=line(262,h,297,h,axis,1,'5 4');
 }
 s+=txt(167,802,'기준면 ±15.6',24)+txt(338,802,'mm',23);
 return draw(406,844,panel.id+' 배근 높이와 갈고리 순서',s);
}

// Axonometric grid, true plan order. No displaced shape or deformed
// dimensions are inferred. A redrawn line denotes the selected node.
export function frame37(active='N100'){
 const proj=([f,x,y])=>[166+158*x-60*y,302-70*f+42*x+23*y];
 const node=(f,x,y)=>proj([f,x,y]);
 let s='';
 for(let f=0;f<4;f++){
  if(f)s+=`<polygon points="${[[0,0],[1,0],[1,2],[0,2]].map(([x,y])=>node(f,x,y).join(',')).join(' ')}" fill="#eef6f6" opacity=".63"/>`;
  for(let x=0;x<2;x++)for(let y=0;y<3;y++){
   const a=node(f,x,y),key='N'+f+x+y;
   const link=(b,w)=>line(...a,...b,key===active?ochre:'#557789',w);
   if(!f){s+=rect(a[0]-6,a[1]-2,12,5,'#728995');continue;}
   s+=link(node(f-1,x,y),3.4);
   if(x<1)s+=link(node(f,1,y),2.7);
   if(y<2)s+=link(node(f,x,y+1),2.7);
   s+=pt(...a,4.4,'#007779');
  }
 }
 const point=proj(active.slice(1).split('').map(Number));
 s+=pt(...point,12,'#ffe3c8')+pt(...point,6.8,ochre);
 s+=line(...point,point[0],point[1]-25,ochre,1.5)+rect(point[0]-28,point[1]-45,56,21,'#fff8f0');
 s+=txt(point[0],point[1]-29,active,15,ochre);
 return draw(367,398,'3층 골조 접합부 '+active,s);
}

// Closest orthogonal crossings. Vertical scale 2.1 px/mm at a 680 px
// viewBox. Dots denote out-of-plane bodies, strokes the other direction.
export function gap37(summary){
 const g=summary.crossings,step=summary.closestOuter.pitchMm,scale=2.1;
 const y=t=>142-scale*t,R=12.7*scale/2;
 const stroke=level=>line(76,y(level),264,y(level),cyan,2*R);
 const cross=level=>pt(170,y(level),R,ochre);
 const tick=(v,t)=>line(282,y(v),333,y(v))+txt(344,y(v)+5,t,15,navy,'start');
 const dim=(a,b,v)=>line(308,y(a)+R,308,y(b)-R,axis,1.4)+txt(323,(y(a)+y(b))/2+5,v.toFixed(3)+' mm',15,ochre,'start');
 return draw(680,190,'C201과 C211에서 인접 단의 직교 철근 여유',
  rect(1,1,678,188,'#f6f8f8')+line(46,y(step),283,y(step),axis,1,'5 4')+
  line(46,y(0),283,y(0),axis,1,'5 4')+txt(166,20,'위 단 기준면',13)+
  stroke(15.6)+cross(0-15.6)+cross(step-15.6)+
  tick(step-15.6,'위 단 CT4~6')+tick(15.6,'아래 단 CT1~3')+tick(-15.6,'아래 단 CT4~6')+
  dim(step-15.6,15.6,g.columnAdjacentMm)+dim(15.6,-15.6,g.sameLevelMm)+
  txt(572,58,'최소 간격 위치',16)+txt(572,86,'C201 · C211',19)+
  txt(572,115,'s = '+step.toFixed(3)+' mm',15)+txt(572,141,'공칭 지름 12.7 mm',13));
}

export function faceBars37(scope){
 const a=scope.original,b=scope.proposed;
 const steps=[a.direct.events,a.sway.events,b.direct.rechecked,b.sway.rechecked];
 let s=rect(1,1,678,176,'#f6f8f8');
 for(const [i,rows]of steps.entries()){
  const r=rows[0],lo=1.4*Math.abs(r.one),hi=Math.abs(r.two),y=42+i*33;
  const x=158,k=12200;
  s+=txt(20,y+5,(i<2?'R35':'J37')+(i%2?' · 확대':' · 직접'),14,navy,'start')+
   rect(x,y-7,k*hi,14,hi>lo?ochre:cyan)+line(x+lo*k,y-11,x+lo*k,y+11,navy,2.5)+
   txt(648,y+5,(hi>lo?'초과  ':'한계 이내  ')+(hi/lo).toFixed(3),14,hi>lo?ochre:cyan,'end');
 }
 s+=txt(158,19,'막대 |MⅡ|    세로선 1.4 × |MⅠ|',13,navy,'start')+txt(648,19,'한계 대비 비율',13,navy,'end');
 return draw(680,178,'BY200 i면의 1.4배 한계와 2차 모멘트 절댓값',s);
}
