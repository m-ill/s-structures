const PEN_COLORS = new Map([['#2b2b2b', '검정'], ['#0a5ca8', '파랑'], ['#cc3b3b', '빨강']]);

// Keep the canvas owner's actual pen controls. They own the active colour,
// stroke width and snapping mode, including edits made outside the ribbon.
export function installMemoRibbon(target, panel) {
  const doc = target.document;
  const pen = doc.getElementById?.('penOpts');
  if (!pen || pen.getAttribute?.('data-ss-memo-controls') === '1') return;
  pen.setAttribute('data-ss-memo-controls', '1');
  pen.setAttribute('role', 'group');
  pen.setAttribute('aria-label', '펜 옵션');
  doc.getElementById?.('penW')?.setAttribute('aria-label', '펜 굵기');
  const buttons = Array.from(pen.querySelectorAll?.('button') || []);
  for (const button of buttons) {
    const color = button.getAttribute('data-c');
    if (!color) continue;
    const name = '펜 색상 ' + (PEN_COLORS.get(color.toLowerCase()) || color);
    button.setAttribute('aria-label', name);
    button.setAttribute('title', name);
  }
  function sync() {
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.classList.contains('sel')));
    }
  }
  sync();
  pen.addEventListener?.('click', sync);
  // A hidden pen group must not occupy its own row on a narrow tablet.
  const style = doc.createElement('style');
  style.textContent = `
    [data-ss-ribbon-panel="memo"]:not(:has([data-ss-mode-proxy="draw"].active)) [data-ss-ribbon-group="memo-pen"] {display:none!important}
    #penOpts .pen-c:focus-visible {outline:2px solid #08669d;outline-offset:3px}
    @media (pointer:coarse), (max-width:760px) {
      [data-ss-ribbon-panel="memo"] #penOpts {flex-wrap:wrap;row-gap:6px}
      [data-ss-ribbon-panel="memo"] #penOpts .pen-c {width:26px;height:26px;min-width:26px}
      [data-ss-ribbon-panel="memo"] #penOpts :is(#penW,.pen-m) {min-height:30px}
    }
  `;
  panel.appendChild(style);
}
