import * as numeric from './numeric.js';
import {q4Shape,q4GeometryQuality,mitc4PlateLocal,recoverMitc4PlateResult} from '../../solver/shell/shellElementMath.js';
import {blockPattern,blockLDL} from '../../compute/sparse/blockLDL.js';
import {areaProps,project} from './strips.js';
import {headAverage,loadedArea} from './contact.js';
import {areaWeights} from './matArea.js';
import {matMesh} from './matMesh.js';
import {pileMatStrip} from './pileMatTable.js';

const requireMesh=(test,msg)=>{if(!test) throw Object.assign(new Error(msg),{mesh:true});};
const sum=(v,f)=>v.reduce((s,q,i)=>s+f(q,i),0);

// Consistent interpolation of pile displacements and applied forces. A point
// spring contributes k NᵀN, including all cross terms. Moving a point to the
// closest mesh edge within the input tolerance retains its eccentric couple.
function locate(grid,point,tol=0) {
  const x=point.x/1000,y=point.y/1000;
  for (const c of grid.cells) {
    if (x<c.x0-1e-8||x>c.x1+1e-8||y<c.y0-1e-8||y>c.y1+1e-8) continue;
    let u=0,v=0;
    for (let j=0;j<12;j++) {
      const a=q4Shape(c.corners,u,v);
      if(!a.ok) break;
      const r=x-sum(a.N,(s,i)=>s*c.corners[i].x),t=y-sum(a.N,(s,i)=>s*c.corners[i].y);
      if (Math.hypot(r,t)<1e-10) {
        if (Math.max(Math.abs(u),Math.abs(v))<=1+1e-7)
          return {n:a.N,ids:c.indexDofs.filter((_,i)=>i%3===0),dx:0,dy:0};
        break;
      }
      const [[a1,a2],[b1,b2]]=a.jacobian;
      u+=(r*b2-t*b1)/a.detJ;
      v+=(t*a1-r*a2)/a.detJ;
    }
  }
  if (tol>0) {
    const hit=grid.poly.map((p,i)=>project(p,grid.poly[(i+1)%grid.poly.length],[x,y])).sort((a,b)=>a.d-b.d)[0];
    if (hit.d<=tol) return {...locate(grid,{x:hit.q[0]*1000,y:hit.q[1]*1000}),dx:x-hit.q[0],dy:y-hit.q[1]};
  }
  requireMesh(false,'매트 경계 밖 지점·하중 확인');
}

function build(group,h,E,nu,t,faces) {
  const grid=matMesh(group,h);
  let minR=1;
  for (const c of grid.cells) {
    const q=q4GeometryQuality(c.corners);
    minR=Math.min(minR,q.minimumJacobianReciprocalCondition);
    requireMesh(q.aspectRatio<=4+1e-9&&minR>=.1-1e-9,'매트 요소 형상비·야코비안 확인');
    for (const s of ['x','y']) {
      const v=c.corners.map(n=>n[s]); c[s+'0']=Math.min(...v); c[s+'1']=Math.max(...v);
    }
    const plate=mitc4PlateLocal(c.corners,E,nu,t);
    requireMesh(plate.ok,'매트 요소 강성 확인');
    c.kg=plate.matrix;
  }
  const points=group.piles.map(p=>faces?headAverage(grid,p,group.diameter,locate):locate(grid,p));
  const pattern=blockPattern(grid.nodes,[...grid.cells,...points.map(p=>({indexDofs:p.ids}))]);
  return {...grid,faces,pads:new Map(),clipped:0,points,pattern,minimumRcond:minR,h};
}

