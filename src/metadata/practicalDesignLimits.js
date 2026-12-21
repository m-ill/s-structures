// Admission limits, not qualified maximum-building capacity or measured heap.
export const PRACTICAL_DESIGN_LIMITS=Object.freeze({
 version:'p30-bounded-profile-v3-global-iteration',
 qualification:'development-admission-limits; production-size-campaign-pending',
 maxSources:8,
 maxMembers:300,
 // Default force recovery emits 21 stations/member. Refined meshes share this total.
 maxStationsPerSet:6300,
 // Up to two distinct endpoints/member; actual matrix/working-set checks still apply.
 maxReanalysisNodes:600,
 maxCandidates:16,maxCandidateMillis:10000,
 maxEvaluationMillis:120000,
 maxChecksPerPage:50,maxResultChars:44000,maxCheckChunkChars:8000,
 // Phase30 global design iteration. One global iteration is a full analysis
 // cycle, so this is a different order of cost from the member-level loops,
 // whose maxIterations is 20. Reaching the bound is a non-convergence report,
 // not a failure.
 maxGlobalIterations:6,maxGlobalIterationsHardCap:12,
 maxEvaluationEntries:8,maxPlanEntries:16,maxJobEntries:16,maxApplicationEntries:64,maxPdfPages:60,
});

// The preliminary report can combine a larger number of already-computed
// sources for small models. Preserve the focused evaluator's aggregate bounds
// and the original limit for candidate search, iteration and practical design.
export const MAX_REVIEW_SOURCES = 20;

export function reviewFitsBudget(members, sources, stationCounts = []) {
  const {maxMembers, maxSources, maxStationsPerSet} = PRACTICAL_DESIGN_LIMITS;
  return Number.isSafeInteger(members) && members >= 0 && members <= maxMembers
    && Number.isSafeInteger(sources) && sources > 0 && sources <= MAX_REVIEW_SOURCES
    && members * sources <= maxMembers * maxSources
    && (!stationCounts.length || stationCounts.length === sources)
    && stationCounts.every(n => Number.isSafeInteger(n) && n >= 0 && n <= maxStationsPerSet)
    && stationCounts.reduce((total, n) => total + n, 0) <= maxStationsPerSet * maxSources;
}
