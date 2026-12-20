// Run with Playwright and a local S-Structures development server.
// node tests/browser/native-viewer-layers.js http://127.0.0.1:5173/index.html
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://127.0.0.1:5173/index.html';
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1260, height: 810 }, deviceScaleFactor: 1.25 });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.uiStartup === 'ready');

  const call = (name, payload) => page.evaluate(([key, arg]) => window.SStructuresAgent[key](arg), [name, payload]);
  const hash = async () => (await call('getWorkflowInputIdentity')).inputHash;
  const pose = () => page.evaluate(() => window.SStructuresNativeRuntime.getViewport().camera);
  const originalHash = await hash();
  const initial = await pose();
  const layer = { id: 'review', owner: 'beam', items: [{ kind: 'member', memberId: 'e13', color: '#ff00ff' }] };
  const ready = await call('showLayer', layer);
  assert.equal(ready.ok, true);
  assert.deepEqual(await pose(), initial);
  assert.equal(ready.modelInputHash, originalHash);

  // Sample actual backing-store pixels without calling a getter that redraws.
  async function registration(stage) {
    const sample = await page.evaluate(() => {
      const cv = document.getElementById('cv');
      const overlay = document.getElementById('ssViewerLayers');
      const view = window.SStructuresNativeRuntime.getViewport();
      const ctx = overlay.getContext('2d');
      const hits = [[0, 0, 3], [3, 0, 3], [6, 0, 3]].map(point => {
        const [x, y] = view.project(point);
        const pixel = ctx.getImageData(Math.floor(x * view.dpr), Math.floor(y * view.dpr), 1, 1).data;
        return pixel[0] > 200 && pixel[1] < 40 && pixel[2] > 200 && pixel[3] > 80;
      });
      return { hits, match: overlay.width === cv.width && overlay.height === cv.height
        && overlay.offsetWidth === cv.offsetWidth && overlay.offsetHeight === cv.offsetHeight };
    });
    assert.deepEqual(sample, { hits: [true, true, true], match: true }, stage);
  }
  async function drag(button, x, y, dx, dy) {
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up({ button });
  }
  await registration('initial');
  await drag('right', 630, 420, 42, 24);
  assert.notEqual((await pose()).yaw, initial.yaw);
  await registration('orbit');
  await drag('middle', 630, 420, 28, 10);
  assert.notDeepEqual((await pose()).target, initial.target);
  await registration('pan');
  await page.mouse.wheel(0, -90);
  await page.waitForFunction(dist => window.SStructuresNativeRuntime.getViewport().camera.dist !== dist, initial.dist);
  await registration('zoom');
  await page.setViewportSize({ width: 1100, height: 660 });
  await page.waitForFunction(() => document.getElementById('cv').offsetWidth === document.getElementById('canvasWrap').clientWidth);
  await registration('resize');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 660, deviceScaleFactor: 2, mobile: false });
  await page.waitForFunction(() => document.getElementById('cv').width === 2 * document.getElementById('cv').offsetWidth);
  await registration('DPR change');

  const beforeMode = await pose();
  await call('setModelOnlyMode', { enabled: true });
  assert.deepEqual(await pose(), beforeMode);
  assert.equal(await page.locator('#topbar').isVisible(), false);
  assert.equal(await page.locator('#ssModelOnlyBar').isVisible(), true);
  await registration('model-only');
  const screen = point => page.evaluate(p => {
    const rect = document.getElementById('cv').getBoundingClientRect();
    const [x, y] = window.SStructuresNativeRuntime.getViewport().project(p);
    return [x + rect.left, y + rect.top];
  }, point);
  await page.mouse.click(...await screen([3, 0, 3]));
  assert.equal((await call('getSelection')).items[0].id, 'e13');
  await page.keyboard.down('Shift');
  await page.mouse.click(...await screen([6, 0, 3]));
  await page.keyboard.up('Shift');
  assert.deepEqual((await call('getSelection')).items.map(row => row.id), ['e13', 'e4']);
  await drag('left', ...await screen([6, 0, 3]), 42, 18);
  await page.keyboard.press('Delete');
  assert.equal(await hash(), originalHash);
  assert.equal((await call('fitToSelection')).ok, true);
  await registration('selection fit');
  assert.equal((await call('fitToModel')).ok, true);
  await call('setViewerSlice', { enabled: true, zMin: 2, zMax: 3.5 });
  await registration('clipped elevation');
  await page.mouse.click(...await screen([3, 0, 3]));
  assert.equal((await call('getSelection')).items[0].id, 'e13');
  await call('setViewerSlice', { hiddenMemberIds: ['e13'] });
  assert.equal((await call('fitToSelection')).code, 'EMPTY_SELECTION');
  await page.mouse.click(...await screen([3, 0, 3]));
  assert.equal((await call('getSelection')).items.length, 0);
  await call('setViewerSlice', { enabled: false, hiddenMemberIds: [] });
  await page.getByRole('button', { name: '전체 도구' }).click();
  assert.equal(await page.locator('#topbar').isVisible(), true);
  await registration('restored controls');
  assert.equal(await hash(), originalHash);

  const current = await call('getDisplayedResult');
  assert.equal((await call('showLayer', { ...layer, ...current })).ok, true);
  await page.evaluate(() => window.SStructuresAgent.execute('setNativeCombo', { comboId: 'SLS1' }));
  assert.equal(await page.locator('#ssViewerLayers').isVisible(), false);
  assert.equal((await call('showLayer', { ...layer, ...current })).code, 'STALE_RESULT');
  const units = (await call('getModel')).units;
  const changes = [{ collection: 'nodes', op: 'update', id: 'e2', patch: { z: 4.5 } }];
  const preview = await call('previewGeometryPatch', { requestId: 'slope', units, changes });
  assert.equal(preview.ok, true);
  assert.equal((await call('getLayerState')).layers[0].draftId, preview.id);
  assert.equal((await call('previewGeometryPatch', { requestId: 'bad', units, changes: [] })).ok, false);
  assert.equal((await call('getLayerState')).layers[0].draftId, preview.id);
  assert.equal(await hash(), originalHash);
  const linked = { ...layer, draftId: preview.id };
  assert.equal((await call('showLayer', linked)).ok, true);
  const revised = await call('previewGeometryPatch', { requestId: 'slope-2', units, changes });
  assert.deepEqual((await call('getLayerState')).layers.map(row => row.draftId), [revised.id]);
  assert.equal((await call('showLayer', linked)).code, 'PREVIEW_INVALID');
  assert.equal((await call('showLayer', { ...layer, draftId: revised.id })).ok, true);
  assert.equal((await call('discardGeometryPatch', { id: revised.id })).ok, true);
  assert.equal(await page.locator('#ssViewerLayers').isVisible(), false);
  assert.equal((await call('showLayer', { ...layer, draftId: revised.id })).code, 'PREVIEW_INVALID');
  const requestId = 'one-member';
  const assignment = await call('previewDesignInputChanges', { requestId, units,
    commands: [{ type: 'member-assignment', memberIds: ['e13'], secId: 'h200' }] });
  assert.equal((await call('showLayer', layer)).ok, true);
  assert.equal((await call('applyDesignInputChanges', assignment)).ok, true);
  assert.equal(await page.locator('#ssViewerLayers').isVisible(), false);
  assert.equal((await call('showLayer', { ...layer, inputHash: originalHash })).code, 'STALE_INPUT');
  assert.equal((await call('showLayer', layer)).ok, true);
  assert.equal((await call('undoDesignInputChanges', { expectedRequestId: requestId })).ok, true);
  assert.equal(await page.locator('#ssViewerLayers').isVisible(), false);
  assert.equal((await call('showLayer', layer)).ok, true);
  await call('setModel', await call('getModel'));
  assert.equal(await page.locator('#ssViewerLayers').isVisible(), false);
  assert.equal((await call('showLayer', { ...layer, modelId: ready.modelId })).code, 'PROJECT_CHANGED');
  assert.deepEqual(errors, []);
  console.log('Native overlay registration, model-only picking, stale result and draft lifecycle passed.');
} finally {
  await browser.close();
}
