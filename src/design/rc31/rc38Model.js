// Rebuild the gravity loads, seismic weight, eccentric cases and support
// faces from the revised sections. Never promote the template's old bars.
import {studyOptions} from './rc35Models.js';
import {createRc31Model} from './model.js';
import {frameHash} from './analysis.js';
import {validateModel} from '../../core/model.js';
import {rebarCatalogProduct,validateCatalogMaterial} from '../../materials/rebarProductCatalog.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {columns38,bars38} from './rc38Paths.js';

export const C38='99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83';
export const dims38=Object.freeze([
 [283,810,250,625],[279,835,250,637],[274,840,272,696]
].map(Object.freeze));

export function need38(ok,issue){
 if(!ok)throw Error('RC38_'+issue);
}
export function beamSchedule38(axis){
 need38(axis==='X'||axis==='Y','BEAM_AXIS');
 const x=axis==='X',n=x?51:35,length=x?3800:2600;
 // Each face has a hoop AND a separate set of three cross ties within 50 mm.
 const edge=12.5,s=(length-2*edge)/(n-.5);
 return {n,length,s,edge,offset:s/2,first:edge,last:edge+s/2};
}
export function columnSchedule38(floor,length){
 const [n,start,end]=[[32,35,35],[22,35,34],[22,34,34]][floor-1]??[];
 const s=(length-start-end)/(n-1);
 need38(s>=99.6&&s<=104,'COLUMN_PITCH_'+floor);
 return {n,s,start,end,levels:Array.from({length:n},(_,i)=>start+i*s)};
}
export const footingLevels38=Object.freeze([68,171,274,377,480]);

function material(designation){
 const p=rebarCatalogProduct({designation,diameter:Number(designation.slice(1))});
 const diameter=p.diameterMm/1000,area=p.areaMm2/1e6;
 return {designation,diameter,area,unitMassKgPerM:p.unitMassKgPerM,geometricArea:Math.PI*diameter**2/4};
}
function reinforcement(d,columns){
 const id=d.memberId,c=id[0]==='C',h=dims38[Number(id[c?1:2])-1][1];
 const r=c?columns:bars38(h)[id[1]];
 const centre=v=>Math.round(v*1e9)/1e12; // mm to m, picometre grid
 d.bars=(c?r:[0,1,8,9,2,3,4,5,6,7].map(i=>r[i])).map(t=>{
  const b=material(t.designation);
  need38(Math.abs(b.diameter*1000-t.diameter)<1e-9&&Math.abs(b.area*1e6-t.area)<1e-8,'PRODUCT');
  return {...b,nominalArea:b.area,y:centre(t.y),z:centre(t.z)};
 });
 d.barProductGrade='SD400S';
 d.stirrupProductGrade='SD500S';
 // The native scalar spacing is the upper bound used in the member
 // strength check. Never encode a fictitious planar hook or a single
 // layer of uniform ties in place of the three-dimensional schedule.
 for(const k of ['Closure','ClosureCorner','ClosureSeparation','HookTail','BendInsideRadius','FirstStart','FirstEnd'])
  delete d['tie'+k];
 for(const k of ['BarPairs','HookSides','PlaneOffsets'])delete d['crossTie'+k];
 if(c){
  Object.assign(d.stirrups,material('D22'),{spacing:.104});
  d.stirrupNominalAreaMm2=387.1;
 }else{
  d.cover=.04;
  d.stirrups.spacing=beamSchedule38(id[1]).s/1000;
  d.barLayerGroups=['bottom-1:1/2','top-1:3/4','side-left:5/7/9','side-right:6/8/10'];
  for(const side of ['start','end']){
   const end=side==='start'?'Start':'End';
   if(d[side+'Extension']>0){
    d['endSetback'+end]=d.cover;
    d[side+'Extension']=.4-.04-.0222+d.cover;
   }
  }
 }
}
function joint(j){
 for(const k of ['TieClosure','ClosureCorner','ClosureSeparation','HookTail','BendInsideRadius',
  'CrossTiePattern','CrossTieBarPairs','CrossTieHookSides','CrossTiePlaneOffsets'])delete j['joint'+k];
 Object.assign(j.reinforcement,material('D22'),{spacing:j.jointPanelHeight/6});
 j.barProductGrade='SD500S';
 j.jointFirstStart=j.jointFirstEnd=j.reinforcement.spacing/2;
}

export function trial38(){
 const config=Object.assign(studyOptions('R35'),{columnWidth:.8,footingEmbedment:.62,
  footingThickness:.79,footingBottomSpacing:75,rc34CoverX:.073,rc34CoverY:.055,
  columnHoop:10,columnFaceCount:7,closureSeparation:.0152});
 // The native uniform D16 top grid is a rejected comparator. The
 // supplemental D25 trial is checked separately and never auto-applied.
 delete config.footingTopSpacing;
 for(const [id,v] of Object.entries(config.beamDimensions)){
  const sizes=dims38[Number(id[2])-1],i=id[1]==='X'?0:2;
  v.B=sizes[i];v.H=sizes[i+1];
 }
 const model=createRc31Model(config),details=model.designDetails,cols=columns38();
 for(const [channel,type,define]of [['reinforcement','reinforcement-record',reinforcement],
  ['connections','connection-record',joint]]){
  const records=details[channel];
  details[channel]=[];
  for(const row of records){
   define(row,cols);
   row.sourceNote='C38 합성 검산. 후프·연결철근은 별도 좌표표 참조. 설계·제작 전송 금지.';
   stage(model,practicalCommandFromRecord(type,row),[]);
  }
 }
 for(const f of details.foundations)f.sourceNote='C38 가정. 균일 상부망 간섭으로 기각. 별도 좌표 검토 및 지반 검토 필요.';
 for(const d of details.reinforcement)for(const k of ['bar','stirrup'])
  validateCatalogMaterial(d,k,resolveMaterialRecord(model,d[k+'MaterialId']));
 const valid=validateModel(model);
 need38(valid.ok,'INPUT_'+JSON.stringify(valid.errors.slice(0,2)));
 need38(frameHash(model)===C38,'MODEL_'+frameHash(model));
 return model;
}
