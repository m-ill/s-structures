import { BudgetMap, createResourceBudget } from '../core/resourceBudget.js';
import { buildNativeLayer, fitPoints, fittedCamera, layerString, requireLayer, visibility } from './nativeLayerScene.js';
import { paintLayers } from './nativeLayerPaint.js';
import { installLayerControls } from './nativeLayerControls.js';

const outcome = fn => {
  try { return fn(); }
  catch (error) { return { ok: false, code: error.code || 'INVALID_LAYER_REQUEST', message: error.message }; }
};
const resultKeys = ['comboId', 'analysisRunId', 'resultId'];
const ownerOf = input => layerString(input.owner ?? input.ownerId, 'LAYER_OWNER_REQUIRED');
const idOf = input => layerString(input.id ?? input.layerId, 'LAYER_ID_REQUIRED');
const summary = ({ marks, legend, nativeRevision, ...meta }) => ({ ...meta, itemCount: marks.length, legend: structuredClone(legend) });

function validateSource(input, source, result) {
  requireLayer(source?.sessionId && source.modelId && source.inputHash, 'MODEL_REQUIRED');
  for (const key of ['sessionId', 'modelId']) {
    requireLayer(input[key] == null || input[key] === source[key], 'PROJECT_CHANGED');
  }
  requireLayer(input.modelInputHash == null || input.modelInputHash === source.inputHash, 'STALE_INPUT');
  if (resultKeys.some(key => input[key] != null)) {
    requireLayer(result && result.modelInputHash === source.inputHash, 'RESULT_REQUIRED');
    for (const key of resultKeys) {
      const expected = key === 'comboId' && input[key] === 'ENVELOPE' ? 'ENV' : input[key];
      requireLayer(expected == null || expected === result[key], 'STALE_RESULT');
    }
  }
  requireLayer(input.inputHash == null || input.inputHash === source.inputHash
    || (result && input.inputHash === result.inputHash), 'STALE_INPUT');
}

