import {rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {memberCandidateCommands} from '../rc/memberCandidateCommands.js';
import {perimeterBarLayout} from '../rc/perimeterBarLayout.js';
import {fitSpatialHoopBars,verifiesSpatialHoopSupport} from '../rc/fitSpatialHoopBars.js';
import {outerHoopClosure} from '../rc/outerHoopClosure.js';
import {resizeSpatialHoopCoordinates} from '../rc/resizeSpatialHoopCoordinates.js';
import {remapSpliceBars,remapSplicePartition} from '../rc/remapSpliceBars.js';
import {coordinates,faceLayout,requireChange} from './changesInput.js';

const keys=['bottom','top','left','right'];
const sameProduct=(a,b)=>['designation','diameter','nominalAreaMm2'].every(k=>a[k]===b[k]);
const equal=(a,b)=>Math.abs(a-b)<1e-9;
// Conversion between the stored m² and catalogue mm² can change the last
// floating point digit. A resize keeps the original product data verbatim.
const equivalentProduct=(a,b)=>a.designation===b.designation&&equal(a.diameter,b.diameter)&&
  equal(a.nominalAreaMm2,b.nominalAreaMm2);
const toInput=bars=>bars.map(b=>({...b,diameter:b.diameter*1000}));

// Different math libraries can move a fitted tangency by a few femtometres.
// Canonicalize only the coordinates returned by the numerical fit, at a
// precision finer than its 1e-11 m stopping tolerance. Require the existing
// contact and support checks again before storing any new bar position.
function fittedPositions(detail,section,options){
  const fit=fitSpatialHoopBars(detail,section,options);
  requireChange(fit.status==='OK',fit.reason,detail.memberId,detail.id);
  const bars=fit.bars.map((bar,i)=>{
    const old=detail.bars[i],copy={...bar};
    for(const key of ['y','z'])if(bar[key]!==old[key])copy[key]=Number(bar[key].toFixed(12));
    return copy;
  });
  requireChange(verifiesSpatialHoopSupport({...detail,bars},section),
    'PROJECT_HOOP_REFIT_REVIEW',detail.memberId,detail.id);
  return bars;
}

// Keep cover, bend and closure inputs unchanged. The existing numerical
// contact solver re-fits the corner bars against their actual spatial paths.
function moveSection(d,input,prior,target) {
  if(prior.B===target.B&&prior.H===target.H)return input.bars;
  if(d.tieBendInsideRadius&&d.stirrups) {
    const moved=resizeSpatialHoopCoordinates(d,prior,target);
    const fitted=fittedPositions({...d,bars:moved},target,
      {source:{detail:d,section:prior},transfer:'section-resize'});
    return input.bars.map((b,i)=>({...b,y:fitted[i].y,z:fitted[i].z}));
  }
  // Non-spatial rectangular layouts retain the offset of each outside
  // face. Along a face, redistribute the interior centres proportionally.
  const bounds=axis=>Math.max(...d.bars.map(b=>Math.abs(b[axis])));
  const y=bounds('y'),z=bounds('z');
  requireChange(y>0&&z>0,'PROJECT_SECTION_RESIZE_MAPPING_REQUIRED',d.memberId,d.id);
  return input.bars.map(b=>({...b,y:b.y*(1+(target.H-prior.H)/(2*y)),
    z:b.z*(1+(target.B-prior.B)/(2*z))}));
}

// For each direction retain the original hook side and signed separation.
// A new direction needs an explicit hook/plane design from the project.
export function mapTiePattern(from,to,original,next,prefix='crossTie') {
  const field=k=>prefix+k;
  const fail='PROJECT_CROSS_TIE_PATTERN_REQUIRED';
  const source=original[field('BarPairs')]??[];
  requireChange(source.join('|')===from.pairs.join('|'),fail,original.memberId,original.id);
  const values={};
  for(const k of ['HookSides','PlaneOffsets']) {
    const old=original[field(k)];
    requireChange(old?.length===source.length,fail,original.memberId,original.id);
    const mapped=[];
    for(const first of [true,false]) {
      const part=first?old.slice(0,from.yCount-2):old.slice(from.yCount-2);
      const count=(first?to.yCount:to.zCount)-2;
      if(part.length===count)mapped.push(...part);
      else if(count) {
        requireChange(new Set(part).size===1,fail,original.memberId,original.id);
        mapped.push(...Array(count).fill(part[0]));
      }
    }
    values[field(k)]=mapped;
  }
  requireChange(to.pairs.length>0,fail,original.memberId,original.id);
  Object.assign(next,values,{[field('BarPairs')]:to.pairs});
}

function generatedCage(d,input,prior,next) {
  const faces=faceLayout(d,prior.role,prior);
  const generate=t=>{
    const section=coordinates(t);
    // An explicitly paired edit may start from a beam with a different
    // side product. Reconstruct that exact source before changing its main bars.
    const split=prior.separateMainEditable&&t.barSize==null;
    const product=split||t.barSize!==prior.barSize?rebarCatalogProduct({diameter:split?prior.mainBarSize:t.barSize}):null;
    const template=product?[{designation:product.designation,nominalAreaMm2:product.areaMm2,
      diameter:product.diameterMm}]:input.bars;
    const layout=perimeterBarLayout(template,{...section,cover:d.cover,
      tieDiameter:d.stirrups.diameter,insideRadius:d.tieBendInsideRadius,
      yCount:t.yCount??faces.top.length,zCount:t.zCount??faces.left.length+2});
    const bars=layout.bars.map(b=>({...b,diameter:b.diameter/1000}));
    const fitted=fittedPositions({...d,bars,...(d.barLayerGroups?{barLayerGroups:layout.barLayerGroups}:{})},section);
    const built={...layout,bars:toInput(fitted)};
    if(split)sideProduct(d,built,{...t,sideBarSize:null},t);
    return built;
  };
  const from=generate(prior),to=generate(next);
  requireChange(from.bars.length===input.bars.length&&from.bars.every((b,i)=>
    equal(b.y,input.bars[i].y)&&equal(b.z,input.bars[i].z)&&
    (!prior.separateMainEditable||equivalentProduct(b,input.bars[i]))),'PROJECT_COLUMN_CAGE_MAPPING_REQUIRED',d.memberId,d.id);
  if(from.yCount!==to.yCount||from.zCount!==to.zCount)mapTiePattern(from,to,input,input);
  input.bars=to.bars;
  if(input.barLayerGroups)input.barLayerGroups=to.barLayerGroups;
}

function replaceFaces(d,input,prior,next) {
  const faces=faceLayout(d,prior.role,prior);
  const counts=prior.role==='column'?
    {bottom:next.yCount,top:next.yCount,left:next.zCount-2,right:next.zCount-2}:
    {bottom:next.bottomCount,top:next.topCount,left:faces.left.length,right:faces.right.length};
  const bars=[],indices={},oldToNew=new Map();
  for(const key of keys) {
    const ids=faces[key],n=counts[key];
    const along=key==='top'||key==='bottom'?'z':'y';
    const transverse=along==='y'?'z':'y';
    const old=ids.map(i=>input.bars[i-1]);
    const low=along==='z'?old[0]:input.bars[(key==='left'?faces.bottom[0]:faces.bottom.at(-1))-1];
    const high=along==='z'?old.at(-1):input.bars[(key==='left'?faces.top[0]:faces.top.at(-1))-1];
    const seed=old[0]??low;
    if(n!==ids.length) {
      requireChange(old.every(b=>sameProduct(seed,b)&&equal(seed[transverse],b[transverse]))
        &&(old.length||sameProduct(low,high)),'PROJECT_MIXED_FACE_MAPPING_REQUIRED',d.memberId,d.id);
    }
    const dest=[];
    for(let i=0;i<n;i++) {
      const t=along==='z'?i/(n-1):(i+1)/(n+1);
      const b=n===ids.length?old[i]:{...seed,[along]:low[along]*(1-t)+high[along]*t};
      dest.push(bars.push(b));
      const index=along==='z'?t*(ids.length-1):t*(ids.length+1)-1;
      if(equal(index,Math.round(index))&&ids[Math.round(index)])oldToNew.set(ids[Math.round(index)],bars.length);
    }
    indices[key]=dest;
  }
  // Keep indices of retained corners, side bars, and exact matches when
  // adding steel. New bars occupy the remaining slots in face order.
  const indexMap=new Map();
  for(const [oldIndex,newIndex] of oldToNew)if(oldIndex<=bars.length)indexMap.set(newIndex,oldIndex);
  const used=new Set(indexMap.values());
  let free=1;
  for(let i=1;i<=bars.length;i++)if(!indexMap.has(i)) {
    while(used.has(free))free++;
    indexMap.set(i,free++);
  }
  for(const k of keys)indices[k]=indices[k].map(i=>indexMap.get(i));
  if(input.crossTieBarPairs)input.crossTieBarPairs=input.crossTieBarPairs.map(pair=>pair.split(':').map(id=>{
    const n=oldToNew.get(Number(id));
    requireChange(n,'PROJECT_TIED_BAR_RELOCATED',d.memberId,d.id);
    return indexMap.get(n);
  }).join(':'));
  if(input.barLayerGroups) {
    const names=['bottom-1','top-1','side-left','side-right'];
    input.barLayerGroups=keys.flatMap((key,k)=>indices[key].length?[names[k]+':'+indices[key].join('/')]:[]);
  }
  input.bars=[];
  for(const [i,b] of bars.entries())input.bars[indexMap.get(i+1)-1]=b;
}

function sideProduct(d,input,prior,next) {
  if(!next.sideBarSize||next.sideBarSize===prior.sideBarSize&&next.barSize===prior.barSize)return;
  const product=rebarCatalogProduct({diameter:next.sideBarSize});
  const faces=faceLayout({...d,bars:input.bars,barLayerGroups:input.barLayerGroups},prior.role,next);
  const edge=next.B/2000-d.cover-d.stirrups.diameter;
  for(const i of [...faces.left,...faces.right]) {
    const b=input.bars[i-1];
    requireChange(equal(Math.abs(b.z)+b.diameter/2000,edge),'PROJECT_SIDE_PRODUCT_MAPPING_REQUIRED',d.memberId,d.id);
    Object.assign(b,{diameter:product.diameterMm,designation:product.designation,
      nominalAreaMm2:product.areaMm2,z:Math.sign(b.z)*(edge-product.diameterMm/2000)});
  }
}

// On the side opposite a hoop's closure, a new interior bar must touch
// the straight segment. Locate the two corners at its actual tangencies;
// do not move a fitted hook corner or relax the spatial contact predicate.
function fitBeamRow(d,input,prior,next) {
  if(!d.stirrups||d.tieClosure!=='standard-135'||!input.barLayerGroups)return;
  const section=coordinates(next),closure=outerHoopClosure(d,section);
  if(closure.path?.status!=='OK')return;
  const sign=d.tieClosureCorner.startsWith('+')?-1:1;
  const face=sign>0?'top':'bottom',key=face+'Count';
  if(prior[key]===next[key]||next[key]<=2)return;
  const copy={...d,barLayerGroups:input.barLayerGroups,
    bars:input.bars.map(b=>({...b,diameter:b.diameter/1000}))};
  const ids=faceLayout(copy,'beam',next)[face];
  const edge=sign*(section.H/2-d.cover-d.stirrups.diameter/2);
  const segment=closure.path.primitives.find(p=>p.kind==='line'&&equal(p.start[1],edge)&&equal(p.end[1],edge));
  if(!segment)return;
  const [a,b]=[segment.start[2],segment.end[2]].sort((x,y)=>x-y);
  for(const [j,i] of ids.entries()) {
    const bar=copy.bars[i-1];
    bar.y=edge-sign*(bar.diameter+d.stirrups.diameter)/2;
    bar.z=a+(b-a)*j/(ids.length-1);
  }
  if(verifiesSpatialHoopSupport(copy,section))input.bars=toInput(copy.bars);
}

export function unsupportedInteriorContact(d,section) {
  if(!d.barLayerGroups||d.tieClosure!=='standard-135'||!d.stirrups)return false;
  const faces=faceLayout(d,'beam',section);
  for(const ids of [faces.top,faces.bottom])for(const i of ids.slice(1,-1)) {
    const b=d.bars[i-1];
    if(!equal(Math.abs(b.y)+b.diameter/2+d.stirrups.diameter+d.cover,section.H/2000))return true;
  }
  return false;
}

// Start with versioned practical commands so every unedited field, splice
// and lock keeps the same owner as a regular candidate transaction.
export function cageCommands(model,details,prior,next) {
  const originals=details.map(r=>practicalCommandFromRecord('reinforcement-record',r));
  const {commands}=memberCandidateCommands(model,originals);
  const countChange=['topCount','bottomCount','yCount','zCount'].some(k=>next[k]!==prior[k]);
  for(const [i,original] of originals.entries()) {
    const d=details[i],input=commands.find(c=>c.type==='reinforcement-record'&&c.id===d.id);
    if(next.barSize!==prior.barSize||countChange&&prior.role==='column'&&d.tieBendInsideRadius&&d.stirrups) {
      generatedCage(d,input,prior,next);
      if(countChange&&prior.role==='beam')replaceFaces(d,input,prior,next);
    }
    else {
      // Use the verified generator for a matching cage on a new section.
      // A later revision can then change its count or product again. A
      // noncanonical layout follows the original spatial resize mapping.
      let rebuilt=false;
      const resize=prior.B!==next.B||prior.H!==next.H;
      const identityOnly=(prior.barSize||prior.separateMainEditable)&&d.stirrups&&d.tieBendInsideRadius&&
        d.tieClosure==='standard-135'&&next.sideBarSize===prior.sideBarSize;
      if(!countChange&&resize&&identityOnly) {
        try {
          const fit=structuredClone(input);
          generatedCage(d,fit,prior,next);
          // A lap or a batch may prevent changing products. A pure resize
          // retains every original index and attribute, including lap hosts.
          requireChange(fit.bars.length===input.bars.length&&fit.bars.every((b,i)=>equivalentProduct(b,input.bars[i])),
            'PROJECT_BAR_PRODUCT_MAPPING_REQUIRED',d.memberId,d.id);
          const bars=input.bars.map((b,i)=>({...b,y:fit.bars[i].y,z:fit.bars[i].z}));
          requireChange(verifiesSpatialHoopSupport({...d,bars:bars.map(b=>({...b,diameter:b.diameter/1000}))},coordinates(next)),
            'PROJECT_HOOP_REFIT_REVIEW',d.memberId,d.id);
          input.bars=bars;
          rebuilt=true;
        }
        catch(error) {
          if(!error.code)throw error;
        }
      }
      if(!rebuilt)input.bars=moveSection(d,input,coordinates(prior),coordinates(next));
      if(countChange)replaceFaces(d,input,prior,next);
    }
    if(prior.role==='beam') {
      sideProduct(d,input,prior,next);
      if(countChange)fitBeamRow(d,input,prior,next);
    }
    // Re-selecting an earlier identical cage must restore the stored
    // coordinates verbatim, including digits from an older fit.
    if(d.version>1&&d.stirrups&&d.tieBendInsideRadius){
      const same=(a,b)=>['y','z'].every(k=>a[k]===b[k]||a[k]===Number(b[k].toFixed(12)));
      const old=model.designDetails.reinforcement.filter(r=>r.id===d.id&&r.version<d.version&&
        r.memberId===d.memberId&&r.bars.length===input.bars.length).sort((a,b)=>b.version-a.version)
        .find(r=>r.bars.every((b,i)=>same(input.bars[i],b)&&b.designation===input.bars[i].designation&&
          equal(b.diameter,input.bars[i].diameter/1000)));
      if(old){
        const bars=input.bars.map((b,i)=>({...b,y:old.bars[i].y,z:old.bars[i].z}));
        if(verifiesSpatialHoopSupport({...d,bars:bars.map(b=>({...b,diameter:b.diameter/1000}))},coordinates(next)))input.bars=bars;
      }
    }
    if(!countChange)continue;
    const splices=commands.filter(c=>c.type==='splice-record'&&c.reinforcementId===d.id+'@'+input.version);
    const perimeterChange=prior.role==='column'||!!d.barLayerGroups?.some(g=>g.startsWith('side-'));
    const partition=perimeterChange?null:remapSplicePartition(original.bars,input.bars,splices);
    for(const splice of splices)splice.barIndices=partition?.get(splice.id)??
      remapSpliceBars(original.bars,input.bars,splice.barIndices,{perimeterChange});
  }
  return commands;
}
