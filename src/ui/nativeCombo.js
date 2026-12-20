import { latestDisplayResult, resultCanDisplay, selectStaticResult } from './resultSelectionProjection.js';
import { sourceCanTransfer } from './memberForceQuery.js';

const nativeId = id => id === 'ENVELOPE' ? 'ENV' : id;
const drawnId = result => result?.isEnvelope ? 'ENV' : nativeId(result?.comboId);
const workflowComboId = id => id === 'ENV' ? 'ENVELOPE' : id;
const error = code => Object.assign(new Error(code), { code });

// The legacy canvas shows the first-order byCombo family. Published static
// cases use the same first/second-order selection policy as the result popup.
function currentCase(target, selection) {
  const record = latestDisplayResult(target, selection.activeCaseId);
  if (!resultCanDisplay(record) || record.kind !== 'static' || !record.runRecordId ||
      (selection.activeResultId && selection.activeResultId !== record.runRecordId)) return null;
  const metadata = target.SStructuresEngine?.getWorkflowAnalysisMetadata?.(record.runRecordId);
  if (!metadata?.ok || metadata.stale || metadata.executionStatus !== 'completed' ||
      metadata.caseId !== selection.activeCaseId) return null;
  const selected = selectStaticResult(record.payload, selection.selectedComboId || record.settings?.comboId);
  return { payload: record.payload, metadata, selected };
}

function sourceFor(target, bridge, getNativeAnalysis) {
  if (!bridge?.getWorkflowInputIdentity) throw error('RESULT_REQUIRED');
  const selection = target.SStructuresResultSelection?.getState?.();
  const modelInputHash = bridge.getWorkflowInputIdentity().inputHash;
  const session = target.SStructuresSelection?.session?.();
  if (selection?.activeCaseId) {
    const current = currentCase(target, selection);
    if (!current) throw error('RESULT_REQUIRED');
    return { ...current, modelInputHash, session, selection };
  }
  const payload = getNativeAnalysis ? getNativeAnalysis(modelInputHash) : bridge.getLastResult();
  if (!payload?.ok) throw error('RESULT_REQUIRED');
  return { payload, modelInputHash, session, selection };
}

function visualId(id, secondOrder) {
  if (!secondOrder) return workflowComboId(id);
  return id === 'ENV' ? 'PDELTA_ENVELOPE' : 'PDELTA:' + id;
}

export function resolveNativeVisualContext(target, analysis, options = {}) {
  const selection = target.SStructuresResultSelection?.getState?.();
  if (selection?.activeCaseId) {
    const current = currentCase(target, selection);
    if (!current?.selected.available) return { analysis: null, options };
    const resultId = visualId(nativeId(current.selected.comboId), current.payload.pDelta?.enabled === true);
    return { analysis: current.payload, options: { resultId, ...options } };
  }
  const drawn = target.SStructuresNativeRuntime?.displayedResult?.();
  if (drawn?.ok === false && analysis?.ok) return { analysis: null, options };
  const id = drawnId(drawn);
  if (!id || !analysis?.ok || (id !== 'ENV' && !Object.hasOwn(analysis.byCombo || {}, id))) return { analysis, options };
  return { analysis, options: { resultId: visualId(id, false), ...options } };
}

function describe(source, id) {
  const { payload, metadata, modelInputHash } = source;
  const second = !!metadata && payload.pDelta?.enabled === true;
  const family = second ? payload.pDelta : payload;
  if (id !== 'ENV' && !Object.hasOwn(family.byCombo || {}, id)) throw error('COMBINATION_NOT_FOUND');
  const result = metadata ? selectStaticResult(payload, workflowComboId(id)).result
    : id === 'ENV' ? family.envelope : family.byCombo[id];
  if (!result || result.ok === false || (result.comboId && drawnId(result) !== id)) {
    throw error('COMBINATION_RESULT_UNAVAILABLE');
  }
  const designTransferAllowed = id !== 'ENV' && sourceCanTransfer(metadata, id);
  return {
    ...source.session, comboId: id, resultId: visualId(id, second), source: metadata ? 'workflow' : 'native',
    caseId: metadata?.caseId ?? null, analysisRunId: metadata?.analysisRunId ?? null,
    inputHash: metadata?.identity.inputHash ?? modelInputHash, modelInputHash,
    designTransferAllowed, referenceOnly: !designTransferAllowed,
  };
}

