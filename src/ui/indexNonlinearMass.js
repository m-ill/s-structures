import { existingNodalMassSummary, DESIGN_INPUT_UNITS } from '../modeling/designInputCommands.js';

const sourceId = 'NLTH-NODE-MASS';

export function renderNodalMassRegistration(section, model, bridge, api) {
  if (!bridge?.previewDesignInputChanges || !bridge?.applyDesignInputChanges || model.massSources?.length) return;
  const doc = section.ownerDocument;
  const wrap = doc.createElement('div');
  wrap.className = 'ss-nl-compute-control';
  const note = doc.createElement('div');
  note.setAttribute('role', 'status');
  note.id = 'ssNlMassPreview';
  wrap.appendChild(note);
  section.appendChild(wrap);
  function explain() {
    const { count, totals } = existingNodalMassSummary(model);
    const rotation = totals.slice(3);
    return [
      `기존 절점 질량 ${count}곳 · X/Y/Z 합계 ${totals.slice(0, 3).join(' / ')} kN·s²/m`,
      rotation.some(v => v) ? `회전관성 합계 ${rotation.join(' / ')} kN·m·s²` : '',
      '부재·자중·하중 환산 제외. 기존 질량값과 기본 질량원 설정은 유지합니다.',
    ].filter(Boolean).join(' · ');
  }
  try {
    note.textContent = explain();
  } catch (error) {
    note.textContent = error.code === 'TRANSLATIONAL_MASS_REQUIRED'
      ? '하중·질량 편집에서 절점 질량을 먼저 지정한 뒤 이 단계에서 질량원을 등록하세요.'
      : '잘못된 절점 질량을 확인하세요. ' + error.code;
    return;
  }
  const button = doc.createElement('button');
  button.id = 'ssNlReviewNodeMass';
  button.type = 'button';
  button.className = 'ss-nl-button';
  button.textContent = '기존 절점 질량으로 등록 미리보기';
  wrap.appendChild(button);
  let preview = null;
  button.addEventListener('click', () => {
    try {
      if (!preview) {
        const description = explain();
        const result = bridge.previewDesignInputChanges({
          requestId: 'nlth-node-mass-' + (globalThis.crypto?.randomUUID?.() || Date.now()),
          units: { ...DESIGN_INPUT_UNITS },
          commands: [{
            type: 'mass-source', id: sourceId, entries: [], includeNodeMass: true,
            includeMemberMass: false, includeSelfWeight: false, activate: false,
          }],
        });
        if (!result?.ok || !result.changed) throw new Error(result?.code || 'PREVIEW_INVALID');
        preview = result;
        note.textContent = description + ' · 새 질량원 ' + sourceId + ' · 적용 후 해석 결과를 다시 확인하세요.';
        button.textContent = '검토한 절점 질량원 등록';
        return;
      }
      const receipt = bridge.applyDesignInputChanges(preview);
      if (!receipt?.ok || !receipt.changed) throw new Error(receipt?.code || 'PREVIEW_INVALID');
      api.refresh();
    } catch (error) {
      preview = null;
      button.textContent = '기존 절점 질량으로 등록 미리보기';
      note.textContent = '질량원 등록을 중단했습니다. 현재 모델을 확인하고 미리보기를 다시 실행하세요. ' + error.message;
    }
  });
}
