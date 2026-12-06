import { createAgentProposalClient, renderProposalCardModel } from '../agentProposalClient.js';
import { clearElement } from '../domUtil.js';

export function mountAgentProposals(container, { api, document, params, session, window }, refreshRevisions) {
  const token = api.getToken?.();
  if (!token) return () => {};
  const client = createAgentProposalClient({ projectId: params.projectId, token,
    fetchImpl: window.fetch?.bind(window), EventSourceImpl: window.EventSource });
  const rows = new Map();
  const pendingDecisions = new Set();
  let canDecide = false, mounted = true;
  function append(parent, tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.appendChild(element);
    return element;
  }
  append(container, 'h2', 'Agent proposals');
  const status = append(container, 'p', '');
  const list = append(container, 'div', '');
  function render() {
    if (!mounted) return;
    clearElement(list);
    if (!rows.size) append(list, 'p', 'No proposals awaiting review.');
    for (const proposal of rows.values()) {
      const card = renderProposalCardModel(proposal);
      const article = append(list, 'article', '');
      append(article, 'h3', card.summary || card.id);
      append(article, 'p', [card.status, 'Receipt ' + card.receiptHash, 'Residual ' + card.equilibriumResidual,
        'Max D/C ' + (card.maxDcRatio ?? 'unavailable'), 'Apply eligible ' + card.applyEligible].join(' · '));
      if (proposal.comparison) {
        const details = append(article, 'details', '');
        append(details, 'summary', 'Branch comparison');
        append(details, 'pre', JSON.stringify(proposal.comparison, null, 2));
      }
      for (const [label, enabled, action] of [['Apply', card.canApply, client.applyProposal],
        ['Reject', card.canReject, client.rejectProposal]]) {
        const button = append(article, 'button', label);
        button.type = 'button';
        button.disabled = !canDecide || !enabled || pendingDecisions.has(card.id);
        button.addEventListener('click', async () => {
          pendingDecisions.add(card.id);
          render();
          try {
            const updated = await action(card.id);
            if (mounted) receive({ type: updated.status, proposal: updated });
          } catch (error) { status.textContent = error.message; }
          finally { pendingDecisions.delete(card.id); render(); }
        });
      }
    }
  }
  function receive(event) {
    if (event.type === 'error') { status.textContent = event.message; return; }
    status.textContent = '';
    if (event.type === 'snapshot') {
      rows.clear();
      for (const row of [...event.proposals, ...(event.stale ?? [])]) rows.set(row.id, row);
    } else {
      const row = event.proposal;
      if (row.status === 'applied' || row.status === 'rejected') rows.delete(row.id);
      else rows.set(row.id, row);
      if (row.status === 'applied') refreshRevisions();
    }
    render();
  }
  const stop = client.subscribe(receive);
  api.get('/api/projects/' + encodeURIComponent(params.projectId)).then(({ project }) => {
    const role = project.members.find(member => member.userId === session.getState().user?.id)?.role;
    canDecide = ['engineer', 'owner'].includes(role);
    render();
  }).catch(error => { status.textContent = error.message; });
  return () => { mounted = false; stop(); };
}
