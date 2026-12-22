// Run with local Playwright index.mjs, Chrome executable and a new output folder.
// All edits stay in a disposable loopback session. No browser installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { startServer } from '../../server/main.mjs';
import { createM10Model, createM10NlthCase } from '../../tests/helpers/p8M10Fixture.mjs';

const [modulePath, executablePath, output] = process.argv.slice(2);
if (!output || !modulePath || !executablePath) throw new Error('Supply local Playwright index.mjs, installed Chrome and a new output folder.');
const { chromium } = await import(pathToFileURL(path.resolve(modulePath)).href);
const out = path.resolve(output);
fs.mkdirSync(out, { recursive: false });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's-dyn-ui-state-'));
const app = await startServer({ env: {}, host: '127.0.0.1', stateRoot: dir, configPath: path.join(dir, 'absent.json') });
app.server.listen(0, '127.0.0.1');
await once(app.server, 'listening');
const origin = 'http://127.0.0.1:' + app.server.address().port;
const errors = [], checks = [];
const desktop = { width: 1440, height: 900 };
let ctx, page;
const ready = () => page.waitForFunction(() => !!window.SStructuresNonlinearWorkflow && !!window.SStructuresNativeUI);
const tab = id => page.locator('[data-ss-mode="' + id + '"]').first().click();
const click = id => page.locator('#' + id).click();
const stage = index => page.locator('.ss-nl-steps button').nth(index).click();
const status = () => page.evaluate(() => SStructuresNonlinearWorkflow.getState());
const popup = () => page.evaluate(() => SStructuresNonlinearResultPopup.getState());
const pane = name => page.screenshot({ path: path.join(out, name + '.png') });
const waitEnd = () => page.waitForFunction(() => ['completed', 'blocked', 'failed', 'cancelled'].includes(
  SStructuresNonlinearWorkflow.getState().currentJobStatus), undefined, { timeout: 90000 });
