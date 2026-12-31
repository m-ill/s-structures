import {getRebarProductCatalog,REBAR_CATALOG_ID} from '../../materials/rebarProductCatalog.js';
import {memberAxes} from '../../core/memberAxes.js';
import {requiresOffsetAwareDesign} from '../../core/memberDesignGeometry.js';
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {parseBarLayerGroups} from '../../metadata/barLayerGroups.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';

export function requireChange(condition,code,memberId,detailId) {
  if(!condition)throw Object.assign(new Error([code,memberId,detailId].filter(Boolean).join(' ')),
    {code,memberId,detailId});
}
export const issue=(code,memberId,message,detailId)=>({code,memberId,message,...(detailId?{detailId}:{})});
export const byMember=(details,id)=>details.filter(r=>r.memberId===id).sort((a,b)=>a.start-b.start);
export const coordinates=({B,H})=>({B:B/1000,H:H/1000});
const close=(a,b)=>Math.abs(a-b)<1e-9;

// IDs here and in the fabrication inputs are one-based. A face includes
// both corners. Side rows contain only the intervening bars.
export function faceLayout(d,role,section) {
  const groups=parseBarLayerGroups(d.barLayerGroups,d.bars);
  const check=condition=>requireChange(condition,'PROJECT_BAR_FACE_MAPPING_REQUIRED',d.memberId,d.id);
  const {bars}=d,indices=bars.map((_,i)=>i+1);
  const on=fn=>indices.filter(i=>fn(bars[i-1]));
  const order=(ids,axis)=>[...ids].sort((a,b)=>bars[a-1][axis]-bars[b-1][axis]);
  let bottom,top,left,right;
  if(groups) {
    check(groups.every(g=>!g.level||g.level===1));
    const lookup=name=>groups.find(g=>g.name===name)?.indices??[];
    [bottom,top,left,right]=['bottom-1','top-1','side-left','side-right'].map(lookup);
  } else {
    // Rounded hoop corners need not lie on the row of intermediate
    // column bars. Determine faces from the bend rectangle in metres.
    const spatial=role==='column'&&d.tieBendInsideRadius>0&&d.stirrups;
    const inset=spatial?d.cover+d.stirrups.diameter+d.tieBendInsideRadius:null;
    const cy=section.H/2000-inset,cz=section.B/2000-inset;
    const low=Math.min(...bars.map(b=>b.y)),high=Math.max(...bars.map(b=>b.y));
    bottom=on(b=>spatial?b.y<=-cy:close(b.y,low));
    top=on(b=>spatial?b.y>=cy:close(b.y,high));
    const middle=indices.filter(i=>!bottom.includes(i)&&!top.includes(i));
    left=middle.filter(i=>bars[i-1].z<0);
    right=middle.filter(i=>bars[i-1].z>0);
    if(spatial) {
      check(cy>0&&cz>0&&middle.every(i=>Math.abs(bars[i-1].z)>=cz));
      for(const face of [bottom,top])for(const sign of [-1,1])
        check(face.filter(i=>sign*bars[i-1].z>=cz).length===1);
    } else {
      // Do not invent side-bar identities for an unlabelled second layer.
      const z0=Math.min(...bottom.concat(top).map(i=>bars[i-1].z));
      const z1=Math.max(...bottom.concat(top).map(i=>bars[i-1].z));
      check(left.every(i=>close(bars[i-1].z,z0))&&right.every(i=>close(bars[i-1].z,z1)));
    }
  }
  check(bottom.length>=2&&top.length>=2&&bottom.length+top.length+left.length+right.length===bars.length);
  check(bottom.every(i=>bars[i-1].y<0)&&top.every(i=>bars[i-1].y>0));
  if(role==='column')check(bottom.length===top.length&&left.length===right.length);
  return {bottom:order(bottom,'z'),top:order(top,'z'),left:order(left,'y'),right:order(right,'y')};
}

