import {studyOptions} from './rc35Models.js';
import {createRc31Model} from './model.js';
import {frameHash} from './analysis.js';
import {referenceCentres} from './rc35Centres.js';
import {centres36} from './rc36Centres.js';
import {fitSpatialHoopBars,verifiesSpatialHoopSupport} from '../rc/fitSpatialHoopBars.js';
import {resolveSectionRecord,resolveMaterialRecord} from '../../materials/registry.js';
import {validateCatalogMaterial} from '../../materials/rebarProductCatalog.js';

// Fixed synthetic books. The explicit pitch and phase schedule is a
// separate, mandatory part of the trial. Never mutate a user document.
export const J37='ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69';
export const R35_D13='3171c4125e680bfb962ca6980c2db192cfe7d530ffa0b6c9b966328b7035e195';
const REFERENCE='6668b646110c4f9f453b2f70462b5b1ae3df5a28d36976a9a176d9075bb4e523';
const REFERENCE35='2416103170e1163c2299a32212f14408d31553dac511a7965d86c2c44c4f185d';
// Measured centrelines after fitting the closure. Check computed values
// before eliminating nanometre-scale engine differences in the fixed books.
const by3=[
 [-.2833982260953903,-.07139642819245462],[-.2833982260953903,.07139822584604505],
 [.2867091471854253,-.0656831876991671],[.2867091471854253,.06559259225699748],
 [-.1416986635944405,-.07512],[-.1416986635944405,.07512],[0,-.07512],[0,.07512],
 [.1416986635944405,-.07512],[.1416986635944405,.07512]
];
function d19(id) {
 const a=centres36(id,13);
 a[4]=[-.27060808547393234,.2706080854262868];
 a[5]=[.2706080854258615,-.2706080854735071];
 a[9]=[.27060657290512635,.2706065729052831];
 return a;
}

export function require37(ok,key) {
 if (!ok) throw Error('RC37_'+key);
}


// KDS 14 20 50 §4.1.2. Standard hooks use 2db, each of the three
// intermediate bends uses 3db. Spatial corner contact must be refitted.
// These fixed centres only remove cross-engine floating point drift.
const corners={
 C:[[-0.2668878986028869,-0.26688789860287865],[-0.26688838543598886,0.2668886521020582],[0.2668886510178536,-0.2668883865201128],[0.27060657290512635,0.2706065729052831]],
 X1:[[-0.33060677614194317,-0.055605333452255046],[-0.33060677614194317,0.05560715765034445],[0.33691152707911187,-0.0430783914623124],[0.33691152707911187,0.05167858229277147]],
 X2:[[-0.34310672712653634,-0.06260538247200584],[-0.34310672712653634,0.06260707829565797],[0.34938084175964756,-0.05026075652426532],[0.34938084175964756,0.05884330133891432]],
 X3:[[-0.3456067161822558,-0.06260539341721458],[-0.3456067161822558,0.06260706518617415],[0.35188414050725064,-0.0502385171277654],[0.35188414050725064,0.05882661986789299]],
 Y1:[[-0.265607160263878,-0.06860494928569578],[-0.265607160263878,0.06860775192804774],[0.2716649201794581,-0.05745731455842955],[0.2716649201794581,0.06575655019073992]],
 Y2:[[-0.27560708410572365,-0.06810502545418924],[-0.27560708410572365,0.06810763244358219],[0.2817005143831979,-0.05678283234570416],[0.2817005143831979,0.06512498666145469]],
 Y3:[[-0.28060704765620037,-0.06860506190839985],[-0.28060704765620037,0.06860757866586285],[0.2867091471854253,-0.05723765133963031],[0.2867091471854253,0.06559259225699748]],
 Y3R:[[-0.27560708410572365,-0.06860502545418924],[-0.27560708410572365,0.06860763244358219],[0.2816951372013878,-0.05730849770010716],[0.2816951372013878,0.06564549366433865]]
};
function refit37(model,resize,d13){
 const checked=new Map();
 const adjustments={X1:0,X2:4,X3:5,Y1:1,Y2:6,Y3:5,Y3R:6};
 for(const d of model.designDetails.reinforcement){
  const id=d.memberId,col=id.startsWith('C');
  if(col&&!d13)continue;
  const key=col?'C':id.slice(1,3)+(!resize&&id.startsWith('BY3')?'R':'');
  const {B,H}=resolveSectionRecord(model,model.members.find(m=>m.id===id).secId).properties;
  const tags=col?[0,4,5,9]:[0,1,2,3];
  if(!checked.has(key)){
   const fit=fitSpatialHoopBars(d,{B,H},{source:{detail:d,section:{B,H}},bodyInsideRadius:3*d.stirrups.diameter});
   require37(fit.status==='OK'&&fit.bars.length===d.bars.length,'REFIT_'+id);
   const fixed={...d,bars:d.bars.map(b=>({...b}))};
   for(const [k,i] of tags.entries()){
    const [y,z]=corners[key][k],bar=fit.bars[i];
    // V8 main/worker builds selected the first two Y1 corners up to
    // 1.085 nm apart along an arc. This 2 nm bound applies only to the
    // proposal. Certify the exact fixed centres again at the original
    // contact tolerance and verify the full, unchanged model hash.
    const drift=2e-9;
    const error=Math.max(Math.abs(y-bar.y),Math.abs(z-bar.z));
    require37(error<drift,'REFIT_COORDINATE_'+id+'_'+(i+1)+'_'+error.toExponential(5));
    Object.assign(fixed.bars[i],{y,z});
   }
   require37(verifiesSpatialHoopSupport(fixed,{B,H},{bodyInsideRadius:3*d.stirrups.diameter}),'FIXED_CONTACT_'+id);
   checked.set(key,[B,H]);
  }
  const [width,height]=checked.get(key);
  require37(B===width&&H===height,'SECTION_CHANGED');
  for(const [k,i] of tags.entries())[d.bars[i].y,d.bars[i].z]=corners[key][k];
  if(col){
   // Move both longitudinal contacts together, continuously over the
   // three storeys. This leaves 31.178 mm at the first X beam.
   for(const i of [2,7])d.bars[i].z=-.004;
  }else{
   for(const b of d.bars.slice(-2))b.y+=adjustments[key]/1000;
  }
 }
}

