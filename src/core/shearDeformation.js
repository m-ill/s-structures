// The legacy geometry is represented by an absent key. Do not write
// a default into older projects: that would change their input identities.
export const TIMOSHENKO_CONSISTENT_KG = 'timoshenko-consistent-v1';

export function elasticGeometricSettings(model) {
  const settings = model?.analysisSettings;
  return settings && Object.hasOwn(settings, 'elasticGeometricStiffness')
    ? { elasticGeometricStiffness: settings.elasticGeometricStiffness }
    : {};
}

// Edit only the two controls the user reviewed. Keep the input dialect of
// older books, including a matching pair of canonical and compatibility flags.
export function updatedElasticSettings(model, shear, geometry) {
  if (typeof shear !== 'boolean' || (geometry !== 'standard' && geometry !== TIMOSHENKO_CONSISTENT_KG)) {
    throw new Error('전단변형과 기하강성 방식을 확인하세요.');
  }
  const current = resolveGlobalShearDeformation(model);
  if (!current.valid) throw new Error('기존 전단변형 설정의 충돌을 먼저 해소하세요.');
  const settings = { ...model.analysisSettings };
  if (current.enabled !== shear) {
    const legacy = Object.hasOwn(settings, 'includeShearDeformation');
    if (legacy) settings.includeShearDeformation = shear;
    if (!legacy || Object.hasOwn(settings, 'shearDeformation')) settings.shearDeformation = shear;
  }
  if (geometry === 'standard') delete settings.elasticGeometricStiffness;
  else settings.elasticGeometricStiffness = geometry;
  return settings;
}

export function resolveGlobalShearDeformation(modelOrSettings = {}) {
  const settings = settingsOf(modelOrSettings);
  if (Object.hasOwn(settings, 'shearDeformation') && Object.hasOwn(settings, 'includeShearDeformation')) {
    const canonical = settings.shearDeformation;
    const legacy = settings.includeShearDeformation;
    const valid = typeof canonical === 'boolean' && typeof legacy === 'boolean' && canonical === legacy;
    return {
      enabled: valid ? canonical : false,
      source: valid
        ? 'analysisSettings.shearDeformation'
        : 'analysisSettings.shearDeformation+includeShearDeformation-conflict',
      legacy: false,
      valid,
      conflict: !valid,
    };
  }
  if (Object.hasOwn(settings, 'shearDeformation')) {
    const valid = typeof settings.shearDeformation === 'boolean';
    return {
      enabled: valid ? settings.shearDeformation : false,
      source: 'analysisSettings.shearDeformation',
      legacy: false,
      valid,
    };
  }
  if (Object.hasOwn(settings, 'includeShearDeformation')) {
    const valid = typeof settings.includeShearDeformation === 'boolean';
    return {
      enabled: valid ? settings.includeShearDeformation : false,
      source: 'analysisSettings.includeShearDeformation',
      legacy: true,
      valid,
    };
  }
  return {
    enabled: false,
    source: 'legacy-absent-default',
    legacy: true,
    valid: true,
  };
}

export function resolveMemberShearDeformationSetting(modelOrSettings = {}, member = {}) {
  const global = resolveGlobalShearDeformation(modelOrSettings);
  const override = memberOverride(member);
  if (!global.valid) {
    return {
      enabled: false,
      requested: false,
      source: global.source,
      settingSource: global.source,
      override: override ? override.enabled : null,
      legacy: global.legacy,
      valid: false,
      conflict: global.conflict === true,
    };
  }
  return {
    enabled: override ? override.enabled : global.enabled,
    requested: override ? override.enabled : global.enabled,
    source: override?.source || global.source,
    settingSource: override?.source || global.source,
    override: override ? override.enabled : null,
    legacy: override?.legacy ?? global.legacy,
    valid: override?.valid ?? global.valid,
  };
}

function settingsOf(input) {
  if (input?.analysisSettings && typeof input.analysisSettings === 'object') return input.analysisSettings;
  return input && typeof input === 'object' ? input : {};
}

function memberOverride(member) {
  if (Object.hasOwn(member, 'shearDeformation') && Object.hasOwn(member, 'includeShearDeformation')) {
    const canonical = member.shearDeformation;
    const legacy = member.includeShearDeformation;
    const valid = typeof canonical === 'boolean' && typeof legacy === 'boolean' && canonical === legacy;
    return {
      enabled: valid ? canonical : false,
      source: valid ? 'member.shearDeformation' : 'member.shearDeformation+includeShearDeformation-conflict',
      legacy: false,
      valid,
      conflict: !valid,
    };
  }
  if (Object.hasOwn(member, 'shearDeformation')) {
    const valid = typeof member.shearDeformation === 'boolean';
    return { enabled: valid ? member.shearDeformation : false, source: 'member.shearDeformation', legacy: false, valid };
  }
  if (Object.hasOwn(member, 'includeShearDeformation')) {
    const valid = typeof member.includeShearDeformation === 'boolean';
    return { enabled: valid ? member.includeShearDeformation : false, source: 'member.includeShearDeformation', legacy: true, valid };
  }
  return null;
}
