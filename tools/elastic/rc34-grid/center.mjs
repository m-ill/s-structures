// Process-local study geometry. This adds no registered application feature.
import assert from 'node:assert/strict';
import {layoutModule} from './study.mjs';
const native=await import(layoutModule+'?original');
export function footingBarLayout(f,face,axis){
 const layout=native.footingBarLayout(f,face,axis);
 if(f.experimentalTopBCentre!==true||face!=='top')return layout;
 if(axis==='L'&&f.experimentalTopLCenterPitchMm===undefined)return layout;
 assert(layout.status==='OK');
 let positions;
 if(axis==='B'){
  assert(layout.count===22&&f.B>f.L&&layout.centerBand===null);
  const pitch=f.reinforcement.topB.spacing;
  const start=(f.L-(layout.count-1)*pitch)/2;
  assert(start>=f.cover+f.reinforcement.topB.diameter/2);
  positions=layout.positions.map((_,i)=>start+i*pitch);
 }else{
  assert(axis==='L'&&f.experimentalTopLCenterPitchMm===136&&f.columnWidth===.675&&f.columnDepth===.675);
  assert(f.B>=4.242&&f.B<=4.246&&f.L>=3.175&&f.L<=3.179&&f.thickness===.58&&f.cover===.089);
  const {low,high,count}=layout.centerBand;
  assert(layout.count===28&&count===24);
  assert(layout.positions.filter(x=>x<low).length===2&&layout.positions.filter(x=>x>high).length===2);
  const pitch=f.experimentalTopLCenterPitchMm/1000;
  positions=layout.positions.slice();
  for(let i=0;i<24;i++)positions[2+i]=(low+high)/2+(i-11.5)*pitch;
  assert(positions[2]>=low&&positions[25]<=high);
 }
 const gaps=positions.slice(1).map((x,i)=>x-positions[i]);
 const bar=f.reinforcement[face+axis];
 assert(Math.min(...gaps)-bar.diameter>=Math.max(.025,bar.diameter,4*f.aggregateMaxSize/3));
 assert(Math.max(...gaps)<=bar.spacing+1e-9);
 return {...layout,positions,minimumSpacing:Math.min(...gaps),maximumSpacing:Math.max(...gaps)};
}

export function footingDistribution(f){
 const result=native.footingDistribution(f);
 if(f.experimentalTopLCenterPitchMm===undefined)return result;
 // Preserve the native verdict. Require the actual experimental positions
 // to give exactly the same count, band membership and demand ratio.
 for(const face of ['top','bottom']){
  const q=footingBarLayout(f,face,'L');
  const r=result.checks.find(row=>row.face===face&&row.axis==='L');
  const {low,high}=q.centerBand;
  const count=q.positions.filter(x=>x>=low&&x<=high).length;
  assert(count===r.centerCount&&q.positions.length===r.totalCount);
  const ratio=2*f.L/(f.B+f.L)*q.positions.length/count;
  assert(Math.abs(ratio-r.ratio)<1e-10&&r.status===(ratio<=1+1e-10?'OK':'NG'));
 }
 return result;
}
