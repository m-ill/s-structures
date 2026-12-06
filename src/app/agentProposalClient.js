export function renderProposalCardModel(proposal) {
  const receipt = proposal.receipt;
  const applyEligible = receipt?.applyEligible === true;
  return { id: proposal.id, status: proposal.status, summary: proposal.summary,
    receiptHash: receipt?.receiptHash ?? null, equilibriumResidual: receipt?.equilibrium?.maxRelativeResidual ?? null,
    maxDcRatio: receipt?.design?.maxRatio ?? null, applyEligible,
    canApply: proposal.status === 'pending' && applyEligible,
    canReject: ['pending', 'stale'].includes(proposal.status) };
}

export function createAgentProposalClient({ projectId, token, fetchImpl = globalThis.fetch,
  EventSourceImpl = globalThis.EventSource }) {
  const base = '/api/projects/' + encodeURIComponent(projectId) + '/agent-proposals';
  const headers = { Authorization: 'Bearer ' + token };
  async function request(path, options) {
    const response = await fetchImpl(base + path, { ...options,
      headers: { ...headers, ...(options?.body && { 'Content-Type': 'application/json' }) } });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Object.assign(new Error(result.error?.message || 'Request failed.'),
      { status: response.status, code: result.error?.code });
    return result.data;
  }
  const listProposals = async signal => (await request('', { signal })).proposals;
  const decide = async (id, decision, note) => (await request('/' + encodeURIComponent(id) + '/decision',
    { method: 'POST', body: JSON.stringify({ decision, note }) })).proposal;

  function subscribe(onEvent) {
    const controller = new AbortController();
    const { signal } = controller;
    let timer, source;
    const emit = event => { if (!signal.aborted) onEvent(event); };
    let previous;
    async function poll() {
      try {
        const rows = await listProposals(signal);
        if (!previous) emit({ type: 'snapshot', proposals: rows.filter(r => r.status === 'pending'),
          stale: rows.filter(r => r.status === 'stale') });
        else for (const proposal of rows) {
          if (previous.get(proposal.id) !== proposal.status) {
            emit({ type: proposal.status === 'pending' ? 'submitted' : proposal.status, proposal });
          }
        }
        previous = new Map(rows.map(row => [row.id, row.status]));
      } catch (error) {
        if (!signal.aborted) emit({ type: 'error', message: error.message });
      } finally {
        if (!signal.aborted) timer = setTimeout(poll, 3000);
      }
    }
    async function stream() {
      try {
        // Native EventSource cannot attach a bearer header. Use fetch for the
        // authenticated stream and keep credentials out of URLs and logs.
        const response = await fetchImpl(base + '/events', { headers, signal });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
          throw new Error('Live stream unavailable.');
        }
        let buffer = '';
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          buffer += chunk;
          let end;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            if (frame.startsWith('data: ')) emit(JSON.parse(frame.slice(6)));
          }
        }
      } catch {
        // A fresh polling snapshot covers disconnects and partial frames.
      } finally {
        if (!signal.aborted) void poll();
      }
    }
    if (!EventSourceImpl) void poll();
    else if (EventSourceImpl === globalThis.EventSource) void stream();
    else {
      // Injected header-capable EventSource implementations (e.g. desktop hosts).
      try {
        source = new EventSourceImpl(base + '/events', { headers });
        source.onmessage = message => emit(JSON.parse(message.data));
        source.onerror = () => { source.onerror = null; source.close(); if (!signal.aborted) void poll(); };
      } catch { void poll(); }
    }
    return () => { controller.abort(); clearTimeout(timer); source?.close(); };
  }
  return { listProposals, subscribe, applyProposal: (id, note) => decide(id, 'apply', note),
    rejectProposal: (id, note) => decide(id, 'reject', note) };
}
