// Use the browser's WebMCP protocol, never an application dispatch helper or
// an injected document.modelContext stand-in. A reload requires rediscovery.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { checkArtifact, formats, rawUnits, sha256 } from './browser-pilot-checks.mjs';

const browserTools = ['list_sstructures_tools', 'describe_sstructures_tool',
  'read_sstructures_tool', 'execute_sstructures_tool'];

export async function openNativeSession(page, counts) {
  const session = await page.context().newCDPSession(page);
  const tools = new Map(), descriptors = new Map();
  session.on('WebMCP.toolsAdded', event => {
    for (const tool of event.tools) tools.set(tool.name, tool);
  });
  await session.send('WebMCP.enable');
  const {frameTree} = await session.send('Page.getFrameTree');
  for (const name of browserTools) {
    const tool = tools.get(name);
    assert.ok(tool?.toolId && tool.frameId === frameTree.frame.id, 'missing native WebMCP tool');
  }
  // Calls are sequential. Observe the response before issuing invokeTool so
  // even an immediately completed tool response cannot be missed.
  async function invoke(name, input) {
    const {toolId, frameId} = tools.get(name);
    let handler, timer;
    const response = new Promise((resolve, reject) => {
      handler = resolve;
      session.on('WebMCP.toolResponded', handler);
      timer = setTimeout(() => reject(new Error('WebMCP response timeout')), 240000);
    });
    try {
      const [request, event] = await Promise.all([
        session.send('WebMCP.invokeTool', {toolId,frameId,input}), response,
      ]);
      assert.equal(event.invocationId, request.invocationId);
      assert.equal(event.status, 'Completed', event.errorText || event.exception?.description || 'native tool failure');
      counts[name] = (counts[name] || 0) + 1;
      return event.output;
    } finally {
      clearTimeout(timer);
      session.off('WebMCP.toolResponded', handler);
    }
  }
  const catalog = new Set();
  let offset = 0;
  do {
    const result = await invoke(browserTools[0], {offset,limit:12});
    for (const row of result.tools) catalog.add(row.name);
    offset = result.nextOffset;
    if (offset === null) assert.equal(catalog.size, result.total);
    else assert.equal(offset, catalog.size);
  } while (offset !== null);
  async function call(name, args = {}) {
    assert.ok(catalog.has(name), 'native tool not discovered: ' + name);
    if (!descriptors.has(name)) descriptors.set(name, await invoke(browserTools[1], {name}));
    const {invokeWith} = descriptors.get(name);
    assert.ok(browserTools.slice(2).includes(invokeWith));
    const output = await invoke(invokeWith, {name,arguments:args});
    if (name === 'start_workflow_checkpoint' || name === 'get_workflow_checkpoint_job') {
      counts[name] = (counts[name] || 0) + 1;
    }
    assert.ok(output && output.ok !== false, name + ': ' + (output?.code || 'no result'));
    return output;
  }
  await call('get_agent_start_context');
  return {call, close: () => session.detach()};
}

export async function runNativeCases(call, inputHash, caseIds, requestId) {
  const plan = await call('plan_elastic_workflow', {inputHash,caseIds});
  assert.equal(plan.inputIdentity.inputHash, inputHash);
  const {handle} = await call('start_elastic_workflow', {handle:plan.handle,requestId});
  const timeout = Date.now() + 300000;
  for (;;) {
    const step = await call('get_elastic_workflow', {handle});
    if (step.status !== 'running') {
      assert.equal(step.status, 'completed', step.result?.code);
      assert.ok(step.result.ok);
      assert.deepEqual(step.result.steps.map(s => s.caseId).sort(), [...caseIds].sort());
      return step.result.steps;
    }
    assert.ok(Date.now() < timeout, 'native elastic workflow timeout');
    await delay(300);
  }
}

