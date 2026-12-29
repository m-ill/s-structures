// Offline, including independent point-resultant cuts and counterexamples.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {baseSection} from '../../src/design/rc31/rc34BaseStrength.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {foundation39,serviceFoundation39} from '../../src/design/rc39/foundation.js';
import {cage39,cagePaths39,cageStations39} from '../../src/design/rc39/cage.js';
import {comparePlate39} from './rc39-foundation-ritz.mjs';
import {soil39,plate39} from '../../src/design/rc39/foundationField.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const signs=[-1,1];

// First-floor beam-panel offsets are measured from floor elevation 3600.
// Mat tie coordinates are absolute depths below the fixed base.
function verifyTies(g){
 const s=cageStations39(),cage=cage39();
 const panel=s.filter(v=>v.zone==='panel'&&v.floor===1);
 assert.deepEqual(cage.firstPanel,[-343.5,-206.1,-68.7,68.7,206.1,343.5]);
 assert.equal(panel.length,cage.firstPanel.length);
 for(const [i,p]of panel.entries()){
  near(p.z-3600,cage.firstPanel[i]);
  if(i)near(p.z-panel[i-1].z,137.4);
 }
 const embed=s.filter(v=>v.zone==='embed').reverse();
 assert.deepEqual(embed.map(p=>-p.z),[45,185,325,430,535]);
 assert.equal(g.levels.length,embed.length);
 near(g.embedment*1000,cage.embedDepth);
 near(g.tieDepth,.0318);
 const depths=g.layers.flatMap(a=>[a.top,a.bottom]);
 let gap=Infinity;
 for(const [i,v]of embed.entries()){
  near(1000*g.levels[i],-v.z);
  const paths=cagePaths39(v.reverse,v.z);
  assert.equal(paths.length,10);
  for(const p of paths)for(const z of depths)
   gap=Math.min(gap,Math.abs(z+p.plane/1000)-(p.diameter/1000+g.bar.diameter)/2);
 }
 near(gap,g.hoopGap);
 near(gap-2*g.placement.vertical,.03455);
 near(gap-g.placement.depth-g.placement.vertical,.02655);
 assert.ok(gap-g.placement.depth-g.placement.vertical<g.clearance);
}

// Total endpoint error, including installation. Test both D25 and D29.
function measuredTips(model,g){
 const low=g.embedment-.025,high=g.embedment+.025,p=g.placement;
 near(g.h,.840);near(low,.680);near(g.h-high,.110);
 near(g.embedment-.040-g.columnLd,.013823784218);
 assert.ok(g.embedment-.045-g.columnLd<.010);
 near(g.sensitivity125.length,.813970269727);
 near(g.sensitivity125.margin,-.158970269727);
 assert.ok(g.sensitivity125.length>g.h-.075);
 const count={D25:0,D29:0};
 for(const f of model.designDetails.foundations){
  const node=model.nodes.find(v=>v.id===f.nodeId);
  const bars=baseSection(model,f).bars;
  for(const b of bars){
   const large=b.designation==='D29',d=b.diameter;
   const sep=Math.min(...bars.filter(a=>a!==b).map(a=>Math.hypot(
    Math.max(0,Math.abs(a.x-b.x)-2*p.column),Math.max(0,Math.abs(a.y-b.y)-2*p.column))));
   assert.ok(sep-.0286>.0429&&sep>=5*d);
   const ld=.9*d*400/(2.5*Math.sqrt(40));
   near(low-ld,large?.028823784218:.101682661509);
   near(low-1.25*ld,large?-.133970269727:-.042896673114);
   near(f.columnDevelopmentAbove-1.25*ld,large?-.063970269727:.027103326886);
   for(const {axis,lines,bottom}of g.layers){
    const x=axis==='X'?node.y-3.4+b.y:node.x-2.3+b.x;
    const gap=Math.min(...lines.map(a=>Math.abs(a-x)))-p.horizontal-p.column-d/2;
    for(const z of [low,high,g.embedment-.040,g.embedment+.040]){
     const clear=Math.hypot(gap,Math.max(0,bottom-p.vertical-z))-g.bar.diameter/2;
     assert.ok(clear>=d&&clear>=g.clearance);
     if(large&&z===high)near(clear,.02955);
    }
    count[b.designation]++;
   }
  }
 }
 assert.deepEqual(count,{D25:144,D29:48});
}

