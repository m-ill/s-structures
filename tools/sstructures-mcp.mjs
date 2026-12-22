import { runElasticQuery, runElasticResponse, resultSchema, responseSchema } from './elastic/headless.mjs';
import { publishProposal } from './publishProposal.mjs';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { compareModelBranches } from '../src/agentHarness/branchSession.js';
import { runDesignGoalLoop } from '../src/agentHarness/goalLoop.js';
import { verifyEngineeringReceipt } from '../src/agentHarness/receipt.js';
import { getAgentCapabilities, inspectModel, meshWallPanels, reviewWallPiers, runDesignCheck, runElasticAnalysis, runModalAnalysis } from '../src/agentHarness/headlessRuntime.js';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const objectSchema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const model = { type: 'object', description: 'S-Structures model JSON document.' };
const options = objectSchema({});
const modalOptions = objectSchema({ modalModeCount: { type: 'integer', minimum: 1, maximum: 2147483647 } });
const targetMaxRatio = { type: 'number', exclusiveMinimum: 0 };
const goalOptions = objectSchema({ targetMaxRatio, maxIterations: { type: 'integer', minimum: 1 },
  candidates: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'object', required: ['id'] }] } },
  memberIds: { type: 'array', items: { type: 'string' } } });
const updates = { type: 'array', items: { type: 'object', required: ['id'] } };
const branch = objectSchema({ branchId: { type: 'string' }, label: { type: 'string' },
  patch: objectSchema({ sections: updates, materials: updates, members: updates, loads: updates }) }, ['branchId']);
const catalog = new Map([
  ['sstructures_capabilities', ['Report engine and WASM capabilities.', objectSchema({}), getAgentCapabilities]],
  ['sstructures_inspect_model', ['Validate and count model entities.', objectSchema({ model }, ['model']), inspectModel]],
  ['sstructures_run_elastic', ['Solve linear static load combinations.', objectSchema({ model, options }, ['model']), runElasticAnalysis]],
  ['sstructures_run_modal', ['Solve the modal eigenproblem.', objectSchema({ model, options: modalOptions }, ['model']), runModalAnalysis]],
  ['sstructures_run_design', ['Evaluate member design checks.', objectSchema({ model, options }, ['model']), runDesignCheck]],
  ['sstructures_compare_branches', ['Compare patched models and recommend the lightest passing branch.',
    objectSchema({ model, branches: { type: 'array', minItems: 1, items: branch },
      options: objectSchema({ includeDesign: { type: 'boolean' }, includeModal: { type: 'boolean' }, targetMaxRatio }) },
    ['model', 'branches']), (model, options, args) => compareModelBranches(model, args.branches, options)]],
  ['sstructures_run_goal_loop', ['Iteratively resize members to reach the target D/C ratio.',
    objectSchema({ model, options: goalOptions }, ['model']), runDesignGoalLoop]],
  ['sstructures_verify_receipt', ['Verify engineering evidence against the current model.',
    objectSchema({ model, receipt: { type: 'object' } }, ['model', 'receipt']),
    (model, options, args) => verifyEngineeringReceipt(args.receipt, model)]],
  ['sstructures_publish_proposal', ['Submit a verified model for human review on the project revisions page.',
    objectSchema({ serverUrl: { type: 'string' }, projectId: { type: 'string' }, token: { type: 'string' },
      proposedModel: model, receipt: { type: 'object' }, baseModelHash: { type: ['string', 'null'] },
      summary: { type: 'string' }, comparison: {} }, ['serverUrl', 'projectId', 'token', 'proposedModel', 'receipt']),
    (_model, _options, args) => publishProposal(args)]],
  ['sstructures_mesh_wall_panels', ['Mesh a rectangular wall with door/window openings.',
    wallSchema(false), (_model, _options, args) => meshWallPanels(args)]],
  ['sstructures_review_wall_piers', ['Solve wall loads and review pier section forces.',
    wallSchema(true), (_model, _options, args) => reviewWallPiers(args)]],
  ['sstructures_elastic_result', ['Read a bounded result table or a DANB report page. Use comboId for off/direct or a saved caseId for modal/buckling. Eigen channels are summary, modes, shapes and report. Mode numbering starts at 1. Review only.',
    objectSchema({model,options:resultSchema},['model','options']),runElasticQuery]],
  ['sstructures_elastic_response', ['Solve a bounded linear history or response spectrum query. Supply options.caseId or options.input.kind and settings. No design transfer.',
    objectSchema({model,options:responseSchema},['model','options']),runElasticResponse]],
]);

