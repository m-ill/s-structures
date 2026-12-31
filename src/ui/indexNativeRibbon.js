import {
  createSelectControl,
  createRibbonGroup,
  createRibbonPanel,
} from './indexNativeRibbonDom.js';
import { installMemoRibbon } from './indexMemoRibbon.js';
import { PUBLIC_SITE_URL } from '../agentHarness/directory.js';
import {
  populateNativeLoadBasisControls,
  summarizeNativeLoadBasis,
} from './indexNativeLoadBasisRibbon.js';
import {
  populateNonlinearRibbon,
  summarizeNativePushover,
} from './indexNativePushoverRibbon.js';
import {
  installElasticAnalysisRibbon,
  summarizeElasticAnalysisRibbon,
} from './indexElasticAnalysisRibbon.js';

export { LOAD_BASIS_FIELDS, LOAD_BASIS_OCCUPANCIES } from './indexNativeLoadBasisRibbon.js';
export { PUSHOVER_DIRECTIONS, PUSHOVER_PATTERNS } from './indexNativePushoverRibbon.js';

export const NATIVE_RIBBON_VERSION = 'm22-native-index-ribbon';
export const NATIVE_MODE_STORAGE_KEY = 's-structures:index-native-mode';

export const NATIVE_MAIN_MODES = [
  {
    id: 'modeling',
    label: '모델링',
    legacyMode: 'structure',
  },
  {
    id: 'elastic',
    label: '일반구조설계',
    legacyMode: 'select',
  },
  {
    id: 'nonlinear',
    label: '비선형해석',
    legacyMode: 'select',
  },
  {
    id: 'memo',
    label: '태블릿메모',
    legacyMode: 'draw',
  },
];

export const NATIVE_RIBBON_PANELS = [
  { id: 'common', label: '공통', mode: 'common' },
  { id: 'modeling', label: '모델링', mode: 'modeling' },
  { id: 'elastic', label: '일반구조설계', mode: 'elastic' },
  { id: 'nonlinear', label: '비선형해석', mode: 'nonlinear' },
  { id: 'memo', label: '태블릿메모', mode: 'memo' },
];

export const MODELING_RIBBON_GROUPS = [
  {
    id: 'model-panel',
    label: '도구',
    actions: [
      { id: 'togglePalette', icon: '▦', label: '도구' },
    ],
  },
];

export const ELASTIC_RIBBON_GROUPS = [
  {
    id: 'elastic-combo',
    label: '조합',
    selectors: ['#comboSel'],
  },
  {
    id: 'elastic-results',
    label: '결과',
    selectors: ['[data-res]', '#reactMode'],
  },
  {
    id: 'elastic-reports',
    label: '보고',
    actions: [
      { id: 'mLoadCombos', icon: '☷', label: '하중조합' },
      { id: 'mElasticReport', icon: '▥', label: '탄성계산서' },
      { id: 'mProjectWorkflow', icon: '▤', label: '프로젝트 설계' },
      { id: 'mProjectDesign', icon: '▦', label: '단면·배근' },
      { id: 'mDesignReport', icon: '▤', label: '설계요약' },
      { id: 'mOpenSeesReport', icon: 'ⓘ', label: 'OpenSees 검증' },
      { id: 'mValidate', icon: '✓', label: '검증' },
    ],
  },
  {
    id: 'elastic-status',
    label: '상태',
    selectors: ['#statusTxt'],
  },
];

export const MEMO_RIBBON_MODES = [
  { mode: 'draw', icon: '✎', label: '펜' },
  { mode: 'erase', icon: '⌫', label: '지우개' },
  { mode: 'image', icon: '▣', label: '이미지' },
  { mode: 'select', icon: '⬚', label: '선택' },
];

