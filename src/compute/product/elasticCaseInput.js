import { stableHash } from '../../core/stableHash.js';

const FILTERS = new Set(['memberIds','supportIds','nodeIds','linkIds','stationRatio','offset','limit','step']);
const spectrumKeys = ['method','directions','points','scale','dampingRatio','minimumBaseShear','applyBaseShearScaling'];
const recordKeys = {
  id:'recordId', dt:'dt', accelerations:'accelerations', times:'times', interpolation:'interpolation',
  unit:'accelerationUnit', accelerationUnit:'accelerationUnit', timeUnit:'timeUnit', scale:'accelerationScale',
};
function requireInput(ok, code='DYNAMIC_CASE_ARGUMENT_CONFLICT') {
  if (!ok) throw Object.assign(new Error(code),{code});
}
const record = a => a && typeof a === 'object' && !Array.isArray(a);
function assign(target,key,value) {
  if (value == null) return;
  requireInput(target[key] == null || stableHash({value:target[key]}) === stableHash({value}));
  target[key] = value;
}

// Match the product runner's explicit input-over-settings precedence. Reject
// ambiguous references, unknown physical inputs, and requests that would
// replace a saved load, mass or integration setting with an ad-hoc value.
export function namedElasticInput(item,filters) {
  requireInput(item?.enabled !== false && item?.status !== 'invalid', 'DYNAMIC_CASE_UNAVAILABLE');
  requireInput(Object.keys(filters).every(k => FILTERS.has(k)));
  for (const value of [item.settings,item.input,item.inputRefs]) {
    requireInput(value == null || record(value), 'DYNAMIC_CASE_INPUT_INVALID');
  }
  const refs = item.inputRefs || {};
  requireInput(Object.keys(refs).every(k => k === 'massSourceId' || k === 'recordId'), 'DYNAMIC_CASE_REFERENCE_UNSUPPORTED');
  const merged = {...item.settings,...item.input};
  // The UI adds routing metadata to its built-in cases. It is neither a
  // physical input nor permission to reinterpret a different command.
  const {massSource, modeCount, _elasticCommand, ...out} = merged;
  if (_elasticCommand != null) {
    requireInput(_elasticCommand === (item.kind === 'responseSpectrum' ? 'rsa' : 'linear-tha'));
  }
  if (out.prestressed === false) delete out.prestressed;
  if (out.gravityCombinationId == null) delete out.gravityCombinationId;
  assign(out,'kind',item.kind);
  assign(out,'modalModeCount',modeCount);
  out.modalModeCount ??= 12;
  if (typeof massSource === 'string') assign(out,'massSourceId',massSource);
  else if (massSource != null) {
    if (record(massSource) && Object.keys(massSource).length===1 && massSource.id) assign(out,'massSourceId',massSource.id);
    else out.massSource=massSource;
  }
  assign(out,'massSourceId',item.massSourceId);
  assign(out,'massSourceId',refs.massSourceId);
  if (out.massSourceId != null && out.massSource != null) {
    requireInput(out.massSource.id===out.massSourceId);
    // The common resolver checks the copy against the registered factors.
    delete out.massSourceId;
  }
  if (item.kind === 'responseSpectrum') {
    requireInput(refs.recordId == null,'DYNAMIC_CASE_REFERENCE_UNSUPPORTED');
    requireInput(out.spectrum == null || record(out.spectrum),'DYNAMIC_SPECTRUM_REQUIRED');
    const spectrum = {...out.spectrum};
    for (const key of spectrumKeys) {
      assign(spectrum,key,out[key]); delete out[key];
    }
    requireInput(spectrum.points?.length,'DYNAMIC_SPECTRUM_REQUIRED');
    out.spectrum = spectrum;
  } else {
    const series = out.record;
    if (typeof series === 'string') assign(out,'recordId',series);
    else if (series != null) {
      requireInput(record(series),'DYNAMIC_CASE_INPUT_INVALID');
      for (const [key,value] of Object.entries(series)) {
        requireInput(Object.hasOwn(recordKeys,key),'DYNAMIC_CASE_REFERENCE_UNSUPPORTED');
        assign(out,recordKeys[key],value);
      }
    }
    delete out.record;
    assign(out,'accelerationScale',out.scale); delete out.scale;
    assign(out,'recordId',refs.recordId);
    requireInput(out.accelerations?.length && out.dt != null,'DYNAMIC_SERIES_REQUIRED');
    out.accelerationUnit ??= 'model';
    out.direction ??= 'x';
  }
  return {...out,...filters};
}