function load(grid,actions,weight) {
  const b=new Float64Array(6*grid.nodes.length);
  let surface=weight;
  for (const a of actions) {
    if (a.zone && a.uniform) {
      if (!a.region && a.area===grid.area) surface+=a.N;
      else {
        requireMesh(a.region?.length,'부분 면하중 경계 누락');
        grid.pressure??=new Map();
        if (!grid.pressure.has(a.region)) grid.pressure.set(a.region,areaWeights(grid,a.region,locate));
        const {w,area}=grid.pressure.get(a.region);
        requireMesh(Math.abs(area-a.area)<1e-6,'부분 재하 매트 바깥 중첩 확인');
        for(const [i,q] of w)b[i]-=a.N*q/a.area;
      }
      continue;
    }
    const {ids,n,dx,dy}=loadedArea(grid,a,locate);
    for (const [k,i] of ids.entries()) {
      b[i]-=n[k]*a.N;
      b[i+1]+=n[k]*(a.Mx-a.N*dy);
      b[i+2]+=n[k]*(a.My+a.N*dx);
    }
  }
  for (const c of grid.cells) for (const [j,w] of c.weights.entries()) b[c.indexDofs[j*3]]-=surface*w/grid.area;
  return b;
}

const limit=(f,k,j)=>pileMatStrip({axis:k==='x'?'major':'minor',fc:f.fck,fy:f.fy,depth:f.depth,cover:f.cover,
  spacing:f.bars?.[k]?.spacing,bars:[f.bars?.[k]?.diameter],crossBar:f.bars?.[j]?.diameter});
// Recover at each cell *before* enveloping. Independently enveloped
// Mx, My and Mxy do not form a tensor and must not be rotated together.
export function plateAxes({moment:{Mx,My,Mxy},shear:{Qx,Qy}},angle) {
  const a=angle*Math.PI/180,c=numeric.cos(a),s=numeric.sin(a);
  return {Mx:c*c*Mx+s*s*My+2*s*c*Mxy,My:s*s*Mx+c*c*My-2*s*c*Mxy,
    Mxy:s*c*(My-Mx)+(c*c-s*s)*Mxy,Qx:c*Qx+s*Qy,Qy:-s*Qx+c*Qy};
}
function envelope(grid,u,key,E,nu,t,out,angle) {
  for (const c of grid.cells) {
    const field=recoverMitc4PlateResult(c.corners,c.indexDofs.map(i=>u[i]),E,nu,t);
    requireMesh(field.ok,'매트 중심 단면력 확인');
    for (const [name,value] of Object.entries(plateAxes(field,angle))) {
      if (!out[name] || Math.abs(value)>Math.abs(out[name].value)) out[name]={value,combo:key,at:c.center};
    }
  }
}

function solve(grid,k,material,loads,group,actions,angle) {
  const springs=grid.points.map(({ids,n})=>({indexDofs:ids,kg:n.map(a=>n.map(b=>a*b*k))}));
  const F=blockLDL(grid.nodes,[...grid.cells,...springs],grid.pattern);
  const peaks={},peaksByCombo={},combos={},reference=[];
  let error=0;
  const [x,y]=grid.centroid;
  for (const [id,b] of Object.entries(loads)) {
    const u=F.solve(b);
    const R=grid.points.map(({ids,n})=>-k*sum(ids,(i,j)=>u[i]*n[j]));
    const a=actions[id];
    const residual=[sum(R,r=>r)-a.N,
      sum(group.piles,(p,i)=>R[i]*(p.y/1000-y))+a.input.Mx,
      sum(group.piles,(p,i)=>R[i]*(p.x/1000-x))-a.input.My];
    const norm=Math.max(1,Math.abs(a.N),Math.abs(a.input.Mx),Math.abs(a.input.My));
    error=Math.max(error,...residual.map(v=>Math.abs(v)/norm));
    requireMesh(error<1e-6,'매트 수직력·양축 모멘트 검산 실패');
    combos[id]={min:Math.min(...R),max:Math.max(...R),residual};
    if (id==='service') {
      combos[id].reactions=R;
      for (const [j,p] of group.piles.entries()) if (p.reference?.combination==='D+L' && Number.isFinite(p.reference.printed))
        reference.push(R[j]-p.reference.printed);
    } else {
      const map=peaksByCombo[id]={};
      envelope(grid,u,id,...material,map,angle);
      for (const [name,v] of Object.entries(map))
        if(!peaks[name]||Math.abs(v.value)>Math.abs(peaks[name].value)) peaks[name]=v;
    }
  }
  const {min,max}=combos.service;
  return {k,combos,peaks,peaksByCombo,error,min,max,peakMm:max/k*1000,unseated:min<0,
    comparison:reference.length?{n:reference.length,meanAbsolute:sum(reference,Math.abs)/reference.length}:null};
}

