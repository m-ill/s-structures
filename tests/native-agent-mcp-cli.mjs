import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createCantileverTipLoad } from '../src/examples/verification.js';
import { stableHash } from '../src/core/stableHash.js';

const cli = fileURLToPath(new URL('../tools/sstructures-agent.mjs', import.meta.url));
const server = fileURLToPath(new URL('../tools/sstructures-mcp.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'sstructures-agent-'));
const file = join(dir, 'model.json');
const { model, expected } = createCantileverTipLoad();
model.materials[0].density = 7.85;
model.loadCases[0].name = '기준 하중';

function command(args, success = true) {
  const run = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 15000 });
  assert.ifError(run.error);
  assert.equal(run.status, success ? 0 : 1, run.stdout + run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.ok, success);
  return result;
}

const request = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
const call = (name, args) => ({ name, arguments: args });
function checkContent(result, success = true) {
  assert.equal(result.isError, !success);
  assert.equal(result.structuredContent.ok, success);
  assert.deepEqual(result.content, [{ type: 'text', text: JSON.stringify(result.structuredContent) }]);
  return result.structuredContent;
}

try {
  writeFileSync(file, JSON.stringify(model));
  const capabilities = command(['capabilities']);
  const bytes = readFileSync(new URL('../src/nonlinear/equilibrium/backends/phase8_solver.wasm', import.meta.url));
  assert.equal(capabilities.wasm.bytes, bytes.length);
  assert.equal(capabilities.wasm.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(capabilities.wasm.p10Available, true);
  assert.ok(capabilities.engineVersion && capabilities.agentStartGuide.workflow.length);
  const toolNames = ['sstructures_capabilities', 'sstructures_inspect_model', 'sstructures_run_elastic',
    'sstructures_run_modal', 'sstructures_run_design', 'sstructures_compare_branches',
    'sstructures_run_goal_loop', 'sstructures_verify_receipt', 'sstructures_publish_proposal',
    'sstructures_mesh_wall_panels', 'sstructures_review_wall_piers','sstructures_elastic_result','sstructures_elastic_response'];
  assert.deepEqual(capabilities.tools, toolNames);
  assert.equal(command(['inspect', '--sample']).counts.nodes, 2);
  const run = name => command([name, '--model', file]);
  const inspection = run('inspect');
  assert.equal(inspection.modelHash, stableHash(model));
  assert.equal(inspection.counts.loadCases, 1);
  const elastic = run('solve');
  assert.ok(Math.abs(elastic.maxDisplacement - Math.abs(expected.tipUz)) < 1e-12);
  assert.ok(Math.abs(elastic.combinations[0].reactions.N1.rz - expected.baseReactionZ) < 1e-10);
  assert.ok(elastic.maxEquilibriumResidual < 1e-8 && elastic.maxSolverResidualNorm < 1e-8);
  const modal = run('modal');
  assert.ok(modal.modes.length > 0 && modal.maxResidual < 1e-8);
  for (const mode of modal.modes) {
    assert.ok(mode.period > 0 && Math.abs(mode.period * mode.frequencyHz - 1) < 1e-10);
    for (const axis of ['x', 'y', 'z']) assert.ok(mode.massParticipationRatio[axis] >= 0);
  }
  const design = run('design');
  assert.ok(design.members[0].maxDcRatio > 0);
  assert.equal(design.governingCombination, 'D_ONLY');
  for (const result of [elastic, modal, design]) {
    assert.equal(result.modelHash, inspection.modelHash);
    assert.match(result.resultHash, /^[a-f0-9]{64}$/);
    assert.ok(result.durationMs >= 0);
  }
  const rc = structuredClone(model);
  Object.assign(rc.members[0], { matId: 'concrete', secId: 'rc3060' });
  writeFileSync(file, JSON.stringify(rc));
  const rcDesign = run('design');
  assert.ok(rcDesign.members[0].legacyConcreteDiagnostic.maxDcRatio > 0);
  assert.equal(rcDesign.summary.legacyConcreteDiagnosticOnly, true);
  assert.equal(rcDesign.summary.designComplete, false);
  writeFileSync(file, '{}');
  for (const name of ['inspect', 'solve', 'modal', 'design']) assert.ok(command([name, '--model', file], false).reason);
  writeFileSync(file, '{');
  assert.ok(command(['inspect', '--model', file], false).reason);

  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'inherit'], timeout: 15000 });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let sequence = 0;
  async function rpc(method, params) {
    const id = ++sequence;
    child.stdin.write(JSON.stringify(request(id, method, params)) + '\n');
    const response = JSON.parse((await lines.next()).value);
    assert.equal(response.jsonrpc, '2.0');
    assert.equal(response.id, id);
    return response;
  }
  try {
    assert.deepEqual((await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {},
      clientInfo: { name: 'test', version: '1' } })).result, { protocolVersion: '2024-11-05',
      capabilities: { tools: {} }, serverInfo: { name: 's-structures-native-agent', version: '0.1.0' } });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    assert.deepEqual((await rpc('ping')).result, {});
    const { tools } = (await rpc('tools/list')).result;
    assert.deepEqual(tools.map(t => t.name), toolNames);
    for (const t of tools) assert.equal(t.inputSchema.additionalProperties, false);
    for (const [index, reference] of [capabilities, inspection, elastic, modal, design].entries()) {
      const value = checkContent((await rpc('tools/call', call(toolNames[index], index ? { model } : {}))).result);
      assert.deepEqual({ ...value, durationMs: 0 }, { ...reference, durationMs: 0 });
    }
    const requestFile=join(dir,'elastic.json'), htmlFile=join(dir,'review.html');
    const options={modelHash:inspection.modelHash,comboId:'D_ONLY',method:'direct',channel:'supports'};
    const elasticCall=(name,params)=>rpc('tools/call',call('sstructures_elastic_'+name,{model,options:params}));
    writeFileSync(requestFile,JSON.stringify({model,options}));
    const support=command(['elastic-result','--input',requestFile]);
    assert.deepEqual(checkContent((await elasticCall('result',options)).result),support);
    assert.equal(support.designTransferAllowed,false);
    assert.ok(Math.abs(support.rows[0].rz-12)<1e-7);
    const {modelInputHash}=support.source;
    assert.match(modelInputHash,/^[0-9a-f]{64}$/);
    const reportOptions={...options,modelInputHash,channel:'report',memberId:'M1'};
    const sheet=checkContent((await elasticCall('result',reportOptions)).result);
    assert.match(sheet.html,/Direct P-Δ/);
    writeFileSync(requestFile,JSON.stringify({model,options:reportOptions}));
    const exportArgs=['elastic-report','--input',requestFile,'--output',htmlFile];
    const report=command(exportArgs);
    assert.equal(report.pageCount,sheet.pageCount);
    assert.equal(report.modelInputHash,modelInputHash);
    assert.equal(report.documentHash,sheet.documentHash);
    const contents=readFileSync(htmlFile,'utf8');
    assert.ok(contents.includes(sheet.html) && contents.includes('SIL OPEN FONT LICENSE'));
    assert.match(command(exportArgs,false).reason,/EEXIST/);
    assert.equal(checkContent((await elasticCall('result',{...options,modelHash:'b'.repeat(64)})).result,false).code,'STALE_MODEL');
    assert.equal(checkContent((await elasticCall('result',{...options,method:'legacy'})).result,false).code,'INVALID_INPUT');
    const responseOptions={modelInputHash,input:{kind:'linearTha',integration:'direct',direction:'z',dt:0.01,step:3,
      accelerationUnit:'m/s2',accelerations:[0,0.2,-0.1,0.05,0],limit:3}};
    writeFileSync(requestFile,JSON.stringify({model,options:responseOptions}));
    const dynamic=command(['elastic-response','--input',requestFile]);
    assert.deepEqual(checkContent((await elasticCall('response',responseOptions)).result),dynamic);
    assert.equal(dynamic.concurrent,false);
    assert.equal(dynamic.rows.length,3);
    assert.equal(dynamic.source.modelInputHash,modelInputHash);
    const stale={modelInputHash:'1'.repeat(64)};
    for(const [name,query] of [['result',reportOptions],['response',responseOptions]]) {
      const failure=checkContent((await elasticCall(name,{...query,...stale})).result,false);
      assert.equal(failure.code,'STALE_INPUT');
      assert.equal(failure.designTransferAllowed,false);
      assert.equal(failure.rows,undefined);
    }
    const {limit,...fullHistory}=responseOptions.input;
    writeFileSync(requestFile,JSON.stringify({model,options:{modelInputHash,input:fullHistory}}));
    const dynamicPath=join(dir,'dynamic.html');
    const dynamicReport=command(['elastic-report','--input',requestFile,'--output',dynamicPath]);
    assert.equal(dynamicReport.modelInputHash,modelInputHash);
    assert.match(dynamicReport.documentHash,/^[a-f0-9]{64}$/);
    assert.ok(readFileSync(dynamicPath,'utf8').includes(dynamicReport.documentHash));
    const stalePath=join(dir,'stale.html');
    writeFileSync(requestFile,JSON.stringify({model,options:{...stale,input:fullHistory}}));
    assert.equal(command(['elastic-report','--input',requestFile,'--output',stalePath],false).code,'STALE_INPUT');
    assert.equal(existsSync(stalePath),false);
    assert.ok(dynamic.rows.every(r=>r.step===3));
    const invalid = checkContent((await rpc('tools/call', call(toolNames[2], { model: {} }))).result, false);
    assert.ok(invalid.errors.length);
    assert.equal((await rpc('tools/call', call(toolNames[1], {}))).error.code, -32602);
    assert.equal((await rpc('tools/call', call('absent', {}))).error.code, -32602);
    assert.equal((await rpc('absent')).error.code, -32601);
    const modeCall = async options => (await rpc('tools/call', call(toolNames[3], { model, options }))).result;
    assert.equal(checkContent(await modeCall({ modalModeCount: 1 })).modes.length, 1);
    checkContent(await modeCall({ modalModeCount: -1 }), false);
    child.stdin.end();
    assert.deepEqual(await closed, [0, null]);
  } finally {
    child.kill();
  }

  const framed = body => Buffer.concat([Buffer.from('Content-Length: ' + body.length + '\r\n\r\n'), body]);
  const payload = Buffer.from(JSON.stringify(request('구조', 'tools/call', call(toolNames[1], { model })), null, 2));
  const input = Buffer.concat([framed(Buffer.from('{')), framed(payload), Buffer.from(JSON.stringify(request(3, 'ping')) + '\n')]);
  const frames = spawnSync(process.execPath, [server], { input, timeout: 15000 });
  assert.ifError(frames.error);
  assert.equal(frames.status, 0);
  let wire = frames.stdout;
  function nextFrame() {
    const end = wire.indexOf('\r\n\r\n');
    const match = /^Content-Length: (\d+)$/.exec(wire.subarray(0, end).toString());
    assert.ok(match);
    const start = end + 4, stop = start + Number(match[1]);
    const message = JSON.parse(wire.subarray(start, stop));
    wire = wire.subarray(stop);
    return message;
  }
  assert.equal(nextFrame().error.code, -32700);
  const response = nextFrame();
  assert.equal(response.id, '구조');
  assert.deepEqual(checkContent(response.result), inspection);
  assert.deepEqual(JSON.parse(wire), { jsonrpc: '2.0', id: 3, result: {} });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('PASS native-agent-mcp-cli');
