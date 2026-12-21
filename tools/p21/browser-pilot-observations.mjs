// Read-only Playwright page.evaluate callbacks. Retain the three measured
// physical groups once. Recheck them in place after a fresh-document restore.
export function observeProject() {
  const engine = window.SStructuresEngine, model = engine.getCurrentModel();
  const capabilities = ['static','modal','responseSpectrum','buckling','linearTha'].map(kind => ({
    kind, targets: window.SStructuresAgent.getAnalysisCapabilities({kind}).targets,
  }));
  return {
    inputIdentity: engine.getWorkflowInputIdentity(), units: model.units, capabilities,
    counts: {nodes:model.nodes.length, members:model.members.length, loads:model.loads.length},
    projectId: model.projectId || model.meta?.projectId || model.meta?.id,
    caseIds: model.analysisCases.filter(c => c.kind === 'static').map(c => c.id),
    combos: model.loadCombinations.map(c => c.id),
    massSources: model.massSources.length, diaphragms: model.diaphragms.length,
    sections: Object.fromEntries([...new Set(model.members.map(m => m.secId))].map(id =>
      [id, model.members.filter(m => m.secId === id).length])),
  };
}

export async function observeSolves({caseIds, retain = false}) {
  const engine = window.SStructuresEngine, model = engine.getCurrentModel();
  const nodes = new Map(model.nodes.map(n => [n.id,n]));
  const require = (condition, message) => { if (!condition) throw Error(message); };
  async function digest(value) {
    const json = JSON.stringify(value, (key, v) => {
      require(typeof v !== 'number' || Number.isFinite(v), 'non-finite physical value');
      return v;
    });
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json));
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
  }
  const rows = [];
  for (const caseId of caseIds) {
    const record = engine.getAnalysisCaseResult(caseId);
    require(record?.ok && record.caseId === caseId && record.runRecordId, 'missing analysis record');
    const meta = engine.getWorkflowAnalysisMetadata(record.runRecordId);
    require(meta.ok && meta.caseId === caseId && meta.analysisRunId === record.runRecordId, 'wrong source record');
    const {comboId, pDeltaMethod:method} = record.settings;
    require(meta.legacyRecord.provenance.combination.id === comboId, 'source combination mismatch');
    require(meta.identity.inputHash === engine.getWorkflowInputIdentity({caseId}).inputHash, 'stale case');
    require(meta.designTransferAllowed === false && record.designTransferAllowed === false, 'unexpected transfer');
    const direct = method === 'direct';
    const family = direct ? record.payload.pDelta : record.payload;
    require(direct === (record.payload.pDelta?.enabled === true), 'method mismatch');
    require(Object.keys(family.byCombo).length === 1, 'unexpected additional solve');
    const group = family.byCombo[comboId], result = direct ? group.result : group;
    require(result.ok && result.combo.id === comboId, 'incorrect selected result');
    require(Object.keys(result.disp).length === 24 && Object.keys(result.reactions).length === 6 &&
      Object.keys(result.memberResults).length === 39, 'partial physical result');
    for (const node of model.nodes) {
      require(result.disp[node.id]?.length === 6, 'missing displacement');
      if (node.support === 'fixed') require(!!result.reactions[node.id], 'missing base reaction');
    }
    for (const {id} of model.members) require(result.memberResults[id]?.xs?.length > 0, 'empty member result');
    let rigidTranslationError = 0, rigidRotationError = 0;
    for (const diaphragm of model.diaphragms) {
      const first = diaphragm.nodeIds[0], a = nodes.get(first), u = result.disp[first];
      for (const id of diaphragm.nodeIds) {
        const b = nodes.get(id), v = result.disp[id];
        rigidTranslationError = Math.max(rigidTranslationError,
          Math.abs(v[0]-u[0]+u[5]*(b.y-a.y)), Math.abs(v[1]-u[1]-u[5]*(b.x-a.x)));
        rigidRotationError = Math.max(rigidRotationError, Math.abs(v[5]-u[5]));
      }
    }
    const hashes = {};
    for (const field of ['disp','memberResults','reactions']) hashes[field] = await digest(result[field]);
    rows.push({caseId, comboId, method, analysisRunId:meta.analysisRunId, inputHash:meta.identity.inputHash,
      ...(retain ? {raw:JSON.stringify({caseId,comboId,analysisRunId:meta.analysisRunId,disp:result.disp,
        reactions:result.reactions,memberResults:result.memberResults})} : {}),
      executionStatus:meta.executionStatus, designTransferAllowed:meta.designTransferAllowed,
      stale:meta.stale, qualification:meta.qualification, status:record.status, executedTarget:record.routing.executedTarget,
      converged:direct ? group.converged : null, amplification:direct ? group.amplification : null,
      dmax:result.dmax, hashes, rigidTranslationError, rigidRotationError,
      reactions:['rx','ry','rz'].map(k => Object.values(result.reactions).reduce((s,r) => s + r[k], 0))});
  }
  return rows;
}

