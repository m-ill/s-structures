// One eigenvalue scales the compression pattern of ONE reference state.
// There is no independently sustained load term in this eigenproblem.
const aliases = ['preloadCombinationId', 'comboId', 'combinationId'];
const embedded = ['preloadResult', 'results', 'preload', 'axialForces'];
const fields = new Set([
  ...aliases, ...embedded, 'referenceAxialForces', 'modeCount', 'numberOfModes', 'maxIterations',
  '_elasticCommand', 'bucklingInputError',
]);
const solverFields = new Set([
  'preloadCombination', 'mat', 'sec', 'residualTolerance', 'eigenTolerance', 'positiveEigenTolerance',
  'stiffnessPivotTolerance', 'projectionDimension', 'signal', 'onEigenProgress',
]);
const unsupported = 'BUCKLING_LOAD_PATTERN_UNSUPPORTED';
const conflict = 'BUCKLING_PRELOAD_COMBINATION_CONFLICT';
const referenceConflict = 'BUCKLING_REFERENCE_COMBINATION_CONFLICT';
const embeddedError = 'BUCKLING_EMBEDDED_PRELOAD_UNSUPPORTED';
const fail = reason => ({ ok:false, reason });

// Saved-case inputs override a setting of the same name. Distinct aliases
// must still agree. Worker settings and run options are independent selectors.
export function checkBucklingPreloadInput(settings = {}, input = {}, { solver = false, inputRefs } = {}) {
  const merged = { ...settings, ...input };
  if (merged.bucklingInputError != null) {
    return fail([conflict, referenceConflict, embeddedError].includes(merged.bucklingInputError)
      ? merged.bucklingInputError : unsupported);
  }
  if (inputRefs && Object.values(inputRefs).some(value => value != null && value !== '')) return fail(unsupported);
  if (!solver && embedded.some(key => merged[key] != null)) return fail(embeddedError);
  if (merged._elasticCommand != null && merged._elasticCommand !== 'buckling') return fail(unsupported);
  const ids = new Set();
  for (const layer of solver ? [settings || {}, input || {}] : [merged]) {
    for (const [key, value] of Object.entries(layer)) {
      if (value == null || value === '') continue;
      if (key === 'prestressed' && value === false) continue;
      if (!fields.has(key) && !(solver && solverFields.has(key))) return fail(unsupported);
      if (aliases.includes(key) || key === 'preloadCombination') {
        const id = key === 'preloadCombination' ? value.id : value;
        if (typeof id !== 'string' || !id.trim()) return fail(conflict);
        ids.add(id);
      }
    }
  }
  if (ids.size > 1) return fail(conflict);
  const [preloadCombinationId = null] = ids;
  if (merged.referenceAxialForces != null && preloadCombinationId) return fail(referenceConflict);
  if (solver && (merged.preloadResult != null || merged.preload != null)
    && (merged.results != null || merged.axialForces != null || merged.referenceAxialForces != null)) {
    return fail(embeddedError);
  }
  return { ok:true, preloadCombinationId };
}
