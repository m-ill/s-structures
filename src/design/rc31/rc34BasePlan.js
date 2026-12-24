import {requireBase,matchBase} from './rc34BaseStrength.js';

// KDS 41 17 00 7.2.7 Eq. 7.2-12, tau=1 for three stories. Input force
// patterns only. For wind this is the ordinary first moment of the loads.
// Moments are positive toward the loading axis (+My for X, -Mx for Y).
export function baseOverturning(model,run) {
  const nodes=new Map(model.nodes.map(n=>[n.id,n]));
  const bases=model.stories.map(s=>s.baseZ),results=[];
  requireBase(bases.length===3 && bases.every((z,i)=>!i || z>bases[i-1]),'STORIES');
  for(const combo of model.loadCombinations) {
    const lateral=model.loadCases.filter(c=>combo.factors[c.id] && ['seismic','wind'].includes(c.type));
    if(!lateral.length)continue;
    const [{direction:axis,type,id}]=lateral;
    requireBase(lateral.length===1 && ['x','y'].includes(axis),'UNIDIRECTIONAL');
    const rx=run.responses.find(x=>x.id===combo.id).reactions;
    const center=rx.reduce((s,r)=>s+nodes.get(r.node)[axis],0)/rx.length;
    const arm=id=>nodes.get(id)[axis]-center;
    let shear=0,gravity=0;
    const moments=bases.map(()=>0);
    for(const p of model.loads) {
      const factor=combo.factors[p.case];
      if(!factor)continue;
      if(p.case===id) {
        requireBase(p.type==='nodal' && ['+'+axis,'-'+axis].includes(p.dir),'FLOOR_FORCE');
        const load=p.P*factor*(p.dir[0]==='+'?1:-1);
        shear+=load;
        bases.forEach((z,i)=>{ moments[i]+=load*Math.max(0,nodes.get(p.node).z-z); });
      } else {
        requireBase(p.dir==='-z' && ['nodal','udl'].includes(p.type),'GRAVITY');
        if(p.type==='nodal')gravity+=factor*p.P*arm(p.node);
        else {
          const m=model.members.find(x=>x.id===p.member);
          const length=Math.hypot(...['x','y','z'].map(k=>nodes.get(m.n1)[k]-nodes.get(m.n2)[k]));
          gravity+=factor*p.w*length*(arm(m.n1)+arm(m.n2))/2;
        }
      }
    }
    matchBase(shear,-rx.reduce((s,r)=>s+r['r'+axis],0),'BASE_SHEAR');
    const recovered=rx.reduce((s,r)=>s+r.rz*arm(r.node)+(axis==='x'?-r.rmy:r.rmx),0);
    const difference=recovered-gravity-moments[0];
    requireBase(Number.isFinite(difference),'BASE_MOMENT');
    if(run.screen)matchBase(recovered,gravity+moments[0],'LINEAR_MOMENT');
    results.push({comboId:combo.id,type,axis,shear,moments,gravity,recovered,difference});
  }
  requireBase(results.length===16 && results.filter(x=>x.type==='seismic').length===8,'LATERAL_SCOPE');
  return {bases,seismicTau:1,loadPatternQualified:false,results};
}

// Whole mm input grid. No epsilon on the 200 mm project boundary.
const mm=value=>{
  const n=Math.round(1000*value);
  requireBase(Number.isSafeInteger(n) && n/1000===value,'PLAN_GRID');
  return n;
};
export function basePairs(model,footings) {
  const nodes=footings.map(f=>model.nodes.find(n=>n.id===f.nodeId));
  requireBase(nodes.every(n=>n?.support==='fixed' && n.z===nodes[0].z),'SUPPORT_GRID');
  return nodes.flatMap((a,i)=>nodes.slice(i+1).map(b=>({
    a:a.id,b:b.id,dx:Math.abs(mm(a.x)-mm(b.x)),dy:Math.abs(mm(a.y)-mm(b.y))
  })));
}
export const gap=(p,w)=>Math.hypot(Math.max(p.dx-w,0),Math.max(p.dy-w,0));

