import { PROJECT_VERSION } from '../project/contract.js';

// Invented two-bay practice model. No site geometry, product drawings or
// project-specific loads are required to reproduce the complete workflow.
export function garageExample() {
const base={id:'S',mark:'S',kind:'slab',method:'hollow',fc:40,castFc:32,fy:400,fys:400,largeFy:500,
 widthMm:1000,depthMm:320,pcDepthMm:240,plankMm:240,toppingMm:80,unitWeight:25,ecOffset:4,castOffset:4,
 pcArea:150000,pcY:120,pcI:960000000,webCount:5,webThicknessMm:40,flangeMm:42,
 strandCoverMm:35,strandTopCoverMm:30,coverMm:30,supportMm:400,seatMm:60,releaseRatio:.75,
 fpu:1860,fpy:1670,strands:[{count:5,face:'bottom',diameterMm:12.7,areaMm2:100}],
 jackingPct:70,initialLossPct:8,additionalLossPct:12,spanM:6.4,tributaryM:1,
 negativeBars:[{bar:13,spacingMm:200}],sustainedLivePct:40,frameLiveKPa:3.5,
 load:{topping:2,finish:1.25,soil:0,working:2,live:5},factors:{dead:1.2,soil:1.2,live:1.6}};
const tie={bar:13,legs:2,spacingMm:150};
const girder={...base,id:'G',mark:'G',kind:'beam',method:'staged',widthMm:600,depthMm:820,pcDepthMm:600,
 pcUpperWidthMm:250,pcUpperHeightMm:100,slabBearingMm:60,plankMm:240,topCenterMm:65,coverMm:60,
 spanM:7,tributaryM:3,positiveBars:{bar:19,count:3},negativeBars:[{bar:19,count:5}],
 load:{...base.load,panel:4},after:{endDivisor:12,centerDivisor:24,shearDivisor:1},
 effectiveI:18e9,workingStirrup:tie,stirrups:[tie,tie],bracketMm:550,stabilityFactor:1.5};
const column={id:'C',mark:'C',kind:'column',method:'tied',widthMm:450,depthMm:650,pcDepthMm:650,
 fc:35,fy:500,fys:400,spanM:3.2,kx:1,ky:1,cmx:.6,cmy:.6,unitWeight:25,centerMm:65,
 bars:{bar:22,count:12,rows:4},tie:{bar:10,spacingMm:150,crossX:1,crossY:1,crossBar:10,crossFy:400},
 reference:{compressionKN:980,mxKNm:180,myKNm:35,shearXKN:85,shearYKN:95,compressionXKN:680,compressionYKN:750}};
const c={id:'X',mark:'X',appliesTo:{beams:['G']},kind:'connection',method:'corbel',widthMm:480,depthMm:420,coverMm:45,
 armMm:150,plateWidthMm:450,plateDepthMm:120,main:{bar:22,count:5},ties:{bar:13,count:3},
 fc:30,fy:500,friction:1.4,reference:{shearKN:405,tensionKN:81}};
 const bar=(bar,spacingMm)=>({bar,spacingMm});
 const slab={id:'A',mark:'A',kind:'slab',method:'rcPlate',support:'end',spanM:4.6,supportMm:600,
   depthMm:210,coverMm:32,barX:bar(10,230),barY:bar(10,150),fc:32,fy:400,unitWeight:25,
   deadKPa:6.7,liveKPa:4.2,frameLiveKPa:2.5,candidate:{barX:bar(16,140),rationale:'주방향 보강'}};
 const xs=[0,6400,11000],ys=[0,7000],perimeter=[[0,0],[11000,0],[11000,7000],[0,7000]];
 const columns=ys.flatMap((y,i)=>xs.map((x,j)=>({x,y,b:450,h:650,mark:'C',material:'PC',calc:'C',id:'C'+(3*i+j+1)})));
 const beams=[];
 function span(i,j,pc) {
   const p=columns[i],q=columns[j],mark=pc?'G':'B';
   beams.push({id:mark+(beams.length+1),mark,calc:mark,material:pc?'PC':'RC',width:pc?600:400,depth:pc?820:540,
     a:[p.x,p.y],b:[q.x,q.y],supportA:p.id,supportB:q.id,
     faces:pc?[[p.x,p.y+325],[q.x,q.y-325]]:[[p.x+225,p.y],[q.x-225,q.y]]});
 }
 for(let i=0;i<3;i++)span(i,i+3,true);
 for(let i of [0,1,3,4])span(i,i+1,false);
 const slabs=['S','A'].map((mark,i)=>({id:'L'+(i+1),mark,calc:mark,zone:mark,t:i?210:320,depth:i?210:320,span:'X',
   angle:0,material:i?'RC':'HCS',holes:[],polygon:[[xs[i],0],[xs[i+1],0],[xs[i+1],7000],[xs[i],7000]]}));
 const caps=columns.map(({x,y,id},i)=>({id:'F'+(i+1),level:'B',mark:'PF',columnId:id,x,y,
   spec:{id:'F'+(i+1),width:3000,length:3000,depth:900,cover:120,diameter:400,
     column:{width:450,length:650,x:0,y:0},allowCompression:800,allowTension:0,
     fck:30,fy:500,bars:{x:{diameter:19,spacing:150},y:{diameter:16,spacing:160}},unitWeight:24,
     piles:[{x:-850,y:850},{x:850,y:850},{x:-850,y:-850},{x:850,y:-850}]}}));
 const rc={id:'B',mark:'B',widthMm:400,depthMm:540,kind:'beam',fc:32,fy:400,fys:400,centerMm:55,
   stations:[{name:'All Section',top:{bar:16,layers:[3]},bottom:{bar:16,layers:[3]},tie:{bar:10,legs:2,spacingMm:250}}]};
 const layout={units:'mm',levels:[
   {id:'B',z:0,outline:perimeter,cores:[],columns,beams:[],walls:[],slabs:[]},
   {id:'R',z:3200,outline:perimeter,cores:[],columns:[],beams,walls:[],slabs}]};
 const zones=[
   {id:'S',title:'중공판',depth:320,wet:5.75,finish:1.25,soil:0,live:3.5,work:2,designLive:5},
   {id:'A',title:'현장타설판',depth:210,wet:5.25,finish:1.45,soil:0,live:2.5,work:2,designLive:4.2}];
 const garage={schema:'garage-v1',layout,zones,material:{fc:32,ec:28000,weight:25},sequence:'floor',
   precast:{slabs:[base],beams:[girder],columns:[column],connections:[c]},plates:{slabs:[slab]},
   rc:{beams:[rc],columns:[],beamCases:[],columnCases:[]},piles:{caps,mats:[],walls:[],references:[]},
   walls:{schedule:{},segments:[],references:[]}};
 return {version:PROJECT_VERSION,analysis:'garage',strategy:'repair',basis:{mode:'garage'},garage,
  context:{name:'주차장 연습동 · 두 경간',reference:'교육용 가상 단면과 하중',revision:'R01',scope:'시공·완성 중력하중 검토 연습'}};
}
