import { ensureAgentState } from './indexAgentActions.js';
import { visibility, visiblePanelPoints } from '../viewer/nativeLayerScene.js';
import { setViewerSelection } from '../viewer/viewerState.js';

const collections = new Map(Object.entries({
  frame: 'members', node: 'nodes', load: 'loads', wall: 'walls', slab: 'slabs',
  plate: 'plates', shell: 'shells', panel: 'slabPanels', constraint: 'constraints',
  loadCase: 'loadCases', loadCombination: 'loadCombinations',
}));
const nativeKind = kind => kind === 'frame' ? 'member' : kind;
const publicKind = type => type === 'member' ? 'frame' : type;
const nativeItem = ({kind, id}) => ({kind: nativeKind(kind), id});
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const tag = value => typeof value === 'string' && /^[\w.:-]{1,128}$/.test(value) ? value : null;

function resolveItems(model, input, prune = false) {
  if (!Array.isArray(input)) throw new TypeError('Selection items must be an array.');
  const indices = new Map(), seen = new Set(), items = [];
  for (const row of input) {
    const kind = publicKind(row?.kind || row?.type);
    const id = row?.id;
    if (!collections.has(kind) || typeof id !== 'string' || !id) throw new TypeError('Invalid selection kind or id.');
    if (!indices.has(kind)) indices.set(kind, new Map((model[collections.get(kind)] || []).map(item => [item.id, item])));
    const entity = indices.get(kind).get(id);
    if (!entity) {
      if (prune) continue;
      throw Object.assign(new Error('Cannot select missing ' + nativeKind(kind) + ': ' + id), {code:'ENTITY_NOT_FOUND'});
    }
    const key = kind + ':' + id;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(kind === 'frame' ? {kind, id, from:entity.n1, to:entity.n2} : {kind, id});
  }
  return items;
}

