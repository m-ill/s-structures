const styles = [
  '#ssViewerLayers { position:absolute; top:0; left:0; pointer-events:none }',
  '#ssViewerLegend { position:absolute; bottom:12px; left:12px; padding:8px 12px; max-width:min(42%,320px); max-height:30%; overflow:auto; background:#fffffff2; color:#29445d; font-size:12px; line-height:1.6; border:1px solid #bed1e0; border-radius:8px; overflow-wrap:anywhere }',
  '#ssViewerLegend span { display:block; padding-left:8px; border-left:4px solid; margin-top:4px }',
  'body.ss-model-only > :is(#topbar,#subbar,section,.modal-bg),body.ss-model-only #main > :not(#canvasWrap),body.ss-model-only #canvasWrap > :not(#cv,#ssViewerLayers,#ssViewerLegend,#ssDesignInputStale){display:none!important}',
  '#ssModelOnlyBar:not([hidden]){display:flex;align-items:center;gap:6px;flex-wrap:wrap;background:var(--dku);color:white;padding:6px 12px;font-size:13px}',
  '#ssModelOnlyBar button{min-height:34px;min-width:34px;background:#edf5fb;color:#00467f;border:0;padding:4px 10px;border-radius:6px}',
  '#ssModelOnlyBar button:focus-visible{outline:3px solid #efb84f}',
  '#ssModelOnlyBar button:disabled{opacity:.6;cursor:default}',
  '#ssModelOnlyBar output{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:80px}',
  '#ssModelOnlyBar button:last-child{background:#efb84f;color:#183449}',
  '@media(max-width:620px){',
  '#ssModelOnlyBar:not([hidden]){display:grid;grid-template-columns:repeat(4,minmax(28px,1fr)) repeat(2,minmax(54px,1.7fr));gap:4px;padding:6px 8px}',
  '#ssModelOnlyBar button{min-height:40px;min-width:0;font-size:12px;padding:4px 2px}',
  '#ssModelOnlyBar output{grid-column:1/5;min-width:0;padding-left:4px}',
  '#ssModelOnlyBar button:last-child{grid-column:5/7}}',
  '@media print{#ssViewerLayers,#ssViewerLegend,#ssModelOnlyBar{display:none!important}}',
].join('\n');

function pickSegment(hits, x, y) {
  let best = null, distance = 9;
  for (const { kind, id, a, b } of hits) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
    if (d < distance || (d < 9 && best?.kind === 'frame' && kind === 'node')) {
      best = { kind, id };
      distance = d;
    }
  }
  return best;
}

function pick(target, hits, x, y) {
  if (hits) return pickSegment(hits, x, y) || target.SStructuresSelection?.pickArea?.(x, y);
  const load = target.loadAtScreen?.(x, y);
  if (load) return { kind: 'load', id: load.id };
  const node = target.nodeAtScreen?.(x, y);
  if (node) return { kind: 'node', id: node.id };
  const member = target.memberAtScreen?.(x, y)?.member;
  return member ? { kind: 'frame', id: member.id } : target.SStructuresSelection?.pickArea?.(x, y);
}

// Native primary drags can move nodes, draw members, or delete loads. In this
// view a primary drag always orbits, a tap selects and the model stays intact.
function readOnlyGestures(target, canvas, ui, signal) {
  const pointers = new Map();
  const options = { capture: true, signal };
  function consume(event) {
    event.stopImmediatePropagation();
    event.preventDefault();
  }
  function select(event) {
    const area = canvas.getBoundingClientRect();
    const hit = pick(target, ui.hits, event.clientX - area.left, event.clientY - area.top);
    const agent = target.SStructuresAgent;
    let items = hit ? [hit] : [];
    if (hit && event.shiftKey) {
      const current = agent.getSelection().items;
      const other = current.filter(row => row.kind !== hit.kind || row.id !== hit.id);
      items = other.length < current.length ? other : [...other, hit];
    }
    agent.selectByIds({ items, source: 'viewer' });
  }
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    consume(event);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: false });
    if (pointers.size > 1) for (const point of pointers.values()) point.moved = true;
    canvas.setPointerCapture(event.pointerId);
  }, options);
  canvas.addEventListener('pointermove', event => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    consume(event);
    const dx = event.clientX - p.x, dy = event.clientY - p.y;
    if (!p.moved && Math.hypot(dx, dy) < 4) return;
    p.moved = true;
    const camera = target.SStructuresNativeRuntime.getViewport().camera;
    const second = [...pointers.values()].find(other => other !== p);
    if (second) {
      const before = Math.hypot(p.x - second.x, p.y - second.y);
      const after = Math.hypot(event.clientX - second.x, event.clientY - second.y);
      if (before && after) camera.dist = Math.max(2, camera.dist * before / after);
    } else {
      camera.yaw -= dx * 0.008;
      camera.pitch = Math.max(-1.55, Math.min(1.55, camera.pitch + dy * 0.008));
    }
    p.x = event.clientX;
    p.y = event.clientY;
    target.draw();
  }, options);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    consume(event);
    pointers.delete(event.pointerId);
    if (type === 'pointerup' && !p.moved) select(event);
  }, options);
  target.addEventListener('keydown', event => {
    if (['Delete', 'Backspace'].includes(event.key)
      || ((event.ctrlKey || event.metaKey) && ['v', 'y', 'z'].includes(event.key.toLowerCase()))) consume(event);
  }, options);
}