export function installIndexNativeRibbon(target = globalThis, options = {}) {
  const doc = target?.document;
  if (!doc?.querySelector || !doc?.createElement) return null;
  if (target.SStructuresNativeUI) return target.SStructuresNativeUI;

  const topbar = doc.querySelector('#topbar');
  if (!topbar) return null;

  injectNativeRibbonStyle(doc);

  const initialMode = normalizeNativeMode(options.activeMode || readStoredMode(target) || 'modeling');
  const state = {
    activeMode: initialMode,
  };

  const tabs = ensureModeTabs(doc, topbar);
  const ribbonRoot = ensureRibbonRoot(target);
  if (!tabs || !ribbonRoot) return null;
  doc.body?.classList?.add('ss-native-ui', 'ss-native-ui-ready');
  const api = {
    version: NATIVE_RIBBON_VERSION,
    modes: NATIVE_MAIN_MODES.map((mode) => ({ ...mode })),
    ribbonPanels: NATIVE_RIBBON_PANELS.map((panel) => ({ ...panel })),
    ribbonRoot,
    state,
    setMode(modeId, setOptions = {}) {
      const nextMode = normalizeNativeMode(modeId);
      state.activeMode = nextMode;
      applyModeState(target, tabs, state, setOptions);
      return api.getState();
    },
    getState() {
      return getNativeUiState(target);
    },
    refresh() {
      applyModeState(target, tabs, state, { persist: false, clickLegacy: false });
      return api.getState();
    },
  };

  target.SStructuresNativeUI = api;
  syncPaletteToggleButtons(doc);
  syncMemoModeButtons(doc);
  doc.addEventListener?.('click', (event) => {
    if (event.target?.closest?.('#paletteToggle,[data-ss-palette-toggle]')) {
      queueMicrotask(() => syncPaletteToggleButtons(doc));
    }
    if (event.target?.closest?.('[data-mode]')) queueMicrotask(() => syncMemoModeButtons(doc));
  });
  // The legacy canvas starts in structure mode even when a different tab was saved.
  api.setMode(initialMode, { persist: false, clickLegacy: initialMode !== 'modeling', emit: false });
  return api;
}

export function normalizeNativeMode(modeId) {
  const id = String(modeId || '').trim();
  return NATIVE_MAIN_MODES.some((mode) => mode.id === id) ? id : 'modeling';
}

export function getNativeUiState(target = globalThis) {
  const api = target?.SStructuresNativeUI;
  const activeMode = normalizeNativeMode(api?.state?.activeMode || target?.document?.body?.dataset?.ssActiveMode);
  const panels = [...target?.document?.querySelectorAll?.('[data-ss-ribbon-panel]') || []].map((panel) => ({
    id: panel.getAttribute('data-ss-ribbon-panel'),
    active: panel.classList?.contains('active') || false,
    itemCount: countRibbonItems(panel),
  }));
  return {
    version: api?.version || NATIVE_RIBBON_VERSION,
    activeMode,
    modes: NATIVE_MAIN_MODES.map((mode) => ({
      id: mode.id,
      label: mode.label,
      active: mode.id === activeMode,
    })),
    ribbon: {
      available: !!api?.ribbonRoot,
      panels,
    },
    loadBasis: summarizeNativeLoadBasis(target),
    elasticAnalysis: summarizeElasticAnalysisRibbon(target),
    elasticSetup: target?.SStructuresElasticSetupWorkflow?.getState?.() || null,
    nonlinear: summarizeNativePushover(target),
  };
}

function countRibbonItems(panel) {
  if (!panel?.querySelectorAll) return 0;
  const items = new Set();
  for (const selector of ['[data-ss-ribbon-item]', 'button', 'select', 'input']) {
    for (const item of panel.querySelectorAll(selector)) items.add(item);
  }
  return items.size;
}

function ensureModeTabs(doc, topbar) {
  const existing = doc.getElementById?.('ssModeTabs');
  if (existing) return existing;

  const tabs = doc.createElement('div');
  tabs.id = 'ssModeTabs';
  tabs.className = 'ss-mode-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '작업 탭');
  tabs.setAttribute('data-agent-id', 'native-mode-tabs');

  for (const mode of NATIVE_MAIN_MODES) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ss-mode-tab';
    button.textContent = mode.label;
    button.setAttribute('role', 'tab');
    button.setAttribute('data-ss-mode', mode.id);
    button.setAttribute('data-agent-id', `native-mode-${mode.id}`);
    button.setAttribute('aria-label', mode.label);
    button.addEventListener?.('click', () => {
      const api = doc.defaultView?.SStructuresNativeUI || globalThis.SStructuresNativeUI;
      api?.setMode?.(mode.id);
    });
    tabs.appendChild(button);
  }

  const separator = doc.createElement('div');
  separator.className = 'tb-sep ss-mode-sep';
  separator.setAttribute('aria-hidden', 'true');
  separator.setAttribute('data-ss-native', 'mode-separator');

  const firstSeparator = topbar.querySelector?.('.tb-sep') || null;
  const before = firstSeparator?.nextSibling || topbar.querySelector?.('.spacer') || null;
  topbar.insertBefore(tabs, before);
  topbar.insertBefore(separator, before);
  return tabs;
}