// Manual changes and commands use one synchronous rendering path. Defer the
// command until dispatch has completed so cancellation cannot invalidate layers
// and errors from the native handler can be caught by the initiating caller.
export function createNativeComboControl(target, bridge, getNativeAnalysis) {
  const select = target.document.getElementById?.('comboSel');
  const runtime = target.SStructuresNativeRuntime;
  const legacyChange = select?.onchange;
  let pending = null;

  function sameProject(input) {
    const session = target.SStructuresSelection?.session?.();
    return (input.sessionId == null || input.sessionId === session?.sessionId)
      && (input.modelId == null || input.modelId === session?.modelId);
  }

  function verify(description) {
    if (!sameProject(description)) throw error('PROJECT_CHANGED');
    const drawn = runtime?.displayedResult?.();
    if (select.value !== description.comboId ||
        (runtime?.displayedResult && (!drawn?.ok || drawnId(drawn) !== description.comboId))) {
      throw error('COMBINATION_DISPLAY_MISMATCH');
    }
    if (description.modelInputHash !== bridge.getWorkflowInputIdentity().inputHash) throw error('STALE_INPUT');
    if (description.analysisRunId) {
      const selection = target.SStructuresResultSelection.getState();
      if (selection.activeResultId !== description.analysisRunId ||
          nativeId(selection.selectedComboId || description.comboId) !== description.comboId) {
        throw error('COMBINATION_DISPLAY_MISMATCH');
      }
    }
    return description;
  }

  function apply(source, id, event, restoring = false) {
    if (source.metadata) {
      target.SStructuresResultSelection.set({ selectedComboId: restoring
        ? source.selection.selectedComboId : workflowComboId(id) }, 'native-combo');
      target.updateStatus?.();
      target.draw?.();
    } else if (legacyChange) {
      legacyChange.call(select, event);
    } else {
      target.draw?.();
    }
    target.SStructuresNativeResultControls?.refresh?.();
    target.SStructuresResultsPanel?.render?.();
    target.SStructuresResultVisuals?.render?.();
  }

  function restore(source, previous, event) {
    select.value = previous;
    if (!source) return;
    if (bridge.getWorkflowInputIdentity().inputHash !== source.modelInputHash) {
      runtime?.clearAnalysisView?.();
      target.draw?.();
      return;
    }
    apply(source, previous, event, true);
  }

  if (legacyChange) {
    select.onchange = event => {
      if (pending === event) return;
      const previous = drawnId(runtime?.displayedResult?.()) || runtime?.activeComboId?.();
      let source;
      try {
        source = sourceFor(target, bridge, getNativeAnalysis);
        const requested = describe(source, select.value);
        apply(source, requested.comboId, event);
        verify(requested);
      } catch {
        if (previous && (!source?.session || sameProject(source.session))) restore(source, previous, event);
        return false;
      }
    };
  }

  return {
    getDisplayedResult() {
      if (!select?.value) return null;
      try {
        const source = sourceFor(target, bridge, getNativeAnalysis);
        if (source.selected && nativeId(source.selected.comboId) !== select.value) return null;
        return verify(describe(source, select.value));
      } catch { return null; }
    },
    set(id, payload = {}) {
      if (!sameProject(payload)) throw error('PROJECT_CHANGED');
      if (!select || select.disabled) throw error('COMBINATION_SELECTOR_UNAVAILABLE');
      const comboId = nativeId(id);
      if (!comboId || ![...select.options].some(option => option.value === comboId && !option.disabled)) {
        throw error('COMBINATION_NOT_FOUND');
      }
      if (pending) throw error('COMBINATION_CHANGE_IN_PROGRESS');
      const source = sourceFor(target, bridge, getNativeAnalysis);
      const requested = describe(source, comboId);
      if ((payload.inputHash != null && payload.inputHash !== requested.inputHash) ||
          (payload.modelInputHash != null && payload.modelInputHash !== requested.modelInputHash) ||
          (payload.analysisRunId != null && payload.analysisRunId !== requested.analysisRunId)) throw error('STALE_INPUT');
      const previous = drawnId(runtime?.displayedResult?.()) || select.value;
      const EventCtor = select.ownerDocument?.defaultView?.Event || target.Event || globalThis.Event;
      const event = new EventCtor('change', { bubbles: true, cancelable: true });
      let rendering = false;
      pending = event;
      try {
        select.value = comboId;
        const accepted = select.dispatchEvent(event);
        if (!sameProject(requested)) throw error('PROJECT_CHANGED');
        if (accepted === false) throw error('COMBINATION_CHANGE_CANCELLED');
        if (select.value !== comboId) throw error('COMBINATION_DISPLAY_MISMATCH');
        rendering = true;
        apply(source, comboId, event);
        return { ok: true, modelAvailable: true, ...verify(requested) };
      } catch (cause) {
        if (!sameProject(requested)) throw cause;
        if (rendering) restore(source, previous, event);
        else select.value = previous;
        throw cause;
      } finally { pending = null; }
    },
    renderCombinationOptions(analysis, comboId) {
      if (!select) return;
      select.replaceChildren();
      for (const item of [...analysis.combos, ...(analysis.hasEnvelope ? [{ id: 'ENV', name: '포락 (Envelope)' }] : [])]) {
        const option = target.document.createElement('option');
        option.value = item.id;
        option.textContent = item.name || item.id;
        select.appendChild(option);
      }
      select.value = comboId;
      select.style.display = '';
    },
  };
}
