import { memberForceStations } from '../core/memberForceStations.js';

const failure = code => ({ ok: false, code, designTransferAllowed: false });

// Accept opaque IDs independently, including dots, @ and colons. Do not convert
// them to paths or copy a complete workflow record to retrieve one member.
export function readMemberForces(bridge, input, { workflowResults, lastResult, lastResultIdentity, session }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return failure('INVALID_QUERY');
  if ((input.sessionId != null && input.sessionId !== session?.sessionId)
    || (input.modelId != null && input.modelId !== session?.modelId)) return failure('PROJECT_CHANGED');
  const selection = bridge.getResultSelection?.();
  const useSelection = input.analysisRunId == null && !!selection?.activeCaseId;
  const analysisRunId = useSelection ? selection.activeResultId : input.analysisRunId;
  const modelInputHash = bridge.getWorkflowInputIdentity().inputHash;
  if (input.modelInputHash != null && input.modelInputHash !== modelInputHash) return failure('STALE_INPUT');
  let caseId = null, inputHash = modelInputHash, data, metadata;
  if (analysisRunId != null || useSelection) {
    if (typeof analysisRunId !== 'string' || !analysisRunId.trim()) return failure('RESULT_REQUIRED');
    metadata = workflowResults.getAnalysisMetadata(analysisRunId);
    if (!metadata.ok) return metadata;
    caseId = metadata.caseId;
    if (useSelection && caseId !== selection.activeCaseId) return failure('STALE_INPUT');
    if (useSelection) {
      const current = bridge.getAnalysisCases?.().find(row => row.id === caseId);
      if (['running', 'failed', 'cancelled', 'stale', 'interrupted', 'not-run', 'unsupported'].includes(current?.status)) {
        return failure('RESULT_REQUIRED');
      }
    }
    const identity = bridge.getWorkflowInputIdentity({ caseId });
    inputHash = identity.inputHash;
    if (input.inputHash != null && input.inputHash !== inputHash) return failure('STALE_INPUT');
    data = workflowResults.getMemberForces(analysisRunId, identity, input);
  } else {
    if (!lastResult) return failure('RESULT_REQUIRED');
    if (lastResultIdentity !== inputHash || (input.inputHash != null && input.inputHash !== inputHash)) return failure('STALE_INPUT');
    data = memberForceStations(lastResult, input);
  }
  if (!data.ok) return data;
  if (input.resultId != null && input.resultId !== data.resultId) return failure('RESULT_MISMATCH');
  const member = bridge.getCurrentModel()?.members?.find(row => row.id === input.memberId);
  if (!member) return failure('MEMBER_NOT_FOUND');
  return {
    ...data, ...session, source: metadata ? 'workflow' : 'native', stale: false,
    analysisRunId: analysisRunId ?? null, caseId, inputHash, modelInputHash,
    from: member.n1, to: member.n2, sourceResultHash: metadata?.resultHash ?? null,
    qualification: metadata?.qualification ?? null,
    sourceDesignTransferAllowed: sourceCanTransfer(metadata, data.comboId),
  };
}

export function sourceCanTransfer(metadata, comboId) {
  const provenance = metadata?.legacyRecord?.provenance;
  return metadata?.designTransferAllowed === true && !metadata.stale &&
    metadata.executionStatus === 'completed' && metadata.kind === 'static' &&
    metadata.legacyRecord?.designTransferAllowed === true &&
    provenance?.combination?.id === comboId && provenance.analysisCase?.settings?.comboId === comboId;
}