function barOptions(model,details,role,faces) {
  const first=faces[0];
  const labels=new Set(details.flatMap(d=>d.bars.map(b=>b.designation)));
  const size=Number([...labels][0]?.slice(1));
  const barSize=labels.size===1&&Number.isInteger(size)?size:null;
  // Retain existing grade, cover, straight ends, support and tie inputs.
  // Stock batches, hook geometry and explicit splice offsets are size-specific.
  const compatible=details.every(d=>d.barCatalogId===REBAR_CATALOG_ID&&!d.barBatch&&d.lapRequired===false&&
      d.startFabricationShape==='straight'&&d.endFabricationShape==='straight'&&d.tieClosure==='standard-135'&&
      d.stirrups&&d.tieBendInsideRadius&&d.reinforcementForm==='single-deformed'&&
      (role==='column'||d.barLayerGroups)&&!d.torsionLongitudinalFraction)&&
    !latestDetails(model,'splices').some(s=>s.memberId===details[0].memberId);
  const possible=compatible?getRebarProductCatalog().products
    .filter(p=>p.diameterMm<=34.9&&details.every(d=>p.diameterMm/2000<=d.tieBendInsideRadius))
    .map(p=>Number(p.designation.slice(1))):[];
  const sideLabels=new Set();
  const hasSides=role==='beam'&&details.every(d=>{
    const zones=parseBarLayerGroups(d.barLayerGroups,d.bars)?.filter(g=>g.face==='side')??[];
    for(const g of zones)for(const i of g.indices)sideLabels.add(d.bars[i-1].designation);
    return zones.length===2&&zones[0].indices.length===zones[1].indices.length;
  });
  const side=Number([...sideLabels][0]?.slice(1));
  const sideBarSize=hasSides&&sideLabels.size===1&&Number.isInteger(side)?side:null;
  const sideBarSizes=sideBarSize?possible:[];
  const main=new Set(details.flatMap((d,i)=>[...faces[i].top,...faces[i].bottom].map(k=>d.bars[k-1].designation)));
  const mainMm=Number([...main][0]?.slice(1));
  const mainBarSize=sideBarSize&&main.size===1&&Number.isInteger(mainMm)?mainMm:null;
  const barSizes=(barSize||mainBarSize)&&first.bottom.length===first.top.length&&first.left.length===first.right.length&&
    [first.top.length,first.left.length+2].every(n=>n<=12)?possible:[];
  const separateMainEditable=!barSize&&barSizes.includes(mainBarSize)&&barSizes.length>1&&possible.includes(sideBarSize);
  return {barSize,barSizeEditable:barSizes.includes(barSize)&&barSizes.length>1,barSizes,
    mainBarSize,separateMainEditable,sideBarSize,sideBarSizeEditable:sideBarSizes.includes(sideBarSize)&&sideBarSizes.length>1,sideBarSizes};
}

function memberTarget(model,member,nodes,details) {
  const {id:memberId}=member;
  const a=nodes.get(member.n1),b=nodes.get(member.n2);
  const axes=a&&b?memberAxes(a,b,member.localAxis):null;
  const role=axes&&close(Math.abs(axes.x[2]),1)?'column':'beam';
  const section=resolveSectionRecord(model,member.secId);
  const B=section?.params?.B??null,H=section?.params?.H??B;
  const row={memberId,role,B,H,topCount:null,bottomCount:null,yCount:null,zCount:null,
    regionCount:details.length,eligible:false,reason:null,barSize:null,barSizeEditable:false,barSizes:[],
    sideBarSize:null,sideBarSizeEditable:false,sideBarSizes:[]};
  const no=reason=>({...row,reason});
  if(member.type!=='frame'||member.taper||requiresOffsetAwareDesign(member)
    ||!['RECT','SQUARE'].includes(section?.shape)||!axes||!(axes.L>0)
    ||(role==='column'?!close(axes.x[0],0)||!close(axes.x[1],0):!close(axes.x[2],0)||!close(axes.y[2],1)))
    return no('PROJECT_PRISMATIC_RC_AXIS_REQUIRED');
  if(!details.length)return no('PROJECT_EXISTING_REINFORCEMENT_REQUIRED');
  if(details.some(d=>d.locked))return no('DETAIL_LOCKED');
  if(details.length>32||details.at(-1).end!==1||details.some((d,i)=>
    d.start!==(i?details[i-1].end:0)||!d.bars?.length||
    d.memberRole!==(role==='column'?'compression-member':'flexural-member')))
    return no('PROJECT_REINFORCEMENT_REGIONS_REQUIRED');
  let faces;
  try {faces=details.map(d=>faceLayout(d,role,row));}
  catch(error){return no(error.code??'PROJECT_BAR_FACE_MAPPING_REQUIRED');}
  const first=faces[0];
  if(role==='column')Object.assign(row,{yCount:first.top.length,zCount:first.left.length+2});
  else Object.assign(row,{topCount:first.top.length,bottomCount:first.bottom.length});
  if(faces.some(g=>['top','bottom',...(role==='column'?['left']:[])].some(k=>g[k].length!==first[k].length)))
    return {...no('PROJECT_DISTINCT_REGION_COUNTS'),topCount:null,bottomCount:null,yCount:null,zCount:null};
  return {...row,eligible:true,...barOptions(model,details,role,faces)};
}

export function projectChangeTargets(model) {
  const nodes=new Map(model.nodes.map(n=>[n.id,n]));
  const rows=latestDetails(model,'reinforcement'),members=new Map();
  for(const row of rows) {
    if(!members.has(row.memberId))members.set(row.memberId,[]);
    members.get(row.memberId).push(row);
  }
  return model.members.filter(m=>resolveMaterialRecord(model,m.matId)?.kind==='concrete')
    .map(m=>memberTarget(model,m,nodes,(members.get(m.id)??[]).sort((a,b)=>a.start-b.start)));
}

export function projectFoundationTargets(model) {
  return latestDetails(model,'foundations').map(f=>{
    const {bottomB, bottomL}=f.reinforcement??{};
    const reason=f.locked?'DETAIL_LOCKED':f.foundationType!=='isolated'||!bottomB||!bottomL?
      'PROJECT_EXISTING_BOTTOM_GRID_REQUIRED':null;
    return {foundationId:f.id,nodeId:f.nodeId,eligible:!reason,reason,
      bottomSpacingB:bottomB?bottomB.spacing*1000:null,bottomSpacingL:bottomL?bottomL.spacing*1000:null};
  });
}
