import assert from 'node:assert/strict';
import {alt4Model} from './rc36-alt4.mjs';
import {studyFrame} from '../../src/design/rc31/rc35Models.js';
import {fit36,fitHash} from './rc36-fit-model.mjs';
import {classifyFrame36} from './rc36-classify.mjs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {transferSolver} from '../../src/design/rc31/rc35Transfer.js';

const eq=assert.deepStrictEqual;
function check(model,route){
 const sourceHash=frameHash(model);
 const frame=frame35(model),sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const solver=transferSolver(frame);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')}).first;
 const {summary:s,axes,stories}=classifyFrame36({model,frame,sections,geometry,solver,dead});
 eq([s.stories,s.knownQ,s.unknownQ,s.aboveQ,s.axes,s.ends,s.directFive,s.swayFive],[600,264,336,0,3600,7200,...route]);
 eq(frameHash(model),sourceHash);
 const details=[];
 for(const story of [1,2,3])for(const direction of ['X','Y']){
  const use=y=>y.story===story&&y.direction===direction;
  const local=stories.filter(use),rows=axes.filter(use);
  eq([local.length,rows.length],[100,600]);
  const limits=key=>[Math.min(...rows.map(v=>v[key])),Math.max(...rows.map(v=>v[key]))];
  const byEnds=local.filter(v=>v.directFive>0);
  const unknown=local.filter(v=>v.Q===null);
  const known=local.filter(v=>v.Q!==null);
  const missing=unknown.filter(v=>v.directFive>0);
  eq(unknown.length,56);
  const stats=(key,cond)=>rows.filter(v=>cond(v[key])).length;
  details.push({story,direction,maxQ:Math.max(...known.map(v=>v.Q)),unknownQ:unknown.length,
   nonzeroMotion:unknown.filter(v=>v.delta0>1e-10).length,
   directFive:local.reduce((a,v)=>a+v.directFive,0),swayFive:local.reduce((a,v)=>a+v.swayFive,0),
   directOverStories:byEnds.length,withoutQOverFive:missing.length,
   neither:local.filter(v=>!v.byEnd&&v.byQ!==true&&!v.unexcited).length,
   unexcited:local.filter(v=>v.unexcited).length,clear:limits('lu'),k:limits('k'),
   braced:limits('braced'),sway:limits('sway'),longSway:stats('longSway',Boolean),
   falseShort:stats('falseShort',Boolean)});
 }
 return {sourceHash,summary:s,details};
}
eq(process.argv.slice(2),['--check']);
const result={schema:'rc36-fit-limits-v1',R35:check(studyFrame('R35'),[8,50]),
 FIT36:check(fit36(),[16,24]),ALT4:check(alt4Model(),[64,76]),status:'REVIEW_REQUIRED',
 bracingAdopted:false,shortColumnExemptionApplied:false,designTransferAllowed:false};
eq(result.FIT36.sourceHash,fitHash);
for(const [tag,neither,falseShort,qMax]of [['R35',8,200,.003740748],['FIT36',8,0,.004626490],['ALT4',12,0,.005043639]]){
 const {summary:s,details}=result[tag],total=k=>details.reduce((n,d)=>n+d[k],0);
 eq([s.assumedShort,s.longSway,s.falseShort,s.zeroWithDrift,s.zeroWithTotal],[3600,3600,falseShort,120,162]);
 eq([total('withoutQOverFive'),total('neither')],[neither,neither]);
 assert.ok(Math.abs(s.maxQ-qMax)<1e-8&&s.braced[1]<22&&s.sway[0]>22);
}
eq(result.ALT4.sourceHash,'5b0533f725befb1ad2cb10e43b821a3cf5d6731ea682a765f5b73be450ea1992');
console.log(JSON.stringify(result));
