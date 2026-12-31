import {originalPrecast} from './details.js';
import {precastCatalog} from './precast.js'
import {plateCatalog} from './plate.js'
import {rcReferences} from './rc.js'
import {comparePileCase} from './pile.js'
import {checkGarageWall} from './wall.js'
import {compareGroundTable} from './pileGround.js';
import {comparePileMatTable} from './pileMatTable.js'

export function garageReferences(g,cache=new Map()) {
  const sets={
    beamColumn:rcReferences(g.rc,cache),
    precast:precastCatalog(originalPrecast(g.precast)),
    slab:plateCatalog(g.plates),
    cap:g.piles.references.map(comparePileCase),
    mat:(g.piles.matTables??[]).map(comparePileMatTable),
    wall:g.walls.references.map(q=>checkGarageWall(q)),
    ground:g.piles.ground?.table?[compareGroundTable(g.piles.ground.table)]:[]
  };
  const rows=[], summary=[];
  for (const [family,set] of Object.entries(sets)) {
    const stats={family,forms:set.length,printed:0,duplicate:0,fitted:0,matched:0,method:0,resolution:0,different:0,missing:0};
    summary.push(stats);
    for (const {id,mark,page,kind,source,comparisons,status,forces,position,holds,overturning,checks,capacity} of set) {
      for (const c of comparisons) {
        stats.printed++;
        const group=(source?.duplicateOf||c.basis==='repeat-layout')&&c.match?'duplicate':c.basis==='coefficient-fit'?'fitted':
          c.match&&c.basis==='circular-area-envelope'?'method':c.match?'matched':c.worksheet?.match?'method':c.withinResolution?'resolution':c.computed==null?'missing':'different';
        c.group=group;
        stats[group]++;
      }
      const limits=family==='wall'&&kind==='sorting'&&capacity?.horizontalMinimum?
        {threshold:capacity.horizontalMinimum.threshold,
          checks:checks.filter(c=>['horizontal-shear-minimum','vertical-shear-minimum'].includes(c.id))}:undefined;
      rows.push({family,id,mark,page,kind,source,status,position,comparisons,holds,overturning,limits,
        forces:family==='precast'&&kind==='beam'?beamForces(forces):undefined});
    }
  }
  return {rows,summary,companions:comparableSchedules(g.rc)};
}

const beamKeys=['negativeKNm','positiveKNm','shearKN'];
const beamForces=f=>Object.fromEntries(beamKeys.map(k=>[k,f[k]]));
const columnKeys=['compressionKN','mxKNm','myKNm','shearXKN','shearYKN'];

function columnComparison(q,mat,details,group) {
  const rows=[];
  let orient=false,wrongSection=0,wrongHeight=0;
  for (const d of details) for (const x of group(mat,'column',d.id)) {
    const matches=q.widthMm===d.widthMm&&q.depthMm===d.depthMm;
    const turn=!matches&&q.widthMm===d.depthMm&&q.depthMm===d.widthMm;
    if (!turn&&!matches) {wrongSection++;continue;}
    const set=x.actions.filter(a=>['strength','dead'].includes(a.combo)&&Math.abs(a.spanM-q.spanM)<.001);
    if (!set.length) {wrongHeight++;continue;}
    if (turn)orient=true;
    for (const a of set) {
      const v=turn?{...a,mxKNm:a.myKNm,myKNm:-a.mxKNm,shearXKN:a.shearYKN,shearYKN:a.shearXKN}:a;
      const z=a.ratios??{};
      rows.push({id:x.id,value:v,pm:Math.max(z.pm??-1,z.axial??-1),
        shearXKN:turn?z.shearY:z.shearX,shearYKN:turn?z.shearX:z.shearY});
    }
  }
  // Use the controlling interaction tuple for P and both moments together.
  // Each shear direction carries its own concurrent axial force. These three
  // cases cannot be combined, nor can we compare a magnified design moment
  // to a first-order force where the unmagnified action was printed.
  const peak=key=>rows.reduce((a,b)=>b[key]>=0&&(!a||b[key]>a[key])?b:a,null);
  const pm=peak('pm'),input={...q.reference};
  if (q.inputMoments) [input.mxKNm,input.myKNm]=q.inputMoments;
  const groupRow=demand(q.id,'column',q.mark,q.page,mat,[],input);
  groupRow.count=new Set(rows.map(v=>v.id)).size;
  Object.assign(groupRow,{orient,wrongSection,wrongHeight,momentSource:q.inputMoments?'input':'worksheet'});
  for (const r of groupRow.fields) {
    const shear=r.key.startsWith('shear'),pick=shear?peak(r.key):pm;
    if (!pick)continue;
    const a=pick.value,x=r.key==='compressionKN'?a[r.key]:Math.abs(a[r.key]);
    Object.assign(r,{computed:x,delta:x-r.reference,relative:r.reference>0?x/r.reference-1:null,
      member:pick.id,combo:a.combo,side:a.side,ratio:pick[shear?r.key:'pm']});
    if(shear) {r.concurrent=a.compressionKN;r.printedAxial=input[r.key.replace('shear','compression')];}
  }
  return groupRow;
}
function demand(id,kind,mark,page,position,rows,reference) {
  const fields=[];
  for (const key of kind==='column'?columnKeys:beamKeys) {
    if (!Number.isFinite(reference?.[key])) continue;
    const size=n=>key==='compressionKN'?n:Math.abs(n);
    const p=size(reference[key]);
    const values=rows.filter(x=>Number.isFinite(x.value[key]));
    const high=values.reduce((a,b)=>!a||size(b.value[key])>size(a.value[key])?b:a,null);
    const v=high&&size(high.value[key]);
    fields.push({key,reference:p,computed:v,delta:v!=null?v-p:null,
      relative:v!=null&&p>0?v/p-1:null,member:high?.id,combo:high?.value.combo,side:high?.value.side});
  }
  return {id,kind,mark,position,page,count:new Set(rows.map(v=>v.id)).size,fields};
}