function replay(model,native,{geometry:g,loads:r}){
 const {B,L,h,column:c}=g;
 let low=Infinity,high=-Infinity,n=0;
 for(const {combo,offset} of studyCases(model,true)){
  const D=combo.factors.D,key=combo.id+'|'+Math.round(100*offset);
  for(const method of ['direct','sway'])for(const [u,v] of [[0,0],[1,1],[1,-1],[-1,1],[-1,-1]]){
   const posts=Object.entries(native.cases[key][method].supports).map(([id,F])=>{
    const node=model.nodes.find(p=>p.id===id);
    return {id,F,x:node.x-2.3+u/100,y:node.y-3.4+v/100};
   });
   const z=soil39(g,posts,D);
   // Build corner pressures independently, summing one support at a time.
   for(const i of signs)for(const j of signs){
    let q=0;
    for(const {x,y,F:[a,b,P,M,N]}of posts)
     q+=P+i*6*(P*x-N-h*a)/B+j*6*(P*y+M-h*b)/L;
    q/=B*L;
    near(q,z.q+z.s*i*B/2+z.t*j*L/2);
    const gross=q+D*2.4*9.80665*h;
    low=Math.min(low,gross);high=Math.max(high,gross);
   }
   // At each post face the patches reduce to point forces + moments.
   // Integrate pressure by two-point quadrature over the actual cut span.
   const field=plate39(g,z);
   for(const [k,W,G,other,peak]of [['x',B,z.s,L,field.mx],['y',L,z.t,B,field.my]])
   for(const a of new Set(posts.map(p=>p[k])))for(const s of signs){
    const face=a+s*c/2,length=face+W/2;
    let M=0,V=0;
    for(const j of signs){
     const x=-W/2+length*(1+j/Math.sqrt(3))/2;
     const P=(z.q+G*x)*length/2;
     V+=P;M+=P*(face-x);
    }
    for(const p of posts)if(p[k]<face){
     const [rx,ry,P,mx,my]=p.F;
     V-=P/other;M-=(P*(face-p[k])+(k==='x'?my+h*rx:-mx+h*ry))/other;
    }
    assert.ok(Math.abs(M)<=peak+1e-8&&Math.abs(V)<=field.one+1e-8);
    n++;
   }
  }
 }
 near(r.minGrossKPa,low);near(r.maxGrossKPa,high);
 assert.equal(n,10000);
}