const result = () => page.evaluate(() => {
  const w = SStructuresNonlinearWorkflow.state, j = w.currentJob;
  return { status: j?.status, stage: j?.stage, stale: j?.stale, qualification: j?.qualification, designBlocked: j?.designBlocked,
    error: j?.error?.code, summary: j?.resultSummary, mode: w.mode };
});
async function ribbonStartup() {
  for (const [mode, legacy] of [['memo','draw'], ['elastic','select'], ['nonlinear','select'], ['modeling','structure']]) {
    await tab(mode);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready();
    assert.deepEqual(await page.evaluate(() => [
      document.body.dataset.ssActiveMode, document.querySelector('[data-mode].active')?.dataset.mode,
    ]), [mode, legacy]);
  }
  checks.push('four saved tabs restore the correct canvas tool');
}
async function memo() {
  await tab('memo');
  const pen = m => page.locator('[data-ss-mode-proxy="' + m + '"]').click();
  const stroke = async () => {
    await page.mouse.move(384, 278); await page.mouse.down();
    await page.mouse.move(645, 358, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(120);
  };
  const pixels = () => page.evaluate(() => {
    const c = document.getElementById('cv'), r = c.getBoundingClientRect();
    const data = c.getContext('2d').getImageData(352, 262 - r.y, 324, 122).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === 204 && data[i+1] === 59 && data[i+2] === 59) n++;
    return n;
  });
  await page.getByRole('button', { name: '펜 색상 빨강' }).click();
  await page.selectOption('#penW', '5');
  const base = await pixels();
  await stroke(); assert.ok(await pixels() > base + 400);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  const blank = await pixels(); assert.ok(blank < base + 400);
  await page.keyboard.press('Control+y'); await page.waitForTimeout(200);
  assert.ok(await pixels() > blank + 400);
  await pen('erase'); await stroke(); assert.ok(await pixels() < blank + 400);
  await pen('draw'); await click('penLine'); await stroke();
  assert.ok(await pixels() > blank + 400);
  assert.equal(await page.locator('#penLine').getAttribute('aria-pressed'), 'true');
  const image = await page.screenshot({ clip: { x: 5, y: 10, width: 55, height: 28 } });
  const picker = page.waitForEvent('filechooser');
  await pen('image');
  await (await picker).setFiles({ name: 'test.png', mimeType: 'image/png', buffer: image });
  await page.waitForSelector('[data-ss-mode-proxy="select"].active');
  await pen('select');
  checks.push('pen colour, line width, ink pixels, undo/redo, eraser, straight line, image chooser and select');
}
async function responsive() {
  for (const [width, height] of [[320,640],[390,844],[840,380],[768,1024],[1024,700]]) {
    await page.setViewportSize({ width, height });
    await tab('memo');
    await click('penFree');
    if (width === 390) await pane('memo-mobile');
    await tab('nonlinear');
    await click('ssOpenNonlinearSetup');
    await stage(3);
    await page.fill('#ssNlSteps', '26');
    await stage(6);
    const box = await page.locator('#ssNonlinearWorkflow').boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1);
    await click('ssNlDone');
    await click('ssOpenNonlinearResults');
    await click('ssNlResultTab-record');
    await click('ssNlResultClose');
  }
  await page.setViewportSize(desktop);
  checks.push('mobile and landscape controls reachable at five viewport sizes');
}
async function workflow() {
  await tab('nonlinear');
  await click('ssOpenNonlinearSetup');
  await stage(3);
  await page.fill('#ssNlTargetDisplacement', '0.456');
  await click('ssNlCompute-cpu');
  assert.equal(await page.inputValue('#ssNlTargetDisplacement'), '0.456');
  await click('ssNlModeNlth'); await stage(4);
  assert.equal(await page.inputValue('#ssNlGroundValues'), '');
  await page.fill('#ssNlGroundValues', '  1 2 typo 3 \n');
  await click('ssRunNonlinearProduction');
  assert.equal((await status()).currentJobId, null);
  assert.match(await page.inputValue('#ssNlGroundValues'), /typo/);
  await page.selectOption('#ssNlGroundFormat', 'pairs');
  await page.setInputFiles('#ssNlGroundFile', {
    name: 'values.csv', mimeType: 'text/csv', buffer: Buffer.from('0,0\n0.02,1\n0.04,0\n'),
  });
  await page.waitForFunction(() => document.getElementById('ssNlGroundStatus')?.textContent.startsWith('3개 값'));
  await stage(5);
  assert.deepEqual(await page.evaluate(() => SStructuresNonlinearWorkflow.state.drafts.nlth.settings.groundMotionRecords[0].values), [0,1,0]);
  await stage(4); assert.equal(await page.inputValue('#ssNlGroundFormat'), 'pairs');
  await pane('ground-motion');
  await click('ssNlModePushover'); await stage(0); await click('ssNlOpenModelEditor');
  assert.equal((await status()).open, false);
  assert.ok(await page.locator('#palette').isVisible());
  await tab('nonlinear'); await click('ssOpenNonlinearSetup'); await stage(2);
  await click('ssNlOpenPropertyEditor');
  assert.ok(await page.locator('#ssSectionEditor').isVisible());
  await click('ssSectionEditorClose');
  checks.push('draft retention, rejected malformed values, explicit time pairs, file import and editor handoff');
}
async function production() {
  await tab('nonlinear'); await click('ssNlRibbonPushover');
  await click('ssOpenNonlinearSetup'); await stage(3);
  await page.fill('#ssNlTargetDisplacement', '0.06'); await page.fill('#ssNlSteps', '20');
  await click('ssRunNonlinearProduction');
  assert.equal((await status()).step, 2);
  await click('ssNlApplyAssignments'); await click('ssRunNonlinearProduction');
  await page.waitForFunction(() => SStructuresNonlinearWorkflow.state.currentJob?.progress > 0);
  const first = (await status()).currentJobId;
  const progress = await page.evaluate(() => SStructuresNonlinearWorkflow.state.currentJob.progress);
  assert.ok(progress < 0.99);
  await click('ssRunNonlinearProduction');
  assert.equal((await status()).currentJobId, first);
  assert.equal(await page.evaluate(() => SStructuresEngine.listNonlinearRuns().length), 1);
  await click('ssNlCancel'); await waitEnd();
  assert.equal((await status()).currentJobStatus, 'cancelled');
  await click('ssOpenNonlinearResults');
  assert.equal((await popup()).jobId, first);
  await click('ssNlResultClose'); await stage(3);
  await page.fill('#ssNlTargetDisplacement', '0.001'); await page.fill('#ssNlSteps', '2');
  await stage(5); await click('ssNlRunNow');
  const second = (await status()).currentJobId;
  assert.notEqual(second, first);
  await waitEnd();
  const done = await result();
  assert.equal(done.status, 'completed', JSON.stringify(done));
  assert.equal(done.designBlocked, true);
  assert.equal(done.summary.maxControlDisplacement, .001);
  assert.equal(done.summary.terminationReason, 'TARGET_REACHED');
  assert.equal(done.summary.fiberPmmMemberCount, 8);
  assert.equal((await popup()).stale, false);
  assert.equal((await popup()).jobId, second);
  await click('ssNlResultTab-response');
  await page.locator('#ssNlCapacityCurve svg').waitFor();
  await pane('pushover-response');
  for (const name of ['spatial','convergence','record','overview']) await click('ssNlResultTab-' + name);
  await click('ssNlResultOpenSetup');
  assert.equal((await popup()).open, false);
  await stage(6);
  const newTab = page.waitForEvent('popup');
  await click('ssNlOpenReport');
  const report = await newTab;
  await report.waitForFunction(() => document.body?.innerText.length > 100);
  await report.close();
  await click('ssNlRibbonNlth'); await click('ssOpenNonlinearResults');
  assert.equal((await popup()).jobId, null);
  await click('ssNlResultClose'); await click('ssNlRibbonPushover'); await click('ssOpenNonlinearResults');
  assert.equal((await popup()).jobId, second);
  await click('ssNlResultClose');
  checks.push('32 hinge assignments, duplicate run guard, cancellation, retry with edited inputs, result tabs and report');
  return done;
}
async function explicitMass() {
  await tab('nonlinear'); await click('ssNlRibbonNlth'); await click('ssOpenNonlinearSetup');
  await stage(1); await click('ssNlOpenLoadMassEditor');
  assert.equal((await status()).open, false);
  await click('ssEwApplyLoads'); await click('ssEwClose');
  await tab('nonlinear'); await click('ssOpenNonlinearSetup'); await stage(4);
  await click('ssNlReviewNodeMass');
  assert.equal(await page.evaluate(() => model().massSources.length), 0);
  assert.match(await page.locator('#ssNlMassPreview').innerText(), /10 \/ 10 \/ 10/);
  await click('ssNlReviewNodeMass');
  assert.equal(await page.inputValue('#ssNlMassSource'), 'NLTH-NODE-MASS');
  await pane('mass-review');
  checks.push('elastic mass editor, review without mutation and explicit node-only registration');
}
async function nlth() {
  const m = createM10Model();
  // Explicitly bind node masses only. The fixture uses a user hinge and
  // fiberPmm:false. It is distinct from the eight-member default frame.
  m.massSources[0].components = [{kind:'node-mass',factor:1}];
  m.analysisCases = [createM10NlthCase(m)];
  await page.evaluate(input => { SStructuresAgent.setModel(input); }, m);
  await page.waitForFunction(() => !SStructuresNonlinearWorkflow.getState().open);
  assert.equal((await status()).currentJobId, null);
  await tab('nonlinear'); await click('ssNlRibbonNlth'); await click('ssOpenNonlinearSetup');
  await stage(4);
  assert.equal(await page.inputValue('#ssNlGroundValues'), '0 0.4 -0.25 0.1 0');
  await click('ssRunNonlinearProduction'); await waitEnd();
  const done = await result();
  assert.equal(done.status, 'completed', JSON.stringify(done));
  assert.equal(done.designBlocked, true);
  assert.equal(done.summary.outputStepCount, 5);
  assert.equal(done.summary.acceptedStepCount, 4);
  assert.equal(done.summary.rejectedStepCount, 0);
  assert.equal((await popup()).stale, false);
  await click('ssNlResultTab-response');
  await page.locator('#ssNlTimeHistoryChart svg').waitFor();
  await pane('nlth-response');
  checks.push('project replacement, M10 user-hinge NLTH worker and its response chart');
  return done;
}