export async function verifyNativeSources(call, inputHash, rows, displayUnits) {
  const sources = [];
  let offset = 0;
  do {
    const state = await call('get_workflow_context', {offset,limit:20});
    assert.equal(state.inputIdentity.inputHash, inputHash);
    assert.equal(state.sources.total, rows.length);
    sources.push(...state.sources.rows);
    offset = state.sources.nextOffset;
    if (offset !== null) assert.equal(offset, sources.length);
  } while (offset !== null);
  assert.equal(sources.length, rows.length);
  for (const row of rows) {
    const source = sources.find(s => s.caseId === row.caseId);
    for (const key of ['comboId','method','analysisRunId','executionStatus','stale','qualification']) {
      assert.equal(source[key], row[key]);
    }
    const {jobId} = await call('open_analysis_result', {analysisRunId:row.analysisRunId});
    const path = row.method === 'direct'
      ? `payload.pDelta.byCombo.${row.comboId}.result.dmax`
      : `payload.byCombo.${row.comboId}.dmax`;
    const value = await call('get_result_slice', {jobId,path});
    assert.equal(value.analysisRunId, row.analysisRunId);
    assert.equal(value.externalQualification, 'NOT_CLAIMED');
    assert.equal(value.slice.data, row.dmax);
    assert.equal(value.unitContract.valueUnit, 'm');
    assert.equal(value.unitContract.valuesRescaled, false);
    assert.deepEqual(value.displayUnits, displayUnits);
    assert.deepEqual(value.rawResultUnits, rawUnits);
  }
}

export async function nativeReview(call, inputHash, sources) {
  const plan = await call('plan_design_review', {inputHash,sources});
  assert.equal(plan.designTransferAllowed, false);
  const review = await call('start_design_review', {handle:plan.handle,requestId:'pilot-review'});
  assert.equal(review.designTransferAllowed, false);
  assert.equal(review.stale, false);
  assert.deepEqual([...review.sourceAnalysisRunIds].sort(), sources.map(s => s.analysisRunId).sort());
  const report = await call('plan_report_export', {designRunId:review.designRunId});
  assert.deepEqual(report.formats, formats);
  const artifact = await call('start_report_export', {handle:report.handle,requestId:'pilot-artifact'});
  return {review, artifact};
}

// Validate UTF-16 offsets AND byte hashes. Join before encoding because chunks
// can split a surrogate pair. No report bytes are printed or sent externally.
export async function readNativeArtifact(call, handle, format, manifest, observe = () => {}) {
  const chunks = [];
  let offset = 0;
  do {
    const part = await call('get_report_artifact', {handle,format,offset});
    assert.equal(part.stale, false);
    assert.equal(part.offset, offset);
    for (const key of ['reportSnapshotHash','sha256','format','byteLength','totalCharacters','completeness']) {
      assert.equal(part[key], manifest[key]);
    }
    assert.ok(typeof part.content === 'string' && part.content.length > 0);
    assert.equal(sha256(part.content), part.chunkSha256);
    chunks.push(part.content);
    const end = offset + part.content.length;
    assert.ok(end <= manifest.totalCharacters);
    assert.equal(part.nextOffset, end === manifest.totalCharacters ? null : end);
    observe({offset,end,chunkSha256:part.chunkSha256});
    offset = part.nextOffset;
  } while (offset !== null);
  const bytes = Buffer.from(chunks.join(''));
  checkArtifact(bytes, manifest, format, manifest.reportSnapshotHash);
  return bytes;
}

// Exercise the bounded native path, including a replay of the start request.
// Never treat a queued job as confirmation that a checkpoint was committed.
export async function nativeCheckpoint(call, projectId, operation) {
  const args = { projectId, operation, requestId: 'pilot-checkpoint-' + operation };
  const started = await call('start_workflow_checkpoint', args);
  assert.equal(started.status, 'running');
  assert.equal(started.operation, operation);
  assert.equal(started.projectId, projectId);
  assert.ok(started.handle);
  assert.deepEqual(await call('start_workflow_checkpoint', args), started);
  const deadline = Date.now() + 240000;
  for (;;) {
    const job = await call('get_workflow_checkpoint_job', {handle: started.handle});
    assert.equal(job.operation, operation);
    assert.equal(job.projectId, projectId);
    if (job.status !== 'running') {
      assert.equal(job.status, 'completed', job.result?.code);
      assert.equal(job.result.ok, true);
      return job.result;
    }
    assert.equal(job.result, null);
    assert.ok(Date.now() < deadline, 'Checkpoint job timeout');
    await delay(500);
  }
}
