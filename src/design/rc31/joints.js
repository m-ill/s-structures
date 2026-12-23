import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';

function detailLookup(model) {
  const latest=new Map();
  for(const r of model.designDetails?.reinforcement||[]){
    if(!latest.has(r.id)||r.version>latest.get(r.id).version)latest.set(r.id,r);
  }
  return (member,node)=>{
    const ends=reinforcementRegionsAt([...latest.values()].filter(r=>r.memberId===member.id),member.n1===node.id?0:1);
    if(ends.length!==1)throw new Error('RC31_JOINT_MEMBER_DETAIL_REQUIRED');
    return ends[0];
  };
}

/** Stage the actual column cage and beam terminations at every frame joint.
 * Input is the working copy produced by the member-detail step. All values
 * are in metres except the two millimetre fields of the command contract. */
export function applyJointDetails(model,options={}) {
  if(model.designDetails?.connections?.length)throw new Error('RC31_FRESH_JOINT_MODEL_REQUIRED');
  if(!Number.isFinite(options.jointSpacing??.07)||(options.jointSpacing??.07)<=0)
    throw new RangeError('RC31_JOINT_SPACING_INVALID');
  const nodes=new Map(model.nodes.map(n=>[n.id,n])),commands=[],atNode=detailLookup(model);
  const section=m=>resolveSectionRecord(model,m.secId)?.properties;
  for(const node of model.nodes){
    const attached=model.members.filter(m=>m.n1===node.id||m.n2===node.id);
    if(attached.length<2)continue;
    const other=m=>nodes.get(m.n1===node.id?m.n2:m.n1);
    const beams=attached.filter(m=>other(m).z===node.z);
    const columns=attached.filter(m=>other(m).x===node.x&&other(m).y===node.y);
    const column=columns.find(m=>m.n2===node.id&&other(m).z<node.z);
    const x=beams.filter(m=>other(m).y===node.y),y=beams.filter(m=>other(m).x===node.x);
    if(!column||columns.length+beams.length!==attached.length||x.length!==1||
       ![1,2].includes(y.length)||x.length+y.length!==beams.length)
      throw new Error('RC31_ORTHOGONAL_FRAME_JOINT_REQUIRED');
    const cage=atNode(column,node),s=section(column),tie=cage.stirrups;
    if(!tie||!cage.crossTieBarPairs?.length||!cage.crossTiePlaneOffsets?.length)
      throw new Error('RC31_JOINT_COLUMN_DETAIL_REQUIRED');
    const concrete=resolveMaterialRecord(model,column.matId);
    const panel=Math.max(...beams.map(m=>section(m).H));
    const pitch=panel/Math.ceil(panel/(options.jointSpacing??.07)-1e-9);
    // Preserve paired bars and hook alternation. Place the two orthogonal
    // cross-tie sets on either side of the closed hoop, between beam rows.
    // The 3D assembly check still examines every repeated hook and crossing.
    const offset=tie.diameter<=.01?.019:.025;
    const planes=cage.crossTiePlaneOffsets.map(z=>String(Math.sign(Number(z))*offset));
    const through=y.length===2;
    const straight=beams.every(m=>atNode(m,node).anchorageMode==='straight-tension');
    commands.push({
      type:'connection-record',id:'J-'+node.id,version:1,name:node.id+' 보·기둥 접합부',
      sourceNote:'3층 시험 골조용 가정 상세. 정착·간섭 및 내력은 검토 결과에서 확인.',
      connectionType:'rc-joint',restraint:'rigid',nodeId:node.id,memberIds:attached.map(m=>m.id),
      columnMemberId:column.id,jointWidth:s.B,jointDepth:s.H,jointPanelHeight:panel,
      jointMaterialId:concrete.id+'@'+concrete.version,concreteWeight:'normal',jointDesignStandard:'KDS-142080-2021-special-frame',
      capacityDemandBasis:'derived-1.25fy-no-column-shear-credit',
      capacityBeamScope:'rectangular-no-slab-participation',
      jointStrengthMode:'conservative-column-design-beam-nominal',
      jointAnchorageMode:through?'special-frame-beam-mixed':
        straight?'special-frame-beam-straight':'special-frame-beam-90-hooks',
      ...(through?{jointThroughAxis:'Y',jointBeamContinuity:'aligned-through-bars'}:{}),
      jointColumnContinuity:'aligned-through-bars',jointCongestionMode:'longitudinal-paths',
      jointMinimumClearance:Math.max(.025,4*cage.aggregateMaxSize/3),
      jointHoopForm:'closed-rectangular-two-leg',jointTieClosure:'seismic-135',
      jointCover:cage.cover,jointHookTail:cage.tieHookTail,jointBendInsideRadius:cage.tieBendInsideRadius,
      jointClosureCorner:cage.tieClosureCorner,jointClosureSeparation:cage.tieClosureSeparation,
      jointFirstStart:pitch/2,jointFirstEnd:pitch/2,
      barMaterialId:cage.stirrupMaterialId,barProductGrade:cage.stirrupProductGrade,barCatalogId:cage.stirrupCatalogId,
      tieDiameter:tie.diameter*1000,tieLegs:2,tieSpacing:pitch*1000,
      jointCrossTiePattern:'alternating-hook-side',jointCrossTieBarPairs:cage.crossTieBarPairs,
      jointCrossTieHookSides:cage.crossTieHookSides,jointCrossTiePlaneOffsets:planes,
    });
  }
  if(commands.length!==18)throw new Error('RC31_THREE_STOREY_FRAME_REQUIRED');
  for(const command of commands)stage(model,command,[]);
  return model;
}
