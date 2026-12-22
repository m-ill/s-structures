import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { browserSession } from './browser-session.mjs';
import { reconstructionBook } from '../p21/browser-pilot-input.mjs';

// Pass an installed Playwright index.mjs, an installed Chromium-family browser
// executable and a new output directory. Only the isolated local app is opened.
const session = await browserSession();
const { browser, open, file, errors, close } = session;
const book = reconstructionBook();
const model = book.pages[0].model;
const observations = { browser: browser.version(), screens: [], layouts: [], checks: [], errors };
const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const camera = page => page.evaluate(() => window.SStructuresAgent.getLayerState().camera);

// Inspect glyph bounds at the actual native draw calls. An endpoint-only
// check misses load values and arrows that extend beyond the roof nodes.
function measureDrawing() {
  const viewport = window.SStructuresNativeRuntime.getViewport();
  const { width, height } = viewport;
  const context = document.querySelector('#cv').getContext('2d');
  const labels = [], drawText = context.fillText;
  const previous = Object.getOwnPropertyDescriptor(context, 'fillText');
  context.fillText = function (text, x, y, ...rest) {
    if (/kN/i.test(text)) {
      const m = this.measureText(text);
      const transform = this.getTransform();
      for (const u of [x - m.actualBoundingBoxLeft, x + m.actualBoundingBoxRight]) {
        for (const v of [y - m.actualBoundingBoxAscent, y + m.actualBoundingBoxDescent]) {
          const point = transform.transformPoint({ x: u, y: v });
          labels.push([point.x / viewport.dpr, point.y / viewport.dpr]);
        }
      }
    }
    return drawText.call(this, text, x, y, ...rest);
  };
  try { window.draw(); }
  finally {
    if (previous) Object.defineProperty(context, 'fillText', previous);
    else delete context.fillText;
  }
  const nodes = window.model().nodes.map(n => viewport.project([n.x, n.y, n.z])).filter(Boolean);
  const margins = points => [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
    width - Math.max(...points.map(p => p[0])), height - Math.max(...points.map(p => p[1]))];
  return { width, height, camera: viewport.camera, nodes: nodes.length, nodeMargins: margins(nodes),
    labelCount: labels.length / 4, labelMargins: margins(labels) };
}

async function record(page, name, initial) {
  await settle(page);
  const data = await page.evaluate(measureDrawing);
  observations.screens.push({ name, ...data });
  await page.screenshot({ path: file(name + '.png') });
  assert.equal(data.nodes, model.nodes.length, name);
  assert.ok(data.labelCount > 0, name);
  assert.ok([...data.nodeMargins, ...data.labelMargins].every(v => Number.isFinite(v) && v >= 0),
    name + ' ' + JSON.stringify(data));
  assert.deepEqual(data.camera.target, [2.3, 3.4, 4.8]);
  assert.equal(data.camera.yaw, initial.yaw);
  assert.equal(data.camera.pitch, initial.pitch);
  console.log(name, data.nodes, data.labelCount, 'minimal label margin', Math.min(...data.labelMargins).toFixed(2));
  return data.camera;
}

async function layout(page, name, panelId, side, expected) {
  await settle(page);
  const state = await page.evaluate(panelId => {
    const rect = id => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const view = window.SStructuresNativeRuntime.getViewport();
    const cv = document.getElementById('cv');
    return { camera: view.camera, view: [view.width, view.height], pixels: [cv.width, cv.height], dpr: view.dpr,
      main: rect('main'), palette: rect('palette'), panel: panelId && rect(panelId), wrapper: rect('canvasWrap'), canvas: rect('cv') };
  }, panelId);
  observations.layouts.push({ name, ...state });
  const { main, palette, panel, wrapper, canvas } = state;
  assert.deepEqual(state.camera, expected, name + ' moved the camera');
  assert.deepEqual(canvas, wrapper, name + ' stale canvas');
  assert.deepEqual(state.view, [canvas.width, canvas.height], name + ' stale projection');
  assert.ok(state.pixels.every((v, i) => Math.abs(v - state.view[i] * state.dpr) < 2));
  if (side === 'left' || side === 'right') {
    assert.ok(panel.width > 0 && panel.height > 0);
    if (side === 'left') {
      assert.ok((palette.width ? palette.left : canvas.left) >= panel.right, name + ' overlaps left edge');
      assert.equal(canvas.right, main.right);
    } else {
      assert.ok(canvas.right <= panel.left, name + ' overlaps right edge');
      assert.equal(canvas.left, main.left + palette.width);
    }
    assert.ok(Math.abs(canvas.width + palette.width + panel.width - main.width) <= 40, name + ' stale gutter');
  } else {
    assert.equal(canvas.width + palette.width, main.width, name + ' must release the gutter');
  }
  return state;
}

