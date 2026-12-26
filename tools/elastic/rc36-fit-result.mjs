// Reduce the independent replay logs to one small, machine-readable review.
// Pass the directory containing the JSON stdout of the six checks. Full
// solver files, a browser session and private site files are never read.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {fitHash,fitSchedule,fitCounts,sourceHash} from './rc36-fit-model.mjs';

const eq=assert.deepStrictEqual;
const hash=b=>createHash('sha256').update(b).digest('hex');
const bytes=name=>readFileSync(new URL('../../verification/evidence/rc36/'+name,import.meta.url));
const parse=b=>JSON.parse(b.toString('utf8'));
const pick=(o,keys)=>Object.fromEntries(keys.map(k=>{assert.ok(Object.hasOwn(o,k),k);return [k,o[k]];}));
const checks=['trace','beam-stagger','alt3-transition','fit-strength','fit-gap','extra-hoops','fit-limits','alt4'];
const [mode,folder,file,...extra]=process.argv.slice(2);
assert.ok(folder&&!extra.length&&(mode==='--check'&&!file||mode==='--export'&&file),
 '--check LOG_DIRECTORY | --export LOG_DIRECTORY NEW_JSON');
const [trace,beam,columns,run,gap,more,limits,alt4]=checks.map(name=>{
 const r=parse(readFileSync(join(folder,name+'.json')));
 eq(r.designTransferAllowed,false);
 return r;
});
eq(hash(bytes('trace-692.csv')),trace.sha256);
const data=bytes('fit-external.json');
eq(hash(data),'7f1c947319bad2597752bc14557d5d67b93c552f099aef398f59fa4904615c8c');
const ext=parse(data);
eq([ext.sourceHash,ext.referenceSourceHash,ext.trial,ext.reference],[fitHash,sourceHash,'FIT36','ALT3']);
eq([ext.sourceCasesReclassified,ext.designTransferAllowed],[0,false]);
eq([ext.direct.intervals,ext.sway.intervals],[10130,6206]);
eq([beam.combined.model,columns.frame,run.fitHash,gap.frame],Array(4).fill(fitHash));
const [dense,extraDense]=columns.tightened;
eq([beam.fitSchedule,dense.scheduleHash,run.fitSchedule],Array(3).fill(fitSchedule));
eq(dense.counts,fitCounts);
eq(beam.denser.levelsMM,dense.byStory[0].levelsMm);
eq(beam.combined.jointApproved,false);
eq([columns.qualifiedCtShearLegs,columns.qualifiedCtConfinementLegs,run.qualifiedCtShearLegs],[0,0,0]);
const {baseMoved,shiftMoved,staggerMoved,compactMoved,upperCompact}=beam.runs;
const short=b=>pick(b.summary,['cages','faces','failedFaces','ctClashes','completeInside50','maxSetExtentMM']);
const groups=[compactMoved,upperCompact];
const members=groups.flatMap(q=>q.members.map(m=>({
 ...pick(m,['id','clearMM','sets','offsetMM','spacingMM','limitMM','ties','hookContacts','hoopTieGapMM']),
 firstMM:m.faces.map(f=>f.firstMM),
})));
eq(new Set(members.map(v=>v.id)).size,21);
for(const b of members){
 eq(b.firstMM.length,2);
 assert.ok(b.firstMM.every((v,i)=>Math.abs(v-[29,22][i])<1e-8));
 assert.ok(Math.abs(b.spacingMM*(b.sets-1)+51-b.clearMM)<1e-7);
}
function method(key){
 const r=run.routes[key],s=run.sections[key];
 eq([r.end.over,r.column5.over],[ext[key].allForty,ext[key].columnFive]);
 const controls=groups.map(b=>b.summary.methods.find(q=>q.method===key));
 eq(controls.reduce((n,o)=>n+o.checks,0),r.beam.count);
 assert.ok(Math.abs(Math.max(...controls.map(v=>v.peakRatio))-r.beam.ratio)<1e-7);
 const keys=['column','denser','beam','flexure','panel','points'];
 return {
  ...pick(r,['end','column5','pairs','basicPairs','applicable','planes']),
  ...Object.fromEntries(keys.map(k=>[k,pick(r[k],['count','over','ratio'])])),
  sections:{...pick(s,['columns','beams','failedColumns','failedBeams','positions']),
   column:Math.max(s.i.ratio,s.j.ratio),beam:s.section.ratio},
  includingVectorIntervals:ext[key].intervals,solverBoundaryMm:ext[key].maxBoundaryMM};
}
const stress=run.sensitivity.map(t=>pick(t,['levels','extra','loss','ratio','count','over','byStory']));
eq(stress.length,15);
const bars=pick(run,['longitudinal','anchorage']);
const schedule=r=>pick(r,['counts','scheduleHash','levels','hookContacts','panelBeamPairs','interfaces',
 'alternating','mismatches','maxInterfacePitchMm','minInterfaceEnvelopeMm','allParallelMm','minGapMm',
 'marginAtOneMmEachMm','outerOnlyPanelNg']);