// A dimensionless parameter study, NOT an estimate of the site's spring
// constant. k0 = Dp/(area per pile). User-supplied k is kept distinct.
// Free-edge linear plate, simultaneous frame actions and uniform self-weight.
// Point reactions are signed. A negative reaction needs a contact analysis.
export function reviewElasticMat(group,actions,cases,options) {
  const holds=['선형 매트·자유단·말뚝 축스프링 · 지반·군효과 및 지지조건 확인',
    '셀 중심 단면력은 집중부 메쉬 의존 · 펀칭·비틀림·철근 정착 별도'];
  try {
    const t=group.depth/1000,nu=options.nu??.2,E=group.ec?group.ec*1000:8.5e6*numeric.cbrt(group.fck+4);
    const {area}=areaProps(group),k0=E*t**3/(12*(1-nu**2))*group.piles.length/area;
    const input=group.axialStiffnessKNm;
    const ratios=options.ratios??[.25,1,4];
    requireMesh(Number.isFinite(k0)&&k0>0&&nu>=0&&nu<.5&&ratios.length>0&&ratios.length<=8&&Number.isFinite(options.recoveryAngle??0)&&
      ratios.every(x=>Number.isFinite(x)&&x>0)&&(input==null||Number.isFinite(input)&&input>0),'지점강성·포아송비·강성비 확인');
    const specs=input==null?ratios.map(r=>({k:r*k0,ratio:r})):[{k:input}];
    if (input==null) holds.push('축강성 미확정 · Dₚ/본당 면적 기준 강성비 검토');
    const passes=[],target=specs.find(x=>x.ratio===1)??specs[0];
    for (const [i,h] of [options.h??.92,options.fine??.56].entries()) {
      const grid=build(group,h,E,nu,t,options.faces);
      const loads=Object.fromEntries(Object.keys(actions).map(k=>[k,load(grid,actions[k],cases[k].factoredWeight)]));
      const rows=(i?[target]:specs).map(s=>({...s,...solve(grid,s.k,[E,nu,t],loads,group,cases,options.recoveryAngle??0)}));
      passes.push({h,loadedAreas:grid.pads.size,clipped:grid.clipped,cells:grid.cells.length,nodes:grid.nodes.length,aspect:grid.aspect,rcond:grid.minimumRcond,
        integralError:grid.error,rows});
    }
    const a=passes[0].rows.find(x=>x.k===target.k),fine=passes[1].rows[0];
    const change=Math.max(...a.combos.service.reactions.map((x,i)=>Math.abs(x-fine.combos.service.reactions[i])));
    if (passes.some(p=>p.rows.some(x=>x.unseated))) holds.push('인장 반력 발생 안 포함 · 이탈·인발 저항 확인');
    if (passes[0].cells===passes[1].cells) holds.push('경계 단차에 의해 동일 분할 · 추가 수렴 검토');
    return {id:group.id,k0,E,nu,t,area,source:input==null?'sensitivity':'input',passes,change,
      x:limit(group,'x','y'),y:limit(group,'y','x'),holds,status:'REVIEW',designTransferAllowed:false};
  } catch(e) {
    if(!e.mesh) throw e;
    return {id:group.id,status:'NOT_CHECKED',holds:[e.message],designTransferAllowed:false};
  }
}
