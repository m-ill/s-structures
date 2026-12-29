// Offline, including independent point-resultant cuts and counterexamples.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {baseSection} from '../../src/design/rc31/rc34BaseStrength.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {foundation39,serviceFoundation39} from '../../src/design/rc39/foundation.js';
import {comparePlate39} from './rc39-foundation-ritz.mjs';
import {soil39,plate39} from '../../src/design/rc39/foundationField.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const signs=[-1,1];

// A measured total tip tolerance is tighter than the default 50 mm.
// Check a flat D29 end against both actual bottom grids, not only in elevation.
function measuredTips(model,g){
 const low=g.embedment-.040,high=g.embedment+.040,p=g.placement;
 near(g.h,.840);near(low,.665);near(g.h-high,.095);
 assert.ok(low-g.columnLd>=.010&&low-.005-g.columnLd<.010&&low<g.sensitivity125.length);
 let n=0;
 for(const f of model.designDetails.foundations){
  const node=model.nodes.find(v=>v.id===f.nodeId);
  for(const b of baseSection(model,f).bars)if(b.designation==='D29'){
   for(const {axis,lines,bottom} of g.layers){
    const x=axis==='X'?node.y-3.4+b.y:node.x-2.3+b.x;
    const gap=Math.min(...lines.map(a=>Math.abs(a-x)))-p.horizontal-p.column-b.diameter/2;
    for(const z of [low,high]){
     const clear=Math.hypot(gap,Math.max(0,bottom-p.vertical-z))-g.bar.diameter/2;
     assert.ok(clear>=b.diameter&&clear>=g.clearance);
     if(z===high)near(clear,.02955);
    }
    n++;
   }
  }
 }
 assert.equal(n,48);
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
