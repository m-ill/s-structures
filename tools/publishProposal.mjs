import { verifyEngineeringReceipt } from '../src/agentHarness/receipt.js';

export async function publishProposal({ serverUrl, projectId, token, proposedModel, receipt,
  baseModelHash, summary, comparison }) {
  const verification = verifyEngineeringReceipt(receipt, proposedModel);
  if (!verification.ok) return { ok: false, reason: 'INVALID_RECEIPT', verification };
  if (!token || typeof projectId !== 'string' || !projectId) throw new Error('Expected a project ID and bearer token.');
  const url = new URL('/api/projects/' + encodeURIComponent(projectId) + '/agent-proposals', serverUrl);
  const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ proposedModel, receipt, baseModelHash, summary, comparison }) });
  const result = await response.json();
  if (!response.ok || !result.ok) return { ok: false, reason: result.error?.code || 'PUBLISH_FAILED', status: response.status };
  return { ok: true, proposal: result.data.proposal };
}
