import { readFileSync } from 'node:fs';
import { stableHash, sha256Bytes } from '../core/stableHash.js';
import { runElasticAnalysis, runDesignCheck, runModalAnalysis } from './headlessRuntime.js';

const version = 'sstructures-engineering-receipt-v1';
let wasmDigest;
function wasmHash() {
  return wasmDigest ??= sha256Bytes(readFileSync(new URL('../nonlinear/equilibrium/backends/phase8_solver.wasm', import.meta.url)));
}

function resultHash(result, modelHash) {
  if (!result) return null;
  const { durationMs, modalOptions, resultHash: claimed, modelHash: analyzed, ...body } = result;
  const hash = stableHash(body);
  if (analyzed !== modelHash || (result.ok && claimed !== hash)) throw new Error('RESULT_BINDING_MISMATCH');
  return hash;
}

export function issueEngineeringReceipt({ model, elastic, modal, design, wasmInfo, branchId = null, label = null }) {
  const modelHash = stableHash(model);
  const wasmSha256 = wasmHash();
  if (wasmInfo && wasmInfo.sha256 !== wasmSha256) throw new Error('WASM_HASH_MISMATCH');
  const residual = elastic?.maxEquilibriumResidual;
  const equilibrium = { maxRelativeResidual: Number.isFinite(residual) ? residual : null,
    passed: elastic?.ok === true && Number.isFinite(residual) && residual >= 0 && residual <= 1e-8 };
  const rows = design?.members ?? [];
  const ids = new Set(rows.map(row => row.memberId));
  const covered = rows.length > 0 && rows.length === model.members?.length && ids.size === rows.length
    && model.members.every(member => ids.has(member.id));
  const okCount = rows.filter(row => ['OK', 'WARN'].includes(row.status)
    && Number.isFinite(row.maxDcRatio) && row.maxDcRatio >= 0 && row.maxDcRatio <= 1).length;
  const maxRatio = rows.reduce((max, row) => Number.isFinite(row.maxDcRatio) ? Math.max(max ?? 0, row.maxDcRatio) : max, null);
  const review = { maxRatio, okCount, ngCount: rows.filter(row => row.status === 'NG' || row.maxDcRatio > 1).length,
    passed: design?.ok === true && covered && okCount === rows.length };
  const payload = { version, branchId, label, modelHash, wasmSha256,
    elasticResultHash: resultHash(elastic, modelHash), modalResultHash: resultHash(modal, modelHash),
    designResultHash: resultHash(design, modelHash), modalOptions: structuredClone(modal?.modalOptions ?? {}),
    equilibrium, design: review, stale: false,
    applyEligible: equilibrium.passed && (!modal || modal.ok === true) && (!design || review.passed) };
  return { ...payload, receiptHash: stableHash(payload) };
}

export function evaluateEngineeringModel(model, { branchId, label, includeModal = false, includeDesign = true, modalOptions } = {}) {
  const elastic = runElasticAnalysis(model);
  const modal = includeModal ? runModalAnalysis(model, modalOptions) : null;
  const design = includeDesign ? runDesignCheck(model) : null;
  const receipt = issueEngineeringReceipt({ model, elastic, modal, design, branchId, label });
  return { elastic, modal, design, receipt };
}

export function verifyEngineeringReceipt(receipt, currentModel) {
  const reasons = [];
  let tampered = true, stale = false;
  try {
    const { receiptHash, ...payload } = receipt;
    stale = receipt.modelHash !== stableHash(currentModel) || receipt.stale === true;
    tampered = receipt.version !== version || stableHash(payload) !== receiptHash;
    if (!stale && !tampered) {
      // A public checksum can be rewritten. Reproduce the engine evidence before accepting it.
      const replay = evaluateEngineeringModel(currentModel, { branchId: receipt.branchId, label: receipt.label,
        includeDesign: receipt.designResultHash !== null, includeModal: receipt.modalResultHash !== null,
        modalOptions: receipt.modalOptions });
      tampered = replay.receipt.receiptHash !== receiptHash;
    }
  } catch {
    tampered = true;
  }
  if (tampered) reasons.push('RECEIPT_MISMATCH');
  if (stale) reasons.push('STALE_MODEL');
  if (receipt?.applyEligible !== true) reasons.push('NOT_APPLY_ELIGIBLE');
  return { ok: !reasons.length, valid: !tampered && !stale, tampered, stale, reasons };
}