// Shift the column (+x,+y) relative to the footing. Its axial reaction P
// moves, while the footing weight stays at the centre. Full contact ends at
// |Mx+P*y|+|My-P*x| = N*B/6. Signed intervals hold the other axis fixed at 0.
export function baseContactLimit(B,N,P,mx,my) {
  const R=N*B/6,rx=R-Math.abs(mx),ry=R-Math.abs(my),k=1000/P;
  const oneAxisMm=(rx-Math.abs(my))*k,perAxisMm=oneAxisMm/2;
  const xRangeMm=[(my-rx)*k,(my+rx)*k],yRangeMm=[(-mx-ry)*k,(-mx+ry)*k];
  requireBase(B>0 && N>=P && P>0 && perAxisMm>0 &&
    [B,N,P,mx,my,oneAxisMm,...xRangeMm,...yRangeMm].every(Number.isFinite),'OFFSET_DOMAIN');
  return {perAxisMm,oneAxisMm,radiusMm:Math.SQRT1_2*oneAxisMm,xRangeMm,yRangeMm};
}

// Invert the same inequalities as the placement sensitivity below. These
// are conditional boundaries, not field tolerances. Increasing one variable
// holds the other two at the explicitly listed trial values.
export function baseLimits(f,s,width,rows,assembly) {
  const {positionMm:t,depthMm:d,scenarios:[{endMm:e}]}=assembly;
  const controlling=(values,trial)=>{
    const [governing,limitMm]=Object.entries(values).sort((a,b)=>a[1]-b[1])[0];
    requireBase(Object.values(values).every(Number.isFinite),'PLACEMENT_DOMAIN');
    return {governing,limitMm,reserveMm:limitMm-trial,limitsMm:values};
  };
  const critical=rows.reduce((a,b)=>a.contactLimit.perAxisMm<=b.contactLimit.perAxisMm?a:b);
  const {entityId,comboId,contactLimit}=critical,limitMm=contactLimit.perAxisMm;
  matchBase(limitMm,width.pressureReserveMm,'CONTACT_BOUNDARY');
  const tieToleranceMm=1e-6,near=rows.filter(r=>r.contactLimit.perAxisMm-limitMm<=tieToleranceMm);
  const contact={entityId,comboId,...contactLimit,limitMm,reserveMm:limitMm-t,
    tieToleranceMm,ties:near.map(({entityId,comboId})=>({entityId,comboId}))};
  const mat=1000*Math.min(...s.assembly.layers.map(x=>x.available-x.required));
  const barEnd=controlling({
    columnDevelopment:width.embedReserveMm,bottomCrossing:width.verticalGapReserveMm-d,
    matDevelopment:mat-t,punchingExtension:width.extensionMm-t-d/2
  },e);
  const position=controlling({contact:limitMm,plan:width.clearMm,topCrossing:width.topReserveMm,
    matDevelopment:mat-e,punchingExtension:width.extensionMm-e-d/2},t);
  const depth=controlling({cover:1000*f.cover-assembly.assumedEarthCoverMm,
    bottomCrossing:width.verticalGapReserveMm-e,punchingExtension:2*(width.extensionMm-t-e)},d);
  return {contact,barEnd,position,depth,trialMm:{position:t,depth:d,barEnd:e},
    scope:'Geometry and contact only. Positive contact requires a strict inequality. Shear bounds only at trial offsets.'};
}

// Sensitivity envelope, not a construction specification. KDS 14 20 50
// 4.2.1 and 4.3.1. The end classification and exposure are unresolved.
export function baseAssembly(f,s,width,footingCount) {
  requireBase(s.d>.2 && width?.isInput,'ASSEMBLY_SCOPE');
  const t=10,depth=13,cover=1000*f.cover;
  const scenario=end=>{
    const marginsMm={
      cover:cover-75-depth,underForm:cover-75-7,
      plan:2*(width.clearMm-t),topCrossing:width.topReserveMm-t,
      columnDevelopment:width.embedReserveMm-end,
      bottomCrossing:width.verticalGapReserveMm-end-depth,
      matDevelopment:1000*Math.min(...s.assembly.layers.map(x=>x.available-x.required))-t-end,
      punchingExtension:width.extensionMm-t-end-depth/2
    };
    return {endMm:end,marginsMm,negativeMargins:Object.keys(marginsMm).filter(k=>marginsMm[k]<0)};
  };
  return {...s.assembly,totalCrossings:s.assembly.crossings*footingCount,
    assumedEarthCoverMm:75,nominalCoverReserveMm:cover-75,positionMm:t,depthMm:depth,
    qMinAtOffset:width.qMinAt10mm,scenarios:[scenario(25),scenario(50)],
    endClassificationVerified:false,exposureVerified:false,siteToleranceVerified:false};
}