async function drag(page, selector, dx, dy = 0) {
  const box = await page.locator(selector).boundingBox();
  const x = box.x + Math.min(box.width / 2, 24), y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  await settle(page);
}

async function checkPanelLayout(page, fitted) {
  const setup = 'ssElasticWorkflow', center = 'ssAnalysisCenter';
  const check = (name, id, side) => layout(page, name, id, side, fitted);
  const start = await check('setup-left', setup, 'left');
  await drag(page, '.ss-ew-header', 370);
  const floating = await check('setup-floating', setup, 'overlay');
  assert.ok(floating.panel.left > 200);
  await drag(page, '.ss-ew-header', floating.main.right - floating.panel.right - 8);
  const right = await check('setup-right', setup, 'right');
  await drag(page, '.ss-ew-header', 8 - right.panel.left);
  await drag(page, '#ssElasticWorkflow [data-ss-floating-resize]', 113, 20);
  const widened = await check('setup-resized', setup, 'left');
  assert.ok(widened.panel.width > start.panel.width + 100);
  assert.equal(start.canvas.width - widened.canvas.width, widened.panel.width - start.panel.width);
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 980, height: 660 });
  const narrow = await check('setup-narrow', setup, 'overlay');
  assert.ok(narrow.panel.width > 0);
  await page.setViewportSize(desktop);
  const restored = await check('setup-desktop-return', setup, 'left');
  assert.equal(restored.canvas.width, widened.canvas.width);
  // A ResizeObserver emits one initial notification. A second here would
  // indicate that the available width is still changing on idle frames.
  const changes = await page.evaluate(async () => {
    let count = 0;
    const observer = new ResizeObserver(() => count++);
    observer.observe(document.getElementById('canvasWrap'));
    for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
    observer.disconnect();
    return count;
  });
  assert.equal(changes, 1, 'unstable drawing width after desktop return');
  observations.checks.push('open panel released and reclaimed space at viewport change without resize oscillation');
  await page.locator('#ssEwClose').click();
  await check('setup-closed');
  await page.locator('#ssAnalysisCenterToggle').click();
  const cases = await check('cases-left', center, 'left');
  await drag(page, '.ss-ac-header', cases.main.right - cases.panel.right - 8);
  const docked = await check('cases-right', center, 'right');
  await record(page, 'cases-right', fitted);
  await drag(page, '.ss-ac-header', 8 - docked.panel.left);
  await page.locator('[data-ss-mode=elastic]').press('Home');
  const modeling = await check('cases-and-tools', center, 'left');
  assert.ok(modeling.palette.width > 0);
  // A screen pick at the projected midpoint must still hit C100 after both
  // the palette and the docked case center have moved the canvas origin.
  const point = await page.evaluate(() => {
    const rect = document.getElementById('cv').getBoundingClientRect();
    const [x, y] = window.SStructuresNativeRuntime.getViewport().project([0, 0, 1.8]);
    return [x + rect.left, y + rect.top];
  });
  await page.mouse.click(...point);
  await settle(page);
  assert.equal(await page.evaluate(() => window.SStructuresAgent.getSelection().items[0]?.id), 'C100');
  await page.evaluate(() => { window.SStructuresAgent.clearSelection(); });
  await page.locator('#ssAcClose').click();
  await check('cases-closed');
  await page.locator('[data-ss-mode=modeling]').press('ArrowRight');
  await check('elastic-return');
  await page.locator('[data-ss-elastic-step]').first().click();
  await check('reopened', setup, 'left');
  await page.locator('[data-ss-mode=elastic]').press('ArrowRight');
  const switched = await check('nonlinear', setup);
  assert.equal(switched.panel.width, 0);
  await page.locator('[data-ss-mode=nonlinear]').press('ArrowLeft');
  await check('elastic-restored');
  observations.checks.push('docked, resized, floating and closed panels preserve camera and canvas picking');
}

