const detailedMenus = new WeakMap();

export function installDetailedReportMenuHook(target, bridge) {
  const doc = target?.document;
  const button = doc?.getElementById?.('mDesignReport');
  if (!button?.addEventListener || !(bridge?.prepareResultView || bridge?.getDetailedReport)) return null;
  const installed = detailedMenus.get(button);
  if (installed) {
    installed.bridge = bridge;
    return installed.api;
  }
  const api = { version: 'm36-detailed-report-menu-hook', controlId: 'mDesignReport' };
  const binding = { bridge, api };
  detailedMenus.set(button, binding);
  // The original inline onclick builds a second report before this handler.
  // Transfer that action, including the menu close, only once a builder exists.
  button.onclick = null;
  button.addEventListener('click', () => {
    doc.getElementById('menuDrop')?.classList?.remove('show');
    try {
      showDetailedReport(target, binding.bridge, { source: 'native-menu' });
    } catch (error) {
      target.SStructuresDetailedReport = null;
      const body = doc.getElementById('reportBody');
      if (body) body.textContent = '설계 보고서를 생성하지 못했습니다. 현재 모델의 입력과 해석 결과를 확인하세요.';
      doc.getElementById('reportModal')?.classList?.add('show');
      console.warn('[S-Structures] Detailed report failed.', error);
    }
  });
  return api;
}

export function installCalculationPackageMenuHook(target, bridge) {
  const doc = target?.document;
  if (!doc?.createElement) return null;
  const menu = doc.getElementById?.('menuDrop');
  if (!menu?.appendChild) return null;
  let button = doc.getElementById?.('mCalculationPackage');
  if (!button) {
    button = doc.createElement('button');
    button.id = 'mCalculationPackage';
    button.setAttribute?.('id', 'mCalculationPackage');
    button.type = 'button';
    button.textContent = 'Calculation Package';
    const after = doc.getElementById?.('mDesignReport');
    if (after?.parentNode === menu && menu.insertBefore) {
      const children = Array.from(menu.children || []);
      const afterIndex = children.indexOf(after);
      const before = afterIndex >= 0 ? children[afterIndex + 1] : null;
      menu.insertBefore(button, before || null);
    } else {
      menu.appendChild(button);
    }
  }
  button.setAttribute?.('data-agent-id', 'mCalculationPackage');
  if (!button.getAttribute?.('aria-label')) button.setAttribute?.('aria-label', 'Open calculation package');
  button.addEventListener?.('click', () => {
    try {
      showCalculationPackage(target, bridge, { source: 'native-menu' });
    } catch (error) {
      console.warn('[S-Structures] Calculation package failed.', error);
    }
  });
  return {
    version: 'm43-calculation-package-menu-hook',
    controlId: 'mCalculationPackage',
  };
}

export function openNativeDetailedReport(target, bridge, api, payload = {}) {
  const detailedReport = showDetailedReport(target, bridge, payload);
  return {
    ...api.getSnapshot(),
    detailedReport,
  };
}

export function openNativeCalculationPackage(target, bridge, api, payload = {}) {
  const calculationPackage = showCalculationPackage(target, bridge, payload);
  return {
    ...api.getSnapshot(),
    calculationPackage,
  };
}

export function showDetailedReport(target, bridge, options = {}) {
  const report = (bridge?.prepareResultView ? bridge.prepareResultView('getDetailedReport', options) : bridge?.getDetailedReport?.(options));
  if (typeof report?.html !== 'string' || !report.html.trim()) throw new Error('Detailed report is not available.');
  target.SStructuresDetailedReport = report;
  const doc = target?.document;
  const body = doc?.getElementById?.('reportBody');
  if (body) body.innerHTML = report.html;
  const modal = doc?.getElementById?.('reportModal');
  modal?.classList?.add?.('show');
  return {
    version: report.data?.version || null,
    title: report.data?.title || null,
    htmlLength: report.html?.length || 0,
    memberCheckCount: report.data?.memberChecks?.length || 0,
    actionItemCount: report.data?.actionItems?.length || 0,
    modalOpen: !!modal?.classList?.contains?.('show'),
  };
}

export function showCalculationPackage(target, bridge, options = {}) {
  const report = (bridge?.prepareResultView ? bridge.prepareResultView('getCalculationPackage', options) : bridge?.getCalculationPackage?.(options));
  if (!report) throw new Error('Calculation package is not available.');
  target.SStructuresCalculationPackage = report;
  const doc = target?.document;
  const body = doc?.getElementById?.('reportBody');
  if (body) body.innerHTML = report.html;
  const modal = doc?.getElementById?.('reportModal');
  modal?.classList?.add?.('show');
  return {
    version: report.data?.version || null,
    title: report.data?.title || null,
    htmlLength: report.html?.length || 0,
    sectionCount: report.data?.sections?.length || 0,
    auditOk: !!report.data?.qualityAudit?.ok,
    modalOpen: !!modal?.classList?.contains?.('show'),
  };
}
