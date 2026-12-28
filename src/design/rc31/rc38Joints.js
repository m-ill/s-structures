import {aggregate38} from './rc38Aggregate.js';
// C38 three-storey schedule. Nominal diameters, conservative bounds in mm.
// A clear crossing, a supported bend and an approved detail are distinct.
import {stableHash} from '../../core/stableHash.js';
import {frameHash} from './analysis.js';
import {evaluateJointCongestion} from '../connection/jointCongestion.js';
import {evaluateJointHookAnchorage} from '../connection/jointHookAnchorage.js';
import {C38,need38 as need,dims38,columnSchedule38,footingLevels38} from './rc38Model.js';
import {bars38,levels38,columns38,cage38,gap,line} from './rc38Paths.js';
import {G38,clear38,columnContacts38} from './rc38Contacts.js';
import {beamAudit38} from './rc38Beams.js';
import {blocked37} from './rc37Scope.js';

const {min,max,abs,hypot}=Math;
const near=(a,b)=>need(abs(a-b)<=1e-6,'PATH_IDENTITY');
const marks=['O','P','D'];
const area=s=>max(.3*((800/720)**2-1),.09)*s*(720-22.2)*40/500;
export {aggregate38};
function spacing(g,support){
 const {hoops}=g;
 const half=max(...hoops.map(p=>p.diameter/2+max(-p.bounds.min[0],p.bounds.max[0])));
 const cover=min(...hoops.map(p=>400-p.diameter/2-max(...p.bounds.max.slice(1),...p.bounds.min.slice(1).map(abs))));
 near(cover,40);
 const same=min(...hoops.flatMap((p,i)=>hoops.slice(i+1).map(b=>gap(p,b).low)));
 const cache=new Map();
 function adjacent(s){
  // Distance is 1-Lipschitz under an axial translation. Bound the cache
  // rounding error even for the tilted ends. All non-neighbours are
  // separated by at least two minimum pitches minus both axial extents.
  const key=Math.floor(s*1e6)/1e6;
  if(!cache.has(key)){
   need(key>99&&2*key-2*half>clear38,'NON_NEIGHBOUR');
   const result=hoops.flatMap(a=>hoops.map(b=>gap(a,b,0,key).low));
   cache.set(key,min(...result)-1e-6);
  }
  return cache.get(key);
 }
 const bars=columns38(g);
 // A longer chord to the virtual rectangular corner is retained as
 // another screening limit. Do not assume equivalent polygonal support.
 const hx=hypot((720-22.2)/2-bars[4].z,(720-22.2)/2-bars[4].y);
 const limit=min(support.withAllLimit,100+(350-hx)/3);
 return {adjacent,half,cover,same,hx,limit};
}

function checkPanel(model,j,g,below,above){
 const id=j.nodeId,h=j.jointPanelHeight*1000,floor=Number(id[1]);
 const {H,s,X,Y}=levels38(h),table=bars38(h);
 const congestion=evaluateJointCongestion(model,j),anchor=evaluateJointHookAnchorage(model,j);
 const beams=congestion.barPaths?.filter(t=>t.id.startsWith('B'));
 need(congestion.status==='OK'&&congestion.pairCount===630&&beams?.length===20&&
  anchor.status==='OK'&&anchor.checks?.length===20,'LONGITUDINAL_'+id);
 const minBars=congestion.minimum.clearance*1000;
 near(j.jointWidth, .8);near(j.jointDepth,.8);near(j.jointMinimumClearance*1000,clear38);
 near(h,dims38[floor-1][1]);near(j.reinforcement.spacing*1000,s);
 const layers=H.map((height,k)=>({height,layer:k+1,low:Infinity}));
 let count=0;
 for(const bar of beams){
  need(bar.sagitta===0&&bar.segments.length>=1,'STRAIGHT_PATH');
  for(const seg of bar.segments){
   const p=line(...seg.map(([y,z,x])=>[1000*x+h/2,1000*y,1000*z]),bar.diameter*1000);
   near(p.points[0][0],p.points[1][0]);
   const axis=bar.id[1],transverse=axis==='X'?2:1;
   need(table[axis].some(t=>abs(t.y+h/2-p.points[0][0])<1e-6&&abs(t.z-p.points[0][transverse])<1e-6&&
    abs(t.diameter-p.diameter)<1e-6),'BEAM_TABLE');
   for(const r of layers)for(const [i,hoop]of g.hoops.entries()){
    const q=gap(p,hoop,0,r.height);count++;
    if(q.low<r.low)Object.assign(r,q,{mark:bar.id,hoop:marks[i]});
   }
  }
 }
 // The neighbouring shaft ends may project into this zone. Bound those
 // ends against the full beam paths, not a clipped drawing at the face.
 const endGap=min(below+min(X[0],Y[0]),above+h-max(X.at(-1),Y.at(-1)))-15.9/2;
 const beamGap=min(...layers.map(r=>r.low));
 need(count>=360&&s/2>0&&endGap>clear38&&beamGap>clear38&&minBars>clear38,'PANEL_'+id);
 return {id,floor,h,H,X,Y,pitch:s,beamGap,endGap,minBars,barPair:congestion.minimum.bars,
  pairs:congestion.pairCount,count,layers,anchorage:anchor.ratio,
  requiredMm2:area(s),providedMm2:2*387.1,areasValid:area(s)<=2*387.1,
  straight:anchor.checks.filter(t=>t.anchoragePath==='straight').length};
}

