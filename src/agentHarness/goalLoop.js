import { sectionOf } from '../core/catalogs.js';
import { stableHash } from '../core/stableHash.js';
import { estimateMemberQuantities } from './branchSession.js';
import { evaluateEngineeringModel, verifyEngineeringReceipt } from './receipt.js';

export function runDesignGoalLoop(model, { targetMaxRatio = 1, maxIterations = 8, candidates, memberIds } = {}) {
  if (!(Number.isFinite(targetMaxRatio) && targetMaxRatio > 0)) throw new Error('INVALID_TARGET');
  if (!Number.isSafeInteger(maxIterations) || maxIterations < 1) throw new Error('INVALID_ITERATION_LIMIT');
  const current = structuredClone(model);
  const members = new Map(current.members.map(member => [member.id, member]));
  if (memberIds !== undefined && (!Array.isArray(memberIds) || memberIds.some(id => !members.has(id)))) {
    throw new Error('UNKNOWN_GOAL_MEMBER');
  }
  const selected = new Set(memberIds ?? members.keys());
  const sections = new Map(current.sections?.map(section => [section.id, section]));
  const choices = candidates ?? current.sections ?? [];
  if (!Array.isArray(choices)) throw new Error('INVALID_SECTION_CANDIDATES');
  const known = new Set();
  const ladder = choices.map(choice => {
    const id = typeof choice === 'string' ? choice : choice?.id;
    if (typeof id !== 'string' || !id || known.has(id)) throw new Error('INVALID_CANDIDATE_ID');
    known.add(id);
    const existing = sections.get(id);
    if (existing && typeof choice === 'object' && stableHash(existing) !== stableHash(choice)) {
      throw new Error('CONFLICTING_CANDIDATE_SECTION: ' + id);
    }
    const addition = !existing && typeof choice === 'object' ? structuredClone(choice) : null;
    const source = addition ? { ...current, sections: [...sections.values(), addition] } : current;
    const area = sectionOf(source, id).A;
    if (!(Number.isFinite(area) && area > 0)) throw new Error('INVALID_CANDIDATE_AREA');
    return { id, area, addition };
  });
  if (candidates == null) ladder.sort((a, b) => a.area - b.area);
  if (ladder.some((s, i) => i && s.area < ladder[i - 1].area)) throw new Error('UNSORTED_SECTION_CANDIDATES');

  const history = [];
  let upgradedMembers = [], reason, receipt, converged = false;
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const result = evaluateEngineeringModel(current);
    receipt = result.receipt;
    const { maxRatio } = receipt.design;
    history.push({ iteration, upgradedMembers, maxRatio, maxDisplacement: result.elastic.maxDisplacement ?? null,
      estimatedWeight: estimateMemberQuantities(current).estimatedWeight });
    converged = receipt.applyEligible && maxRatio <= targetMaxRatio;
    if (converged) break;
    if (!receipt.equilibrium.passed || !result.design.ok) { reason = 'ANALYSIS_OR_DESIGN_FAILED'; break; }
    if (iteration === maxIterations) { reason = 'ITERATION_LIMIT'; break; }
    upgradedMembers = [];
    for (const row of result.design.members) {
      if (!selected.has(row.memberId) || !(row.status === 'NG' || row.maxDcRatio > targetMaxRatio)) continue;
      const member = members.get(row.memberId);
      const index = ladder.findIndex(s => s.id === member.secId);
      const next = index >= 0 ? ladder[index + 1] : ladder.find(s => s.area > sectionOf(current, member.secId).A);
      if (!next) continue;
      if (next.addition && !sections.has(next.id)) {
        (current.sections ??= []).push(next.addition);
        sections.set(next.id, next.addition);
      }
      upgradedMembers.push({ memberId: member.id, fromSectionId: member.secId, toSectionId: next.id });
      member.secId = next.id;
    }
    if (!upgradedMembers.length) { reason = 'NO_ELIGIBLE_UPGRADE'; break; }
  }
  const verification = verifyEngineeringReceipt(receipt, current);
  return { ok: converged && verification.ok, converged, reason: reason ?? null, model: current, history, receipt, verification };
}