function ensureRibbonRoot(target) {
  const doc = target?.document;
  const subbar = doc.querySelector('#subbar');
  const topbar = doc.querySelector('#topbar');
  if (!subbar?.appendChild) return null;
  const existing = doc.getElementById?.('ssNativeRibbon');
  if (existing) return existing;

  const originalNodes = Array.from(subbar.childNodes || subbar.children || []);
  const root = doc.createElement('div');
  root.id = 'ssNativeRibbon';
  root.className = 'ss-native-ribbon';
  root.setAttribute('data-agent-id', 'native-ribbon');

  const commonPanel = createRibbonPanel(doc, NATIVE_RIBBON_PANELS[0]);
  const commonGroup = createRibbonGroup(doc, 'common-existing', '기본');
  const commonItems = commonGroup.querySelector('[data-ss-ribbon-items]');
  for (const node of originalNodes) {
    if (node === root) continue;
    commonItems.appendChild(node);
  }
  commonPanel.appendChild(commonGroup);
  commonPanel.classList?.add('ss-topbar-common');
  topbar?.appendChild?.(commonPanel);

  for (const panel of NATIVE_RIBBON_PANELS.slice(1)) {
    root.appendChild(createRibbonPanel(doc, panel));
  }

  subbar.appendChild(root);
  populateModelingRibbon(target);
  populateElasticRibbon(target);
  populateNonlinearRibbon(target);
  populateMemoRibbon(target);
  return root;
}

function populateModelingRibbon(target) {
  const doc = target?.document;
  const panel = doc?.querySelector?.('[data-ss-ribbon-panel="modeling"]');
  if (!panel || panel.querySelector?.('[data-ss-modeling-ribbon="1"]')) return;

  const marker = doc.createElement('span');
  marker.setAttribute('data-ss-modeling-ribbon', '1');
  marker.style.display = 'none';
  panel.appendChild(marker);

  for (const group of MODELING_RIBBON_GROUPS) {
    const ribbonGroup = createRibbonGroup(doc, group.id, group.label);
    const items = ribbonGroup.querySelector('[data-ss-ribbon-items]');
    for (const action of group.actions || []) {
      if (action.id === 'togglePalette') items.appendChild(createPaletteToggleButton(target, action));
    }
    if (items.childNodes?.length || items.children?.length) panel.appendChild(ribbonGroup);
  }
  syncPaletteToggleButtons(doc);
}

function createPaletteToggleButton(target, action = {}) {
  const doc = target.document;
  const button = doc.createElement('button');
  const icon = action.icon || '▦';
  const label = action.label || '도구';
  button.type = 'button';
  button.className = 'ss-ribbon-command';
  button.setAttribute('data-ss-palette-toggle', '1');
  button.setAttribute('data-ss-ribbon-item', 'toggle-palette');
  button.setAttribute('data-agent-id', 'native-toggle-palette');
  button.setAttribute('aria-label', `${label} 패널`);
  button.innerHTML = `<span class="ss-ribbon-icon">${icon}</span><span>${label}</span>`;
  if (!doc.getElementById?.('palette')) button.disabled = true;
  button.addEventListener?.('click', () => {
    togglePalettePanel(doc);
  });
  return button;
}

function populateElasticRibbon(target) {
  const doc = target?.document;
  const panel = doc?.querySelector?.('[data-ss-ribbon-panel="elastic"]');
  if (!panel || panel.querySelector?.('[data-ss-elastic-ribbon="1"]')) return;

  const marker = doc.createElement('span');
  marker.setAttribute('data-ss-elastic-ribbon', '1');
  marker.style.display = 'none';
  panel.appendChild(marker);

  installElasticAnalysisRibbon(target, panel);

  for (const group of ELASTIC_RIBBON_GROUPS) {
    const ribbonGroup = createRibbonGroup(doc, group.id, group.label);
    const items = ribbonGroup.querySelector('[data-ss-ribbon-items]');
    moveExistingElements(doc, group.selectors || [], items);
    for (const action of group.actions || []) items.appendChild(createActionProxyButton(target, action));
    if (items.childNodes?.length || items.children?.length) panel.appendChild(ribbonGroup);
  }
  populateNativeElasticResultControls(target, panel);
  populateNativeLoadBasisControls(target, panel);
}

