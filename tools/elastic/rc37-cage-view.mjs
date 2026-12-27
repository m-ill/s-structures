// Build a portable viewer directly from the checked J37 centre lines.
// This path is intentionally separate from analysis, the Book and fabrication.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Script} from 'node:vm';
const mod=id=>import(pathToFileURL(resolve('src/design/rc31',id+'.js')));
const {trial37}=await mod('rc37Model');
const {jointDetails37,assertDetail37}=await mod('rc37Joints');
const {panelPaths36}=await mod('rc36TiePanels');
const {detailCages}=await mod('rc34DetailCage');
const {frameHash}=await mod('analysis');
const args=process.argv.slice(2);
assert(args[0]==='--check'&&(args.length===1||args.length===3&&args[1]==='--output'&&/\.html$/i.test(args[2])),
 'Use --check [--output NEW_FILE.html]');
const equal=(a,b)=>assert(Math.abs(a-b)<1e-7,[a,b].join(' vs '));
const m=trial37(),schedule=jointDetails37();
assertDetail37(schedule);
const {source,schedule:hash,summary,proof,panels}=schedule;
assert.equal(source,frameHash(m));
assert.equal(source,'ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69');
assert.equal(hash,'66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6');
for(const k of ['fabricationApproved','designTransferAllowed','appliedToModel'])assert.equal(schedule[k],false);
assert.equal(schedule.creditedShearLegs,0);
assert.equal(summary.crossings.screen.status,'NG');
assert.equal(summary.crossings.screen.panelsBelow,18);
assert.equal(summary.crossings.screen.compactionWaiver,false);
equal(summary.crossings.sameLevelMm,18.5);
equal(summary.crossings.screen.thresholdMm,80/3);
assert.equal(panels.length,18);
const col=id=>m.designDetails.reinforcement.find(d=>d.memberId===id);
const bar=col('C100');
const {p,detail}=detailCages({bodyFactor:3})(bar,
 {B:.675,H:.675,length:.81,count:12,offsets:bar.crossTiePlaneOffsets.map(Number)});
assert.equal(detail.status,'OK');
// All geometry has local coordinates [y, z, height above bottom of panel], mm.
// Round for display only, after the 3-D checks. Keep closure offsets and both hook phases.
const mm=x=>{assert(Number.isFinite(x));return Math.round(x*1e8)/1e5||0};
const convert=([x,y,z])=>[mm(y),mm(z),mm(x)];
const compare=(pts,drawn)=>{
 assert.equal(pts.length,drawn.length);
 pts.forEach(([y,z],i)=>{for(const [j,v] of [y,z].entries())assert(Math.abs(drawn[i][j]-v)<.05001)});
};
const h=p.outerHoop.closureGeometry;
equal(h.diameter*1000,12.7);
const outer=h.path.points.map(convert);
compare(outer,proof.plan.hoop);
const shift=outer.map(v=>v[2]);
// The 15.2 mm closure is measured at the two body tangencies.
// The sloping self-closing ends extend farther out of the datum plane.
equal(h.separation*1000,15.2);
equal(1000*(h.path.primitives[2].start[0]-h.path.primitives[8].end[0]),15.2);
assert(Math.max(...shift)>7.6&&Math.min(...shift)<-7.6);
assert(Math.max(...shift.map(Math.abs))<15.6);
const phases=proof.phases.map(({phase,paths})=>paths.map((path,i)=>{
 const {mark,barPair,offsetMm,hookAtFirst,hookAtSecond}=path;
 const piece=p.crossTies.pieces.find(t=>t.sourceIndexOffset===phase&&t.sourceMark===mark);
 assert.equal(mark,'CT'+(i+1));
 equal(piece.diameter*1000,12.7);
 equal(piece.planeOffset*1000,offsetMm);
 equal(offsetMm,i<3?15.6:-15.6);
 assert.deepEqual([hookAtFirst,hookAtSecond],phase?[90,135]:[135,90]);
 assert.equal(barPair,['2:7','3:8','4:9','11:12','13:14','15:16'][i]);
 const points=piece.points.map(q=>convert([piece.planeOffset,...q]));
 compare(points,proof.plan.phases[phase][i]);
 return {mark,name:piece.mark,barPair,hookAtFirst,hookAtSecond,offsetMm,points};
}));
const bars=bar.bars.map(t=>{equal(t.diameter*1000,19.1);return [mm(t.y),mm(t.z)]});
compare(bars,proof.plan.bars);
const joints=panels.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(t=>{
 const {id,lengthMm:H,positionsMm,firstPhase,column,requiredMm2,providedMm2,beamWitness:w}=t;
 const j=m.designDetails.connections.find(v=>v.nodeId===id);
 equal(j.jointPanelHeight*1000,H);
 const {beams}=panelPaths36(m,j,col(column));
 assert.equal(beams.length,22);
 assert.deepEqual(col(column).bars.map(b=>[mm(b.y),mm(b.z)]),bars);
 const paths=beams.map(b=>{
  const segments=b.segments.map(s=>s.map(([y,z,x])=>[mm(y),mm(z),mm(x+j.jointPanelHeight/2)]));
  assert(segments.every(s=>s.every(v=>v[2]>=0&&v[2]<=H)));
  return {id:b.id,db:mm(b.diameter),segments};
 });
 assert(paths.some(v=>v.id===w.bar));
 assert.equal(w.node,id);
 const levels=positionsMm.map(x=>Math.round(x*1e5)/1e5);
 equal(levels[w.level-1],w.stationMm);
 const phase=(firstPhase+w.level-1)%2;
 assert(w.mark==='outer-hoop'||phases[phase].some(q=>q.name===w.mark));
 equal(w.lowerMm,t.beamGapMm);
 assert(t.calculated==='OK'&&t.outerOnly==='NG'&&requiredMm2>253.4&&providedMm2===633.5);
 assert.equal(t.count,12);
 assert.equal(levels.length,12);
 assert(levels.every((v,i)=>v>15.6&&v<H-15.6&&(!i||v>levels[i-1])));
 assert(new Set(paths.map(v=>v.segments[0][0][2])).size===11);
 return {id,H,firstPhase,column,levels,requiredMm2,providedMm2,paths,w,beams:t.beams};
});
const model={source,hash,outer,phases,bars,joints,clearMm:summary.crossings.sameLevelMm,
 requiredClearMm:summary.crossings.screen.thresholdMm};
const template=(await readFile(new URL('rc37-cage-view.html',import.meta.url),'utf8')).replaceAll('\r\n','\n');
const slot='/*J37_DATA*/null';
assert.equal(template.split(slot).length,2);
const json=JSON.stringify(model).replaceAll('<','\\u003c');
assert.deepEqual(JSON.parse(json),model);
const html=template.replace(slot,()=>json);
const js=[...html.matchAll(/<script>([\s\S]+?)<\/script>/g)];
assert.equal(js.length,1);
new Script(js[0][1],{filename:'rc37-cage-view.html'});
assert(!/\s(?:src|href)\s*=|\b(?:fetch|eval|import|require)\s*\(/i.test(html));
const bytes=Buffer.byteLength(html);
assert(bytes<512*1024);
if(args[2])await writeFile(args[2],html,{flag:'wx'});
else{
 const published=(await readFile('docs/user-manual/rc37-joints.html','utf8')).replaceAll('\r\n','\n');
 assert(published===html,'Rebuild the J37 joint viewer from the checked model and schedule');
}
console.log('RC37 cage view',bytes,'bytes,',joints.length,'joints,',summary.panelLevels,'levels,',summary.beamPairs,'pairs',hash);