export function installLayerControls(target, api) {
  const doc = target.document;
  const base = doc?.getElementById?.('cv');
  if (!base?.insertAdjacentElement || !doc.defaultView) return null;
  const make = (tag, id) => Object.assign(doc.createElement(tag), { id });
  const style = make('style', 'ssViewerLayerStyles');
  style.textContent = styles;
  doc.head.appendChild(style);
  const canvas = make('canvas', 'ssViewerLayers');
  const legend = make('aside', 'ssViewerLegend');
  const bar = make('nav', 'ssModelOnlyBar');
  const output = doc.createElement('output');
  output.title = '여러 항목은 Shift를 누른 채 선택';
  bar.setAttribute('aria-label', '모델 보기');
  canvas.setAttribute('aria-hidden', 'true');
  bar.hidden = canvas.hidden = legend.hidden = true;
  base.insertAdjacentElement('afterend', canvas);
  canvas.insertAdjacentElement('afterend', legend);
  doc.getElementById('main').before(bar);
  function button(parent, text, action, title = text) {
    const el = doc.createElement('button');
    el.type = 'button';
    el.textContent = text;
    el.title = title;
    el.setAttribute('aria-label', title);
    el.addEventListener('click', action);
    parent?.appendChild(el);
    return el;
  }
  const menu = doc.getElementById('menuDrop');
  const open = button(menu, '모델만 보기', () => {
    menu.classList.remove('show');
    api.setModelOnlyMode({ enabled: true });
  });
  const rotate = step => {
    target.SStructuresNativeRuntime.getViewport().camera.yaw += step;
    target.draw();
  };
  button(bar, '↶', () => rotate(-Math.PI / 12), '왼쪽으로 회전');
  button(bar, '↷', () => rotate(Math.PI / 12), '오른쪽으로 회전');
  button(bar, '−', () => doc.getElementById('zoomOut').click(), '축소');
  button(bar, '＋', () => doc.getElementById('zoomIn').click(), '확대');
  button(bar, '전체 맞춤', () => api.fitToModel());
  const fitSelect = button(bar, '선택 맞춤', () => api.fitToSelection());
  bar.appendChild(output);
  const exit = button(bar, '전체 도구', () => api.setModelOnlyMode({ enabled: false }));
  let controller;
  const ui = {
    canvas,
    hits: null,
    setMode(enabled) {
      bar.hidden = !enabled;
      doc.body.classList.toggle('ss-model-only', enabled);
      controller?.abort();
      if (enabled) {
        controller = new target.AbortController();
        readOnlyGestures(target, base, ui, controller.signal);
        exit.focus();
      } else doc.getElementById('menuBtn')?.focus();
      target.resize();
    },
    updateSelection(selected) {
      fitSelect.disabled = !selected.length;
      const label = selected.length ? '선택 ' + selected.slice(0, 4).map(item => item.id).join(', ')
        + (selected.length > 4 ? ' 외 ' + (selected.length - 4) + '개' : '') : '클릭으로 선택 · 끌어서 회전';
      if (output.textContent !== label) output.textContent = label;
    },
    updateLegend(layers) {
      legend.replaceChildren();
      let count = 0;
      for (const layer of layers) {
        count++;
        for (const row of layer.legend) {
          const item = doc.createElement('span');
          item.style.borderLeftColor = row.color;
          item.textContent = row.label;
          legend.appendChild(item);
        }
      }
      legend.hidden = !count;
      if (count) legend.prepend(count === 1 ? '참고 표시' : '참고 표시 ' + count + '개');
    },
    dispose() {
      controller?.abort();
      doc.body.classList.remove('ss-model-only');
      for (const el of [canvas, legend, bar, open, style]) el.remove();
    },
  };
  return ui;
}