export async function observeReview(designRunId) {
  const engine = window.SStructuresEngine;
  const record = engine.getDesignReview(designRunId), report = engine.getDesignReviewReport(designRunId);
  if (!record.ok || !report.ok || record.stale || report.stale || record.designTransferAllowed !== false ||
      report.designTransferAllowed !== false || report.designRunId !== designRunId) throw Error('invalid review');
  const {checks, sources, summary, units} = record.result;
  const governing = summary.governing;
  const counts = {...summary.counts};
  for (const key of Object.keys(counts)) counts[key] = 0;
  const bySource = new Map(sources.map(s => [s.analysisRunId, s.caseId]));
  const projection = checks.map(check => {
    counts[check.status]++;
    // checkKey is derived from the run ID. Preserve source identity via case ID
    // and compare the actual physical tuple, classification and applicability.
    const {analysisRunId,comboId,memberId,entityId,category,checkId,status,reason,unit,x,
      method,expression,ratio,demand,capacity,applicability,reinforcementBasis} = check;
    return JSON.stringify([bySource.get(analysisRunId),comboId,memberId,entityId,category,checkId,status,
      reason,unit,x,method,expression,ratio,demand,capacity,applicability,reinforcementBasis]);
  }).sort();
  if (!checks.length || summary.checkCount !== checks.length ||
      JSON.stringify(counts) !== JSON.stringify(summary.counts)) throw Error('review count mismatch');
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(projection)));
  for (const [format,text] of [['html',report.reports['ko-KR'].html],['json',report.json],['csv',report.csv]]) {
    const file = report.artifactManifest[format], bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    const actual = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
    if (!bytes.length || file.sha256 !== actual || file.byteLength !== bytes.length ||
        file.totalCharacters !== text.length || file.reportSnapshotHash !== report.reportSnapshotHash) {
      throw Error('stored report content mismatch');
    }
  }
  return {
    designRunId, reportSnapshotHash:report.reportSnapshotHash, artifactManifest:report.artifactManifest,
    sourceAnalysisRunIds:record.sourceAnalysisRunIds, units,
    capability:engine.getDesignReviewExportCapability(designRunId),
    checks:Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join(''),
    qualification:record.qualification, executionStatus:record.executionStatus,
    designTransferAllowed:record.designTransferAllowed,
    summary:{status:summary.status, checkCount:summary.checkCount, counts, messageCount:summary.messageCount,
      failedMemberCount:summary.failedMemberCount, failedEntityCount:summary.failedEntityCount,
      incompleteCheckCount:summary.incompleteCheckCount, uncheckedEntityCount:summary.uncheckedEntityCount,
      maxUtilization:summary.maxUtilization, practicalComplete:summary.practical?.complete,
      governing:governing ? {caseId:bySource.get(governing.analysisRunId),comboId:governing.comboId,
        memberId:governing.memberId,checkId:governing.checkId,category:governing.category,
        demand:governing.demand,capacity:governing.capacity,ratio:governing.ratio,unit:governing.unit} : null},
  };
}