function wallSchema(review) {
  const number = { type: 'number' };
  const loads = { description: 'Local top-edge totals in kN (axial positive in compression, lateral along x), or native nodal loads in case W.',
    anyOf: [objectSchema({ axial: number, lateral: number }), { type: 'array', items: {type:'object'} }] };
  const vector = { type:'array', minItems:3, maxItems:3, items:number };
  const material = {type:'object', description:'E, fc and fy in MPa, nu dimensionless.'};
  const panelSpec = objectSchema({ id:{type:'string'}, width:number, height:number, thickness:number, matId:{type:'string'},
    plane:{enum:['XZ','YZ']}, origin:vector, xAxis:vector, zAxis:vector, maxElementSize:number,
    baseSupport:{enum:['fixed','pinned']}, storyLevels:{type:'array',items:number}, loads, material,
    openings:{type:'array',items:objectSchema({id:{type:'string'},kind:{enum:['door','window']},
      x0:number,x1:number,z0:number,z1:number},['kind','x0','x1','z0','z1'])} },['width','height','thickness']);
  return objectSchema({panelSpec,loads,material,...(review ? {cuts:{type:'array',items:objectSchema({
    id:{type:'string'}, xCut:number, zCut:number, regionId:{type:'string'}, regionKind:{enum:['Pier','Spandrel']}
  })},wallSpec:{type:'object'}} : {})},['panelSpec']);
}
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

// Only these local computations cross the process boundary. In particular, never
// forward publication credentials, the RPC envelope or the host's environment.
// Each entry also identifies the minimum payload of a successful computation.
const computations = new Map([
  ['sstructures_inspect_model', ['modelHash', 'counts']],
  ['sstructures_run_elastic', ['modelHash', 'resultHash', 'combinations']],
  ['sstructures_run_modal', ['modelHash', 'resultHash', 'modes']],
  ['sstructures_run_design', ['modelHash', 'resultHash', 'members']],
  ['sstructures_compare_branches', ['rows', 'units']],
  ['sstructures_run_goal_loop', ['model', 'history', 'receipt', 'verification']],
  ['sstructures_verify_receipt', ['valid', 'reasons']],
  ['sstructures_mesh_wall_panels', ['meshHash', 'nodes', 'shells']],
  ['sstructures_review_wall_piers', ['meshHash', 'demands', 'solver']],
  ['sstructures_elastic_result', ['modelHash', 'source']],
  ['sstructures_elastic_response', ['modelHash', 'source', 'rows']],
]);
const computeTimeoutMs = 15 * 60_000;
const computeMode = '--compute-once';

function matchesType(value, type) {
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return object(value);
  return typeof value === type;
}

function validArguments(schema, args) {
  return object(args) && Object.keys(args).every(key => Object.hasOwn(schema.properties, key))
    && schema.required.every(key => matchesType(args[key], schema.properties[key].type));
}

function validOptions(schema, args) {
  return !('options' in args) || (object(args.options) &&
    Object.keys(args.options).every(key => Object.hasOwn(schema.properties.options.properties, key)));
}