function populateNativeElasticResultControls(target, panel) {
  const doc = target?.document;
  if (!doc || panel.querySelector?.('[data-ss-native-result-ribbon="1"]')) return;
  const marker = doc.createElement('span');
  marker.setAttribute('data-ss-native-result-ribbon', '1');
  marker.style.display = 'none';
  panel.appendChild(marker);

  const group = createRibbonGroup(doc, 'elastic-native-results', '변형 배율');
  const items = group.querySelector('[data-ss-ribbon-items]');

  const scale = createSelectControl(doc, {
    id: 'ssNativeResultScale',
    label: 'Scale',
    values: ['auto', '10', '50', '100', '500'],
  });
  scale.setAttribute('data-agent-id', 'native-result-scale');
  items.appendChild(scale);

  panel.appendChild(group);
}

function moveExistingElements(doc, selectors, target) {
  if (!target) return;
  const moved = new Set();
  for (const selector of selectors) {
    for (const element of doc.querySelectorAll?.(selector) || []) {
      if (!element || element.id === 'ssNativeRibbon' || moved.has(element)) continue;
      element.setAttribute?.('data-ss-ribbon-item', element.id || element.getAttribute?.('data-res') || selector);
      target.appendChild(element);
      moved.add(element);
    }
  }
}

// Local and desktop builds omit the historical OpenSees report. Keep the
// relative link on Pages, including forks published under other base paths.
function prepareOpenSeesReview(target, link, button) {
  const { hostname = '', protocol } = target.location || {};
  if (protocol !== 'file:' && !/^(?:localhost|.*\.localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])$/i.test(hostname)) return;
  const url = new URL('reports/opensees/index.html', PUBLIC_SITE_URL).href;
  const summary = '예제 골조·평면응력 요소·판의 해석 결과를 OpenSees와 대조한 기록입니다.';
  const limit = '검증본 af1eadc 기준으로 현재 모델의 적합성이나 설계 승인을 보증하지 않습니다.';
  const hint = '검증 범위를 확인한 뒤 공개 사이트에서 전체 보고서를 열 수 있습니다.';
  link.textContent = 'OpenSees 검증보고서 · 공개 사이트';
  link.setAttribute('href', url);
  link.setAttribute('rel', 'noopener noreferrer');
  for (const node of [link, button]) {
    node.setAttribute('aria-haspopup', 'dialog');
    node.setAttribute('title', hint);
  }
  let notice;
  link.addEventListener('click', event => {
    if (event.defaultPrevented) return;
    if (!notice) {
      const doc = target.document;
      notice = doc.createElement('dialog');
      notice.id = 'ssOpenSeesReview';
      notice.setAttribute('aria-labelledby', 'ssOpenSeesReviewTitle');
      const add = (tag, text) => {
        const el = doc.createElement(tag);
        el.textContent = text;
        notice.appendChild(el);
        return el;
      };
      add('h2', 'OpenSees 대조 검증').id = 'ssOpenSeesReviewTitle';
      add('p', summary);
      add('p', limit);
      add('p', '전체 보고서는 S-Structures 공개 사이트에서 새 창으로 열립니다. 인터넷 연결이 필요합니다.');
      const close = add('button', '닫기');
      close.type = 'button';
      close.addEventListener('click', () => notice.close());
      const open = add('a', '공개 보고서 열기 ↗');
      open.setAttribute('href', url);
      open.setAttribute('target', '_blank');
      open.setAttribute('rel', 'noopener noreferrer');
      if (notice.showModal) doc.body.appendChild(notice);
    }
    if (!notice.showModal) {
      if (!target.confirm?.([summary, limit, '공개 사이트에서 전체 보고서를 열까요?'].join('\n'))) event.preventDefault();
      return;
    }
    event.preventDefault();
    const menu = target.document.getElementById('menuDrop');
    if (menu?.classList.contains('show')) {
      menu.classList.remove('show');
      target.document.getElementById('menuBtn')?.focus?.();
    }
    if (!notice.open) notice.showModal();
  });
  return 'OpenSees 검증 · 공개';
}

function createActionProxyButton(target, action) {
  const doc = target.document;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'ss-ribbon-command';
  button.setAttribute('data-ss-action-proxy', action.id);
  button.setAttribute('data-ss-ribbon-item', `action-${action.id}`);
  button.setAttribute('data-agent-id', `native-action-${action.id}`);
  const trigger = doc.getElementById?.(action.id);
  const label = (action.id === 'mOpenSeesReport' && trigger && prepareOpenSeesReview(target, trigger, button)) || action.label;
  button.setAttribute('aria-label', label);
  button.innerHTML = `<span class="ss-ribbon-icon">${action.icon}</span><span>${label}</span>`;
  if (!trigger) button.disabled = true;
  button.addEventListener?.('click', () => {
    doc.getElementById?.(action.id)?.click?.();
  });
  return button;
}