export function checkFoundation39(model,native,result=foundation39(model,native)){
 assert.equal(result.sourceHash,frameHash(model));
 assert.equal(result.sourceHash,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
 assert.equal(result.reference.extensionCount,6);
 assert.ok(result.reference.extension>1&&result.reference.partial>0);
 for(const alt of [result,result.square]){
  const {geometry:g,checks:t,loads:r}=alt;
  assert.equal(alt.status,'REVIEW_REQUIRED');
  assert.equal(alt.sourceRowsReclassified,0);
  for(const k of ['groundVerified','designTransferAllowed','appliedToModel','fabricationApproved'])
   assert.equal(alt[k],false);
  assert.deepEqual(alt.over,[]);
  assert.ok(alt.maximum<=1&&t.punching>t.punchingV&&t.stripShear>t.oneWay);
  assert.deepEqual([r.conditions,r.states,r.reactions,r.placements,r.partial],[100,200,1200,1000,0]);
  assert.ok(r.minGrossKPa>0&&r.requiredFriction>=r.slideDemand&&r.maxResidual<1e-8&&r.maxFreeEdgeResidual<1e-8);
  const p=g.placement;
  assert.ok(p.jig3Gap>=g.clearance&&p.gap29>=.0286&&p.jig3Pitch<=.3&&
   p.clear5<g.clearance&&p.clear10<p.clear5&&p.window5>1&&p.pitch5>.3);
  verifyTies(g);
  measuredTips(model,g);
  near(g.columnLd,.9*.0286*400/(2.5*Math.sqrt(40)));
  for(const {axis,lines}of g.layers){
   const width=axis==='X'?g.L:g.B;
   for(const group of [-.01,.01]){
    const first=-width/2-group,last=width/2-1-group;
    for(const start of [first,last,...lines.map(x=>x-.003+1e-8)]){
     if(start<first||start>last)continue;
     assert.ok(lines.filter(x=>x>=start+.003&&x<=start+.997).length>=6);
    }
   }
   const gaps=lines.slice(1).map((x,i)=>x-lines[i]);
   near(Math.min(...gaps),.0725);near(Math.max(...gaps),.292);
  }
  for(const [i,e]of [g.bottom,g.top].entries()){
   near(e.ld,.9*.0191*400*.8*(i?1.3:1)/((.0725-.006)/(.0191*2)*Math.sqrt(40)));
   near(e.available,Math.min((g.B-4.6)/2,(g.L-6.8)/2)-.01-.14-.05-(g.column+e.d+.013)/2);
   near(e.ratio,(g.h+e.ld)/e.available);
   near(e.deepestMargin+.025,i?.066497347151:.236382574732);
   assert.ok(e.deepestMargin>0&&e.margin>0&&e.ratio25<e.ratio);
  }
  replay(model,native,alt);
 }
 const service=serviceFoundation39(model,result);
 assert.equal(service.crackWidthVerified,false);
 for(const a of [service.rectangle,service.square])
  assert.ok(a.length===6&&a.every(p=>p.grossRatio>0&&p.grossRatio<1&&p.steelMPa>0));
 assert.throws(()=>foundation39(model,{...native,sourceHash:'stale'}),/SOURCE/);
 const bad=structuredClone(native),item=Object.values(bad.cases)[0];
 item.direct.supports.N000[2]+=1;
 assert.throws(()=>foundation39(model,bad),/LOAD_BALANCE/);
 item.direct.supports.N000[2]-=1;item.direct.supports.N000[5]+=1;
 assert.throws(()=>foundation39(model,bad),/LOAD_BALANCE/);
 delete item.direct.supports.N000;
 assert.throws(()=>foundation39(model,bad),/REACTIONS/);
 const short=structuredClone(model);
 for(const f of short.designDetails.foundations){
  const d=short.designDetails.reinforcement.find(p=>p.memberId===f.columnMemberId&&p.start===0);
  f.columnEmbedmentLength=.62;d.startExtension=d.endSetbackStart+.62;
 }
 const test=foundation39(short,{...native,sourceHash:frameHash(short)});
 assert.ok(test.over.includes('columnDevelopment'));
 const lift=soil39(result.geometry,[{x:0,y:0,F:[0,0,100,50000,0,0]}],1);
 assert.ok(lift.low<0&&lift.friction===null);
 return result;
}

if(import.meta.main){
 const [dir,...rest]=process.argv.slice(2);
 assert.ok(dir&&(!rest.length||rest.length===1&&rest[0]==='--plate'),'provide the C39 ledger directory [--plate]');
 const read=name=>readFileSync(join(dir,name+'.json'),'utf8');
 const model=extractProductModel(read('test-book')),native=JSON.parse(read('native'));
 const x=checkFoundation39(model,native);
 console.log('RC39 mat',x.sourceHash,x.maximum,x.square.maximum,'20,000 cut checks');
 if(rest.length){
  const data=comparePlate39(model,native,x);
  for(const v of Object.values(data))for(const e of [...v.gross,v.reduced])
   assert.ok(e.peak>0&&e.peak<1&&e.states===200&&e.work<1e-6&&e.residual<1e-8);
  console.log(JSON.stringify(data));
 }
}
