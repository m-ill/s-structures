// Compatibility policy for the HTML load editor (product-analysis-ui).
// Keep draft edits, approval invalidation and a single undo transaction
// until the shared model commands replace the final setup dialog caller.
// Removal criteria and owners live in verification/specs/phase20/compatibility.json.
import { COMBINATION_TYPES, LOAD_CASE_TYPES } from '../core/schema.js';
import { nextCombinationId, formatCombinationFactors } from '../core/combinations.js';
import { stableHash } from '../core/stableHash.js';
import { inferLoadCaseFamily } from '../loads/loadCaseMetadata.js';

const winds = [['WXP', '풍 +X'], ['WXN', '풍 -X'], ['WYP', '풍 +Y'], ['WYN', '풍 -Y']];
const seismic = [['EX', '지진 X (등가정적 수동)'], ['EY', '지진 Y (등가정적 수동)']];
const comboLabels = { strength: '강도', service: '사용성', envelope: '포락', user: '사용자' };
const same = (a, b) => stableHash(a) === stableHash(b);

function manual(row) {
  // A modified expression or a new ID cannot inherit a rule or a reviewer.
  const result = { ...row, origin: 'manual', userModified: true, status: 'candidate' };
  for (const key of ['approvalId', 'approvalStatus', 'approvalProvenance', 'projectApproval', 'reviewStatus',
    'sourcePreset', 'sourceId', 'generatedBy', 'generatedKey', 'basis', 'rulePack', 'ruleTrace',
    'standardTrace', 'codeReference', 'includedSymbols', 'missingSymbols']) delete result[key];
  return result;
}

function prepareCombinations(original, draft, casesChanged) {
  const byId = new Map(original.map(row => [row.id, row]));
  return draft.map(row => {
    const base = byId.get(row.id);
    if (base && same(base, row)) {
      if (!casesChanged || !(base.approvalStatus || base.approvalId || base.approvalProvenance)) return base;
    }
    const result = manual(row);
    if (base && base.type !== row.type) {
      delete result.method;
      delete result.purpose;
      delete result.purposes;
    }
    return result;
  });
}

function addPresets({ loadCases, loadCombinations }) {
  const ids = new Set(loadCases.map(item => item.id));
  if (!ids.has('D')) throw new Error('예비 프리셋에는 D 케이스가 필요합니다.');
  function add(id, type, factors) {
    if (!loadCombinations.some(row => row.id === id)) {
      loadCombinations.push({ id, name: formatCombinationFactors(factors), type, factors });
    }
  }
  add('SLS_D', 'service', { D: 1 });
  if (ids.has('L')) {
    add('SLS_L', 'service', { D: 1, L: 1 });
    add('ASD_D_L', 'user', { D: 1, L: 1 });
  }
  for (const [key] of winds) {
    if (ids.has(key)) add('ASD_' + key.slice(0, 2) + '_' + key[2], 'user',
      { D: 1, ...(ids.has('L') ? { L: 0.75 } : {}), [key]: 0.75 });
  }
  for (const [key] of seismic) {
    if (ids.has(key)) add('ASD_' + key, 'user', { D: 1, [key]: 0.7 });
  }
}