async function checkCompactOverlay(page, expected) {
  // On short landscape screens an extra ribbon row cuts off the highest
  // labels. Changing the displayed case and showing the reset affordance
  // must leave the drawing at the same size and zoom.
  if (page.viewportSize().width === 844) {
    const all = await page.evaluate(measureDrawing);
    await page.locator('#ssInputLoadCase').selectOption('case:D');
    await settle(page);
    const filtered = await page.evaluate(measureDrawing);
    assert.deepEqual(filtered.camera, expected);
    assert.equal(filtered.height, all.height);
    assert.ok(filtered.labelCount > 0 && filtered.labelCount < all.labelCount);
    assert.ok(Math.min(...filtered.labelMargins) >= 0);
    await page.locator('#ssResetInputLoadCase').click();
    await settle(page);
    assert.deepEqual(await page.evaluate(measureDrawing), all);
    observations.checks.push('landscape load filter and reset kept the same camera and visible labels');
  }
  const launcher = page.locator('.ss-setup-more>summary');
  if (await launcher.isVisible()) await launcher.click();
  await page.locator('[data-ss-elastic-step]').first().click();
  const state = await layout(page, 'compact-' + page.viewportSize().width, 'ssElasticWorkflow', 'overlay', expected);
  assert.ok(state.panel.width > 0);
  await page.locator('#ssEwClose').click();
}

async function checkDesktop(page, initial) {
  // Match the advanced shear-selection workflow that originally exposed the cropped roof.
  await page.locator('[data-ss-elastic-step]').first().click();
  await page.locator('.ss-ew-nav-step').nth(5).click();
  await page.locator('#ssEwFrameGeometry').selectOption('timoshenko-consistent-v1');
  await page.locator('#ssEwApplyFrame').click();
  const fitted = await record(page, 'shear-selection', initial);
  await checkPanelLayout(page, fitted);
  const canvas = await page.locator('#cv').boundingBox();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(dist => window.SStructuresAgent.getLayerState().camera.dist !== dist, fitted.dist);
  const zoom = await camera(page);
  await page.evaluate(() => {
    const api = window.SStructuresAgent, edited = api.getModel();
    edited.loads[0].P *= 1.03;
    api.setModel(edited);
    api.runAnalysis();
  });
  await settle(page);
  assert.deepEqual(await camera(page), zoom);
  observations.checks.push('manual zoom retained after editing and reanalysis');

  const previous = await page.evaluate(() => window.SStructuresAgent.getModel().meta.projectId);
  const code = await page.evaluate(b => {
    b.pages[0].model.nodes[0].x += 0.7;
    try { window.SStructuresNativePersistence.importBook(b); }
    catch (error) { return error.code; }
  }, book);
  assert.equal(code, 'PRODUCT_MODEL_SIGNATURE_MISMATCH');
  await settle(page);
  assert.deepEqual(await camera(page), zoom);
  assert.equal(await page.evaluate(() => window.SStructuresAgent.getModel().meta.projectId), previous);
  observations.checks.push('failed import retained the active drawing and camera');

  await page.evaluate(camera => {
    const api = window.SStructuresAgent;
    api.execute('setModel', { model: window.SStructuresNativePersistence.createExample(), camera });
  }, zoom);
  await settle(page);
  assert.deepEqual(await camera(page), zoom);
  observations.checks.push('host camera protected during replacement');

  await page.locator('#fileInput').setInputFiles({
    name: 'three-story.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await page.waitForFunction(() => window.SStructuresAgent.getModel().meta?.projectId === 'P21-RECONSTRUCTION-V1');
  await record(page, 'file-open', initial);
  observations.checks.push('Product Book file input framed the drawing');
}

try {
  for (const [width, height] of [[1440, 960], [390, 844], [844, 390], [320, 568]]) {
    const page = await open({ width, height });
    await page.waitForFunction(() => window.SStructuresAgent.getElasticContext().sources.length);
    const initial = await camera(page);
    await page.evaluate(m => { window.SStructuresAgent.setModel(m); }, model);
    await record(page, 'opened-' + width, initial);
    await page.locator('[data-ss-mode="elastic"]').click();
    const fitted = await record(page, 'elastic-' + width, initial);
    if (width === 1440) await checkDesktop(page, initial);
    else await checkCompactOverlay(page, fitted);
    await page.close();
  }
  assert.deepEqual(errors, []);
  observations.passed = true;
  console.log('PASS', observations.browser, observations.screens.length, 'camera views');
} finally {
  writeFileSync(file('observations.json'), JSON.stringify(observations, null, 2));
  await close();
}