export function joints38(model){
 need(frameHash(model)===C38,'JOINT_SOURCE');
 const g=cage38(),cols=columns38(g),support=columnContacts38(g,cols);
 const {adjacent,half,cover,same,hx,limit}=spacing(g,support);
 const columns=[],panels=[],beams=[],roots=new Map(),interfaces=[],pitches=[];
 const details=model.designDetails.reinforcement,roof=[];
 for(const [k,dim]of dims38.entries()){
  for(const axis of ['X','Y']){
   const rows=details.filter(d=>d.memberId.startsWith('B'+axis+(k+1))),check=beamAudit38(k+1,axis);
   const plan=bars38(dim[1])[axis];
   need(rows.length===(axis==='X'?3:4),'BEAM_SET');
   for(const d of rows){
    near(d.stirrups.diameter*1000,9.53);near(d.stirrups.spacing*1000,check.s);
    need(d.bars.length===10,'BEAM_BARS');
    for(const [i,j]of [0,1,8,9,2,3,4,5,6,7].entries()){
     near(1000*d.bars[i].y,plan[j].y);near(1000*d.bars[i].z,plan[j].z);
     near(1000*d.bars[i].diameter,plan[j].diameter);
    }
   }
   // Odd numbers of sets terminate in the starting phase. Continue
   // alternation across the middle panel along each two-span Y line.
   const ids=rows.map(d=>d.memberId),phase={};
   for(const id of ids){
    const m=model.members.find(t=>t.id===id);
    phase[id]=0;
    if(axis==='Y'){
     const left=ids.map(k=>model.members.find(t=>t.id===k)).find(a=>a.n2===m.n1);
     phase[id]=left?check.n%2:0;
     need(m.n1.slice(-1)===(left?'1':'0')&&m.n2.slice(-1)===(left?'2':'1'),'CONTINUITY');
    }
   }
   beams.push({...check,ids,phase});
  }
 }
 for(const j of model.designDetails.connections.slice().sort((a,b)=>Number(a.nodeId[1])-Number(b.nodeId[1]))){
  const id=j.nodeId,key=id.slice(2),floor=Number(id[1]),col=j.columnMemberId;
  const d=details.find(t=>t.memberId===col),node=model.nodes.find(t=>t.id===id);
  need(node&&d&&d.bars.length===16&&j.jointCover===.04,'PANEL_GEOMETRY');
  for(const [i,t]of d.bars.entries()){
   near(1000*t.y,cols[i].y);near(1000*t.z,cols[i].z);near(1000*t.diameter,25.4);
  }
  near(1000*d.stirrups.diameter,22.2);near(1000*d.stirrups.spacing,104);
  const h=1000*j.jointPanelHeight,base=1000*node.z-h/2;
  const root=roots.get(key)??{key,end:0,tiers:[]};
  const shaft=columnSchedule38(floor,base-root.end);
  const push=(name,pos)=>{
   const last=root.tiers.at(-1);
   if(last){
    const pitch=pos-last.pos,lower=adjacent(pitch);
    const boundary=last.name!==name;
    need(pitch<=limit+1e-8&&area(pitch)<=774.2&&lower>=clear38,'PITCH');
    if(boundary)interfaces.push({from:last.name,to:name,pitch,lower});
    if(name===col||boundary)need(pitch<=104+1e-8,'SHAFT_PITCH');
    pitches.push({pitch,lower});
   }
   root.tiers.push({name,pos});
  };
  if(floor===1)for(const v of footingLevels38.slice().reverse())push('F-N0'+key,-v);
  for(const x of shaft.levels)push(col,root.end+x);
  columns.push({id:col,floor,base:root.end,length:base-root.end,...shaft});
  const above=floor===3?h:columnSchedule38(floor+1,3000-h/2-dims38[floor][1]/2).start;
  const panel=checkPanel(model,j,g,shaft.end-half,above-half);
  need(panel.areasValid&&panel.pitch/2>half&&max(shaft.start,shaft.end)<=shaft.s/2,'EXTENTS');
  for(const x of panel.H)push(id,base+x);
  if(floor===3){
   // The roof column projects 60 mm above the highest beam. Its flat
   // D25 ends may not stop below a raised closure at the last tier.
   const top=1000*(node.z+d.endExtension),tip=top-d.endSetbackEnd*1000;
   const highest=base+panel.H.at(-1)+half;
   near(top,10080);near(top-base-h,60);near(top-tip,40);
   need(tip>=highest&&top-highest>=40,'ROOF_EXTENSION');
   roof.push({id,top,tip,highest,barCover:top-tip,hoopCover:top-highest});
  }
  panels.push(panel);root.end=base+h;
  roots.set(key,root);
 }
 const tiers=[...roots.values()].flatMap(r=>r.tiers);
 const count=panels.reduce((s,t)=>s+t.count,0);
 const links=interfaces.filter(t=>!t.from.startsWith('F-'));
 need(roots.size===6&&roof.length===6&&tiers.length===594&&columns.length===18&&panels.length===18&&links.length===30&&
  interfaces.length===36&&count===7560&&pitches.length===588,'JOINT_INVENTORY');
 const witness=panels.flatMap(p=>p.layers.map(l=>({...l,node:p.id}))).sort((a,b)=>a.low-b.low)[0];
 const adjacentMin=min(...pitches.map(t=>t.lower)),boundaryMin=min(...links.map(t=>t.lower));
 const other=min(...support.check.map(t=>t.minOther));
 const baseClear=min(other,same,adjacentMin);
 for(const p of panels){
  p.minimum=min(p.minBars,p.beamGap,p.endGap,baseClear);
  p.aggregate=aggregate38(p.minimum);
 }
 const minimum=min(...panels.map(p=>p.minimum)),main=aggregate38(minimum);
 const schedule=stableHash([C38,columns.map(c=>[c.id,c.levels]),panels.map(p=>[p.id,p.H,p.X,p.Y]),
  beams.map(t=>[t.ids,t.n,t.s,t.offset,t.phase]),footingLevels38,...g.hoops.map(p=>p.points.map(v=>v.map(x=>Math.round(x*1e5))))]);
 need(main.status==='OK'&&frameHash(model)===C38,'ASSEMBLY');
 return {source:C38,schedule,panels,columns,interfaces,beams,roof,count,levels:tiers.length,
  hoopLengths:g.hoops.map(t=>t.centerlineLength),support,hx,limit,half,cover,same,other,adjacentMin,boundaryMin,
  main,witness,atOne:aggregate38(minimum,G38,1),at25:aggregate38(minimum,25),
  minBars:min(...panels.map(p=>p.minBars)),minBeamHoop:witness.low,
  topologicalCredit:false,qualification:'REVIEW_REQUIRED',...blocked37};
}