// Grid follows the footing. Column bars follow the frame. The extra
// placement gap is an RC31 input assumption, not a site tolerance.
function crossing(side,f,bars,pitch) {
  const top=f.reinforcement.topB,edge=f.cover+top.diameter/2,span=side-2*edge;
  let best=null;
  for(let n=1;n<100;n++) {
    const step=pitch??Math.floor(span*1e4/n+1e-8)/1e4;
    if(step<.075 || step>.155) continue;
    let clear=Infinity;
    for(const p of bars) for(const x of [p.x,p.y]) {
      const i=Math.min(Math.floor(span/step+1e-10),Math.max(0,Math.round((x+span/2)/step)));
      clear=Math.min(clear,Math.abs(x+span/2-i*step)-(p.diameter+top.diameter)/2);
    }
    if(!best || clear>best.clear)best={clear,step};
    if(pitch!==undefined)break;
  }
  requireBase(best && Number.isFinite(best.clear),'TOP_GRID');
  return best;
}

// Fixed reactions at the column top. Self weight remains centered. Offsetting
// a footing by t in each axis adds 2*Ncolumn*t to the worst absolute moment
// sum. Opposite errors close the facing-edge gap by 2*t.
export function baseWidths(f,s,pairs,rows) {
  const {bottomB:bar,topB:top}=f.reinforcement;
  const placement=Math.max(.025,top.diameter,4*f.aggregateMaxSize/3);
  const actual=mm(f.B),required=mm(f.footprintClearance);
  const sizes=new Set([3150,3160,3170,3173,3175,3178,3180,3190,3200,actual]);
  return [...sizes].sort((a,b)=>a-b).map(sideMm=>{
    const B=sideMm/1000,isInput=sideMm===actual;
    const gaps=pairs.map(p=>gap(p,sideMm)),minGapMm=Math.min(...gaps);
    requireBase(minGapMm>0 && pairs.every(p=>Math.max(p.dx,p.dy)>=sideMm+minGapMm),'ORTHOGONAL_GRID');
    const q=(r,offset)=>6*(Math.abs(r.mx)+Math.abs(r.my)+.002*offset*r.columnN)/B**3;
    const mean=r=>r.weightPressure+r.columnN/B**2;
    const minAt=t=>Math.min(...rows.map(r=>mean(r)-q(r,t)));
    const bars=Math.floor((B-2*f.cover-bar.diameter)/bar.spacing+1e-10)+1;
    const layout=crossing(B,f,s.bars,isInput?top.spacing:undefined);
    const clearMm=(minGapMm-required)/2,extensionMm=((B-s.b)/2-f.cover-f.thickness-s.ld)*1000;
    const topReserveMm=(layout.clear-placement)*1000;
    const pressureReserveMm=Math.min(...rows.map(r=>(mean(r)-q(r,0))*B**3*1000/(12*r.columnN)));
    return {sideMm,isInput,minGapMm,clearMm,pairsAtLimit:gaps.filter(v=>v===required).length,
      faceProjectionMm:(B-f.columnWidth)*500,extensionMm,pressureReserveMm,
      qMin:minAt(0),qMinAt10mm:minAt(10),qMinAt15mm:minAt(15),
      qMaxService:Math.max(...rows.filter(r=>r.purpose==='service').map(r=>mean(r)+q(r,0))),
      bars,bottomSpacingMm:bar.spacing*1000,steelReserveMm2:1e6*(bars*bar.area-B*Math.min(.002*f.thickness,.0018)),
      topSpacingMm:1000*layout.step,topReserveMm,
      verticalGapReserveMm:1000*(f.thickness-f.cover-2*bar.diameter-f.columnEmbedmentLength-placement),
      embedReserveMm:1000*(f.columnEmbedmentLength-s.below),
      horizontalReserveMm:Math.min(clearMm,extensionMm,pressureReserveMm,topReserveMm)};
  });
}