async function invoke([, , action], args) {
  try {
    return await action(args.model, args.options, args);
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

async function computeOnce() {
  if (!process.connected) throw new Error('Missing private compute channel');
  const lostParent = () => process.exit(1);
  process.once('disconnect', lostParent);
  const [{ name, args }] = await once(process, 'message');
  const tool = computations.has(name) && catalog.get(name);
  if (!tool || !validArguments(tool[1], args) || !validOptions(tool[1], args)) throw new Error('Invalid compute request');
  const value = await invoke(tool, args);
  await new Promise((resolve, reject) => {
    process.send({ name, value }, error => error ? reject(error) : resolve());
  });
  process.off('disconnect', lostParent);
  if (process.connected) process.disconnect();
}

function completeResult(name, packet) {
  const value = packet?.value;
  if (packet?.name !== name || !object(value) || typeof value.ok !== 'boolean') return false;
  if (!value.ok) return ['reason', 'reasons', 'code', 'errors'].some(key => Object.hasOwn(value, key));
  return computations.get(name).every(key => value[key] != null);
}

function compute(name, args) {
  const failed = (code, exitCode = null, signal = null) => ({ ok: false, code, reason: code, exitCode, signal });
  let child;
  try {
    child = fork(fileURLToPath(import.meta.url), [computeMode], {
      execPath: process.execPath, execArgv: [], shell: false, windowsHide: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced',
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(SystemRoot|WINDIR|TEMP|TMP|TMPDIR|LANG|LC_ALL|TZ)$/i.test(key))),
    });
  } catch {
    return failed('COMPUTE_START_FAILED');
  }
  return new Promise(resolve => {
    let value, failure, disconnectTimer, cleanupTimer, settled = false;
    const terminate = () => {
      if (child.pid && child.exitCode === null && child.signalCode === null && !child.killed) child.kill('SIGKILL');
    };
    const abort = code => {
      if (failure || settled) return;
      failure = code;
      // A broken IPC pipe can suppress 'close'. Bound cleanup after aborting,
      // but never use this fallback to accept a result.
      cleanupTimer = setTimeout(() => finish(child.exitCode, child.signalCode), 1000);
      terminate();
    };
    const timer = setTimeout(() => abort('COMPUTE_TIMEOUT'), computeTimeoutMs);
    const shutdown = () => process.exit(1);
    const shutdownEvents = ['SIGINT', 'SIGTERM', 'SIGHUP', 'disconnect'];
    for (const event of shutdownEvents) process.once(event, shutdown);
    process.once('exit', terminate);
    child.on('error', () => abort(child.pid ? 'COMPUTE_IPC_FAILED' : 'COMPUTE_START_FAILED'));
    child.once('spawn', () => {
      try {
        child.send({ name, args }, error => { if (error) abort('COMPUTE_IPC_FAILED'); });
      } catch {
        abort('COMPUTE_IPC_FAILED');
      }
    });
    child.on('message', packet => {
      if (value) return abort('COMPUTE_DUPLICATE_RESULT');
      if (!completeResult(name, packet)) return abort('COMPUTE_INVALID_RESULT');
      value = packet.value;
    });
    child.once('disconnect', () => {
      // Allow a just-exited process to report its real status. Bound the wait
      // if the channel closes while the process is still running without a reply.
      if (!value && !failure) disconnectTimer = setTimeout(() => abort('COMPUTE_IPC_FAILED'), 1000);
    });
    // A native crash can occur even after a valid reply. Wait for IPC to drain
    // and the child to close successfully before publishing anything to stdout.
    function finish(code, signal) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(disconnectTimer);
      clearTimeout(cleanupTimer);
      for (const event of shutdownEvents) process.off(event, shutdown);
      process.off('exit', terminate);
      if (!failure && (code !== 0 || signal)) failure = 'COMPUTE_EXIT_FAILED';
      if (!failure && !value) failure = 'COMPUTE_MISSING_RESULT';
      resolve(failure ? failed(failure, code, signal) : value);
    }
    child.once('close', finish);
  });
}

