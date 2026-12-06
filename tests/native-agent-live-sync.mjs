import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bootTestApp, registerAndLogin } from './helpers/serverTestApp.mjs';
import { createCantileverTipLoad } from '../src/examples/verification.js';
import { stableHash } from '../src/core/stableHash.js';
import { evaluateEngineeringModel } from '../src/agentHarness/receipt.js';
import { createAgentProposalClient, renderProposalCardModel } from '../src/app/agentProposalClient.js';

async function run(args, input) {
  const child = spawn(process.execPath, args, { timeout: 15000 });
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { errors += chunk; });
  const done = once(child, 'close');
  child.stdin.end(input);
  assert.equal((await done)[0], 0, errors || output);
  return JSON.parse(output);
}
const app = await bootTestApp();
const dir = await mkdtemp(join(tmpdir(), 'live-sync-'));
const stops = [];
const nativeSource = globalThis.EventSource;
try {
  const owner = await registerAndLogin(app, 'owner@example.com');
  const engineer = await registerAndLogin(app, 'engineer@example.com');
  const viewer = await registerAndLogin(app, 'viewer@example.com');
  const { id: projectId } = (await app.api('POST', '/api/projects', { token: owner.token,
    body: { name: 'Live review' } })).data.data.project;
  const project = '/api/projects/' + projectId;
  const path = project + '/agent-proposals';
  for (const [role, { user }] of [['engineer', engineer], ['viewer', viewer]]) {
    assert.equal((await app.api('PUT', project + '/members/' + user.id,
      { token: owner.token, body: { role } })).status, 200);
  }
  const { model } = createCantileverTipLoad();
  assert.equal((await app.api('POST', project + '/revisions', { token: engineer.token, body: { model } })).status, 200);
  const proposedModel = structuredClone(model);
  proposedModel.loads[0].P = 10;
  const { receipt } = evaluateEngineeringModel(proposedModel);
  const body = { proposedModel, receipt, summary: 'Reduce tip load', comparison: { rows: [] }, baseModelHash: stableHash(model) };
  const publish = { ...body, token: engineer.token, projectId, serverUrl: app.baseUrl };
  const fetchImpl = (url, options) => fetch(app.baseUrl + url, options);
  // Node lacks native EventSource. Exercise the browser's bearer-authenticated SSE path.
  globalThis.EventSource ??= class EventSource {};
  const client = createAgentProposalClient({ projectId, token: engineer.token, fetchImpl });
  const observer = createAgentProposalClient({ projectId, token: viewer.token, fetchImpl });
  const events = [];
  let wake;
  stops.push(observer.subscribe(event => { events.push(event); wake?.(); }));
  async function next(type) {
    if (!events.length) {
      let timer;
      try {
        await new Promise((resolve, reject) => {
          wake = resolve;
          timer = setTimeout(() => reject(new Error('Missing SSE event ' + type)), 5000);
        });
      } finally { clearTimeout(timer); wake = null; }
    }
    const event = events.shift();
    assert.equal(event.type, type);
    return event;
  }
  assert.deepEqual((await next('snapshot')).proposals, []);
  const file = join(dir, 'request.json');
  await writeFile(file, JSON.stringify(publish));
  const { proposal: first } = await run(['tools/sstructures-agent.mjs', 'publish-proposal', '--input', file]);
  assert.deepEqual((await next('submitted')).proposal, first);
  const card = renderProposalCardModel(first);
  assert.equal(card.canApply, true);
  assert.equal(card.receiptHash, receipt.receiptHash);
  assert.equal(card.equilibriumResidual, receipt.equilibrium.maxRelativeResidual);
  assert.equal(card.maxDcRatio, receipt.design.maxRatio);

  const rpc = await run(['tools/sstructures-mcp.mjs'], JSON.stringify({ jsonrpc: '2.0', id: 1,
    method: 'tools/call', params: { name: 'sstructures_publish_proposal', arguments: publish } }) + '\n');
  assert.equal(rpc.result.isError, false);
  const second = rpc.result.structuredContent.proposal;
  assert.deepEqual((await next('submitted')).proposal, second);
  const initial = await fetchImpl(path + '/events', { headers: { Authorization: 'Bearer ' + viewer.token } });
  assert.match(initial.headers.get('content-type'), /text\/event-stream/);
  const reader = initial.body.getReader();
  try {
    let data = '';
    while (!data.includes('\n\n')) data += new TextDecoder().decode((await reader.read()).value);
    assert.deepEqual(JSON.parse(data.slice(6)).proposals.map(p => p.id), [first.id, second.id]);
  } finally { await reader.cancel(); }
  for (const invalid of [{ ...receipt, label: 'tampered' }, { ...receipt, applyEligible: false }, null]) {
    assert.equal((await app.api('POST', path, { token: engineer.token, body: { ...body, receipt: invalid } })).status, 422);
  }
  const failing = structuredClone(model);
  failing.loads[0].P *= 100;
  const ineligible = evaluateEngineeringModel(failing).receipt;
  assert.equal(ineligible.applyEligible, false);
  assert.equal((await app.api('POST', path, { token: engineer.token,
    body: { ...body, receipt: ineligible, proposedModel: failing } })).status, 422);
  assert.equal((await observer.listProposals()).length, 2);
  await assert.rejects(observer.applyProposal(first.id), { status: 403 });
  const applied = await client.applyProposal(first.id, 'Reviewed');
  assert.deepEqual((await next('applied')).proposal, applied);
  assert.equal(applied.status, 'applied');
  assert.equal(renderProposalCardModel(applied).canApply, false);
  assert.deepEqual((await app.api('GET', project + '/revisions/2', { token: viewer.token })).data.data.model, proposedModel);
  await assert.rejects(client.applyProposal(first.id), { status: 409, code: 'PROPOSAL_DECIDED' });
  await assert.rejects(client.applyProposal(second.id), { status: 409, code: 'STALE_PROPOSAL' });
  const stale = (await next('stale')).proposal;
  assert.equal(renderProposalCardModel(stale).canApply, false);
  assert.equal(renderProposalCardModel(stale).canReject, true);
  const polling = createAgentProposalClient({ projectId, token: viewer.token, fetchImpl, EventSourceImpl: null });
  const snapshot = await new Promise(resolve => stops.push(polling.subscribe(resolve)));
  assert.deepEqual(snapshot.stale.map(p => p.id), [second.id]);
  const rejected = await client.rejectProposal(second.id, 'Rebase needed');
  assert.deepEqual((await next('rejected')).proposal, rejected);
  assert.deepEqual(await client.listProposals(), [applied, rejected]);
  assert.equal((await app.api('GET', project + '/revisions', { token: viewer.token })).data.data.revisions.length, 2);
  // A second verification must detect a receipt altered on disk after submission.
  const nextBody = { ...body, baseModelHash: stableHash(proposedModel) };
  const submit = async payload => (await app.api('POST', path, { token: engineer.token, body: payload })).data.data.proposal;
  const damaged = await submit(nextBody);
  const storePath = join(app.config.dataDir, 'projects', projectId, 'agent-proposals.json');
  const stored = JSON.parse(await readFile(storePath, 'utf8'));
  stored.find(p => p.id === damaged.id).receipt.label = 'changed after submission';
  await writeFile(storePath, JSON.stringify(stored));
  await assert.rejects(client.applyProposal(damaged.id), { status: 422, code: 'INVALID_RECEIPT' });

  // Two decisions racing on the same base can publish only one changed revision.
  const replacement = { ...nextBody, proposedModel: model, receipt: evaluateEngineeringModel(model).receipt };
  const competing = await Promise.all([submit(replacement), submit(replacement)]);
  const decisions = await Promise.allSettled(competing.map(p => client.applyProposal(p.id)));
  assert.equal(decisions.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(decisions.find(result => result.status === 'rejected').reason.code, 'STALE_PROPOSAL');
  assert.equal((await app.api('GET', project + '/revisions', { token: viewer.token })).data.data.revisions.length, 3);
  console.log('PASS native-agent-live-sync');
} finally {
  for (const stop of stops) stop();
  if (nativeSource === undefined) delete globalThis.EventSource;
  await app.close();
  await rm(dir, { recursive: true, force: true });
}
