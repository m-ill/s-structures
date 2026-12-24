// The six fixed nodes are the column interfaces at the top of the footings.
// No site investigation, soil-structure interaction or as-built data is implied.
import {memberAxes} from '../../core/memberAxes.js';
import {resolveSectionRecord} from '../../materials/registry.js';
import {REBAR_CATALOG_ID, rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';
import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {footingBarLayout} from '../foundation/footingBarLayout.js';
import {minimumFlexuralBarClearSpacing} from '../rc/kdsSpacing.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';
export {buildFootingReviewRequest} from './footingReview.js';

const groundId = 'RC31-G';
const footingId = node => 'F-' + node.id;
const sourceNote = 'RC31 검증용 가정. 시공·지반조사·외부 검토 증빙 아님.';
const topBar = rebarCatalogProduct({diameter: 16});
const bottomBar = rebarCatalogProduct({diameter: 13});
const aggregateMaxSize = .020;
// Also reserve this gap at the column/mat crossing as a placement assumption.
const placementGap = minimumFlexuralBarClearSpacing(topBar.diameterMm/1000, aggregateMaxSize);

function assumedGround() {
  return {
    type:'ground-record', id:groundId, version:1, name:'3층 RC 예제 가정 지반',
    sourceNote, sourceReference:'RC31 검증 시나리오. 지하수와 상재토의 영향이 없는 조건.',
    basisStatus:'assumed', allowableBearing:150, bearingBasis:'gross',
    friction:.4, slidingMethod:'coulomb-service-safety-factor', slidingSafetyFactor:1.5,
    slidingTorsionMethod:'full-contact-affine-traction',
    slidingFactorReference:'RC31 사용하중 시험 가정. 점착력·수동토압 무시. 부지별 검토 필요.',
    settlementMethod:'layered-constrained-modulus', settlementLimit:.025,
    settlementLayers:['2:25000:1', '4:45000:1'],
    settlementReference:'RC31 가정 지층. 각 기초의 최대 총접지압을 6 m 전층에 일정하게 적용. 인접 기초 상호작용·시간 효과 별도 검토.'
  };
}

function columnAt(model, node, regions, embed) {
  const incident = model.members.filter(m => m.n1 === node.id || m.n2 === node.id);
  const m = incident[0];
  if (incident.length !== 1 || m.type !== 'frame') throw Error('RC31_SINGLE_COLUMN_REQUIRED');
  const endNodes = [m.n1, m.n2].map(id => model.nodes.find(n => n.id === id));
  const section = resolveSectionRecord(model, m.secId);
  if (!endNodes.every(n => n && n.x === node.x && n.y === node.y && n.z >= node.z)
      || endNodes[0].z === endNodes[1].z || !['RECT','SQUARE'].includes(section?.shape))
    throw Error('RC31_VERTICAL_COLUMN_REQUIRED');
  const axes = memberAxes(...endNodes, m.localAxis);
  if (![axes.y, axes.z].every(v => v.some(c => Math.abs(c) > 1-1e-9)))
    throw Error('RC31_ORTHOGONAL_COLUMN_REQUIRED');
  const matches = reinforcementRegionsAt(regions.filter(r => r.memberId === m.id), m.n1 === node.id ? 0 : 1);
  if (matches.length !== 1 || !matches[0].bars?.length) throw Error('RC31_COLUMN_REINFORCEMENT_REQUIRED');
  const detail = matches[0], atStart = m.n1 === node.id;
  const projection = atStart ? detail.startExtension-detail.endSetbackStart : detail.endExtension-detail.endSetbackEnd;
  if ((atStart ? detail.startFabricationShape : detail.endFabricationShape) !== 'straight'
      || !Number.isFinite(projection) || Math.abs(projection-embed) > 1e-9)
    throw Error('RC31_COLUMN_EMBEDMENT_MISMATCH');
  const size = i => (Math.abs(axes.y[i]) * (section.params.H || section.params.B)
      + Math.abs(axes.z[i]) * section.params.B) / 1000;
  const bars = matches[0].bars.map(bar => ({
    radius:bar.diameter/2,
    // B bars run along X, so their distribution coordinates are global Y.
    B:axes.y[1]*bar.y + axes.z[1]*bar.z,
    L:axes.y[0]*bar.y + axes.z[0]*bar.z
  }));
  return {id:m.id, width:size(0), depth:size(1), bars};
}

// Choose near-symmetric D16 grids. Use the same starting edge, count and
// nominal diameters as the section calculations and drawing generator.
function topSpacing(width, bars, axis, specified, cover) {
  const diameter = topBar.diameterMm/1000;
  const span = width - 2*cover - diameter;
  let best = null;
  for (let gaps = 1; gaps < 100; gaps++) {
    const mm = specified ?? Math.floor(span*10000/gaps + 1e-8)/10;
    if (!(mm >= 75 && mm <= 155)) continue;
    const reinforcement = {['top'+axis]:{diameter, spacing:mm/1000}};
    const layout = footingBarLayout({B:width, L:width, cover, reinforcement}, 'top', axis);
    if (layout.status !== 'OK') continue;
    let clear = Infinity;
    for (const p of layout.positions) for (const bar of bars)
      clear = Math.min(clear, Math.abs(p-width/2-bar[axis]) - diameter/2 - bar.radius);
    if (!best || clear > best.clear) best = {mm, clear};
    if (specified !== undefined) break;
  }
  if (!best || !(best.clear >= placementGap-1e-10)) throw Error('RC31_FOOTING_TOP_BAR_CLEARANCE_REQUIRED');
  return best.mm;
}

/** Install on a fresh RC31 frame after the column reinforcement. Lengths in m,
 * bar spacings in mm. The frame reaction excludes the footing weight. */
export function applyFootingDetails(model, options = {}) {
  const {footingWidth:width = 3.15, footingThickness:thickness = .6,
    footingBottomSpacing:bottomSpacing = 100, footingTopSpacing,
    footingEmbedment:embed = .455, footingCover:cover = .08,
    footingMaterialId:materialId = 'concrete@1'} = options;
  if (model.designDetails?.foundations?.length || model.designDetails?.ground?.length)
    throw Error('RC31_FRESH_FOOTING_MODEL_REQUIRED');
  const supports = model.nodes.filter(n => n.support && n.support !== 'free');
  if (supports.length !== 6 || supports.some(n => n.support !== 'fixed') || new Set(supports.map(n => n.id)).size !== 6)
    throw Error('RC31_SIX_SUPPORTS_REQUIRED');
  if (thickness-cover-2*bottomBar.diameterMm/1000-embed < placementGap-1e-10)
    throw Error('RC31_FOOTING_BOTTOM_BAR_CLEARANCE_REQUIRED');
  // Stage atomically so even a bad sixth column cannot leave partial details.
  const draft = {...model, designDetails:structuredClone(model.designDetails)};
  const regions = latestDetails(model, 'reinforcement');
  stage(draft, assumedGround(), []);
  for (const node of supports) {
    const column = columnAt(model, node, regions, embed);
    stage(draft, {
      type:'foundation-record', id:footingId(node), version:1, name:node.id+' 독립기초',
      foundationType:'isolated', nodeId:node.id, materialId, groundId:groundId+'@1',
      sourceNote, B:width, L:width, thickness, cover, aggregateMaxSize,
      columnWidth:column.width, columnDepth:column.depth, columnMemberId:column.id,
      columnTransferType:'cast-in-place-continuous-straight-bars',
      columnTorsionMethod:'local-friction-annuli',
      columnEmbedmentLength:embed, columnDevelopmentAbove:.6,
      columnInterfaceSurface:'roughened-6mm', columnInterfaceClean:true,
      columnInterfacePreparationReference:'RC31 상세 가정. 접합면 6 mm 거칠기, 레이턴스 제거 및 청소 필요. 현장 확인 전.',
      reactionBasis:'superstructure-only', footingWeightCaseId:'D',
      reactionVerticalReference:'footing-top', reactionMomentReference:'column-center',
      concreteWeight:'normal', barCoating:'uncoated', barShape:'straight', barDistribution:'uniform',
      barMaterialId:'SD400@1', barCatalogId:REBAR_CATALOG_ID, barProductGrade:'SD400',
      bottomDiameterB:13, bottomDiameterL:13, bottomSpacingB:bottomSpacing, bottomSpacingL:bottomSpacing,
      topDiameterB:16, topDiameterL:16,
      topSpacingB:topSpacing(width, column.bars, 'B', footingTopSpacing, cover),
      topSpacingL:topSpacing(width, column.bars, 'L', footingTopSpacing, cover),
      shrinkageRestraint:'ordinary-not-severely-restrained',
      flexureStandard:'KDS-142020-2022', punchingStandard:'KDS-142022-2022',
      punchingMomentMethod:'conservative-perimeter-shear', punchingPerimeterScope:'interior-solid-no-openings',
      footprintClearance:.2, footprintClearanceReference:'RC31 가정. 인접 기초 평면 순이격 200 mm 이상. 부지경계·굴착 별도.',
      differentialSettlementBasis:'primary-ultimate',
      differentialPeerIds:supports.filter(n => n !== node).map(n => footingId(n)+'@1'),
      differentialSettlementLimit:.015, differentialRotationLimit:1/500,
      differentialReference:'RC31 가정. 동일 기준면의 사용하중에서 모든 기초 쌍을 비교. 허용값 및 지반 간섭 별도 검토.'
    }, []);
  }
  model.designDetails = draft.designDetails;
  return model;
}
