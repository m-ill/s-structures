import { escapeHtml } from './reportFormat.js';

function valueText(value) {
  if (value == null || value === '') return '미기록';
  if (Array.isArray(value)) return value.map(valueText).join(' · ');
  if (typeof value === 'object') {
    return Object.entries(value).map(([key, item]) => key + ' = ' + valueText(item)).join(', ');
  }
  return String(value);
}

export function renderMemberFormulaEvidence(rows = []) {
  return rows.map(member => {
    const checks = member.formulaTrace || [];
    if (!checks.length) return '';
    return '<h3>' + escapeHtml(member.memberId) + ' · 계산 근거</h3>' + checks.map(check => {
      const expr = check.expression || check.formula;
      const label = check.name || check.id || '부재 검토';
      const fields = [
        ['적용식', expr], ['계산 입력', check.operands], ['소요량', check.demand],
        ['내력', check.capacity], ['검토비', check.ratio], ['조합', check.comboId],
        ['검토 위치', check.x], ['근거', check.codeBasis || member.codeBasis],
        ['보류 사유', check.blockingReasons],
      ].filter(([, v]) => v != null && v !== '' && (!Array.isArray(v) || v.length));
      const summary = escapeHtml(valueText(expr || check.status || label));
      return '<details class="member-formula"><summary title="' + summary + '">ⓘ ' +
        escapeHtml(label) + ' · ' + escapeHtml(check.status || '미기록') + '</summary><dl>' +
        fields.map(([name, value]) => '<dt>' + name + '</dt><dd>' + escapeHtml(valueText(value)) + '</dd>').join('') +
        '</dl></details>';
    }).join('');
  }).join('');
}
