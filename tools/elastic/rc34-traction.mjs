// node tools/elastic/rc34-traction.mjs OUTPUT_BASENAME
// A unit coefficient normalizes the ratios as demand slopes. It is never
// assigned to the model. No acceptance status or ground property is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fullContactTraction} from '../../src/design/foundation/fullContactTraction.js';
import {baseFrictionBounds} from '../../src/design/foundation/baseFrictionBounds.js';
const read=f=>fs.readFileSync(f,'utf8');
assert.equal(process.argv.length,3,'Expect matching JSON and CSV output basename');
for(const name of process.argv.slice(2)){
 const {B,L,all,sourceHash,optionHash}=JSON.parse(read(name+'.json'));
 const [header,...rows]=read(name+'.csv').trim().split(/\r?\n/).map(line=>line.split(','));
 const A=B*L;
 const polygon=[[-B/2,-L/2],[B/2,-L/2],[B/2,L/2],[-B/2,L/2]];
 assert.equal(rows.length,1560);
 let err=0,app=0,couple=0,over=0;
 for(const row of rows){
  assert.equal(row.length,header.length);
  const r=Object.fromEntries(header.map((k,i)=>[k,Number(row[i])]));
  const {N,Mx,My,Mz,Hx,Hy}=r;
  const contact={ok:true,contact:'full',polygon,pressurePlane:[N/A,-12*My/(A*B*B),12*Mx/(A*L*L)]};
  const g=baseFrictionBounds({contact,normal:N,friction:1,Hx,Hy,torsion:Mz});
  assert.equal(g.status,'CALCULATED');
  const item=fullContactTraction({contact,effectiveFriction:1,reaction:{rx:Hx,ry:Hy},
   ledger:{ok:true,totalN:N,totalMx:Mx,totalMy:My,totalMz:Mz}});
  assert.equal(item.status,'CALCULATED');
  const t=Math.abs(g.residualTorsion)>1e-8?item.governing.ratio:g.horizontal/N;
  err=Math.max(err,Math.abs(t-r.appAffine),Math.abs(g.sufficientUtilization-r.appCouple));
  app=Math.max(app,t);
  couple=Math.max(couple,g.sufficientUtilization);
  if(t>1)over++;
 }
 assert(err<1e-9);
 assert.equal(over,all.appOverOne);
 assert.ok(Math.abs(all.appCouple[0]-couple)<1e-9&&Math.abs(all.appAffine[0]-app)<1e-9);
 console.log(JSON.stringify({sourceHash,optionHash,count:rows.length,err,app,couple,over}));
}