function populateMemoRibbon(target) {
  const doc = target?.document;
  const panel = doc?.querySelector?.('[data-ss-ribbon-panel="memo"]');
  if (!panel || panel.querySelector?.('[data-ss-memo-ribbon="1"]')) return;

  const marker = doc.createElement('span');
  marker.setAttribute('data-ss-memo-ribbon', '1');
  marker.style.display = 'none';
  panel.appendChild(marker);

  const modeGroup = createRibbonGroup(doc, 'memo-mode', '도구');
  const modeItems = modeGroup.querySelector('[data-ss-ribbon-items]');
  for (const mode of MEMO_RIBBON_MODES) modeItems.appendChild(createModeProxyButton(target, mode));
  panel.appendChild(modeGroup);

  const penGroup = createRibbonGroup(doc, 'memo-pen', '펜 옵션');
  const penItems = penGroup.querySelector('[data-ss-ribbon-items]');
  moveExistingElements(doc, ['#penOpts'], penItems);
  panel.appendChild(penGroup);
  installMemoRibbon(target, panel);
}

function createModeProxyButton(target, mode) {
  const doc = target.document;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'ss-ribbon-command';
  button.setAttribute('data-ss-mode-proxy', mode.mode);
  button.setAttribute('data-ss-ribbon-item', `mode-${mode.mode}`);
  button.setAttribute('data-agent-id', `native-mode-command-${mode.mode}`);
  button.setAttribute('aria-label', mode.label);
  button.innerHTML = `<span class="ss-ribbon-icon">${mode.icon}</span><span>${mode.label}</span>`;
  if (!findLegacyMode(doc, mode.mode)) button.disabled = true;
  button.addEventListener?.('click', () => {
    const legacy = findLegacyMode(doc, mode.mode);
    if (!legacy) return;
    legacy.click?.();
    syncMemoModeButtons(doc);
  });
  return button;
}

function applyModeState(target, tabs, state, options = {}) {
  const doc = target?.document;
  const activeMode = normalizeNativeMode(state.activeMode);
  if (doc?.body?.dataset) doc.body.dataset.ssActiveMode = activeMode;

  for (const tab of tabs?.querySelectorAll?.('[data-ss-mode]') || []) {
    const isActive = tab.getAttribute('data-ss-mode') === activeMode;
    tab.classList?.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    tab.setAttribute('tabindex', isActive ? '0' : '-1');
  }

  for (const panel of doc?.querySelectorAll?.('[data-ss-ribbon-panel]') || []) {
    const owner = panel.getAttribute('data-ss-mode-owner');
    panel.classList?.toggle('active', owner === 'common' || owner === activeMode);
  }

  if (options.persist !== false) writeStoredMode(target, activeMode);
  if (options.clickLegacy !== false) activateLegacyMode(target, activeMode);
  syncPaletteToggleButtons(doc);
  if (options.emit !== false) emitNativeModeChange(target);
}

function activateLegacyMode(target, activeMode) {
  const mode = NATIVE_MAIN_MODES.find((item) => item.id === activeMode);
  const legacyMode = mode?.legacyMode;
  if (!legacyMode) return;
  const button = target?.document?.querySelector?.(`[data-mode="${legacyMode}"]`);
  if (!button || button.classList?.contains?.('active')) return;
  button.click?.();
}

function syncPaletteToggleButtons(doc) {
  if (!doc?.querySelectorAll) return;
  const palette = doc.getElementById?.('palette');
  const open = isPaletteOpen(doc);
  for (const button of doc.querySelectorAll('[data-ss-palette-toggle]')) {
    button.disabled = !palette;
    button.classList?.toggle('active', open);
    button.setAttribute?.('aria-pressed', open ? 'true' : 'false');
    button.setAttribute?.('title', open ? '도구 패널 닫기' : '도구 패널 열기');
  }
}

function isPaletteOpen(doc) {
  const palette = doc?.getElementById?.('palette');
  return !!palette?.classList?.contains?.('show') && !palette.classList.contains('collapsed');
}

