import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {stagePracticalDesignInput as stage} from '../../src/modeling/practicalDesignInputs.js';
import {DESIGN_VERSION as version} from '../../src/design/engine/index.js';

export const close=(a,b,eps=1e-8)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&
 Math.abs(a-b)<=eps*Math.max(1,Math.abs(a),Math.abs(b)),String(a)+' vs '+String(b));
export const beam={kind:'beam',b:400,h:800,length:2.5,fc:30,fy:400,fyt:400,
 top:4,bottom:4,side:5,cover:45,aggregate:20,tolerance:5,diameter:19,tie:13,spacing:90};
export const declaration={axis:'y',load:'uniform',supportMm:200,developmentMm:1300};

// Closed-form fixtures. Store no engine-produced controls or verdicts.
export function loadCuts({L=2.5,w=0,P=0,a=L/2,cant=false,R=cant?w*L:w*L/2+P*(1-a/L),comboId='U'}={}){
 const xs=[...new Set([0,L/4,L/2,3*L/4,L,...(P?[a]:[])])].sort((a,b)=>a-b);
 return xs.flatMap(x=>(P&&x===a?['left','right']:['point']).map(side=>{
  const after=x>a||x===a&&side==='right';
  const Mz=R*x-w*x*x/2-(after?P*(x-a):0)-(cant?w*L*L/2:0);
  return {x,side,comboId,N:0,T:0,Vz:0,My:0,Vy:w*x-R+(after?P:0),Mz};
 }));
}

export function nativeRequest(axis,load,negative=false){
 const z=axis==='z',cant=load==='cantilever-uniform',point=load==='point'||load==='midpoint';
 const model=createModel(),id='B';
 Object.assign(model.analysisSettings,{includeSelfWeight:false,shearDeformation:false,memberStations:4});
 model.nodes=[{id:'A',x:0,y:0,z:0,support:cant?'fixed':'pin'},
  {id:'C',x:2.5,y:0,z:0,support:cant?null:'custom',...(cant?{}:{fix:[false,true,true,false,false,false]})}];
 stage(model,{type:'section-record',id:'R',name:'RC400x800',version:1,shape:'RECT',
  B:z?800:400,H:z?400:800,dimensionUnit:'mm',sourceNote:'Synthetic test'},[]);
 model.members=[{id,n1:'A',n2:'C',matId:'concrete',secId:'R@1',type:'frame',
  localAxis:{strongAxis:'z',roll:z?(negative?90:-90):(negative?180:0)}}];
 model.loads=[{id:'F',member:id,dir:'-z',case:'D',
  ...(point?{type:'point',P:125,t:load==='point'?.4:.5}:{type:'udl',w:50})}];
 model.loadCombinations=[{id:'U',name:'strength',type:'strength',factors:{D:1.2}},
  {id:'S',name:'service',type:'service',factors:{D:1}}];
 const deepBeam={...declaration,axis,load,loadedFace:negative?'negative':'positive',...(point?{loadMm:200}:{})};
 return {version,model,settings:{mode:'evaluate',crackEnvironment:'dry'},analysis:{selfWeight:'delta'},
  seed:{diameter:19,spacing:90,tie:13,top:z?7:4,bottom:z?7:4,side:z?2:5},members:[{id,deepBeam}]};
}

// Verify equilibrium and each limiting face by direct force magnitudes,
// independently of the engine's equivalent-shear envelope.
export function compareNative(c,fc){
 const w=c.deepBeam,t=w.stm,at=c.at,rotated=w.axis==='z';
 assert.equal(c.status,'OK');
 assert.equal(w.source,'solver-loads');
 assert.equal(w.lateralStability,'NOT_CHECKED');
 const sign=w.loadedFace==='positive'?1:-1,cant=w.load==='cantilever-uniform';
 const point=w.load==='point'||w.load==='midpoint';
 const x=at.x,left=x===0;
 const reaction=cant?150:w.load==='point'?(left?90:60):75;
 const arm=cant?1350:w.load==='point'?(left?1000:1500):point?1250:625;
 const reserve=at.state==='inward'?5:0;
 const center=45+12.7+25.4-(25.4-19.1/2)/Math.sqrt(2);
 const z=800-2*(center+reserve),back=2*(center-5);
 const T=reaction*arm/z,C=Math.hypot(T,reaction),s=reaction/C,k=T/C;
 const d=400+.75*(400-center-reserve);
 close(at[rotated?'Vz':'Vy'],sign*reaction*(left?-1:1));
 close(at[rotated?'My':'Mz'],cant?-sign*187.5:0);
 close(t.tieKN,T);close(t.strutKN,C);close(t.armMm,arm);close(t.leverMm,z);
 close(t.tieKN*z/1000-(cant?reaction*.1:0),cant?187.5:point?w.load==='point'?90:93.75:46.875);
 close(t.thetaDeg,Math.asin(s)*180/Math.PI);
 close(t.phiTieKN,4*286.5*400*.85/1000);
 close(w.depthMm,d);close(w.demandKN,reaction);
 close(w.phiLimitKN,5/8*Math.sqrt(fc)*400*d/1000);
 close(w.Av,2*126.7);close(w.Avh,2*286.5);
 close(w.minAv,90+2*reserve);
 close(w.minAvh,.6*((800-2*center)/6+2*reserve));
 close(w.maxSpacing,d/5);
 close(t.crossing,253.4*k*k/(400*(90+2*reserve)));
 const end=point?100:cant?800:625;
 const low=200*s+back*k,high=end*s+back*k;
 const unit=.75*.85*fc*400/1000;
 const B=cant?1:.8,F=cant?.8:1;
 const node=Math.max(reaction/(unit*B*200),C/(unit*B*low),T/(unit*B*back),
  reaction/(unit*F*end),C/(unit*F*high),T/(unit*F*back));
 close(reaction/t.phiNodeKN,node);
 close(t.phiStrutKN,unit*t.betaS*Math.min(low,high));
 close(t.momentKNm,t.phiVnKN*(cant?1.25:arm/1000));
 close(t.minMomentKNm,1.2*.63*Math.sqrt(fc)*400*800**2/6e6);
 close(c.forceRatio,Math.max(reaction/w.phiLimitKN,C/t.phiStrutKN,T/t.phiTieKN,node));
}
