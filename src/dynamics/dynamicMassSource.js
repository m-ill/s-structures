// Product Books use components[].caseId; the load-to-mass calculator takes
// combos[].case. Both may be present. Resolve one canonical list, never sum
// the duplicate lists or silently fall back to physical member mass.
const physical = new Map([
  ['node-mass', 'includeNodeMass'], ['member-mass', 'includeMemberMass'],
  ['self-weight', 'includeSelfWeight'], ['shell-mass', 'includeShellMass'],
]);
const valid = (value) => value != null && typeof value === 'object' && !Array.isArray(value);
const sourceKeys = new Set([
  ...physical.values(), 'version','id','name','description','entries','components','combos','gravity',
  'origin','sourceId','generatedKey','userModified','status','deduplication','warnings','errors',
]);
function requireMass(ok, code, detail = null) {
  if (!ok) throw Object.assign(new Error(code), { code, detail });
}

export function resolveDynamicMassSource(model, input = {}) {
  const sources = model.massSources || [];
  const supplied = input.massSourceId != null || input.massSource != null ? input : model.analysisSettings || {};
  requireMass(!(supplied.massSourceId != null && supplied.massSource != null), 'DYNAMIC_MASS_SOURCE_AMBIGUOUS');
  let source = supplied.massSourceId ?? supplied.massSource;
  if (source == null) {
    requireMass(!sources.length, 'DYNAMIC_MASS_SOURCE_SELECTION_REQUIRED', sources.slice(0,12).map((s) => s.id));
    return null;
  }
  if (supplied.massSourceId != null) requireMass(typeof source === 'string', 'DYNAMIC_MASS_SOURCE_INVALID');
  if (valid(source) && Object.keys(source).length === 1 && typeof source.id === 'string') source = source.id;
  if (typeof source === 'string') {
    const candidates = sources.filter((s) => s.id === source);
    requireMass(candidates.length <= 1, 'DYNAMIC_MASS_SOURCE_AMBIGUOUS', source);
    requireMass(candidates.length === 1, 'DYNAMIC_MASS_SOURCE_UNKNOWN', source);
    source = candidates[0];
  }
  if (valid(source) && source.id != null) {
    requireMass(typeof source.id === 'string' && source.id.length > 0, 'DYNAMIC_MASS_SOURCE_INVALID');
    const matches = sources.filter(s => s.id === source.id);
    requireMass(matches.length <= 1, 'DYNAMIC_MASS_SOURCE_AMBIGUOUS', source.id);
    if (matches.length && source !== matches[0]) {
      // Earlier case editors saved a complete copy of the selected source.
      // Compare actual mass inputs, ignoring titles, order and bookkeeping.
      const current = normalizeMassDefinition(model, matches[0]);
      const copy = normalizeMassDefinition(model, source);
      const factors = new Map(current.combos.map(row => [row.case, row.factor]));
      requireMass((current.includeNodeMass !== false) === (copy.includeNodeMass !== false)
        && ['includeMemberMass','includeShellMass','includeSelfWeight'].every(key => (current[key] === true) === (copy[key] === true))
        && (current.gravity ?? 9.80665) === (copy.gravity ?? 9.80665)
        && current.combos.length === copy.combos.length
        && copy.combos.every(row => factors.get(row.case) === row.factor),
      'DYNAMIC_MASS_SOURCE_STALE', source.id);
      return current;
    }
  }
  return normalizeMassDefinition(model, source);
}

function normalizeMassDefinition(model, source) {
  requireMass(valid(source) && source.status !== 'invalid' && !source.errors?.length, 'DYNAMIC_MASS_SOURCE_INVALID');
  requireMass(Object.keys(source).every((key) => sourceKeys.has(key))
    && (Array.from(physical.values()).some((key) => source[key] != null)
      || [source.entries,source.combos,source.components].some((list) => Array.isArray(list) && list.length)),
  'DYNAMIC_MASS_SOURCE_INVALID');
  const flag = {};
  for (const key of physical.values()) {
    requireMass(source[key] === undefined || typeof source[key] === 'boolean', 'DYNAMIC_MASS_SOURCE_INVALID', key);
  }
  requireMass(source.gravity === undefined || (Number.isFinite(source.gravity) && source.gravity > 0), 'DYNAMIC_MASS_GRAVITY_INVALID');
  const cases = new Set((model.loadCases || []).filter((c) => c.enabled !== false).map((c) => c.id));
  const components = source.components ?? [];
  requireMass(Array.isArray(components), 'DYNAMIC_MASS_SOURCE_INVALID');
  const componentsByCase = [];
  for (const row of components) {
    requireMass(valid(row) && (row.kind == null || row.type == null || row.kind === row.type), 'DYNAMIC_MASS_COMPONENT_UNSUPPORTED');
    const kind = row?.kind ?? row?.type ?? 'load-case';
    if (physical.has(kind)) {
      const key = physical.get(kind);
      requireMass(source[key] !== false && !flag[key] && (row.factor ?? 1) === 1, 'DYNAMIC_MASS_COMPONENT_CONFLICT', key);
      flag[key] = true;
    } else {
      requireMass(['load-case', 'loadCase', 'case'].includes(kind), 'DYNAMIC_MASS_COMPONENT_UNSUPPORTED');
      componentsByCase.push(row);
    }
  }
  if (components.length && source.includeNodeMass == null && !flag.includeNodeMass) flag.includeNodeMass = false;

  let reference = null;
  for (const list of [componentsByCase, source.combos ?? [], source.entries ?? []]) {
    requireMass(Array.isArray(list), 'DYNAMIC_MASS_FACTORS_INVALID');
    if (!list.length) continue;
    const factors = new Map();
    for (const row of list) {
      const id = row?.caseId ?? row?.case;
      requireMass(typeof id === 'string' && id.length > 0 && (!row.case || row.case === id)
        && (!model.loadCases || cases.has(id)) && !factors.has(id)
        && Number.isFinite(row.factor) && row.factor >= 0, 'DYNAMIC_MASS_FACTOR_INVALID', id);
      factors.set(id, row.factor);
    }
    if (!reference) reference = factors;
    else requireMass(reference.size === factors.size && Array.from(factors).every(([id, factor]) => reference.get(id) === factor),
      'DYNAMIC_MASS_FACTORS_CONFLICT');
  }
  const combos = Array.from(reference || [], ([id, factor]) => ({ case: id, factor }));
  return { ...source, ...flag, combos };
}
