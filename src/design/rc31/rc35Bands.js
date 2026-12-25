// Extra sensitivity, not a KDS acceptance criterion. Apply the full
// minimum-area envelope on both L faces, even without moment reversal.
// Split its outer remainder by gross strip widths, including column offset.
import {footingBarLayout} from '../foundation/footingBarLayout.js';
import {footingMinimumSteel} from '../foundation/footingMinimumSteel.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {require35 as need} from './rc35Models.js';

export function bandInputs(f,kind){
 if(kind==='balance'){
  f.reinforcement.topB.spacing=.1413;
  Object.assign(f.reinforcement.topL,{diameter:19.1/1000,designation:'D19',unitMassKgPerM:2.25,area:.0002865});
 }
 if(kind==='balance'||kind==='band'){
  Object.assign(f.reinforcement.topL,{spacing:.320,minimumCenterCount:22});
  Object.assign(f.reinforcement.bottomL,{spacing:.160,minimumCenterCount:44});
 }
}

function layer(f,face){
 const grid=footingBarLayout(f,face,'L'),bar=f.reinforcement[face+'L'];
 need(grid.status==='OK'&&grid.centerBand&&bar.area>0,'BAND_LAYOUT');
 return {designation:bar.designation,barMm2:bar.area*1e6,
  count:grid.count,center:grid.centerBand.count,pitchMin:grid.minimumSpacing*1000,
  pitchMax:grid.maximumSpacing*1000,positions:grid.positions.map(t=>t*1000)};
}

function split(layout,B,L,x,required){
 const lo=(B-L)/2+x,hi=lo+L;
 need(lo>0&&hi<B,'BAND_EDGE');
 const left=layout.positions.filter(p=>p<lo-1e-7).length;
 const right=layout.positions.filter(p=>p>hi+1e-7).length;
 const center=layout.count-left-right,fraction=2*L/(B+L);
 need(Math.min(left,right,center)>0,'BAND_EMPTY');
 const outside=required*(1-fraction),area=layout.barMm2;
 return {counts:[left,center,right],central:required*fraction/(area*center),
  outer:outside/(area*(left+right)),left:outside*lo/(B-L)/(area*left),
  right:outside*(B-hi)/(B-L)/(area*right),distribution:fraction*layout.count/center};
}

export function splitStudy(model,f){
 const fy=resolveMaterialRecord(model,f.reinforcement.materialId).strength.steel.Fy;
 const W=Math.round(1000*f.B),D=Math.round(1000*f.L),H=Math.round(1000*f.thickness);
 need(fy===400&&f.columnOffsetX===0&&f.columnOffsetY===0&&W>D&&D>0,'BAND_FIXTURE');
 const nom={},results={};
 for(const face of ['top','bottom']){
  const layout=layer(f,face);
  nom[face]=layout;
  // H + 5 bounds the minimum steel demand at any fixed width in this study.
  const ref=footingMinimumSteel({width:f.B,thickness:f.thickness,fy,
   area:layout.barMm2*layout.count/1e6,spacing:layout.pitchMax/1000});
  need(Number.isFinite(ref.requiredArea)&&ref.minimumRatio===.002&&!ref.areaBasis.capApplied,'BAND_STEEL');
  const b=footingBarLayout(f,face,'B');
  need(b.status==='OK'&&!b.centerBand,'BAND_LONG_BARS');
  results[face]={...layout,nominal:split(layout,W,D,0,ref.requiredArea*1e6),
   longBars:{positions:b.positions.map(t=>t*1000),designation:f.reinforcement[face+'B'].designation},
   maxCenter:0,maxOutside:0,maxSide:0,maxDistribution:0,over:0,governing:null};
 }
 let layouts=0;
 for(let B=W-5;B<=W+5;B++)for(let L=D-5;L<=D+5;L++)for(const x of [-10,10]){
  // The L bars are distributed across B. y does not enter this check.
  const changed={...f,B:B/1000,L:L/1000,columnOffsetX:x/1000};
  const minimum=.002*B*(H+5);
  for(const face of ['top','bottom']){
   const agg=results[face];
   for(const fixed of [false,true]){
    const layout=fixed?nom[face]:layer(changed,face);
    const a=split(layout,B,L,x,minimum),side=Math.max(a.left,a.right);
    if(side>agg.maxSide)agg.governing={B,L,H:H+5,x,fixed,side:a.left>a.right?'left':'right',
     counts:a.counts,required:minimum,available:layout.barMm2*(a.left>a.right?a.counts[0]:a.counts[2]),
     demand:side*layout.barMm2*(a.left>a.right?a.counts[0]:a.counts[2])};
    agg.maxSide=Math.max(agg.maxSide,side);
    agg.maxCenter=Math.max(agg.maxCenter,a.central);
    agg.maxOutside=Math.max(agg.maxOutside,a.outer);
    agg.maxDistribution=Math.max(agg.maxDistribution,a.distribution);
    if(Math.max(a.central,side)>1+1e-10)agg.over++;
   }
  }
  layouts++;
 }
 need(layouts===242,'BAND_COVERAGE');
 return {B:W,L:D,H,layouts,grids:2*layouts,fy,columnWidth:f.columnWidth*1000,columnDepth:f.columnDepth*1000,cover:f.cover*1000,...results,
  basis:'BOTH_FACES_MINIMUM_BY_GROSS_STRIP_WIDTH',codeAcceptance:false,designTransferAllowed:false};
}