try {
  ctx = await chromium.launchPersistentContext(path.join(dir, 'chrome'), {
    headless: true, executablePath, viewport: desktop, acceptDownloads: false,
    args: ['--disable-background-networking','--disable-extensions','--no-first-run'],
  });
  await ctx.route('**/*', route => {
    const url = route.request().url();
    return url.startsWith(origin + '/') || url.startsWith('data:') || url.startsWith('blob:') ? route.continue() : route.abort();
  });
  page = ctx.pages()[0] || await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message.slice(0, 180)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 180)); });
  await page.goto(origin + '/index.html');
  await ready();
  await ribbonStartup(); await memo(); await responsive(); await workflow();
  const pushover = await production();
  await explicitMass();
  const history = await nlth();
  assert.deepEqual(errors, []);
  const ok = { checks, pushover, history, errors };
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(ok, null, 2));
  console.log(JSON.stringify({ ok: true, checks, errors }));
} catch (error) {
  console.error({ checks, errors });
  if (page && !page.isClosed()) await pane('failure').catch(() => {});
  throw error;
} finally {
  await ctx?.close();
  app.server.closeAllConnections?.();
  await new Promise(resolve => app.server.close(resolve));
  if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith('s-dyn-ui-state-')) {
    fs.rmSync(dir, { force: true, recursive: true, maxRetries: 3 });
  }
}