function assemble(d13,resize) {
 const config=studyOptions('R35');
 if(resize)for(const [k,v] of Object.entries(config.beamDimensions)){
  if(k.startsWith('BY3')){require37(v.H===680,'DEPTH');v.H=690;}
 }
 if(d13)Object.assign(config,{columnHoop:13,closureSeparation:.0152});
 const model=createRc31Model(config);
 // Match the first phase and offsets of the supplemental schedule. The
 // native uniform spacing fields cannot express its nonuniform stations.
 const startsSecond=id=>['C301','C311','N201','N211','N301','N311'].includes(id);
 const sides=id=>Array.from({length:6},(_,i)=>((i<3)!==startsSecond(id))?'right':'left');
 const planes=()=>Array.from({length:6},(_,i)=>i<3?'0.0156':'-0.0156');
 if(d13)for(const j of model.designDetails.connections){
  j.barProductGrade='SD500S';
  j.jointCrossTieHookSides=sides(j.nodeId);
  j.jointCrossTiePlaneOffsets=planes();
  validateCatalogMaterial(j,'bar',resolveMaterialRecord(model,j.reinforcement.materialId));
 }
 for(const d of model.designDetails.reinforcement){
  const id=d.memberId;
  const points=d13&&id.startsWith('C')?d19(id):resize&&id.startsWith('BY3')?by3:referenceCentres('R35',id);
  require37(points?.length===d.bars.length,'BARS');
  for(const [i,b] of d.bars.entries()){
   const [y,z]=points[i];
   require37(Math.max(Math.abs(b.y-y),Math.abs(b.z-z))<=1e-10,'CENTRE_'+id);
   // The taller beam initially needed 4 mm of adjustment. refit37 adds
   // 5 mm to this pair after enlarging the three body bends.
   b.y=y+(resize&&id.startsWith('BY3')&&i>=8?.004:0);b.z=z;
  }
  if(d13) {
   // Procurement specification only. Nominal strengths remain 400/500 MPa.
   // Mill tests and the actual delivered grade are never inferred from this.
   d.barProductGrade='SD400S';
   d.stirrupProductGrade='SD500S';
   if(id.startsWith('C')){
    d.crossTieHookSides=sides(id);
    d.crossTiePlaneOffsets=planes();
   }else d.crossTiePlaneOffsets=d.crossTieBarPairs.map(()=>'-0.0215');
   for(const kind of ['bar','stirrup']){
    validateCatalogMaterial(d,kind,resolveMaterialRecord(model,d[kind+'MaterialId']));
   }
  }
 }
 refit37(model,resize,d13);
 require37(frameHash(model)===(d13?(resize?J37:R35_D13):(resize?REFERENCE:REFERENCE35)),'MODEL_ID');
 return model;
}

// Reference for gross geometry and load checks requiring a D10 template.
export const basisSame37=()=>assemble(false,false);
export const basis37=()=>assemble(false,true);
export const sameFrame37=()=>assemble(true,false);
export const trial37=()=>assemble(true,true);