async function dispatch(request) {
  if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string'
      || ('id' in request && request.id !== null && !['string', 'number'].includes(typeof request.id))) {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const { id, method, params = {} } = request;
  if (id === undefined) return null;
  const invalid = () => rpcError(id, -32602, 'Invalid params');
  if (!object(params)) return invalid();
  let result;
  switch (method) {
    case 'initialize':
      result = { protocolVersion: '2024-11-05', serverInfo: { name: 's-structures-native-agent', version: '0.1.0' }, capabilities: { tools: {} } };
      break;
    case 'ping': result = {}; break;
    case 'tools/list':
      result = { tools: Array.from(catalog, ([name, [description, inputSchema]]) => ({ name, description, inputSchema })) };
      break;
    case 'tools/call': {
      const tool = catalog.get(params.name);
      if (!tool) return rpcError(id, -32602, 'Unknown tool');
      const [, schema] = tool;
      const args = params.arguments === undefined ? {} : params.arguments;
      if (!validArguments(schema, args)) return invalid();
      const value = !validOptions(schema, args) ? { ok: false, reason: 'INVALID_OPTIONS' }
        : computations.has(params.name) ? await compute(params.name, args) : await invoke(tool, args);
      result = { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError: !value.ok };
      break;
    }
    default: return rpcError(id, -32601, 'Method not found');
  }
  return { jsonrpc: '2.0', id, result };
}

const maxBody = 32 * 1024 * 1024;
const maxHeader = 8192;
const decoder = new TextDecoder('utf-8', { fatal: true });

async function reply(message, framed) {
  if (!message) return;
  const body = JSON.stringify(message);
  const wire = framed ? 'Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body : body + '\n';
  if (!process.stdout.write(wire)) await once(process.stdout, 'drain');
}

async function deliver(bytes, framed) {
  let request;
  try {
    request = JSON.parse(decoder.decode(bytes));
  } catch {
    return reply(rpcError(null, -32700, 'Parse error'), framed);
  }
  await reply(await dispatch(request), framed);
}

// Read lines only outside a framed body. Lengths and limits are UTF-8 byte counts.
async function serve() {
  let parts = [], size = 0, headerSize = 0, length = null, remaining = null;
  function append(bytes, limit) {
    size += bytes.length;
    if (size > limit) throw new Error('Message too large');
    if (bytes.length) parts.push(bytes);
  }
  function take() {
    const bytes = Buffer.concat(parts, size);
    parts = [];
    size = 0;
    return bytes;
  }
  try {
    for await (const chunk of process.stdin) {
      let pos = 0;
      while (pos < chunk.length) {
        if (remaining !== null) {
          const count = Math.min(remaining, chunk.length - pos);
          append(chunk.subarray(pos, pos + count), maxBody);
          remaining -= count;
          pos += count;
          if (remaining === 0) {
            await deliver(take(), true);
            remaining = null;
          }
          continue;
        }
        const lf = chunk.indexOf(10, pos);
        append(chunk.subarray(pos, lf < 0 ? chunk.length : lf), headerSize ? maxHeader : maxBody);
        if (lf < 0) break;
        pos = lf + 1;
        const line = take();
        const ascii = line.toString('latin1').trim();
        if (headerSize || /^[A-Za-z][\w-]*:/.test(ascii)) {
          headerSize += line.length + 1;
          if (headerSize > maxHeader) throw new Error('Headers too large');
          if (!ascii) {
            if (length === null) throw new Error('Missing Content-Length');
            remaining = length;
            length = null;
            headerSize = 0;
            if (!remaining) { await deliver(Buffer.alloc(0), true); remaining = null; }
          } else if (/^content-length:/i.test(ascii)) {
            const match = /^content-length:\s*(\d+)$/i.exec(ascii);
            if (length !== null || !match || Number(match[1]) > maxBody) throw new Error('Invalid Content-Length');
            length = Number(match[1]);
          } else if (!/^[\w-]+:[^\r\n]*$/.test(ascii)) throw new Error('Invalid header');
        } else if (ascii) await deliver(line, false);
      }
    }
    if (headerSize || remaining !== null) throw new Error('Truncated frame');
    if (size) await deliver(take(), false);
  } catch (error) {
    await reply(rpcError(null, -32700, error.message), Boolean(headerSize || remaining !== null));
    process.exitCode = 1;
  }
}

if (process.argv[2] === computeMode) await computeOnce();
else await serve();
