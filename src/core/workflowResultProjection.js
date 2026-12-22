import { hasNonstandardPublicationKeys, isSealedPublicationResult } from './analysisRunRecord.js';

// Execution telemetry is retained and hashed in the raw run record. This
// versioned projection removes only measured wall-clock metadata for parity.
export const WORKFLOW_RESULT_PROJECTION_VERSION = 'p19-result-projection-v1';
const clockFields = new Set(['requestedAt','startedAt','completedAt','finishedAt','createdAt',
  'durationMs','totalSolveMs','totalFactorizationMs','elapsedMs']);
const unfilteredFields = new Set(['model','settings','input','analysisCase']);

export function workflowResultProjection(value) {
  if (Array.isArray(value)) return value.map(workflowResultProjection);
  if (!value || typeof value !== 'object') return value;

  // Snapshot enumerable values before descending, including getters for skipped fields.
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (clockFields.has(key)) continue;
    const projected = unfilteredFields.has(key) ? structuredClone(item) : workflowResultProjection(item);
    // Match Object.fromEntries for __proto__ and any inherited setter.
    if (key in output) {
      Object.defineProperty(output, key, {value: projected, enumerable: true, writable: true, configurable: true});
    } else {
      output[key] = projected;
    }
  }
  return output;
}

// Internal comparison only. Keep the full projection API above independent
// and never expose this transient view as a report, result or checkpoint.
export function publicationProjection(value) {
  return isSealedPublicationResult(value) ? projectSealed(value) : workflowResultProjection(value);
}

function projectSealed(value) {
  if (!value || typeof value !== 'object') return value;
  if (!Object.isFrozen(value)) return workflowResultProjection(value);
  let output = value;
  if (Array.isArray(value)) {
    if (hasNonstandardPublicationKeys(value) || Object.getPrototypeOf(value) !== Array.prototype
        || value.map !== Array.prototype.map
        || value.constructor !== Array) return workflowResultProjection(value);
    for (let i = 0; i < value.length; i++) {
      // A hole and an extra own property can offset one another in the count.
      if (!Object.hasOwn(value, i)) return workflowResultProjection(value);
      const item = value[i];
      if (!item || typeof item !== 'object') continue;
      const child = projectSealed(item);
      if (child === item) continue;
      if (output === value) output = Array.prototype.slice.call(value);
      output[i] = child;
    }
    return output;
  }
  // Match the ordinary projector for Date, Map, Set and typed views.
  if (Object.getPrototypeOf(value) !== Object.prototype) return workflowResultProjection(value);
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    if (clockFields.has(key)) {
      if (output === value) output = {...value};
      delete output[key];
      continue;
    }
    const item = value[key];
    if (!item || typeof item !== 'object') continue;
    const child = unfilteredFields.has(key) ? structuredClone(item) : projectSealed(item);
    if (child === item) continue;
    if (output === value) output = {...value};
    output[key] = child;
  }
  return output;
}