// A second schedule can have the same geometry, grades and bars, yet
// represent a different span or step. Require an explicit source link
// and compare every station of the original schedule and worksheet.
// A redesign does not change the original mapping or its status.
export function comparableSchedules(rc) {
  const links=[];
  const same=(a,b)=>['widthMm','depthMm','fc','fy','fys'].every(k=>a[k]===b[k]&&Number.isFinite(a[k]));
  const steel=(b,p)=>JSON.stringify([...['top','bottom'].map(k=>[p[k]?.bar,p[k]?.layers,p[k]?.centerMm??b.centerMm]),
    p.tie?.legs,p.tie?.bar,p.tie?.spacingMm]);
  const at=page=>Number.isInteger(page)&&page>0;
  for (const {id,reference,source} of rc.companions??[]) {
    const a=rc.beams.find(r=>r.id===id),b=rc.beams.find(r=>r.id===reference);
    const cases=rc.beamCases.filter(q=>q.mark===b?.mark);
    if(!a||!b||a===b||!same(a,b)||!at(a.page)||!at(b.page)||!source||!cases.length||
        cases.length!==a.stations.length||a.stations.length!==b.stations.length)continue;
    const matches=a.stations.every((p,i)=>{
      const s=b.stations[i],q=cases.find(x=>x.position===p.name);
      return q&&p.name===s.name&&same(q,b)&&at(q.page)&&p.page===q.page&&s.page===q.page&&
        s.closed===p.closed&&steel(a,p)===steel(b,s)&&steel(b,s)===steel(q,q);
    });
    if (matches)links.push({id,reference,source,mark:a.mark,worksheet:b.mark,page:a.page,original:b.page,
      widthMm:b.widthMm,depthMm:b.depthMm,adopted:false});
  }
  return links;
}

function separateComparisons(g,refs,group) {
  const study=[];
  for(const link of refs.companions??[]) {
    for(const q of g.rc.beamCases.filter(r=>r.mark===link.worksheet)) {
      const rows=group('RC','beam',link.id).filter(x=>x.width===link.widthMm&&x.depth===link.depthMm)
        .flatMap(m=>m.actions.stations.filter(s=>s.name===q.position).map(value=>({id:m.id,value})));
      if (rows.length)study.push({...demand(q.id,'beam',q.mark,q.page,q.position,rows,q),link});
    }
  }
  return study;
}

// A table mark is not an analysis element ID. Beams use station envelopes.
// Do not combine independent shear, axial and moment peaks into design loads.
export function demandComparison(g,refs,members,foundations) {
  const index=new Map();
  for (const m of members) if (m.detail) {
    const key=m.material+'|'+m.kind+'|'+m.detail;
    if (!index.has(key)) index.set(key,[]);
    index.get(key).push(m);
  }
  const result=[];
  const group=(m,k,id)=>index.get(m+'|'+k+'|'+id)??[];
  for (const q of g.rc.beamCases) {
    const details=g.rc.beams.filter(b=>(b.mark??b.id)===q.mark);
    const candidates=details.flatMap(b=>group('RC','beam',b.id));
    const fit=candidates.filter(m=>m.width===q.widthMm&&m.depth===q.depthMm);
    const rows=fit.flatMap(m=>m.actions.stations
      .filter(s=>s.name===q.position).map(value=>({id:m.id,value})));
    const row=demand(q.id,'beam',q.mark,q.page,q.position,rows,q);
    row.wrongSection=candidates.length-fit.length;
    result.push(row);
  }
  for (const q of refs.rows) if (q.forces) {
    const rows=group('PC','beam',q.id).map(m=>({id:m.id,value:m.actions}));
    result.push(demand(q.id,'beam',q.mark,q.page,'PC',rows,q.forces));
  }
  for (const [mat,cases] of [['RC',g.rc.columnCases],['PC',g.precast.columns]]) for (const q of cases) {
    if (!q.reference) continue;
    const details=mat==='RC'?g.rc.columns.filter(d=>d.sheet===q.id):[q];
    result.push(columnComparison(q,mat,details,group));
  }
  const spatial=foundations.rows.flatMap(r=>r.comparisons??[]);
  const summary={};
  for (const [name,fields] of [['beam',result.filter(r=>r.kind==='beam').flatMap(r=>r.fields)],
    ['column',result.filter(r=>r.kind==='column').flatMap(r=>r.fields)],['pile',spatial]]) {
    const a=fields.filter(c=>Number.isFinite(c.delta));
    const v=a.map(c=>c.relative??(c.printed>0?c.delta/c.printed:null)).filter(Number.isFinite);
    const sorted=v.map(Math.abs).sort((x,y)=>x-y),n=sorted.length;
    summary[name]={total:fields.length,located:a.length,relativeCount:n,
      medianAbs:n?(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2:null,
      high:v.filter(v=>v>0).length,low:v.filter(v=>v<0).length};
  }
  return {groups:result,summary,companions:separateComparisons(g,refs,group)};
}
