import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createCantileverTipLoad } from '../src/index.js';
import { createElasticAccess } from '../src/compute/product/elasticAccess.js';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { createWorkflowInputIdentity } from '../src/core/workflowIdentity.js';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { installCommandSearch } from '../src/ui/workspaceCommands.js';
import { buildNativeIndexShell, createFakeIndexDocument } from './helpers/fakeIndexDom.mjs';

const { model } = createCantileverTipLoad();
const document = createFakeIndexDocument();
buildNativeIndexShell(document);
const trigger = document.getElementById('mElasticReport') || document.createElement('button');
if (!trigger.id) {
  trigger.setAttribute('id', 'mElasticReport');
  document.body.appendChild(trigger);
}
trigger.removeEventListener = function (type, listener) {
  this.eventHandlers[type] = this.eventHandlers[type].filter(f => f !== listener);
};
const events = new Map();
const target = {
  document, model: () => model, location: { search: '' },
  getComputedStyle: node => ({ display: node.style?.display || 'block', visibility: 'visible' }),
  addEventListener(type, listener) {
    if (!events.has(type)) events.set(type, new Set());
    events.get(type).add(listener);
  },
  removeEventListener(type, listener) { events.get(type)?.delete(listener); },
};
document.defaultView = target;
const host = installIndexEngineBridge(target);
const getContext = host.getElasticContext;
// Add only the dialog and command-list methods missing from the index fixture.
const create = document.createElement.bind(document);
document.createElement = tag => Object.assign(create(tag), {
  append(...items) { for (const child of items) this.appendChild(child); },
  showModal() { this.open = true; }, close() { this.open = false; },
  focus() {}, scrollIntoView() {},
});
document.body.append = (...items) => items.forEach(item => document.body.appendChild(item));
const search = installCommandSearch(target, host, { closeMenus() {} });
const proxy = document.querySelector('[data-ss-action-proxy="mElasticReport"]');
assert.ok(proxy && !proxy.disabled);
const dispatch = (type, persisted = true) => Promise.all([...events.get(type)].map(f => f({ type, persisted })));
const checkBindings = active => {
  assert.equal(trigger.eventHandlers.click.length, active ? 1 : 0);
  assert.equal(host.getElasticContext, getContext);
  if (active) assert.equal(getContext().ok, true);
  else assert.equal(getContext().code, 'RUNTIME_DISPOSED');
};

try {
  assert.equal(installIndexEngineBridge(target), host);
  checkBindings(true);
  for (let i = 0; i < 2; i++) {
    const previousDesk = host.elasticDesk;
    host.analyzeModel(model);
    const source = getContext().sources.find(s => s.method === 'off');
    assert.equal(source.available, true);
    assert.equal(host.getElasticResult(source).ok, true);
    const pause = dispatch('pagehide');
    checkBindings(false);
    // Restore before and after asynchronous teardown. A duplicate pageshow
    // must not subscribe the button or the session a second time.
    if (i) await pause;
    await Promise.all([pause, dispatch('pageshow'), dispatch('pageshow')]);
    checkBindings(true);
    assert.equal(host.getElasticResult(source).code, 'ELASTIC_SOURCE_STALE');
    assert.notEqual(host.elasticDesk, previousDesk);
    const current = host.elasticDesk.open;
    assert.equal(trigger.eventHandlers.click[0], current);
    const calls = [];
    host.elasticDesk.open = ({ kind }) => calls.push(kind);
    trigger.eventHandlers.click[0] = () => calls.push('menu');
    try {
      proxy.click();
      search.open();
      let stopped = false;
      document.getElementById('ssTool-responseSpectrum').dispatchEvent({ type: 'click', stopPropagation() { stopped = true; } });
      assert.equal(stopped, true);
      assert.deepEqual(calls, ['menu', 'responseSpectrum']);
    } finally {
      trigger.eventHandlers.click[0] = host.elasticDesk.open = current;
    }
  }

  const popup = document.getElementById('ssElasticResultPopup');
  const handle = popup.querySelector('[data-ss-floating-resize]');
  const floating = popup.__SStructuresFloatingPanel;
  const reset = floating.reset;
  let resets = 0;
  floating.reset = () => { resets++; return reset(); };
  handle.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 60 });
  handle.dispatchEvent({ type: 'dblclick' });
  assert.equal(resets, 1);
  assert.equal(popup.getAttribute('data-user-sized'), '0');
  assert.equal(popup.style.height, 'auto');
  target.SStructuresElasticResultPopup.resetSize();
  assert.equal(resets, 2);
  floating.reset = reset;

  const run = document.getElementById('ssRunPushover');
  let calls = 0;
  const output = {
    ok: true, summary: { stepCount: 2, maxBaseShear: 10, maxControlDisplacement: 0.02 },
    curve: [{ controlDisplacement: 0.01, baseShear: 5 }, { controlDisplacement: 0.02, baseShear: 10 }],
  };
  host.runPushover = options => {
    assert.equal(options.direction, '+x');
    calls++;
    return output;
  };
  run.click();
  assert.equal(calls, 1);
  assert.equal(target.SStructuresNativePushoverView.result, output);
  assert.equal(target.SStructuresNativeAdvancedView.curve, output.curve);
  assert.match(document.getElementById('ssPushoverStatus').textContent, /OK/);
  assert.match(document.getElementById('ssPushoverCurve').innerHTML, /polyline/);
  assert.match(document.getElementById('reportBody').innerHTML, /Capacity Curve/);
  target.SStructuresNativeAdvancedAnalysis.runPushoverReport({ direction: '+x' });
  assert.equal(calls, 2);
  host.runPushover = () => { calls++; throw new Error('SOLVER_FAILED'); };
  run.click();
  assert.equal(calls, 3);
  assert.equal(target.SStructuresNativePushoverView.available, false);
  assert.equal(document.getElementById('ssPushoverCurve').innerHTML, '');

  // A final close wins over a pending restore and can never be undone
  // by a late pageshow notification.
  await Promise.all([dispatch('pagehide'), dispatch('pageshow'), dispatch('pagehide', false)]);
  await dispatch('pageshow');
  checkBindings(false);
} finally {
  await host.disposeRuntime();
}

// A suspended worker may neither publish after restore nor hold its budget.
// The public dispose() API remains terminal.
const budget = createResourceBudget();
const identity = createWorkflowInputIdentity({ model });
const binding = { sessionId: 'S1', modelId: 'M1', modelInputHash: identity.inputHash };
let started, closed = 0;
const posted = new Promise(resolve => { started = resolve; });
const access = createElasticAccess({
  bridge: { getCurrentModel: () => model, getWorkflowInputIdentity: () => identity },
  budget, session: () => ({ sessionId: 'S1', modelId: 'M1' }),
  native: () => null, catalog: { listElasticCandidates: () => [] },
  workerFactory: () => Object.assign(new EventEmitter(), {
    postMessage() { started(); }, terminate() { closed++; },
  }),
});
const pending = access.dynamic({ ...binding, input: { direction: 'x', kind: 'linearTha' } });
await posted;
access.suspend();
assert.equal(access.context().code, 'RUNTIME_DISPOSED');
access.resume();
assert.equal(access.context().ok, true);
assert.equal((await pending).code, 'CANCELLED');
assert.equal(closed, 1);
assert.equal(budget.snapshot().totalBytes, 0);
access.dispose();
access.resume();
assert.equal(access.context().code, 'RUNTIME_DISPOSED');
console.log('PASS single native pushover execution, BFCache restore, stale results and pending worker cancellation');
