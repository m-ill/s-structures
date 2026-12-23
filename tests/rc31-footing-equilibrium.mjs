import assert from 'node:assert/strict';
import {compressionContact} from '../src/design/foundation/compressionContact.js';
import {evaluateGroundSliding} from '../src/design/foundation/groundSliding.js';
import {fullContactTraction} from '../src/design/foundation/fullContactTraction.js';
import {footingContact} from '../src/design/foundation/providedFooting.js';
import {validatePracticalCommand} from '../src/modeling/practicalInputContract.js';

const close = (a,b) => assert.ok(Math.abs(a-b) <= 1e-9*Math.max(1,Math.abs(b)), a+' vs '+b);
for (const [ex,ey] of [[0,0],[.07,-.03],[-.2,.08],[.6,.3]]) {
  const B=3, L=2, N=180;
  const direct=compressionContact(B,L,N,ex,ey);
  const routed=footingContact({B,L,N,Mx:N*ey,My:-N*ex});
  assert.equal(direct.contact,routed.contact);
  close(direct.qmin,routed.qmin);
  close(direct.qmax,routed.qmax);
  close(direct.area,routed.area);
  if (ex===0 && ey===0) close(direct.qmin,30);
}
assert.equal(compressionContact(3,2,-1,0,0).ok,false);

const ground={type:'ground-record',id:'G',version:1,name:'G',sourceNote:'synthetic',sourceReference:'test',
  basisStatus:'assumed',allowableBearing:120,bearingBasis:'gross',slidingMethod:'coulomb-service-safety-factor',
  friction:.5,slidingSafetyFactor:2,slidingFactorReference:'test',slidingTorsionMethod:'full-contact-affine-traction'};
validatePracticalCommand(ground);
assert.throws(()=>validatePracticalCommand({...ground,slidingMethod:undefined}));
assert.throws(()=>validatePracticalCommand({...ground,slidingTorsionMethod:'unknown'}));

const service={type:'service'};
const fixture=(T=1,ex=.09,ey=.04)=>({ground,combo:service,
  ledger:{ok:true,totalN:100,totalMx:100*ey,totalMy:-100*ex,totalMz:T},
  reaction:{rx:6,ry:-2},contact:footingContact({B:2,L:2,N:100,Mx:100*ey,My:-100*ex})});
for (const T of [-3,0,1,4]) {
  const input=fixture(T),result=evaluateGroundSliding(input);
  assert.equal(result.status,'OK');
  assert.equal(result.methodReviewRequired,true);
  assert.equal(result.designTransferAllowed,false);
  assert.equal(result.traction.admissible,true);
  // Independent 2x2 Gauss quadrature, interpolating the actual vertex
  // tractions, exactly integrates the quadratic moment integrands.
  let Hx=0,Hy=0,Mz=0;
  const knots=[-1/Math.sqrt(3),1/Math.sqrt(3)];
  for (const x of knots) for (const y of knots) {
    let tx=0,ty=0;
    for (const v of result.traction.vertices) {
      const w=(1+v.x*x)*(1+v.y*y)/4;
      tx+=v.tx*w; ty+=v.ty*w;
      close(v.capacity,.25*v.pressure);
      assert.ok(Math.hypot(v.tx,v.ty)<=v.capacity);
    }
    Hx+=tx; Hy+=ty; Mz+=x*ty-y*tx;
  }
  close(Hx,6); close(Hy,-2); close(Mz,T);
}
const legacy=fixture();
legacy.ground={...ground};delete legacy.ground.slidingTorsionMethod;
assert.equal(evaluateGroundSliding(legacy).status,'NOT_CHECKED');
const high={...fixture(12,0,0),reaction:{rx:0,ry:0}};
const inconclusive=evaluateGroundSliding(high);
assert.equal(inconclusive.traction.admissible,false);
assert.equal(inconclusive.status,'NOT_CHECKED');
assert.equal(evaluateGroundSliding(fixture(60)).status,'NG');
assert.equal(evaluateGroundSliding(fixture(1,.55)).status,'NOT_CHECKED');
const wrong=fixture();
wrong.ledger.totalMx+=10;
assert.equal(evaluateGroundSliding(wrong).status,'NOT_CHECKED');
assert.equal(fullContactTraction({...wrong,effectiveFriction:.25}).reason,'SLIDING_NORMAL_EQUILIBRIUM_REQUIRED');
assert.equal(evaluateGroundSliding({...fixture(),combo:{type:'strength'}}).status,'N_A');
console.log('PASS RC31 contact bounds and concurrent shear/torque equilibrium, opt-in, failures and review limits');
