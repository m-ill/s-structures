import { executeAnalysisCase } from '../../src/compute/product/analysisCaseEngine.js';
import { normalizeProductAnalysisCaseSettings } from '../../src/compute/product/analysisCaseSettings.js';
import { eigenCandidates, projectEigenDocument, projectEigenResult } from '../../src/core/elasticEigenPacket.js';
import { stableHash } from '../../src/core/stableHash.js';
import { createWorkflowInputIdentity } from '../../src/core/workflowIdentity.js';
import { workflowResultProjection } from '../../src/core/workflowResultProjection.js';
import { caseReport, elasticFailure } from './portableResult.mjs';

// A local request always solves the current saved case. Never reuse lastRun
// or let a mode selector override the case's mass, preload, or mode count.
export function runEigenQuery(model, binding, query, full, library) {
  const matches = model.analysisCases?.filter(c => c.id === query.caseId) || [];
  const item = matches[0];
  if (matches.length !== 1 || item.kind !== query.method) return elasticFailure('EIGEN_CASE_REQUIRED');
  if ((item.enabled !== undefined && item.enabled !== true) || item.status === 'invalid') {
    return elasticFailure('EIGEN_CASE_UNAVAILABLE');
  }
  const settings = normalizeProductAnalysisCaseSettings(item.kind, item.settings, item.input, item);
  const { inputHash } = createWorkflowInputIdentity({ model, analysisCase: item, library });
  const payload = executeAnalysisCase(model, item, settings);
  // Separate CLI and stdio calls can request adjacent pages. Clock readings
  // must not change the identity of the same input and numerical output.
  const resultHash = stableHash(workflowResultProjection({ payload }));
  const analysisRunId = 'local-' + stableHash({ inputHash, resultHash });
  const [candidate] = eigenCandidates(payload, {
    source:'workflow', kind:item.kind, caseId:item.id, analysisRunId, resultHash, inputHash,
  }, model);
  if (!candidate) return elasticFailure('EIGEN_RESULT_UNAVAILABLE');
  const descriptor = { ...candidate, ...binding };
  const source = { ...descriptor, sourceId:stableHash(descriptor) };
  if (query.channel !== 'report') return projectEigenResult(model, payload, source, query);
  const doc = projectEigenDocument(model, payload, source, { mode:query.mode });
  return caseReport(doc, query, full);
}
