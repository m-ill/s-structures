// Per-axis evidence for the 18 basic combinations. A beam references
// columns above and below each end in its own plane. Never infer a waiver.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {C39,trial39} from '../../src/design/rc39/model.js';
import {C40,trial40} from './rc40-model.mjs';
import {frame40} from './rc40-frame.mjs';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {frame35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';

export function scope40(model,source,divisions=8,ledger){
 const geom=effectiveLengths(frame35(model),sections35(model)),pairs=[];
 const byId=new Map(model.members.map(t=>[t.id,t]));
 assert(source===C39||source===C40);
 const evaluate=source===C40?frame40:frameScope;
 const result=evaluate(model,source,{divisions,extended:false,observe({rows,method,isBase,stories}){
  if(method!=='direct')return;
  assert(isBase);
  for(const r of rows.filter(v=>v.over)){
   const id=r.member,x=byId.get(id),col=id.startsWith('C');
   const axes=[...new Set(r.zones.map(z=>z.axis))].sort();
   if(!col)assert.deepEqual(axes,['Mz']);
   const group=geom.filter(t=>{
    if(col)return t.memberId===id&&axes.includes(t.axis);
    const c=byId.get(t.memberId);
    return t.direction===id[1]&&[x.n1,x.n2].some(n=>c.n1===n||c.n2===n);
   });
   assert.equal(group.length,col?axes.length:(id[2]==='3'?2:4));
   const links=group.map(t=>{
    const s=stories.find(a=>a.story===t.story&&a.direction===t.direction);
    const c=s.columns.find(a=>a.memberId===t.memberId);
    assert.equal(c.axis,t.axis);
    assert(c.braced.shortBraced&&s.overFive===0&&['BOTH','ENDS','NO_EXCITATION'].includes(s.route));
    if(s.Q!==null)assert(s.Q>=0&&s.Q<=.05&&s.edgeQ<=.05&&s.route==='BOTH');
    else assert(s.byQ===null&&s.route!=='BOTH');
    return {id:t.memberId,axis:t.axis,route:s.route,storyTiny:!!s.tiny,
     memberTiny:c.tiny.some(Boolean),short:t.shortUnbraced};
   });
   const route=links.some(t=>t.storyTiny)?'tiny':links.some(t=>t.route==='NO_EXCITATION')?'quiet':
    links.some(t=>t.route==='ENDS')?'ends':'both';
   pairs.push({id,combo:r.combo,col,axes,route,links});
  }
 }});
 const by=col=>{
  const a=pairs.filter(p=>p.col===col);
  const count=f=>a.filter(f).length;
  return {total:a.length,routes:['tiny','quiet','ends','both'].map(k=>count(p=>p.route===k)),
   axes:['My','Mz','My/Mz'].map(k=>count(p=>p.axes.join('/')===k)),
   memberTiny:count(p=>p.links.some(t=>t.memberTiny)),someShort:count(p=>p.links.some(t=>t.short)),
   allShort:count(p=>p.links.every(t=>t.short))};
 };
 assert.equal(new Set(pairs.map(p=>p.id+'/'+p.combo)).size,result.direct.basic.over);
 if(ledger)ledger.push(...result.direct.ledger);
 return {source,columns:by(true),beams:by(false),bracingVerified:false,waiverApplied:false,
  designTransferAllowed:false,sourceRowsReclassified:0,pairs};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let r,observed;
 for(const n of [4,8,16]){
  const before=[],after=[];
  const a=scope40(trial39(),C39,n,before),b=scope40(trial40(),C40,n,after);
  r??=b;
  if(n===8)observed=after;
  assert.deepEqual(b,r);
  assert.deepEqual(a,{...r,source:C39});
  assert.equal(before.length,702);
  assert.equal(before.filter(t=>t.over).length,686);
  assert.deepEqual(after,before);
  const panelOnly=after.filter(t=>t.over&&t.zones.some(z=>!z.overClear)&&
   !t.zones.some(z=>z.axis==='My'&&z.overClear)&&t.zones.some(z=>z.axis==='My'));
  assert.equal(after.filter(t=>t.clear).length,686);
  assert.equal(panelOnly.length,28);
  assert(panelOnly.every(t=>t.member[0]==='C'&&t.zones.some(z=>z.axis==='Mz'&&z.overClear)));
  assert.equal(panelOnly.filter(t=>['C101','C111'].includes(t.member)&&
   /^(MAX|MIN)-WY-[NP]$/.test(t.combo)).length,8);
 }
 const {pairs,...summary}=r;
 assert.deepEqual(r.columns,{total:308,routes:[60,168,48,32],axes:[32,88,188],memberTiny:0,someShort:8,allShort:0});
 assert.deepEqual(r.beams,{total:378,routes:[60,90,60,168],axes:[0,378,0],memberTiny:60,someShort:72,allShort:0});
 for(const p of pairs.filter(p=>p.links.some(t=>t.short))){
  const a=p.links.filter(t=>t.short);
  assert(a.length===1&&a[0].axis==='My'&&['C101','C111'].includes(a[0].id));
  if(p.col)assert(p.axes.length===2&&/^(MAX|MIN)-WY-[NP]$/.test(p.combo));
  else assert(/^BY1[01][01]$/.test(p.id)&&p.links.length===4);
 }
 // A nonzero witness prevents cancellation at a zero crossing from
 // falsely explaining away an entire interval. Restrict to clear spans.
 const ledger=observed.map(t=>{
  const inside=t.zones.filter(z=>z.overClear&&z.witness&&z.witness.x>t.lo&&z.witness.x<t.hi);
  const z=inside.sort((a,b)=>b.witness.excess-a.witness.excess)[0];
  const w=z?.witness;
  if(w)assert(Math.abs(w.first)>1e-9&&Math.abs(w.second)>1.4*Math.abs(w.first));
  return {member:t.member,combo:t.combo,over:t.over,clear:t.clear,intervals:t.zones.length,
   witness:w?{axis:z.axis,start:z.start,end:z.end,...w}:null};
 });
 const finite=ledger.filter(r=>r.witness);
 assert.equal(finite.length,686);
 assert(ledger.every(r=>Boolean(r.witness)===r.over));
 console.log(JSON.stringify(process.argv.includes('--rows')?{...r,ledger,finite:finite.length}:summary));
}
