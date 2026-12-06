import { authenticate, requireProjectRole } from '../auth/guard.mjs';
import { ApiError, ok } from '../router.mjs';
import { optionalText, TEXT_LIMITS } from '../validation.mjs';
import { createAgentProposalStore } from '../store/agentProposalStore.mjs';
import { withProjectStoreRequestCache } from '../store/projectStore.mjs';
import { verifyEngineeringReceipt } from '../../src/agentHarness/receipt.js';

const base = '/api/projects/:projectId/agent-proposals';
const auth = role => ({ auth: { user: true, project: true, role } });
function verify(receipt, model) {
  const result = verifyEngineeringReceipt(receipt, model);
  if (!result.ok || receipt?.applyEligible !== true) {
    throw new ApiError(422, 'INVALID_RECEIPT', 'Proposal failed engineering verification.', result);
  }
}

export function registerAgentSessionRoutes(router, ctx) {
  const store = createAgentProposalStore(ctx);
  const subscribers = new Map();
  async function authorize(req, projectId, role) {
    const user = await authenticate({ req, userStore: ctx.userStore });
    await requireProjectRole(ctx, projectId, user.id, role);
    return user.id;
  }
  function broadcast(type, proposal) {
    for (const send of subscribers.get(proposal.projectId) ?? []) send({ type, proposal });
  }

  router.post(base, async (req, res, { projectId }, body) => {
    const submittedBy = await authorize(req, projectId, 'engineer');
    const { proposedModel, receipt, baseModelHash, comparison = null } = body ?? {};
    if (!proposedModel || typeof proposedModel !== 'object' || Array.isArray(proposedModel)
        || (baseModelHash != null && (typeof baseModelHash !== 'string' || !/^[a-f0-9]{64}$/.test(baseModelHash)))) {
      throw new ApiError(400, 'VALIDATION', 'Expected a proposed model and a valid base model hash.');
    }
    verify(receipt, proposedModel);
    const summary = optionalText(body.summary, 'Proposal summary', TEXT_LIMITS.projectDescription);
    return ok({ proposal: await store.submit(projectId, { proposedModel, receipt, baseModelHash,
      summary, comparison, submittedBy }, broadcast) });
  }, auth('engineer'));

  router.get(base, async (req, res, { projectId }) => {
    await authorize(req, projectId, 'viewer');
    return ok({ proposals: await store.list(projectId) });
  }, auth('viewer'));

  router.get(base + '/events', async (req, res, { projectId }) => {
    await authorize(req, projectId, 'viewer');
    // Snapshot and listener registration share the proposal writer's lock.
    await store.list(projectId, rows => {
      if (res.destroyed) return;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no' });
      const write = event => res.write('data: ' + JSON.stringify(event) + '\n\n');
      write({ type: 'snapshot', proposals: rows.filter(row => row.status === 'pending'),
        stale: rows.filter(row => row.status === 'stale') });
      const listeners = subscribers.get(projectId) ?? new Set();
      subscribers.set(projectId, listeners);
      let queued = 0;
      let tail = Promise.resolve();
      function send(event) {
        if (res.destroyed || res.writableEnded) return;
        if (++queued > 32) { res.destroy(); return; }
        tail = tail.then(async () => {
          if (res.destroyed || res.writableEnded) return;
          await withProjectStoreRequestCache(() => authorize(req, projectId, 'viewer'));
          const ready = event ? write(event) : res.write(': heartbeat\n\n');
          if (!ready && res.writableLength > ctx.config.maxJsonBytes) res.destroy();
        }).catch(() => res.end()).finally(() => { queued--; });
      }
      listeners.add(send);
      const heartbeat = setInterval(() => {
        if (req.socket.server.listening) send(null);
        else res.end();
      }, 15000);
      heartbeat.unref();
      res.once('close', () => {
        clearInterval(heartbeat);
        listeners.delete(send);
        if (!listeners.size) subscribers.delete(projectId);
      });
    });
    return { handled: true };
  }, auth('viewer'));

  router.post(base + '/:proposalId/decision', async (req, res, { projectId, proposalId }, body) => {
    const author = await authorize(req, projectId, 'engineer');
    const decision = body?.decision;
    if (!['apply', 'reject'].includes(decision)) throw new ApiError(400, 'VALIDATION', 'Unknown decision.');
    const note = optionalText(body.note, 'Decision note', TEXT_LIMITS.revisionNote);
    const proposal = await store.decide(projectId, proposalId, async (row, save) => {
      if (!row) throw new ApiError(404, 'NOT_FOUND', 'Proposal not found.');
      if (row.status === 'stale' && decision === 'apply') throw staleError();
      if (!['pending', 'stale'].includes(row.status)) {
        throw new ApiError(409, 'PROPOSAL_DECIDED', 'Proposal already decided.');
      }
      if (decision === 'apply') {
        const result = await ctx.projectStore.saveRevision(projectId, {
          model: row.proposedModel, note, author, proposal: row, verifyProposal: verify,
        });
        if (!result) throw new ApiError(404, 'NOT_FOUND', 'Project not found.');
        if (result.stale) {
          row.status = 'stale';
          await save();
          broadcast('stale', row);
          throw staleError();
        }
        Object.assign(row, { status: 'applied', rev: result.entry.rev, decidedAt: result.entry.savedAt, decidedBy: author, note });
      } else {
        Object.assign(row, { status: 'rejected', decidedAt: new Date().toISOString(), decidedBy: author, note });
        await save();
      }
      broadcast(row.status, row);
      return row;
    });
    return ok({ proposal });
  }, auth('engineer'));
}

function staleError() {
  return new ApiError(409, 'STALE_PROPOSAL', 'Project model changed since the proposal base.');
}
