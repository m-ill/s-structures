import {tensionDevelopment,compressionDevelopment} from '../rc/kdsAnchorage.js';
import {need,detail39,dims39} from './model.js';
const {min,max,abs,sqrt,hypot}=Math;

// Fixed Book. Six continuous full-height lines of 16 bars. The top is
// measured from the shallower transverse beam soffit, not the deeper one.
// Independent of stopping plates at beam ends. No splice or hook credit.
export function columnDevelopment39(model,detail,mat){
 const {colB,top,roofHead,embed}=detail39,{columns}=detail.geometry;
 const roof=dims39[2].filter((_,i)=>i%2);
 const bars=model.designDetails.reinforcement.filter(b=>b.memberId[0]==='C');
 const reach=(max(...roof)+min(...roof))/2+roofHead-top;
 const {roofEndError}=detail.geometry;
 const roofMin=reach-roofEndError,baseMin=embed-50;
 const above=min(...model.designDetails.foundations.map(f=>f.columnDevelopmentAbove*1000));
 const stock=embed+9600+max(...roof)/2+roofHead-top;
 need(!model.designDetails.splices?.length&&bars.length===18&&bars.every(d=>
  d.bars.length===columns.length&&d.bars.every((b,i)=>abs(1000*b.y-columns[i].y)<1e-7&&
   abs(1000*b.z-columns[i].z)<1e-7&&b.designation===columns[i].designation)&&
  abs((d.startExtension-d.endSetbackStart)*1000-(d.memberId[1]==='1'?embed:0))<1e-6&&
  abs((d.endExtension-d.endSetbackEnd)*1000-(d.memberId[1]==='3'?stock-9600-embed:0))<1e-6)&&
  detail.pitch.topEnd===stock-embed&&stock+50+roofEndError<12000,'CONTINUITY');
 const groups=['D25','D29'].map(designation=>{
  const list=columns.filter(b=>b.designation===designation),db=list[0].diameter;
  const c=min(...list.map(b=>min(colB/2-max(abs(b.y),abs(b.z))-5,
   ...columns.filter(o=>o!==b).map(o=>hypot(o.y-b.y,o.z-b.z)/2-sqrt(2)*5))));
  const material={db,fy:400,fck:40,lambda:1,coating:'uncoated',topBar:false,c,Ktr:0,sizeFactor:1};
  const ld=tensionDevelopment(material).requiredMm,compression=compressionDevelopment(material).requiredMm;
  need(c>=2.5*db&&ld>compression&&compression>0,'DEVELOPMENT');
  const seismic=max(150,8*db,400*db/(5.4*sqrt(40)));
  return {designation,db,c,count:6*list.length,ld,compression,baseRatio:ld/baseMin,
   aboveRatio:ld/above,roofRatio:ld/roofMin,baseMargin:baseMin-ld,roofMargin:roofMin-ld,
   measured25Margin:embed-25-ld,measured40Margin:embed-40-ld,extendedBaseMargin:baseMin-1.25*ld,extendedRoofMargin:roofMin-1.25*ld,
   beamRuleSensitivity:2.5*seismic,beamRuleMargin:roofMin-2.5*seismic};
 });
 need(abs(max(...groups.map(g=>g.ld))-mat.geometry.columnLd*1000)<1e-6,'POST_LD');
 return {groups,stock,roofMin,baseMin,above,count:6*columns.length,
  ratio:max(...groups.flatMap(g=>[g.baseRatio,g.roofRatio,g.aboveRatio])),
  specialRoofRuleConfirmed:false,templatesConfirmed:false};
}
