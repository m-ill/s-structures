// Produce the exact new study inputs for the separate OpenSees joint audit.
// node tools/elastic/rc35-transfer.mjs TRIAL NEW_FILE.json
import {writeFileSync} from 'node:fs';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';

const [trial,out,...rest]=process.argv.slice(2);
if(!out||rest.length||!Object.hasOwn(RC35_FRAMES,trial))throw Error('Expected TRIAL NEW_FILE.json');
const model=studyFrame(trial),frame=frame35(model),K=transferSolver(frame);
const g=effectiveLengths(frame,sections35(model));
const dead=solve35(frame,{model,combo:model.loadCombinations.find(r=>r.id==='D-ONLY')}).first;
const copy=m=>Object.fromEntries(Array.from(m,([k,v])=>[k,Array.from(v)]));
const rows=studyCases(model,true).map(c=>{
 const a=solve35(frame,c);
 const stories=storyResults(frame,c,g,a,dead);
 const t=transfer35(frame,K,a,stories);
 return {comboId:c.comboId,offset:c.offset,
  stories:stories.map(({story,direction,deltaS})=>({story,direction,deltaS})),
  change:copy(t.change),end:copy(t.end),extra:t.extra,base:t.base};
});
writeFileSync(out,JSON.stringify({trial,sourceHash:RC35_FRAMES[trial],rows,designTransferAllowed:false})+'\n',{flag:'wx'});
console.log('RC35 joint loads',trial,rows.length);
