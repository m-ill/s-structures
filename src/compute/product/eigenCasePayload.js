import { reviewSpectrumSpacing } from '../../core/spectrumSpacing.js';
import { directionalMass, NEGLIGIBLE_PARTICIPATION } from '../../core/directionalMass.js';
import { GRAVITY_TANGENT_VERSION, PRESTRESS_RSA_BLOCKER } from '../../core/elasticPrestress.js';
import { stableHash } from '../../core/stableHash.js';
import { normalizeProductAnalysisCaseSettings } from './analysisCaseSettings.js';

// A worker can receive a case ID without a UI-generated settings object.
// Resolve it before both planning and execution. A missing preload must not
// silently turn a registered gravity case into an unloaded eigenproblem.
export function modalCaseSettings(model,caseId,settings = {}) {
  if (!caseId) return settings;
  const matches = (model.analysisCases || []).filter(item => item.id === caseId);
  const [item] = matches;
  if (!item) return settings;
  if (matches.length !== 1 || item.enabled === false || item.status === 'invalid'
    || !['modal','responseSpectrum'].includes(item.kind)) {
    throw Object.assign(new Error('Modal or spectrum case is unavailable.'),{code:'EIGEN_CASE_UNAVAILABLE'});
  }
  const saved = normalizeProductAnalysisCaseSettings(item.kind,item.settings,item.input,item);
  const gravity = saved.gravityCombinationId;
  if (['gravityCombinationId','gravityComboId'].some(k => Object.hasOwn(settings,k) && settings[k] !== gravity)
    || (settings.prestressed === true && !saved.prestressed && !gravity)
    || (settings.prestressed === false && saved.prestressed)) {
    throw Object.assign(new Error('Gravity preload differs from the saved case.'),{code:'PRESTRESS_GRAVITY_COMBINATION_CONFLICT'});
  }
  return {...saved,...settings,responseSpectrum:settings.responseSpectrum || settings.spectrum || saved.spectrum || {enabled:false}};
}

// Format worker and in-process responses with the same diagnostics.
export function responseSpectrumPayload(dynamics, settings) {
  if (dynamics?.stage === 'gravity-preload' && dynamics.status === 'blocked') return dynamics;
  // An old worker can return a numerically valid Ke recovery labelled for
  // transfer even though its modes came from Kt. Do not republish that result.
  const rsa = dynamics.rsa;
  if (rsa && (settings.prestressed || settings.gravityCombinationId || dynamics.prestress
    || dynamics.type === 'prestressed_modal_lumped_mass' || rsa.provenance?.stiffnessBasis === 'gravity-tangent-Kt')) {
    const basis = dynamics.prestress?.basis;
    if (basis?.version !== GRAVITY_TANGENT_VERSION || !settings.gravityCombinationId
      || basis.gravityCombinationId !== settings.gravityCombinationId
      || basis.includeTensionKg !== dynamics.prestress.direct?.criteria?.includeTensionKg
      || basis.elasticGeometricStiffness !== dynamics.prestress.tangent?.elasticGeometricStiffness
      || basis.timoshenkoConsistentCount !== dynamics.prestress.tangent?.timoshenkoConsistentCount
      || !Array.isArray(basis.limitationCodes) || !basis.limitationCodes.every(code => rsa.limitationCodes?.includes(code))
      || dynamics.provenance?.gravityCombinationId !== settings.gravityCombinationId
      || rsa.provenance?.gravityCombinationId !== settings.gravityCombinationId
      || rsa.provenance.stiffnessBasis !== 'gravity-tangent-Kt' || rsa.provenance.memberRecoveryStiffnessBasis !== 'elastic-Ke'
      || !rsa.prestress?.basis || stableHash(rsa.prestress.basis) !== stableHash(basis)
      || rsa.status === 'candidate' || rsa.designBlocked !== true || rsa.designTransferAllowed !== false
      || !rsa.designBlockers?.includes(PRESTRESS_RSA_BLOCKER) || rsa.designTransferQualification?.eligible !== false
      || rsa.memberForces?.designTransferQualification?.eligible !== false) {
      const reason = 'PRESTRESS_TANGENT_MISMATCH';
      return {ok:false,status:'blocked',stage:'gravity-preload',reason,designBlockReason:reason,
        designBlocked:true,designTransferAllowed:false,designBlockers:[reason],combined:{},modal:[]};
    }
  }
  // A zero numerator with no directional mass is not a 0% participation
  // check. With mass but no participating mode, more modes may be needed.
  // Do not expose the valid subset of a multi-direction request as a run.
  if (dynamics.rsa) {
    const combined = dynamics.rsa.combined || {};
    for (const direction of settings.spectrum.directions || Object.keys(combined)) {
      const check = directionalMass(dynamics,direction);
      const row = combined[direction];
      const reason = check.reason || (row?.totalMass !== check.totalMass
        || row?.participatingMassRatio !== Math.min(1,check.participatingMassRatio)
        ? 'DYNAMIC_MASS_PARTICIPATION_INVALID' : null);
      if (reason) {
        const axis = direction.toUpperCase();
        const message = reason === 'DYNAMIC_PARTICIPATION_NEGLIGIBLE'
          ? axis+' 방향의 누적 질량참여율이 '+NEGLIGIBLE_PARTICIPATION+' 이하입니다. 모드 수와 구속 조건을 확인하세요.'
          : reason === 'DYNAMIC_NO_PARTICIPATING_MODE'
            ? axis+' 방향에 참여하는 모드가 없습니다. 모드 수와 구속 조건을 확인하세요.'
            : axis+' 방향의 자유 질량과 질량원, 구속 조건을 확인하세요.';
        return {
          ok:false, status:'not-available', designBlocked:true, designTransferAllowed:false,
          reason, designBlockReason:reason, direction, guidance:{code:reason,message},
          ...(rsa.prestress ? {prestress:rsa.prestress,limitationCodes:rsa.limitationCodes} : {}),
          method:settings.spectrum.method, combined:{}, modal:[],
          review:{status:'review-required',missing:[reason]},
        };
      }
    }
  }
  const spacing=reviewSpectrumSpacing(dynamics.modes, Object.keys(dynamics.rsa?.combined || {}), dynamics.rsa?.method);
  return dynamics.rsa ? {
    ...dynamics.rsa,
    ...(spacing ? {modeSpacingReview:spacing} : {}),
    modalAnalysis: {
      type: dynamics.type,
      modes: dynamics.modes,
      mass: dynamics.mass,
      eigen: dynamics.eigen,
      condensation: dynamics.condensation,
      diaphragmAssembly: dynamics.diaphragmAssembly,
    },
  } : {
    ok: false,
    status: 'not-available',
    designBlocked: true,
    reason: dynamics.reason || 'RSA_RESULT_UNAVAILABLE',
    designBlockReason: dynamics.reason || 'RSA_RESULT_UNAVAILABLE',
    method: settings.spectrum.method,
    combined: {},
    modal: [],
    review: { status: 'review-required', missing: [dynamics.reason || 'rsa-result'] },
  };
}
