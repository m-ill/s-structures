import {checkPileGroup} from './pile.js';
import {combinations} from './loads.js';

// A cap schedule lists types, not element IDs. Match only a unique marked
// pair with the same orientation, footprint, load point and pile group.
// Material grade affects strength but does not enter this rigid-body study.
const near=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=1e-6;
const point=(a,b)=>a&&b&&near(a.x,b.x)&&near(a.y,b.y);
const size=(a,b)=>a&&b&&near(a.width,b.width)&&near(a.length,b.length);
function sameLayout(a,b) {
  if(!size(a,b)||!near(a.depth,b.depth)||!near(a.diameter,b.diameter)||
    !size(a.column,b.column)||!point(a.column,b.column)||!a.piles?.length||a.piles.length!==b.piles?.length)return false;
  const left=[...b.piles];
  for(const p of a.piles) {
    const i=left.findIndex(q=>point(p,q)&&near(p.k??1,q.k??1));
    if(i<0)return false;
    left.splice(i,1);
  }
  return !left.length;
}

// Recompute maxima after each substitution. The governing pile can move.
// This telescopes exactly even if one or both moment signs change.
export function capStudy(g,v) {
  const refs=g.piles.references;
  if(!refs?.length)return [];
  const cols=new Map(g.layout.levels.flatMap(l=>l.columns).map(c=>[c.id,c]));
  const found=new Map(v.foundations.rows.map(r=>[r.id,r]));
  const rows=[];
  for(const cap of g.piles.caps){
    const p=found.get(cap.id)?.cases.service;
    const column=cols.get(cap.columnId);
    if(!column||!cap.mark||!p?.input||!Number.isFinite(p.max))continue;
    const keys=[column.mark,column.calc].filter(Boolean).map(m=>cap.mark+'-'+m);
    const matches=refs.filter(q=>keys.includes(q.mark)&&sameLayout(cap.spec,q.spec));
    if(matches.length!==1)continue;
    const [q]=matches,load=q.service,printed=q.printed?.compression?.demand;
    if(load?.purpose!=='service'||!Number.isFinite(printed))continue;
    const original=checkPileGroup(q.spec,load);
    const current={purpose:'service',selfWeightFactor:combinations.service.E};
    const w=checkPileGroup(cap.spec,{...current,N:load.N,Mx:load.Mx,My:load.My});
    const n=checkPileGroup(cap.spec,{...current,N:p.input.N,Mx:load.Mx,My:load.My});
    const full=checkPileGroup(cap.spec,{...current,...p.input});
    if(![original.max,w.max,n.max,full.max].every(Number.isFinite)||!near(full.max,p.max))continue;
    rows.push({id:cap.id,mark:q.mark,page:q.page,bySchedule:cap.mark+'-'+column.mark!==q.mark,
      originalN:load.N,N:p.input.N,printed,original:original.max,computed:p.max,
      residual:original.max-printed,weight:w.max-original.max,axial:n.max-w.max,
      moments:p.max-n.max,delta:p.max-printed});
  }
  return rows;
}

// Use exactly the same nonzero D+L observations for all three models.
// Points with no elastic solution stay visible in the full table only.
const med=a=>{
  const values=a.filter(Number.isFinite).map(Math.abs).sort((a,b)=>a-b),n=values.length;
  return n?(values[(n-1)>>1]+values[n>>1])/2:null;
};
const ratio=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&y!==0?(x-y)/y:null;
const response=s=>{
  const p=s?.passes?.at(-1);
  if(!(s?.passes?.length>=2))return;
  const a=p.rows?.find(z=>z.ratio===1)??(p.rows?.length===1&&p.rows[0].ratio==null?p.rows[0]:null);
  return a?.combos?.service?.reactions;
};
export function spatialStudy(g,v) {
  const mats=new Set(g.piles.mats.map(m=>m.id));
  const caps=new Set(g.piles.caps.map(m=>m.id));
  const samples=[],groups=new Map();
  for(const r of v.foundations.rows){
    if(!r.comparisons?.length)continue;
    const kind=mats.has(r.id)?'mat':caps.has(r.id)?'cap':'other';
    const point=response(r.plate),face=response(r.spread);
    const ids=new Map(r.cases.service.piles.map((p,i)=>[r.id+'.pile'+(i+1),i]));
    for(const c of r.comparisons) {
      const i=ids.get(c.id),p=r.cases.service.piles[i];
      const same=p?.reference?.combination==='D+L'&&p.reference.printed===c.printed&&near(p.reaction,c.computed);
      const a=same?point?.[i]:null,b=same?face?.[i]:null;
      const row={...c,kind,foundation:r.id,point:a,face:b,rigidRatio:ratio(c.computed,c.printed),
        pointRatio:ratio(a,c.printed),faceRatio:ratio(b,c.printed)};
      samples.push(row);
      if(!groups.has(r.id))groups.set(r.id,[]);
      groups.get(r.id).push(row);
    }
  }
  const stats=(id,rows)=>{
    const solid=rows.filter(r=>Number.isFinite(r.rigidRatio));
    const both=solid.filter(r=>Number.isFinite(r.pointRatio)&&Number.isFinite(r.faceRatio));
    return {id,count:rows.length,n:solid.length,rigid:med(solid.map(x=>x.rigidRatio)),
      common:both.length,same:med(both.map(x=>x.rigidRatio)),point:med(both.map(x=>x.pointRatio)),
      face:med(both.map(x=>x.faceRatio))};
  };
  const parts=[['cap','파일캡 계'],['mat','매트 계'],['other','기타 계']]
    .map(([id,label])=>stats(label,samples.filter(r=>r.kind===id))).filter(x=>x.count);
  return {samples,parts,summary:[...groups].map(([id,rows])=>stats(id,rows))};
}