function setPaletteOpen(doc, open) {
  const palette = doc?.getElementById?.('palette');
  if (!palette?.classList) return false;
  palette.classList.toggle('show', !!open);
  palette.classList.toggle('collapsed', !open);
  syncPaletteToggleButtons(doc);
  return true;
}

function togglePalettePanel(doc) {
  const open = !isPaletteOpen(doc);
  // Keep the canvas owner's collapsed flag and its resize callback in sync.
  doc.getElementById?.(open ? 'paletteToggle' : 'palCollapse')?.click?.();
  if (isPaletteOpen(doc) !== open) return setPaletteOpen(doc, open);
  syncPaletteToggleButtons(doc);
  return true;
}

function syncMemoModeButtons(doc) {
  if (!doc?.querySelectorAll) return;
  for (const proxy of doc.querySelectorAll('[data-ss-mode-proxy]')) {
    const mode = proxy.getAttribute('data-ss-mode-proxy');
    const legacy = findLegacyMode(doc, mode);
    proxy.disabled = !!legacy?.disabled || !legacy;
    const pressed = !!legacy?.classList?.contains?.('active');
    proxy.classList?.toggle('active', pressed);
    proxy.setAttribute?.('aria-pressed', String(pressed));
  }
}

function findLegacyMode(doc, mode) {
  return doc?.querySelector?.(`[data-mode="${mode}"]`) || null;
}

function emitNativeModeChange(target) {
  const EventCtor = target?.CustomEvent || globalThis.CustomEvent;
  if (typeof target?.dispatchEvent !== 'function' || typeof EventCtor !== 'function') return;
  target.dispatchEvent(new EventCtor('sstructures:native-mode-change', {
    detail: getNativeUiState(target),
  }));
}

function readStoredMode(target) {
  try {
    return target?.localStorage?.getItem?.(NATIVE_MODE_STORAGE_KEY) || null;
  } catch (_error) {
    return null;
  }
}

function writeStoredMode(target, modeId) {
  try {
    target?.localStorage?.setItem?.(NATIVE_MODE_STORAGE_KEY, modeId);
  } catch (_error) {
    // Storage can be unavailable in private or test contexts.
  }
}

