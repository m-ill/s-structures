import {solveCrackedElasticSection} from './crackedElasticSection.js';
import {RC_FRAME_CONVENTION_VERSION} from '../../core/rcFrameConvention.js';

// Conservative bound for dry rectangular columns under sustained compression
// and biaxial bending. This is a project method, not an assertion that KDS
// prescribes an equivalent rectangular section for an oblique neutral axis.
export function columnCrackEnvelope({base,detail,demand,B,H,Ec,Es,fy,fc}) {
  const trace={...base,sectionDemand:demand,frameConventionVersion:RC_FRAME_CONVENTION_VERSION,
    method:'biaxial-sustained-crack-envelope',methodReviewRequired:true,
    sustainedComboId:detail.serviceSustainedComboId,sustainedLoadReference:detail.crackSustainedLoadReference,
    tensileStrengthReference:detail.crackTensileStrengthReference,units:{length:'mm',stress:'MPa'}};
  const nc=reason=>({...trace,status:'NOT_CHECKED',ratio:null,reason});
  const bars=detail.bars;
  if(detail.crackWidthEnvironment!=='dry'||demand.N>0||detail.concreteWeight!=='normal'||
    !Array.isArray(bars)||!bars.length||bars.some(b=>!(b.diameter>0)||!Number.isFinite(b.diameter)))
    return nc('CRACK_ENVELOPE_DRY_COMPRESSION_SCOPE_REQUIRED');
  const b=B/1000,h=H/1000;
  const section=solveCrackedElasticSection({B:b,H:h,Ec,Es,bars,demand,includeBarForces:true});
  if(!section.ok)return nc(section.reason);
  const steel=section.steelForces.map((f,i)=>f/(bars[i].area*1000));
  const [e,ky,kz]=section.strain,g=Math.hypot(ky,kz),s=(Math.abs(ky)*b+Math.abs(kz)*h)/2;
  if(steel.some(v=>!Number.isFinite(v)||Math.abs(v)>fy))return nc('CRACK_WIDTH_ELASTIC_STEEL_RANGE_EXCEEDED');
  if(!(fc>0)||Ec*(s-e)>fc)return nc('CRACK_WIDTH_ELASTIC_CONCRETE_RANGE_EXCEEDED');
  Object.assign(trace,{sectionResponse:{strain:section.strain,recovered:section.recovered,residual:section.residual,
    version:section.version},maxSteelStress:Math.max(...steel),maxCornerStrain:e+s});
  // Appendix Table 4.1-1 dry limit max(0.4,0.006c) can never be below 0.4.
  const capacity=.4;
  if(e+s<=0)return {...trace,status:'OK',reason:null,ratio:0,demand:0,capacity,tensileZone:false,
    scope:'all corners in compression under the selected sustained load'};
  const tension=bars.filter((_,i)=>steel[i]>0);
  if(!tension.length){
    // No tensile steel in the cracked solution. Independently bound the
    // uncracked corner stress by Cauchy-Schwarz in the section energy norm.
    // Positive (Es-Ec) bar stiffness only lowers both compliance factors.
    const A=b*h,Iy=h*b**3/12,Iz=b*h**3/12;
    const loadNorm=demand.N**2/A+demand.My**2/Iy+demand.Mz**2/Iz;
    const cornerNorm=1/A+(b/2)**2/Iy+(h/2)**2/Iz;
    const elasticStressBound=Math.sqrt(loadNorm*cornerNorm)/1000;
    if(!(elasticStressBound<detail.crackEffectiveTensileStrength))
      return {...nc('CRACK_WIDTH_TENSION_REINFORCEMENT_REQUIRED'),elasticStressBound};
    return {...trace,status:'OK',reason:null,demand:0,capacity,ratio:0,elasticStressBound,
      tensileStrength:detail.crackEffectiveTensileStrength,
      scope:'elastic corner stress below the specified tensile strength and no tensile steel in the cracked solution'};
  }
  if(!(g>0)||e-s>=0)return nc('CRACK_WIDTH_BIAXIAL_COMPRESSION_ZONE_REQUIRED');
  // Project the rectangle on the neutral axis and its normal. Any compression-
  // bending effective concrete strip is contained in width × tensionDepth/3
  // (4.1-6). Use all tensile steel before reducing the concrete depth.
  const width=(Math.abs(kz)*B+Math.abs(ky)*H)/g,tensionDepth=(e+s)/g*1000;
  const areaUpper=width*tensionDepth/3;
  const steelArea=tension.reduce((sum,p)=>sum+p.area*1e6,0);
  const diameter=Math.max(...tension.map(p=>p.diameter))*1000;
  const covers=tension.map(p=>Math.min(H/2-Math.abs(p.y)*1000,B/2-Math.abs(p.z)*1000)-p.diameter*500);
  if(!covers.every(v=>v>0)||!(areaUpper>0)||!(steelArea>0))return nc('CRACK_WIDTH_EFFECTIVE_AREA_INVALID');
  const cover=Math.max(...covers);
  // Bound BOTH spacing branches with k2 ≤ 1. Omit the beneficial tension
  // stiffening term in Eq. 4.1-7. The bound is never used as an exact width.
  const dense=2*cover+.25*.8*diameter*areaUpper/steelArea;
  const sparse=.75*tensionDepth,meanSpacingUpper=Math.max(dense,sparse);
  const meanStrainUpper=trace.maxSteelStress/Es;
  const bound=detail.crackEvaluationFactor*meanSpacingUpper*meanStrainUpper;
  if(!Number.isFinite(bound))return nc('CRACK_WIDTH_RESULT_NONFINITE');
  return {...trace,ratio:bound/capacity,demand:bound,capacity,status:bound>capacity?'NG':'OK',
    reason:bound>capacity?'PROJECT_CRACK_ENVELOPE_EXCEEDED':null,
    width,tensionDepth,areaUpper,steelArea,cover,diameter,meanSpacingUpper,meanStrainUpper,
    spacingBounds:{dense,sparse},evaluationFactor:detail.crackEvaluationFactor,
    scope:'project upper bound under sustained compression and flexure. Shrinkage, thermal, appearance and water-tightness excluded.'};
}
