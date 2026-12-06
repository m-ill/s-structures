import { materialOf, sectionOf } from '../core/catalogs.js';
import { resolveMemberTaper, integrateTaperedProperties } from '../solver/taperedMember.js';
import { evaluateEngineeringModel, verifyEngineeringReceipt } from './receipt.js';

export function estimateMemberQuantities(model) {
  const nodes = new Map(model.nodes?.map(n => [n.id, n]));
  let estimatedVolume = 0, estimatedWeight = 0;
  try {
    for (const member of model.members) {
      const i = nodes.get(member.n1), j = nodes.get(member.n2);
      const length = Math.hypot(j.x - i.x, j.y - i.y, j.z - i.z);
      const section = sectionOf(model, member.secId);
      const taper = resolveMemberTaper(model, member, section);
      const volume = taper ? integrateTaperedProperties(taper, length).A : section.A * length;
      estimatedVolume += volume;
      estimatedWeight += volume * materialOf(model, member.matId).density * 9.80665;
    }
  } catch {
    return { estimatedVolume: null, estimatedWeight: null };
  }
  return { estimatedVolume: Number.isFinite(estimatedVolume) ? estimatedVolume : null,
    estimatedWeight: Number.isFinite(estimatedWeight) ? estimatedWeight : null };
}

const patchTables = new Set(['sections', 'members', 'materials', 'loads']);
const sectionProperties = new Set(['A', 'Iy', 'Iz', 'J', 'Ay', 'Az', 'Zy', 'Zz', 'Sy', 'Sz', 'ry', 'rz', 'Cw']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function checkKeys(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('NONFINITE_PATCH_VALUE');
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('UNSAFE_PATCH_KEY');
    checkKeys(child);
  }
}

function mergeFields(record, updates) {
  for (const [key, value] of Object.entries(updates)) {
    const prior = record[key];
    if (value != null && prior != null &&
      (typeof prior !== typeof value || Array.isArray(prior) !== Array.isArray(value))) {
      throw new Error('INVALID_PATCH_TYPE: ' + key);
    }
    if (object(prior) && object(value)) mergeFields(prior, value);
    else record[key] = structuredClone(value);
  }
}

function patchedCopy(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('INVALID_PATCH');
  checkKeys(patch);
  const model = structuredClone(base);
  for (const [table, updates] of Object.entries(patch)) {
    if (!patchTables.has(table) || !Array.isArray(updates)) throw new Error('INVALID_PATCH_TABLE');
    const seen = new Set();
    for (const row of updates) {
      if (!row || typeof row.id !== 'string' || seen.has(row.id)) throw new Error('INVALID_PATCH_ID');
      const matches = model[table]?.filter(item => item.id === row.id &&
        (row.version === undefined || (item.version ?? 1) === row.version)) ?? [];
      if (matches.length !== 1) throw new Error('UNKNOWN_OR_AMBIGUOUS_PATCH_ID: ' + row.id);
      seen.add(row.id);
      const record = matches[0];
      mergeFields(record, row);
      // Normalized library records read engineering properties from nested fields.
      if (table === 'sections' && record.properties) {
        for (const key of sectionProperties) {
          if (Object.hasOwn(row, key) && !Object.hasOwn(row.properties ?? {}, key)) record.properties[key] = row[key];
        }
      }
      if (table === 'materials' && record.elastic) {
        for (const key of ['E', 'G', 'nu', 'alpha', 'rho', 'density']) {
          const field = key === 'density' ? 'rho' : key;
          if (Object.hasOwn(row, key) && !Object.hasOwn(row.elastic ?? {}, field)) record.elastic[field] = row[key];
        }
      }
    }
  }
  return model;
}

export function createBranchSession(baseModel) {
  let base = structuredClone(baseModel), generation = 0;
  const branches = new Map();
  function lookup(id) {
    const branch = branches.get(id);
    if (!branch) throw new Error('UNKNOWN_BRANCH: ' + id);
    return branch;
  }
  function forkBranch({ branchId, label = branchId, patch = {} }) {
    if (typeof branchId !== 'string' || !branchId.trim() || branches.has(branchId) || typeof label !== 'string') {
      throw new Error('INVALID_OR_DUPLICATE_BRANCH');
    }
    const model = patchedCopy(base, patch);
    branches.set(branchId, { model, label, generation, cache: new Map() });
    return { branchId, label, model: structuredClone(model) };
  }
  function evaluateBranch(branchId, { includeModal = false, includeDesign = true } = {}) {
    if (typeof includeModal !== 'boolean' || typeof includeDesign !== 'boolean') throw new Error('INVALID_REVIEW_OPTIONS');
    const branch = lookup(branchId);
    if (branch.generation !== generation) throw new Error('STALE_BRANCH');
    const key = JSON.stringify([includeModal, includeDesign]);
    if (!branch.cache.has(key)) {
      branch.cache.set(key, evaluateEngineeringModel(branch.model, { branchId, label: branch.label, includeModal, includeDesign }));
    }
    return structuredClone(branch.cache.get(key));
  }
  function compareBranches(branchIds = [...branches.keys()], options = {}) {
    const { targetMaxRatio } = options;
    if (targetMaxRatio !== undefined && !(Number.isFinite(targetMaxRatio) && targetMaxRatio > 0)) throw new Error('INVALID_TARGET');
    const rows = branchIds.map(branchId => {
      const branch = lookup(branchId);
      const { elastic, receipt } = evaluateBranch(branchId, options);
      return { branchId, label: branch.label, ...estimateMemberQuantities(branch.model),
        maxDisplacement: elastic.maxDisplacement ?? null, maxRatio: receipt.design.maxRatio,
        designPassed: receipt.design.passed, applyEligible: receipt.applyEligible, receiptHash: receipt.receiptHash, receipt };
    });
    const passing = rows.filter(r => r.applyEligible && r.estimatedWeight !== null
      && (targetMaxRatio === undefined || (r.designPassed && r.maxRatio <= targetMaxRatio)));
    passing.sort((a, b) => a.estimatedWeight - b.estimatedWeight || a.estimatedVolume - b.estimatedVolume);
    return { ok: true, units: { estimatedVolume: 'm3', estimatedWeight: 'kN', maxDisplacement: 'm' },
      rows, recommendedBranchId: passing[0]?.branchId ?? null };
  }
  function commitBranch(branchId, { receipt } = {}) {
    const branch = lookup(branchId);
    if (branch.generation !== generation) return { ok: false, stale: true, reasons: ['STALE_BRANCH'] };
    const verified = verifyEngineeringReceipt(receipt, branch.model);
    if (!verified.ok) return verified;
    if (![...branch.cache.values()].some(r => r.receipt.receiptHash === receipt.receiptHash)) {
      return { ok: false, reasons: ['RECEIPT_NOT_ISSUED_FOR_BRANCH'] };
    }
    base = structuredClone(branch.model);
    generation++;
    return { ok: true, model: structuredClone(base) };
  }
  return { get base() { return structuredClone(base); }, forkBranch, evaluateBranch, compareBranches, commitBranch };
}

export function compareModelBranches(model, branches, options) {
  if (!Array.isArray(branches) || !branches.length) throw new Error('BRANCHES_REQUIRED');
  const session = createBranchSession(model);
  for (const branch of branches) session.forkBranch(branch);
  return session.compareBranches(undefined, options);
}
