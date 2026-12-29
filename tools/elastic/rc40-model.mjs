// C40, independent trial at fc=40. The scalar model describes the gross
// frame and the longitudinal bars. The actual D16 paths, extra legs,
// tolerances and nonuniform elevations require the separate field schedule.
import assert from 'node:assert/strict';
import {trial39,C39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {validateModel} from '../../src/core/model.js';
import {rebarCatalogProduct,validateCatalogMaterial} from '../../src/materials/rebarProductCatalog.js';
import {resolveMaterialRecord} from '../../src/materials/registry.js';
import {columns,params} from './rc40-cage.mjs';
const {abs,sign,PI}=Math;
export const C40='9f183995cbc2ce33cf3c03c8f401542943d275c6828debf73197ed40bc57cd87';
export const nominal=[89,68,68], limits=[97,75,75], shifts=[0,5.8,4.5], edges=[327.5,323.8,325.8];
export const cover=450-params.P-15.9/2;
const mm=x=>Math.round(x*1e6)/1e9;
function product({designation,x,y,diameter:db,area:A}){
 const p=rebarCatalogProduct({designation,diameter:Number(designation.slice(1))});
 assert.equal(p.diameterMm,db);
 assert.equal(p.areaMm2,A);
 const diameter=p.diameterMm/1000,area=p.areaMm2/1e6;
 return {designation,diameter,area,unitMassKgPerM:p.unitMassKgPerM,geometricArea:PI*diameter**2/4,
  y:mm(x),z:mm(y),nominalArea:area};
}
export function trial40(){
 const model=trial39();
 assert.equal(frameHash(model),C39);
 const note='C40 검산용. 비균등 간격과 추가 연결철근은 C40 별첨 좌표표 참조. 제작·설계 전송 금지.';
 let count=0;
 for(const r of model.designDetails.reinforcement){
  const id=r.memberId;
  r.sourceNote=note;
  if(id[0]==='C'){
   r.bars=columns().map(product);
   r.cover=mm(cover);
   r.stirrups.spacing=mm(nominal[Number(id[1])-1]);
  }else{
   const i=Number(id[2])-1;
   for(const b of r.bars)if(abs(b.y)>.25){
    assert(abs(b.diameter-.0127)<1e-9);
    b.y=sign(b.y)*mm(abs(b.y)*1000-shifts[i]);
    if(i>0)count++;
   }
   for(const side of ['start','end'])if(r[side+'Extension']>0)
    r[side+'Extension']=mm(450-cover-15.9)+r.cover;
  }
  for(const k of ['bar','stirrup'])validateCatalogMaterial(r,k,resolveMaterialRecord(model,r[k+'MaterialId']));
 }
 for(const j of model.designDetails.connections){
  const i=Number(j.nodeId[1])-1;
  j.sourceNote=note;
  j.jointCover=mm(cover);
  j.reinforcement.spacing=.1325;
  j.jointFirstStart=j.jointPanelHeight/2-mm(edges[i]);
  j.jointFirstEnd=j.jointPanelHeight/2-mm(i===2?331.25:edges[i]);
 }
 assert.equal(count,56);
 const v=validateModel(model);
 assert(v.ok,JSON.stringify(v.errors?.slice(0,2)));
 assert.equal(frameHash(model),C40);
 return model;
}