export function installNativeLayers(target, bridge) {
  if (target.SStructuresViewerLayers) return target.SStructuresViewerLayers;
  const native = target.SStructuresNativeRuntime;
  if (!native?.getViewport) return null;
  const layers = new BudgetMap(target.SStructuresResourceBudget || createResourceBudget(), 'viewer-layers',
    { maxEntries: 32, maxBytes: 32 * 1024 * 1024 });
  const currentModel = () => native.model?.() || bridge.getCurrentModel();
  const selection = () => target.SStructuresAgent.getSelection();
  const displayed = () => target.SStructuresNativeAgentControls?.getDisplayedResult?.();
  let modelOnly = false, ui, resultStamp, revision, dprFrame;
  let rendering = false;

  // Some Chromium hosts move between DPI scales without a resize or media
  // query event. Read only the scalar DPR while a layer or compact view is up.
  function monitorDpr() {
    if (dprFrame != null || !target.requestAnimationFrame || (!layers.size && !modelOnly)) return;
    const previous = target.devicePixelRatio;
    const check = () => {
      dprFrame = null;
      if (!layers.size && !modelOnly) return;
      if (previous !== target.devicePixelRatio) target.resize();
      else dprFrame = target.requestAnimationFrame(check);
    };
    dprFrame = target.requestAnimationFrame(check);
  }

  function remove(predicate) {
    let count = 0;
    for (const [key, row] of layers) if (predicate(row)) {
      layers.delete(key);
      count++;
    }
    if (count) {
      if (!layers.size) layers.clear();
      ui?.updateLegend(layers.values());
    }
    return count;
  }

  function invalidate(source) {
    return remove(row => row.sessionId !== source.sessionId || row.modelId !== source.modelId
      || row.modelInputHash !== source.inputHash);
  }

  function syncResults(view, force) {
    if (![...layers.values()].some(row => row.comboId != null)) return;
    const chosen = target.SStructuresResultSelection?.getState?.();
    const stamp = [view.comboId, native.displayedResult?.()?.comboId, chosen?.activeCaseId,
      chosen?.activeResultId, chosen?.selectedComboId, target.__SStructuresResultRevision];
    if (!force && resultStamp && stamp.every((value, i) => value === resultStamp[i])) return;
    resultStamp = stamp;
    const current = displayed();
    remove(row => row.comboId != null && (!current || row.inputHash !== current.inputHash
      || (row.analysisRunId == null && row.nativeRevision !== target.__SStructuresResultRevision)
      || resultKeys.some(key => row[key] !== current[key])));
  }

  function render() {
    if (rendering || (!layers.size && !modelOnly && (!ui || ui.canvas.hidden))) return;
    rendering = true;
    try {
      const view = native.getViewport();
      const state = target.SStructuresViewerState || {};
      if (layers.size && revision !== target.__SStructuresResultRevision) {
        revision = target.__SStructuresResultRevision;
        invalidate(selection());
      }
      syncResults(view, false);
      if (!ui) return;
      monitorDpr();
      let clipped = null;
      if (modelOnly) {
        const selected = state.selection?.items || [];
        ui.updateSelection(selected);
        const model = currentModel();
        const hidden = item => item.hidden || item.visible === false;
        if (state.slice?.enabled || state.hiddenNodeIds?.length || state.hiddenMemberIds?.length
          || model.nodes?.some(hidden) || model.members?.some(hidden)) {
          clipped = { model, selected, drawExtras: target.SStructuresSelection?.drawExtras };
        }
      }
      ui.canvas.hidden = !layers.size && !clipped;
      if (ui.canvas.hidden) {
        ui.hits = null;
        if (ui.canvas.width) ui.canvas.width = ui.canvas.height = 0;
      } else {
        ui.hits = paintLayers(ui.canvas, view, state, layers.values(), clipped);
      }
    } finally { rendering = false; }
  }

  function fit(selected, { includeDraft = false, reserveLabels = false } = {}) {
    return outcome(() => {
      const visible = visibility(target.SStructuresViewerState);
      const view = native.getViewport();
      const points = fitPoints(currentModel(), selected ? selection().items : null, visible);
      if (!selected && includeDraft) for (const layer of layers.values()) for (const mark of layer.marks) {
        if (mark.draft && visible.shown(mark) && visible.contains(mark.at)) points.push(mark.at);
      }
      requireLayer(points.length, selected ? 'EMPTY_SELECTION' : 'EMPTY_MODEL');
      Object.assign(view.camera, fittedCamera(points, view, { reserveLabels }));
      target.draw();
      return { ok: true, camera: structuredClone(view.camera) };
    });
  }

  const api = {
    showLayer(input = {}) {
      return outcome(() => {
        const owner = ownerOf(input), id = idOf(input);
        const source = selection();
        const result = resultKeys.some(key => input[key] != null) ? displayed() : null;
        validateSource(input, source, result);
        if (/^geometry-\d+$/.test(input.draftId) && bridge.matchesGeometryDraft) {
          requireLayer(bridge.matchesGeometryDraft(input.draftId, source.inputHash), 'PREVIEW_INVALID');
        }
        const row = {
          owner, id, sessionId: source.sessionId, modelId: source.modelId, modelInputHash: source.inputHash,
          inputHash: result?.inputHash ?? source.inputHash, analysisRunId: result?.analysisRunId ?? null,
          comboId: result?.comboId ?? null, resultId: result?.resultId ?? null, referenceOnly: true,
          nativeRevision: target.__SStructuresResultRevision,
          draftId: input.draftId == null ? null : layerString(input.draftId, 'INVALID_DRAFT_ID'),
          ...buildNativeLayer(input, currentModel()),
        };
        // Build and reserve the complete replacement before retiring the last valid draft.
        const key = JSON.stringify([owner, id]);
        invalidate(source);
        revision = target.__SStructuresResultRevision;
        const previous = layers.get(key);
        layers.set(key, row);
        try {
          ui?.updateLegend(layers.values());
          render();
        } catch (error) {
          if (previous) layers.set(key, previous);
          else remove(item => item === row);
          ui?.updateLegend(layers.values());
          throw error;
        }
        return { ok: true, ...summary(row) };
      });
    },
    clearLayer(input = {}) {
      return outcome(() => {
        const owner = ownerOf(input);
        const id = input.id == null && input.layerId == null ? null : idOf(input);
        const result = resultKeys.some(key => input[key] != null) ? displayed() : null;
        validateSource(input, selection(), result);
        const cleared = remove(row => row.owner === owner && (!id || id === row.id)
          && (input.draftId == null || row.draftId === input.draftId));
        if (cleared) render();
        return { ok: true, cleared };
      });
    },
    getLayerState() {
      return outcome(() => {
        if (layers.size) {
          invalidate(selection());
          syncResults(native.getViewport(), true);
          render();
        }
        return { ok: true, modelOnly, layers: [...layers.values()].map(summary),
          camera: structuredClone(native.getViewport().camera) };
      });
    },
    syncModel(source) {
      if (layers.size && invalidate(source)) render();
    },
    retireDraft(id) {
      if (id && remove(row => row.draftId === id)) render();
    },
    render,
    setModelOnlyMode(input = {}) {
      return outcome(() => {
        const enabled = typeof input === 'boolean' ? input : input.enabled;
        requireLayer(typeof enabled === 'boolean', 'INVALID_VIEW_MODE');
        requireLayer(ui, 'VIEWER_UNAVAILABLE');
        if (modelOnly !== enabled) {
          modelOnly = enabled;
          ui.setMode(enabled);
        }
        return { ok: true, enabled };
      });
    },
    fitToModel: options => fit(false, options),
    fitToSelection: () => fit(true),
    dispose() {
      layers.clear();
      modelOnly = false;
      ui?.dispose();
      observer?.disconnect();
      if (dprFrame != null) target.cancelAnimationFrame(dprFrame);
      delete target.SStructuresViewerLayers;
    },
  };
  target.SStructuresViewerLayers = api;
  ui = installLayerControls(target, api);

  // Native projection, backing-store size and overlay CSS pixels must change
  // together on ribbon resizing and when moving between displays.
  const wrapper = target.document?.getElementById?.('canvasWrap');
  const observer = ui && target.ResizeObserver ? new target.ResizeObserver(() => {
    const view = native.getViewport();
    if (wrapper.clientWidth !== view.width || wrapper.clientHeight !== view.height) target.resize();
  }) : null;
  observer?.observe(wrapper);
  return api;
}