// Keep legacy editors and the native canvas on the same selection, without
// parsing translated titles or invoking the solver from a selection getter.
export function installIndexSelection(target, getInputHash) {
  if (target.SStructuresSelection) return target.SStructuresSelection;
  const sessionId = uid();
  const runtime = target.SStructuresNativeRuntime;
  const agent = ensureAgentState(target);
  const resultStore = target.SStructuresResultSelection;
  const current = () => target.model?.();
  let model = current(), modelId = uid(), inputHash = null, revision = 0;
  let items = [], source = 'viewer', requestId = null;
  let single = null, multi = null, syncing = false;
  const session = () => ({sessionId, modelId});
  const detail = () => ({schema:1, ...session(), inputHash, selectionRevision:revision, source, requestId, items:structuredClone(items)});
  const emit = (type, data) => {
    if (target.CustomEvent && target.dispatchEvent) target.dispatchEvent(new target.CustomEvent(type, {detail:{type, ...data}}));
  };
  function checkProject() {
    if (current() !== model) replaceModel();
  }
  function replaceModel({restored = false} = {}) {
    model = current();
    modelId = uid();
    if (target.SStructuresViewerState) {
      delete target.SStructuresViewerState.hiddenNodeIds;
      delete target.SStructuresViewerState.hiddenMemberIds;
    }
    const state = target.SStructuresNativeModeler?.state;
    if (state) { state.transactionHistory = []; state.lastPreview = null; }
    if (!restored) target.SStructuresEngine?.resetModelDisplay?.();
    change([], {source:'project'}, {reset:true});
    notifyModel({}, 'project');
  }
  function getSelection() {
    checkProject();
    if (model) {
      const hash = getInputHash();
      if (inputHash && hash !== inputHash) refreshModel({}, 'model');
      inputHash = hash;
    }
    return detail();
  }
  function selectByIds(input = {}) {
    checkProject();
    const request = Array.isArray(input) ? {items:input} : input;
    if ((request.sessionId != null && request.sessionId !== sessionId) || (request.modelId != null && request.modelId !== modelId)) {
      throw Object.assign(new Error('PROJECT_CHANGED'), {code:'PROJECT_CHANGED'});
    }
    if (request.inputHash != null && request.inputHash !== getInputHash()) throw Object.assign(new Error('STALE_INPUT'), {code:'STALE_INPUT'});
    const rows = request.items ?? request.ids?.map(id => ({kind:request.kind || request.type || 'frame', id}));
    return change(resolveItems(model, rows), request);
  }
  function change(next, origin, {native = false, reset = false, refresh = false} = {}) {
    if (syncing) return detail();
    syncing = true;
    try {
      const changed = !refresh || JSON.stringify(items) !== JSON.stringify(next);
      items = next;
      inputHash = model ? getInputHash() : null;
      if (changed) {
        revision++;
        source = tag(origin.source) || 'agent';
        requestId = tag(origin.requestId);
      }
      const first = items[0];
      const memberIds = items.filter(i => i.kind === 'frame').map(i => i.id);
      const nodeIds = items.filter(i => i.kind === 'node').map(i => i.id);
      const type = first ? nativeKind(first.kind) : null;
      agent.selection = {type, id:first?.id ?? null};
      agent.selectionItems = structuredClone(items);
      agent.multiSelection = {type:items.every(i => nativeKind(i.kind) === type) ? type : null, ids:items.map(i => i.id)};
      const state = target.SStructuresNativeModeler?.state;
      if (state) state.selection = {memberIds, nodeIds};
      setViewerSelection(target, items.length ? {...detail(), ...agent.selection} : null);
      // An editor selection still highlights the model. The workbench owns its
      // fields, so keep a closed property panel closed, also on a model refresh.
      const workbench = !native && source === 'workbench';
      const keepClosed = workbench && closedWorkbenchPanel();
      if (!native) {
        single = items.length === 1 && ['member','node','load'].includes(type) ? nativeItem(first) : null;
        multi = items.length > 1 && (memberIds.length || nodeIds.length)
          ? {members:new Set(memberIds), nodes:new Set(nodeIds)} : null;
        runtime?.setSelection?.(single, multi);
      }
      if (reset) resultStore?.reset?.();
      else resultStore?.selectEntity?.(items.length === 1 ? type : null, items.length === 1 ? first.id : null,
        native ? 'viewer' : workbench ? 'workbench' : 'native-modeler');
      // The result store deduplicates null → null. Explicit clear or multi-select
      // must still cancel the popup's initial first-member preview.
      if (changed && items.length !== 1 && origin.source !== 'elastic-result-popup') {
        target.SStructuresElasticResultPopup?.clearMember?.();
      }
      syncProperties(keepClosed);
      if (!native) target.draw?.();
      if (changed) emit('selectionChanged', detail());
      return detail();
    } finally { syncing = false; }
  }
  function closedWorkbenchPanel() {
    if (source !== 'workbench') return null;
    const panel = target.document?.getElementById?.('propPanel');
    return panel && (panel.hidden || panel.style.display === 'none'
      || target.getComputedStyle?.(panel)?.display === 'none') ? panel : null;
  }
  function syncProperties(keepClosed = closedWorkbenchPanel()) {
    const item = items.length === 1 ? items[0] : null;
    const memberId = item?.kind === 'frame' ? item.id : null;
    const controls = target.SStructuresNativeResultControls;
    if (controls?.syncSelection) controls.syncSelection(memberId);
    else if (memberId) controls?.showMemberResult?.(memberId);
    // The native result renderer may open the panel again after a solve.
    if (keepClosed) {
      keepClosed.style.display = 'none';
      keepClosed.setAttribute?.('aria-hidden', 'true');
    }
    if (!runtime?.setSelection) return;
    const panel = target.document?.getElementById('propPanel');
    if (!panel) return;
    if (!items.length) {
      // hideProps only hides the old form. Remove stale values and inline actions.
      if (panel.dataset.selectionKind) panel.replaceChildren();
      delete panel.dataset.selectionKind;
      delete panel.dataset.selectionId;
      return;
    }
    panel.dataset.selectionKind = item?.kind || 'multi';
    panel.dataset.selectionId = item?.id || '';
    if ((!single && !multi) || (items.length > 1 && items.some(i => !['frame','node'].includes(i.kind)))) {
      const heading = target.document.createElement('h3');
      heading.textContent = items.map(i => i.kind + ' ' + i.id).join(', ');
      const close = target.document.createElement('button');
      close.textContent = '✕';
      close.onclick = () => selectByIds({items:[], source:'viewer'});
      heading.appendChild(close);
      panel.replaceChildren(heading);
      panel.style.display = 'block';
    }
    if (memberId) {
      const member = model.members.find(m => m.id === memberId);
      // The old palette only knows its built-ins. Preserve project/version IDs.
      for (const key of ['matId','secId']) {
        const select = panel.querySelector('select[onchange*="' + key + '"]');
        const value = member?.[key];
        if (!select || !value || select.value === value) continue;
        if (![...select.options].some(o => o.value === value)) {
          const option = target.document.createElement('option');
          option.value = value;
          option.textContent = value;
          select.appendChild(option);
        }
        select.value = value;
      }
    }
  }
  function observe(sel, group, point) {
    if (syncing) return;
    if (current() !== model) return replaceModel();
    if (point && !sel && !group) {
      point.hit = pickArea(target, model, point.x, point.y);
      if (point.hit || items.length) {
        single = multi = null;
        change(point.hit ? [point.hit] : [], {source:'viewer'}, {native:true});
        return;
      }
    }
    if (sel === single && group === multi) return;
    single = sel;
    multi = group;
    const rows = sel ? (['member','node','load'].includes(sel.kind) ? [sel] : []) : [
      ...Array.from(group?.members || [], id => ({kind:'frame', id})),
      ...Array.from(group?.nodes || [], id => ({kind:'node', id})),
    ];
    const next = resolveItems(model, rows, true);
    change(next, {source:'viewer'}, {native:next.length === rows.length && !(sel && group)});
  }
  function notifyModel(receipt, reason) {
    const metadata = {...session(), inputHash};
    target.SStructuresViewerLayers?.syncModel?.(metadata);
    emit('modelChanged', {schema:1, ...metadata, source:reason, requestId:tag(receipt.requestId || receipt.undoneRequestId || receipt.redoneRequestId),
      affectedMemberIds:[...(receipt.affectedMemberIds || [])], affectedNodeIds:[...(receipt.affectedNodeIds || [])],
      selectionRevision:revision});
  }
  function refreshModel(receipt = {}, reason = 'model') {
    if (current() !== model) return replaceModel();
    const selected = agent.selection;
    const changedByCommand = selected?.id && (items[0]?.id !== selected.id || items[0]?.kind !== publicKind(selected.type));
    change(resolveItems(model, changedByCommand ? [selected] : items, true), {source:reason}, {refresh:true});
    notifyModel(receipt, reason);
  }
  function afterAnalysis() {
    if (syncing || !model) return;
    const hash = getInputHash();
    if (inputHash !== hash) refreshModel();
    else if (items.length) syncProperties();
  }
  resultStore?.subscribe?.((next, previous, origin) => {
    if (syncing || JSON.stringify(next.selectedEntity) === JSON.stringify(previous.selectedEntity)) return;
    const entity = next.selectedEntity;
    if (entity && !collections.has(publicKind(entity.type))) return; // e.g. nonlinear hinges
    change(resolveItems(model, entity ? [entity] : [], true), {source:origin});
  });
  return target.SStructuresSelection = {session, getSelection, selectByIds, observe, checkProject, replaceModel,
    refreshModel, afterAnalysis, syncProperties,
    pickArea:(x,y) => pickArea(target, model, x, y),
    drawExtras:(ctx, visible) => drawSelectionExtras(target, model, items, ctx, visible)};
}

