// Read-only handoff of the concurrent results. No synthetic reviewer, approval
// or arithmetic replacement for a missing geotechnical investigation.
import {stableHash} from '../../core/stableHash.js';
import {checkIncomplete} from '../../metadata/checkCompleteness.js';
import {checkApplicability} from '../evaluation/checkApplicability.js';
import {evaluatePracticalDesign, latestDetails, REQUIRED_FOUNDATION_CHECKS} from '../evaluation/practicalEvaluation.js';
import {resolveFootingLoadLedger} from '../foundation/footingLoadLedger.js';
import {groundReviewScope} from '../foundation/groundReview.js';
import {footingContact} from '../foundation/providedFooting.js';

const select = (obj, keys) => Object.fromEntries(keys.filter(k => obj?.[k] !== undefined).map(k => [k, obj[k]]));
const count = (map, key) => { map[key] = (map[key] ?? 0)+1; };
const ref = record => record.id+'@'+record.version;

function compactCheck(check) {
  const row = select(check, ['id','checkId','status','reason','ratio','demand','capacity','unit',
    'governingCriterion','mechanicsStatus','methodReviewRequired','incompleteReasons','requiredInputFields',
    'missingCheckIds','failedCheckIds','requiredBelow','requiredAbove','providedBelow','providedAbove',
    'shearRatio','extensionRatio','minimumClearance']);
  row.codeStatus = check.codeBasis?.status;
  if (check.codeBasis?.blockers?.length) row.codeBlockers = check.codeBasis.blockers;
  if (check.traction) row.traction = select(check.traction, ['status','reason','method','admissible','governing','recovered']);
  if (check.baseFriction) {
    // A sufficient bound shows an admissible shear field, not an exact
    // resistance. An unresolved bound must never appear as a numeric pass.
    row.friction = select(check.baseFriction, ['status','mechanicsStatus','horizontal','translationCapacity',
      'residualTorsion','torsionLowerCapacity','torsionUpperCapacity','sufficientUtilization','necessaryUtilization']);
  }
  if (check.torsionDistribution) {
    row.interface = {
      distribution:select(check.torsionDistribution, ['status','resultant','equilibriumResidual']),
      normal:select(check.normalTransfer, ['status','ratio','requiredBelow','requiredAbove']),
      steel:select(check.torsionSteelAllocation, ['status','ratio','governingBarIndex']),
      friction:select(check.torsionFrictionBasis, ['status','ratio','demand','capacity']),
      clampField:select(check.clampField, ['status','method','admissible','ratio','governingBarIndex','peakCompression']),
      capacityQualified:false
    };
  }
  if (check.checkId === 'foundation-differential-settlement')
    row.pairs = check.pairs?.map(p => select(p, ['peerId','distance','difference','rotation','ratio','status','reason']));
  if (check.checkId === 'foundation-settlement') row.layers = check.layers;
  return row;
}

function hasCalculation(row) {
  if (row.status === 'NG') return true;
  if (row.status === 'OK' && !checkIncomplete(row)) return true;
  if (['OK','NG'].includes(row.mechanicsStatus) && Number.isFinite(row.ratio)) return true;
  if (row.reason === 'FOUNDATION_BASE_TORSION_SLIDING_REQUIRED')
    return row.friction?.mechanicsStatus === 'FEASIBLE_BOUND' && Number.isFinite(row.friction.sufficientUtilization);
  const parts = row.interface;
  if (row.reason === 'COLUMN_TRANSFER_TORSION_UNSUPPORTED' && parts)
    return parts.distribution.status === 'CALCULATED' && Number.isFinite(parts.distribution.equilibriumResidual)
      && [parts.normal,parts.steel,parts.friction].every(p => p.status === 'OK' && Number.isFinite(p.ratio));
  return false;
}

function record(summary, row, check) {
  if (check.status === 'NG') summary.failedCheckCount++;
  if (check.status === 'NOT_CHECKED') summary.uncheckedCount++;
  if (checkIncomplete(check)) count(summary.pendingByReason, check.reason || 'CHECK_INCOMPLETE');
  if (check.checkId === 'foundation-code-compliance') return;
  if (check.checkId === 'foundation-ground-review') {
    if (check.status === 'NOT_CHECKED') summary.externalReviewCount++;
    return;
  }
  if (!hasCalculation(check)) {
    count(summary.unresolvedByReason, check.reason || 'CALCULATION_INCOMPLETE');
    if (check.requiredInputFields?.length || check.reason?.includes('INPUT_REQUIRED')) summary.missingInputCount++;
  }
  if (check.codeStatus !== 'CLAUSE_APPLIED') count(summary.codeReviewByCheck, check.checkId);
  const worst = summary.governing[check.checkId];
  if (Number.isFinite(check.ratio) && (!worst || check.ratio > worst.ratio))
    summary.governing[check.checkId] = {entityId:row.entityId, comboId:row.comboId,
      ...select(check, ['id','status','mechanicsStatus','ratio','demand','capacity','unit','governingCriterion'])};
}

function sourceSets(analysis) {
  if (analysis?.pDelta?.method !== 'direct') return analysis?.byCombo ?? {};
  return Object.fromEntries(Object.entries(analysis.pDelta.byCombo || {}).map(([id,run]) =>
    [id, analysis.pDelta.ok && run.ok && run.converged ? run.result : null]));
}

/** One request per analysis. Keep first-order and direct calculations separate
 * even where they share combination IDs. Optional checks must be from this run. */
