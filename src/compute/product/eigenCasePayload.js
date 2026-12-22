import { reviewSpectrumSpacing } from '../../core/spectrumSpacing.js';
import { directionalMass, NEGLIGIBLE_PARTICIPATION } from '../../core/directionalMass.js';

// Format worker and in-process responses with the same diagnostics.
export function responseSpectrumPayload(dynamics, settings) {
  if (dynamics?.stage === 'gravity-preload' && dynamics.status === 'blocked') return dynamics;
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
