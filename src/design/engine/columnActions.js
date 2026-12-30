import {strength,shear} from './sectionForces.js';
import {dimensions,depths,barLayout} from './sectionLayout.js';
import {memberStrainAudit} from '../rc/kdsStrain.js';
import {actions} from './state.js';

// This veto is scoped to ONE group with its neighbours held fixed. A cage
// with another pitch and identical bar coordinates has the same P-M problem:
// the gross frame stiffness, dead load and every signed cut are identical.
// Never carry a veto to another frame, group, or change of bar coordinates.
export const cageKey=c=>[c.b,c.h,c.diameter,c.top,c.bottom,c.side,c.tie,c.cover].join('/');

function witness(rows,score){
  let peak=-Infinity,at=null;
  for(const d of rows){
    const v=score(d);
    if(v>peak){peak=v;at=d;}
  }
  return at;
}

// Evaluate actual cuts with the design kernel. Order has no effect on a pass:
// only a demonstrated failure can stop a candidate early. Any surviving
// candidate still has to pass ALL original checks and placement scenarios.
export function columnProbes(env,next,ids,data,prepared) {
  return next.map((s,j)=>{
    const m=data[ids[j]],g=dimensions(s);
    if(!prepared.has(m)){
      const cuts=actions(m,s);
      const flexure=d=>Math.abs(d.My)/s.b+Math.abs(d.Mz)/s.h;
      const important=[witness(cuts,flexure),witness(cuts,d=>-d.N),witness(cuts,d=>d.N),
        witness(cuts,d=>-Math.abs(d.N))].filter(Boolean);
      const shearAt=key=>[...new Set([witness(cuts,d=>Math.abs(d[key])),
        witness(cuts,d=>d.N>0?Math.abs(d[key]):-Infinity)].filter(Boolean))];
      prepared.set(m,{cuts,important:[...new Set(important)],y:shearAt('Vy'),z:shearAt('Vz')});
    }
    return {s,g,rows:prepared.get(m)};
  });
}

export function shearVeto(probes,target){
  for(const {s,g,rows} of probes){
    const d=depths(s,g.inset+s.tolerance);
    if(2*(g.inset+s.tolerance)>=Math.min(s.b,s.h)||g.area>=s.b*s.h)continue;
    for(const axis of ['y','z']){
      if((s.clearLength??s.length)*1000<=4*(axis==='y'?s.h:s.b)+1e-8)continue;
      for(const cut of rows[axis]){
        const c=shear(s,g,d[axis],axis,s.spacing+2*s.tolerance,cut,false);
        if(c.status==='NG'||c.forceRatio>target||c.upperPitchRatio>target)return true;
      }
    }
  }
  return false;
}

export function momentVeto(probes,env){
  for(const {s,g,rows:{cuts,important}} of probes){
    if(2*(g.inset+s.tolerance)>=Math.min(s.b,s.h)||g.area>=s.b*s.h)continue;
    const audit=memberStrainAudit(s,cuts,{columnStrain:env.settings.columnStrain,
      initialColumnQualified:s.initialColumnQualified});
    const inset=g.inset+s.tolerance;
    const pm=strength(s,g,barLayout(s,g,inset),inset,env.context,audit);
    for(const d of important){
      const c=pm(d);
      if(c.status==='NG'||Math.max(c.forceRatio??0,c.axialRatio??0)>env.settings.target)
        return {id:c.id,comboId:d.comboId,reason:c.status==='NG'?c.reason:'reserve'};
    }
  }
  return null;
}