export function buildFootingReviewRequest(model, analysis, {checks} = {}) {
  const sets = sourceSets(analysis);
  const footings = latestDetails(model, 'foundations');
  const ground = (model.designDetails?.ground || []).filter(g => footings.some(f => f.groundId === ref(g)));
  const byScope = new Map();
  for (const check of checks ?? evaluatePracticalDesign(model, analysis ?? {}).checks) {
    if (check.category !== 'foundation' || check.status === 'N_A') continue;
    const key = check.entityId+'@'+check.comboId;
    if (!byScope.has(key)) byScope.set(key, new Map());
    const local = byScope.get(key);
    if (local.has(check.checkId)) throw Error('RC31_DUPLICATE_FOOTING_CHECK');
    local.set(check.checkId, check);
  }
  const rows = [], requiredFields = new Set();
  const summary = {footingCount:footings.length, combinationCount:Object.keys(sets).length,
    scopeCount:0, externalReviewCount:0, failedCheckCount:0, uncheckedCount:0, missingInputCount:0,
    pendingByReason:{}, codeReviewByCheck:{}, unresolvedByReason:{}, governing:{}};
  const missing = reason => { summary.missingInputCount++; count(summary.unresolvedByReason, reason); };
  const supports = model.nodes.filter(n => n.support && n.support !== 'free');
  if (supports.length !== 6 || supports.some(n => footings.filter(f => f.nodeId === n.id).length !== 1))
    missing('RC31_SIX_FOOTINGS_REQUIRED');
  if (!summary.combinationCount) missing('CONCURRENT_REACTION_REQUIRED');
  for (const [comboId,set] of Object.entries(sets)) {
    const combo = model.loadCombinations.find(c => c.id === comboId);
    for (const f of footings) {
      const g = ground.find(r => ref(r) === f.groundId);
      const entityId = 'foundation:'+f.nodeId, reaction = set?.reactions?.[f.nodeId];
      const local = byScope.get(entityId+'@'+comboId) ?? new Map();
      const row = {entityId, footingId:ref(f), groundId:f.groundId, comboId, purpose:combo?.type,
        reaction, checks:[], scopeHash:null};
      rows.push(row);
      if (!g) missing('GROUND_REFERENCE_REQUIRED');
      if (!combo || set?.ok === false || set?.combo?.id !== comboId || !reaction) {
        row.reason = 'CONCURRENT_REACTION_REQUIRED';
        missing(row.reason);
        continue;
      }
      if (stableHash(combo.factors) !== stableHash(set.combo.factors))
        throw Error('RC31_FOOTING_COMBINATION_CHANGED');
      const loadLedger = resolveFootingLoadLedger(model, f, reaction, combo);
      const contact = loadLedger.ok && footingContact({B:f.B,L:f.L,N:loadLedger.totalN,
        Mx:loadLedger.totalMx,My:loadLedger.totalMy});
      if (!loadLedger.ok) missing(loadLedger.reason);
      row.loadLedger = loadLedger;
      row.contact = contact || null;
      const trace = local.get('foundation-overturning');
      if (trace?.loadLedger && stableHash([loadLedger, contact, reaction]) !==
        stableHash([trace.loadLedger, trace.contact, trace.reaction]))
        throw Error('RC31_FOOTING_REACTIONS_CHANGED');
      const service = combo.type === 'service';
      if (service && g && contact?.ok) {
        const review = local.get('foundation-ground-review');
        const scope = groundReviewScope(f, g, set, {loadLedger, contact});
        if (review?.scopeHash && review.scopeHash !== scope) throw Error('RC31_GROUND_REVIEW_SCOPE_CHANGED');
        if (review?.scopeHash === scope) {
          row.scopeHash = scope;
          row.scopeVersion = review.scopeVersion;
          summary.scopeCount++;
          for (const name of review.requiredFields ?? []) requiredFields.add(name);
        } else missing('GROUND_REVIEW_SCOPE_REQUIRED');
      }
      const expected = [...REQUIRED_FOUNDATION_CHECKS, 'foundation-plan-clearance', 'foundation-differential-settlement'];
      for (const id of expected) {
        if (checkApplicability(id, combo.type)?.status === 'N_A') continue;
        if (id === 'foundation-sliding' && !service && g?.slidingMethod === 'coulomb-service-safety-factor') continue;
        const check = local.get(id);
        if (!check) {
          (row.missingChecks ??= []).push(id);
          missing('FOOTING_SOURCE_CHECK_REQUIRED');
          continue;
        }
        const compact = compactCheck(check);
        row.checks.push(compact);
        record(summary, row, compact);
      }
    }
  }
  const status = summary.failedCheckCount ? 'NG' : summary.missingInputCount ? 'INPUT_REQUIRED' : 'PENDING_REVIEW';
  return structuredClone({
    version:'rc31-footing-review-v1', status, designTransferAllowed:false,
    units:{length:'m', force:'kN', moment:'kN.m', pressure:'kPa', rotation:'m/m'},
    summary, rows, footings,
    ground:ground.map(g => Object.fromEntries(Object.entries(g).filter(([k]) => !k.startsWith('review')))),
    combinations:Object.values(sets).map(s => s?.combo).filter(Boolean),
    reviewRequest:{
      evidenceFields:[...requiredFields], scopeField:'reviewScopeHashes', conclusionField:'reviewConclusion',
      instructions:[
        '부지 지반조사로 허용 총지지력, 지속·일시 하중, 지하수, 상재토, 마찰 및 안전율을 확인합니다.',
        '층별 압축·지지층 조건과 인접 기초 상호작용, 침하·부등침하 및 허용 각변위를 검토합니다.',
        '편심과 비틀림의 동시작용, 기초 안정, 기둥 접합면 전달 및 뚫림전단 검토법을 별도 확인합니다.',
        '독립 검토자가 실제로 검토한 사용하중 범위 해시와 근거 문서를 연결합니다. 입력이 바뀌면 범위를 재확인합니다.'
      ]
    }
  });
}
