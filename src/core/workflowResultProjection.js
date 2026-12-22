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
