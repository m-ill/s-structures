import {rebarCatalogProduct,REBAR_CATALOG_ID} from '../../materials/rebarProductCatalog.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {barLayout,dimensions} from './sectionLayout.js';
import {requireInput,DESIGN_VERSION} from './input.js';
import {stableHash} from '../../core/stableHash.js';

export const geometryHash=({id,n1,n2,b,h,length,kind,materialId,sectionId,localAxes})=>
  stableHash({id,n1,n2,b,h,length,kind,materialId,sectionId,localAxes});

// Reopen a product book with the same manual-weight conventions. A
// previously added native weight is already enabled in the saved model.
export function reviewRequest(model) {
  const request={version:DESIGN_VERSION,model};
  const record=model?.meta?.sstructuresDesignAssumptions;
  if(!record)return request;
  const {checksum,...body}=record;
  requireInput(body.version===1&&checksum===stableHash(body),'DESIGN_COPY_INPUT');
  return {...request,...structuredClone(body.review)};
}

function readUniform(m,row,model) {
  const bars=row.bars;
  if(row.start!==0||row.end!==1||!bars?.length||row.stirrups?.legs!==2||
    row.barCatalogId!==REBAR_CATALOG_ID||row.stirrupCatalogId!==REBAR_CATALOG_ID||
    row.reinforcementForm!=='single-deformed'||row.concreteWeight!=='normal'||
    row.coverExposure!=='indoor'||row.chlorideExposure!=='none'||row.fireCoverRequired||
    row.abrasionCoverRequired||row.crossTieBarPairs?.length||!row.aggregateMaxSize)return null;
  if(row.stirrupForm!=='closed-rectangular-two-leg'||row.torsionDesignMode||
    row.torsionLongitudinalFraction||row.lapRequired||row.offset)return null;
  const tie=rebarCatalogProduct({diameter:row.stirrups.diameter*1000});
  if(!Number.isFinite(row.stirrups.area)||Math.abs(row.stirrups.area-tie.areaMm2/1e6)>1e-13)return null;
  const top=Math.max(...bars.map(b=>b.y)),bottom=Math.min(...bars.map(b=>b.y));
  const upper=bars.filter(b=>b.y===top).length,lower=bars.filter(b=>b.y===bottom).length;
  const fy=id=>resolveMaterialRecord(model,id)?.strength?.steel?.Fy;
  const value={top:upper,bottom:lower,side:(bars.length-upper-lower)/2,diameter:Number(bars[0].designation.slice(1)),
    tie:Number(tie.designation.slice(1)),
    cover:row.cover*1000,spacing:row.stirrups.spacing*1000,aggregate:row.aggregateMaxSize*1000,
    fy:fy(row.barMaterialId),fyt:fy(row.stirrupMaterialId??row.barMaterialId)};
  const s={...m,...value},g=dimensions(s);
  if(g.reason)return null;
  const expected=barLayout(s,g,g.inset),available=new Set(bars);
  for(const b of expected) {
    const match=[...available].find(a=>Math.abs(a.y-b.y)<1e-10&&Math.abs(a.z-b.z)<1e-10&&
      a.designation===b.designation&&Math.abs(a.area-b.area)<1e-13);
    if(!match)return null;
    available.delete(match);
  }
  return available.size?null:value;
}

export function storedSeed(m,model,settings) {
  const rows=model.designDetails?.reinforcement?.filter(r=>r.memberId===m.id)??[];
  if(!rows.length)return {basis:'generated'};
  const locked=rows.some(r=>r.locked===true);
  const stored=rows.length===1&&!m.detailChannels?.includes('splices')?readUniform(m,rows[0],model):null;
  if(stored){
    const assumptions=model.meta?.sstructuresDesignAssumptions;
    if(assumptions){
      requireInput(assumptions.version===1&&Array.isArray(assumptions.members),'DESIGN_COPY_INPUT',m.id);
      const matched=assumptions.members.filter(a=>a.id===m.id);
      requireInput(matched.length<=1,'DESIGN_COPY_INPUT',m.id);
      if(matched.length) {
        const r=matched[0];
        requireInput(r.geometry===geometryHash(m),'DESIGN_ASSUMPTIONS_CHANGED',m.id);
        stored.tolerance=r.tolerance;
        if(r.clearLength!==undefined)stored.clearLength=r.clearLength;
      }
    }
    return {basis:'provided',stored,locked};
  }
  // Multiple zones, assemblies and historical records must never be flattened
  // to a fictitious "existing" cage or overwritten in a proposal.
  requireInput(settings.independentLayout&&!locked,'DESIGN_EXISTING_DETAIL_REVIEW',m.id);
  return {basis:'independent'};
}