// The legacy canvas already highlights frame and node sets. Areas and loads
// need their own highlight, using the very same camera and canvas transform.
function drawSelectionExtras(target, model, items, ctxOverride, visible = visibility(target.SStructuresViewerState)) {
  if (!items.some(i => ['plate','shell','wall','slab','panel','load'].includes(i.kind))) return;
  const viewport = target.SStructuresNativeRuntime?.getViewport?.();
  const ctx = ctxOverride || target.document?.getElementById('cv')?.getContext?.('2d');
  if (!ctx || !viewport) return;
  const nodes = new Map(model.nodes.map(n => [n.id,n]));
  const xyz = n => Array.isArray(n) ? n : n && [n.x,n.y,n.z || 0];
  ctx.save();
  try {
    ctx.setTransform(viewport.dpr,0,0,viewport.dpr,0,0);
    ctx.strokeStyle = '#ed7300';
    ctx.fillStyle = 'rgba(255,164,36,.24)';
    ctx.lineWidth = 3;
    for (const item of items) {
      if (item.kind === 'frame' || item.kind === 'node') continue;
      const row = model[collections.get(item.kind)]?.find(r => r.id === item.id);
      if (!row || row.hidden || row.visible === false || !visible.shown({nodeId:row.node,memberId:row.member})) continue;
      let clipped;
      if (item.kind === 'load') {
        const member = model.members.find(m => m.id === row.member);
        const refs = row.node ? [row.node] : member && [member.n1,member.n2];
        if (!refs || refs.some(id => !visible.shown({nodeId:id}))) continue;
        const points = refs.map(n => xyz(nodes.get(n)));
        if (!points.every(p => p?.every(Number.isFinite))) continue;
        clipped = points.length === 2 ? visible.line(...points) : visible.contains(points[0]) ? points : null;
      } else clipped = visiblePanelPoints(row, nodes, visible);
      if (!clipped?.length) continue;
      const screen = clipped.map(p => viewport.project(p));
      if (screen.some(p => !p)) continue;
      ctx.beginPath();
      if (screen.length === 1) ctx.arc(screen[0][0],screen[0][1],9,0,2*Math.PI);
      else screen.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      if (screen.length > 2) { ctx.closePath(); ctx.fill(); }
      ctx.stroke();
    }
  } finally { ctx.restore(); }
}

function pickArea(target, model, x, y) {
  const viewport = target.SStructuresNativeRuntime?.getViewport?.();
  if (!viewport || !model) return null;
  const visible = visibility(target.SStructuresViewerState);
  const kinds = ['wall','slab','plate','shell','panel'];
  if (!kinds.some(kind => model[collections.get(kind)]?.length)) return null;
  const nodes = new Map(model.nodes.map(n => [n.id,n]));
  let hit = null;
  for (const kind of kinds) {
    for (const row of model[collections.get(kind)] || []) {
      if (!row.id) continue;
      const poly = visiblePanelPoints(row, nodes, visible).map(p => viewport.project(p));
      if (poly.length < 3 || poly.some(p => !p)) continue;
      let inside = false;
      for (let i = 0, j = poly.length-1; i < poly.length; j = i++) {
        const [a,b] = poly[i], [c,d] = poly[j];
        if ((b > y) !== (d > y) && x < (c-a)*(y-b)/(d-b)+a) inside = !inside;
      }
      if (inside) {
        // Overlapping panels need an explicit typed selection.
        if (hit) return null;
        hit = {kind, id:row.id};
      }
    }
  }
  return hit;
}