const stories=dense.byStory.map(t=>pick(t,['level','levelsMm','columnPitchMm','pitchMm','minBeamGapMm',
 'requiredMm2','extraCtPerAxis']));
eq(alt4.status,'REJECTED');
eq(limits.ALT4.sourceHash,alt4.sourceHash);
eq([limits.bracingAdopted,limits.shortColumnExemptionApplied],[false,false]);
eq([trace.alt4.changes.length,trace.alt4.same,trace.alt4.moved],[6,84,602]);
eq([alt4.counts.basis.direct.members,alt4.counts.all.direct.members],[686,3836]);
eq([run.routes.direct.basicPairs,run.routes.direct.pairs],[688,3844]);
eq([run.routes.direct.column5.over,run.routes.sway.column5.over],
 [limits.FIT36.summary.directFive,limits.FIT36.summary.swayFive]);
const comparisonCases={};
for(const k of ['direct','sway']){
 const reduce=r=>pick(r,['members','clear','intervals','vectorIntervals','overFive','overForty']);
 comparisonCases[k]={basis:reduce(alt4.counts.basis[k]),all:reduce(alt4.counts.all[k])};
}
const rejected={...pick(alt4,['sourceHash','status','designTransferAllowed','sourceRowsReclassified',
 'fabricationApproved','groundVerified','partial','details','weight']),cases:comparisonCases};
const checkOnly={status:'REVIEW_REQUIRED',appliedToModel:false,designTransferAllowed:false,
 groundVerified:false,fabricationApproved:false,engineeringQualification:'NOT_ESTABLISHED',
 ctShearLegsCredited:0,ctConfinementLegsCredited:0,sourceRowsReclassified:0};
const result={schema:'rc36-fit-review-v1',...checkOnly,
 source:sourceHash,analysisModel:fitHash,transverseSchedule:fitSchedule,
 trial:'FIT36',units:{location:'mm',area:'mm²',ratio:'dimensionless'},
 comparison:trace,limits,rejected,externalSha256:hash(data),methods:{direct:method('direct'),sway:method('sway')},stress,
 ...bars,beams:{...beam.combined,earlier:[baseMoved,shiftMoved,staggerMoved].map(short),
  compact:groups.map(short),members},
 columns:{base:schedule(columns.uniform),mixedPitchMismatches:columns.mixed.mismatches,secondStorey:schedule(dense),
  twoStoreys:schedule(extraDense),stories,outerLimitMm:columns.outerLimitMm,closureStepMm:columns.closureMm,
  offsetMm:columns.uniformOffsetMm,outerOnlyShortfallsAtPlus5:6*stories.filter(y=>y.columnPitchMm+5>columns.outerLimitMm).length},
 geometry:{baseLowerMm:gap.base.refinedLowerMm,baseUpperMm:gap.base.axialUpperMm,
  ceilingMm:gap.upper.gap,blockedPanels:gap.target.blocked},
 separateR36:pick(more,['frameHash','fixedAdditional','fixedExtraMassKg','failAcrossEight'])};
eq(result.columns.outerOnlyShortfallsAtPlus5,18);
const json=JSON.stringify(result,(_,v)=>typeof v==='number'?(assert.ok(Number.isFinite(v)),+v.toPrecision(12)):v,2)+'\n';
// Integer counts and text must match exactly. Float comparisons allow
// platform-level engine differences far below the display resolution.
function compare(a,b){
 if(typeof b==='number'&&!Number.isInteger(b))return assert.ok(Number.isFinite(a)&&
  Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+' vs '+b);
 if(b===null||typeof b!=='object')return eq(a,b);
 eq(Array.isArray(a),Array.isArray(b));eq(Object.keys(a).sort(),Object.keys(b).sort());
 for(const key of Object.keys(b))compare(a[key],b[key]);
}
if(mode==='--export')writeFileSync(file,json,{flag:'wx'});
else{
 const expected=parse(bytes('fit-review.json'));
 compare(JSON.parse(json),expected);
 for(const k of ['designTransferAllowed','groundVerified','fabricationApproved'])
  assert.throws(()=>compare({...JSON.parse(json),[k]:true},expected));
}
console.log(JSON.stringify({ok:true,schema:result.schema,source:fitHash,schedule:fitSchedule,
 status:result.status,sourceRowsReclassified:0,designTransferAllowed:false}));