function injectNativeRibbonStyle(doc) {
  if (doc.getElementById?.('ssNativeRibbonStyle')) return;
  const style = doc.createElement('style');
  style.id = 'ssNativeRibbonStyle';
  style.textContent = `
.ss-native-ui-ready #topbar > .mode{display:none!important;}
.ss-native-ui #subbar{align-items:stretch;gap:0;padding:4px 8px;min-height:44px;overflow-x:visible;overflow-y:visible;flex-wrap:wrap;}
.ss-mode-tabs{display:flex;align-items:center;gap:4px;flex:none;min-width:max-content;}
.ss-mode-tab{height:32px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#d7e5f2;border-radius:6px;padding:0 12px;font-size:13px;font-weight:600;white-space:nowrap;}
.ss-mode-tab:hover{background:var(--dku2);}
.ss-mode-tab.active{background:var(--gold);border-color:var(--gold);color:#1d2b3a;}
.ss-mode-sep{flex:none;}
.ss-topbar-common.ss-ribbon-panel{flex:0 1 auto;max-width:54vw;min-width:0;margin-left:6px;align-items:center;justify-content:flex-end;overflow:hidden;color:#d7e5f2;}
.ss-topbar-common .ss-ribbon-group{border-right:0;min-height:32px;padding:0;gap:4px;flex:0 1 auto;overflow:hidden;justify-content:flex-end;}
.ss-topbar-common .ss-ribbon-title{color:#b7cbe0;}
.ss-topbar-common .ss-ribbon-items{flex-wrap:nowrap;justify-content:flex-end;overflow:hidden;color:#d7e5f2;}
.ss-topbar-common .view-btn,.ss-topbar-common .res-toggle,.ss-topbar-common .pen-m{height:28px;border-color:rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#d7e5f2;padding:0 8px;}
.ss-topbar-common .view-btn.active,.ss-topbar-common .res-toggle.on,.ss-topbar-common .pen-m.sel{background:var(--gold);border-color:var(--gold);color:#1d2b3a;}
.ss-topbar-common .res-toggle.on[data-res="chk"]{background:var(--gold);border-color:var(--gold);color:#1d2b3a;}
.ss-topbar-common select{height:28px;border:1px solid rgba(255,255,255,.22)!important;background:rgba(255,255,255,.08);color:#fff;border-radius:6px;}
.ss-topbar-common #statusTxt{margin-left:0;max-width:170px;color:#d7e5f2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ss-topbar-common span[style]{color:#b7cbe0!important;margin-left:4px!important;}
.ss-native-ribbon{display:flex;align-items:stretch;gap:6px;width:100%;min-width:0;flex-wrap:wrap;}
.ss-ribbon-panel{display:none;align-items:center;gap:6px;min-height:42px;min-width:0;flex:1 1 100%;flex-wrap:wrap;}
.ss-ribbon-panel.active{display:flex;}
.ss-ribbon-group{display:flex;align-items:center;gap:5px;padding:3px 6px;border-right:1px solid var(--line);min-height:36px;min-width:0;flex:0 1 auto;}
.ss-ribbon-title{font-size:11px;color:#5b7c9c;font-weight:700;white-space:nowrap;}
.ss-ribbon-items{display:flex;align-items:center;gap:3px;white-space:normal;flex-wrap:wrap;min-width:0;}
.ss-ribbon-command{height:28px;border:1px solid var(--line);background:#fff;border-radius:6px;padding:0 6px;color:#345;font-size:11.5px;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}
.ss-ribbon-command:hover{background:#e9f1f8;}
.ss-ribbon-command.active{background:var(--dku);border-color:var(--dku);color:#fff;}
.ss-ribbon-command:disabled{opacity:.45;cursor:not-allowed;}
#ssOpenSeesReview{box-sizing:border-box;margin:auto;width:min(430px,94vw);border:1px solid #cfdeeb;border-radius:12px;padding:22px;color:#173858;font:14px/1.55 system-ui,sans-serif;word-break:keep-all;}
#ssOpenSeesReview::backdrop{background:#0b223f48;}
#ssOpenSeesReview h2{font-size:18px;margin:0 0 10px;}
#ssOpenSeesReview p{margin:8px 0 12px;}
#ssOpenSeesReview :is(button,a){display:inline-block;font:inherit;border:1px solid #98b2c8;border-radius:7px;padding:7px 12px;cursor:pointer;background:#fff;color:inherit;}
#ssOpenSeesReview a{margin:6px 0 0 8px;color:white;background:#15578f;text-decoration:none;}
.ss-ribbon-icon{font-size:13px;line-height:1;}
.ss-elastic-analysis-command{position:relative;height:34px;padding:0 7px 0 6px;gap:4px;}
.ss-elastic-analysis-command .ss-elastic-command-status{display:none;position:absolute;right:3px;top:2px;font-size:8px;line-height:1;color:inherit;}
.ss-elastic-analysis-command[data-status="ok"]{border-color:#64a77e;background:#f2faf5;color:#126b3c;}
.ss-elastic-analysis-command[data-status="running"]{border-color:#6097c8;background:#eef6ff;color:#1c5e9f;}
.ss-elastic-analysis-command[data-status="failed"],.ss-elastic-analysis-command[data-status="designBlocked"]{border-color:#d18484;background:#fff5f5;color:#942222;}
.ss-elastic-analysis-command[data-status="stale"],.ss-elastic-analysis-command[data-status="review-required"],.ss-elastic-analysis-command[data-status="preliminary"]{border-color:#cda859;background:#fff9e9;color:#745200;}
.ss-elastic-analysis-command[data-status]:not([data-status="not-run"]) .ss-elastic-command-status{display:block;}
.ss-elastic-analysis-command.active{background:var(--dku);border-color:var(--dku);color:#fff;}
.ss-elastic-result-shortcut{min-width:48px;justify-content:center;}
.ss-elastic-run-all{height:34px;padding:0 10px;background:var(--dku);border-color:var(--dku);color:#fff;font-weight:700;}
.ss-elastic-run-all:hover{background:var(--dku2);color:#fff;}
.ss-elastic-run-all[data-status="partial"],.ss-elastic-run-all[data-status="review"],.ss-elastic-run-all[data-status="stale"]{background:#a86d00;border-color:#a86d00;}
.ss-elastic-run-all[data-status="failed"]{background:#a52a2a;border-color:#a52a2a;}
.ss-elastic-batch-status{max-width:130px;color:#5b7184;font-size:10.5px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ss-elastic-batch-status[data-status="review"],.ss-elastic-batch-status[data-status="partial"],.ss-elastic-batch-status[data-status="stale"]{color:#805800;}
.ss-elastic-batch-status[data-status="failed"]{color:#a52a2a;}
.ss-elastic-center-open{width:30px;height:34px;justify-content:center;padding:0;}
.ss-ribbon-items #comboSel{max-width:132px;}
.ss-ribbon-items #reactMode{max-width:132px;}
.ss-ribbon-items #statusTxt{margin-left:0;max-width:260px;overflow:hidden;text-overflow:ellipsis;}
.ss-ribbon-items #penOpts{display:flex;align-items:center;gap:5px;}
.ss-ribbon-field{height:28px;display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line);border-radius:6px;background:#fff;padding:0 6px;font-size:11px;color:#5b7c9c;font-weight:700;white-space:nowrap;}
.ss-ribbon-field select,.ss-ribbon-field input{height:22px;border:1px solid var(--line);border-radius:5px;background:#fff;font-size:12px;color:#345;max-width:92px;padding:0 4px;}
.ss-ribbon-field input{width:54px;}
.ss-ribbon-status{font-size:11px;color:#5b7c9c;max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ss-pushover-sparkline{width:118px;height:30px;color:var(--dku);display:flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:6px;background:#fff;}
@media (max-width:720px){
  .ss-mode-tab{height:36px;padding:0 10px;font-size:13px;}
  .ss-native-ribbon{gap:3px;}
  .ss-ribbon-group{padding:3px 5px;}
  .ss-ribbon-title{flex-basis:100%;}
}
@media screen and (min-width:600px) and (max-width:1280px),
       screen and (min-width:600px) and (max-width:1400px) and (pointer:coarse){
  .ss-native-ui #topbar{
    height:auto;flex-wrap:wrap;gap:2px 5px;padding:4px 8px;overflow:visible;
  }
  #topbar > *{order:2;}
  #topbar > :is(#menuBtn,#ssModeTabs,#ssPhase13WorkspaceOpen,#accountBtn,#undoBtn,#redoBtn){order:0;}
  #topbar::after{content:"";order:1;flex:0 0 100%;height:0;}
  #topbar > :is(.tb-sep,.spacer){display:none;}
  #topbar .tb-btn,#topbar .ss-mode-tab,#ssPhase13WorkspaceOpen{min-height:36px;padding:0 8px;}
  #topbar .tb-btn{min-width:36px;}
  #topbar #accountBtn{display:inline-flex;align-items:center;}
  #topbar .ss-topbar-common{
    flex:1 1 180px;max-width:none;margin:0;min-height:36px;
  }
  #topbar .ss-topbar-common .ss-ribbon-group{width:100%;padding:0;}
  #topbar .ss-topbar-common .ss-ribbon-items{
    overflow-x:auto;justify-content:flex-start;scrollbar-width:thin;
  }
  #topbar .ss-topbar-common .ss-ribbon-items > *{flex:none;}
  #topbar .ss-topbar-common .ss-ribbon-title{flex-basis:auto;}
  #topbar .ss-topbar-common :is(button,select){min-height:36px;}
}
@media screen and (min-width:600px) and (max-width:1024px),
       screen and (min-width:600px) and (max-width:1400px) and (pointer:coarse){
  /* Keep the model visible while additional commands scroll within the ribbon. */
  .ss-native-ui #subbar{max-height:min(17dvh,140px);overflow:auto;align-content:flex-start;row-gap:2px;scrollbar-width:thin;}
  #ssNativeRibbon .ss-ribbon-panel{gap:3px;}
  #ssNativeRibbon .ss-ribbon-group{padding:2px 4px;}
  #canvasWrap #quickBar{left:8px;transform:none;width:max-content;max-width:calc(100% - 132px);}
  #canvasWrap #quickBar > *{flex:none;}
  #palette.collapsed ~ #canvasWrap #quickBar{left:102px;max-width:calc(100% - 234px);}
  #canvasWrap #playerBar{max-width:calc(100% - 16px);}
  #canvasWrap #playerBar input[type=range]{min-width:40px;flex:1 1 auto;}
  #palette.collapsed ~ #canvasWrap #playerBar{left:calc(50% + 48px);max-width:calc(100% - 116px);}
  #reportBody table{display:block;max-width:100%;overflow-x:auto;}
}
@media screen{
  #reportModal .modal{display:flex;flex-direction:column;max-height:90dvh;overflow:hidden;}
  #reportBody{min-height:0;overflow:auto;overscroll-behavior:contain;}
  #reportModal .modal-btns{flex:none;}
}
`;
  (doc.head || doc.documentElement || doc.body)?.appendChild?.(style);
}