// Keep the existing modal and control IDs. The old row handlers closed over
// live model arrays, so even a cancelled edit changed the next analysis.
export function createLegacyCombinationEditor(target, bridge, onApplied) {
  const doc = target.document;
  const modal = doc.getElementById('lcModal'), body = doc.getElementById('lcBody');
  const save = doc.getElementById('lcSave'), cancel = doc.getElementById('lcCancel');
  if (!modal || !body || !save || !cancel) return null;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '수동 하중케이스·조합 편집');

  const make = (tag, text = '', id = '') => {
    const node = doc.createElement(tag);
    if (id) node.id = id;
    if (text) node.textContent = text;
    return node;
  };
  const note = make('div', '', 'lcDraftStatus');
  note.setAttribute('role', 'status');
  note.style.cssText = 'padding:7px 0;font-size:12px;line-height:1.5;overflow-wrap:anywhere';
  const message = (text, error = false) => {
    note.style.color = error ? '#98231c' : '#365574';
    note.textContent = text;
    if (error) note.scrollIntoView?.({ block: 'nearest' });
  };
  let draft = null, original = null, inputHash = null, controls = [];
  const identity = () => stableHash([
    bridge.getWorkflowInputIdentity?.().inputHash ?? original, original.loadCases, original.loadCombinations,
  ]);
  function open() {
    if (draft && modal.classList.contains('show')) return;
    original = bridge.getCurrentModel();
    inputHash = identity();
    draft = {
      loadCases: (original.loadCases || []).map(row => ({ ...row, ...(row.type === 'eq' ? { type: 'seismic' } : {}) })),
      loadCombinations: (original.loadCombinations || []).map(row => ({ ...row, factors: { ...row.factors } })),
    };
    const title = modal.querySelector('h2');
    if (title) title.textContent = '수동 하중케이스·조합 편집 (고급)';
    render();
    modal.classList.add('show');
    const box = modal.querySelector('.modal');
    if (box) box.scrollTop = 0;
    body.querySelector('input')?.focus?.({ preventScroll: true });
  }
  function close() {
    draft = original = inputHash = null;
    controls = [];
    body.replaceChildren();
    modal.classList.remove('show');
    doc.getElementById('menuBtn')?.focus?.({ preventScroll: true });
  }
  function edit(action) {
    if (!draft) return;
    try {
      if (bridge.getCurrentModel() !== original || inputHash !== identity()) {
        throw new Error('편집 중 모델이 바뀌었습니다. 취소 후 최신 모델에서 다시 열어 주세요.');
      }
      for (const read of controls) read();
      action();
      if (draft) render();
    } catch (error) {
      if (!draft) throw error;
      message(error.message, true);
    }
  }

  function apply() {
    const casesChanged = !same(original.loadCases || [], draft.loadCases);
    if (!casesChanged && same(original.loadCombinations || [], draft.loadCombinations)) return close();
    const combinations = prepareCombinations(original.loadCombinations || [], draft.loadCombinations, casesChanged);
    if (typeof target.pushUndo !== 'function') throw new Error('실행 취소 기록을 만들 수 없어 변경하지 않았습니다.');
    target.pushUndo();
    original.loadCases = draft.loadCases;
    original.loadCombinations = combinations;
    close();
    onApplied();
  }

  // Replace the original onclick handlers which read the live model.
  save.onclick = cancel.onclick = null;
  save.addEventListener('click', () => edit(apply));
  cancel.addEventListener('click', close);
  // Rebuilding a row removes the focused node. Intercept keys before the
  // canvas sees them even when focus momentarily falls back to the page.
  function handleKey(event) {
    if (!draft || !modal.classList.contains('show')) return;
    event.stopPropagation?.();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault?.();
      close();
    } else if (event.key === 'Tab') {
      const first = body.querySelector('input') || cancel;
      if (!modal.contains?.(doc.activeElement) || doc.activeElement === (event.shiftKey ? first : save)) {
        event.preventDefault?.();
        (event.shiftKey ? save : first).focus?.();
      }
    } else if ((event.ctrlKey || event.metaKey) && ['k', 's'].includes(event.key?.toLowerCase())) {
      event.preventDefault?.();
    }
  }
  if (target.addEventListener) target.addEventListener('keydown', handleKey, true);
  else modal.addEventListener('keydown', handleKey);

  function button(label, action, id, attr, index) {
    const btn = make('button', label, id);
    btn.type = 'button';
    btn.className = 'wp-btn';
    if (attr) btn.setAttribute('data-' + attr, index);
    btn.addEventListener('click', () => {
      edit(action);
      if (!draft || btn.isConnected) return;
      const sameControl = id ? doc.getElementById(id) : body.querySelector('[data-' + attr + '="' + index + '"]');
      (sameControl || cancel).focus?.({ preventScroll: true });
    });
    return btn;
  }
  function field(row, index, group, key, factor = false) {
    const choice = !factor && key === 'type';
    const node = make(choice ? 'select' : 'input');
    node.setAttribute('data-' + group, index);
    node.setAttribute(factor ? 'data-f' : 'data-k', key);
    node.setAttribute('aria-label', row.id + ' ' + (factor ? key + ' 계수' : choice ? '종류' : '이름'));
    const source = factor ? row.factors : row;
    const fallback = choice ? (group === 'co' ? 'strength' : 'other') : '';
    const originalValue = Object.hasOwn(source, key) ? source[key] : undefined;
    const originalFamily = row.family;
    if (choice) {
      for (const type of group === 'co' ? COMBINATION_TYPES : LOAD_CASE_TYPES) {
        if (!type) continue;
        const option = make('option', comboLabels[type] || type);
        option.value = type;
        node.appendChild(option);
      }
    } else if (factor) {
      node.type = 'number';
      node.step = 'any';
    } else node.className = 'wide';
    node.value = String(originalValue ?? fallback);
    controls.push(() => {
      const raw = node.value;
      if (factor) {
        if (node.validity?.badInput || !Number.isFinite(Number(raw))) throw new Error(row.id + '의 ' + key + ' 계수를 확인하세요.');
        if (!raw.trim()) delete source[key];
        else source[key] = Number(raw);
      } else if (originalValue == null && raw === fallback) delete source[key];
      else source[key] = raw;
      if (choice && group === 'lc' && originalFamily) {
        row.family = originalValue === raw ? originalFamily : inferLoadCaseFamily({ type: raw });
      }
    });
    return node;
  }
  function render() {
    controls = [];
    const { loadCases, loadCombinations } = draft;
    body.replaceChildren();
    function table(title, headings) {
      body.appendChild(make('h3', title)).style.cssText = 'font-size:13px;margin-bottom:6px';
      const wrap = body.appendChild(make('div'));
      wrap.style.overflowX = 'auto';
      const grid = wrap.appendChild(make('table'));
      grid.className = 'lc-table rpt-table';
      const head = grid.appendChild(make('tr'));
      for (const text of headings) head.appendChild(make('th', text));
      return (...values) => {
        const row = grid.appendChild(make('tr'));
        for (const value of values) {
          const cell = row.appendChild(make('td'));
          if (typeof value === 'string') cell.textContent = value;
          else cell.appendChild(value);
        }
      };
    }
    function actions(...nodes) {
      const line = body.appendChild(make('div'));
      line.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 12px';
      for (const node of nodes) { node.style.flex = 'none'; line.appendChild(node); }
    }
    const caseRow = table('하중케이스', ['ID', '이름', '종류', '']);
    loadCases.forEach((row, index) => {
      caseRow(row.id, field(row, index, 'lc', 'name'), field(row, index, 'lc', 'type'), button('삭제', () => {
        if ((original.loads || []).some(load => (load.case || loadCases[0]?.id) === row.id)) {
          throw new Error('하중이 연결된 케이스입니다. ' + row.id);
        }
        if ((original.massSources || []).some(source => [source.entries, source.combos, source.components]
          .some(list => list?.some?.(item => (item.case || item.caseId) === row.id)))) {
          throw new Error('질량원에서 사용하는 케이스입니다. ' + row.id);
        }
        if (loadCombinations.some(combo => combo.factors[row.id])) {
          throw new Error('조합에서 사용하는 케이스입니다. ' + row.id + ' 계수를 먼저 비워 주세요.');
        }
        for (const combo of loadCombinations) delete combo.factors[row.id];
        loadCases.splice(index, 1);
      }, '', 'dellc', index));
    });
    const nextId = make('input', '', 'lcNewId');
    nextId.placeholder = '새 케이스 ID';
    nextId.setAttribute('aria-label', nextId.placeholder);
    const addCases = (rows, type) => {
      for (const [id, name] of rows) if (!loadCases.some(row => row.id === id)) loadCases.push({ id, name, type });
    };
    actions(nextId, button('케이스 추가', () => {
      const id = nextId.value.trim();
      if (!id || id in Object.prototype || loadCases.some(row => row.id === id)) throw new Error('사용 가능한 새 케이스 ID를 입력하세요.');
      addCases([[id, id]], 'other');
    }, 'lcAdd'), button('풍하중 4방향 추가', () => addCases(winds, 'wind'), 'lcWind'),
    button('지진 EX/EY 추가', () => addCases(seismic, 'seismic'), 'lcEq'));

    const comboRow = table('하중조합 (계수 직접 편집)', ['ID', '이름', '종류', ...loadCases.map(row => row.id), '', '']);
    loadCombinations.forEach((row, index) => {
      const oldName = row.name;
      const formula = formatCombinationFactors(row.factors);
      comboRow(row.id, field(row, index, 'co', 'name'), field(row, index, 'co', 'type'),
        ...loadCases.map(item => field(row, index, 'co', item.id, true)),
        button('복제', () => {
          let id = row.id + 'c';
          for (let i = 2; loadCombinations.some(item => item.id === id); i++) id = row.id + 'c' + i;
          loadCombinations.push(manual({ ...row, id, name: (row.name || row.id) + ' 복제', factors: { ...row.factors } }));
        }, '', 'dupco', index),
        button('삭제', () => {
          if ((original.analysisCases || []).some(item => [item.settings?.comboId, item.settings?.combinationId,
            item.settings?.preloadCombinationId].includes(row.id))) throw new Error('해석 케이스에서 사용하는 조합입니다. ' + row.id);
          loadCombinations.splice(index, 1);
        }, '', 'delco', index));
      // Preserve custom names. Keep an automatically formatted name in sync
      // before a duplicate is made or an intermediate edit redraws the table.
      controls.push(() => {
        const suffix = oldName?.endsWith(' 복제') ? ' 복제' : '';
        if (row.name !== oldName || oldName?.replace(/\s/g, '') !== (formula + suffix).replace(/\s/g, '')) return;
        const next = formatCombinationFactors(row.factors);
        if (formula !== next) row.name = next + suffix;
      });
    });
    const preset = button('교육용 예비 프리셋', () => addPresets(draft), 'coPreset');
    preset.title = '공식 설계조합이 아니며 실무 적용 전 별도 검토가 필요합니다.';
    actions(button('조합 추가', () => loadCombinations.push({
      id: nextCombinationId(draft), name: '새 조합', type: 'strength', factors: {},
    }), 'coAdd'), preset);
    body.appendChild(note);
    message('적용 전에는 모델이 바뀌지 않습니다. 직접 수정하거나 복제한 조합과 교육용 예비 프리셋은 별도 검토가 필요합니다.');
  }
  return { open };
}
