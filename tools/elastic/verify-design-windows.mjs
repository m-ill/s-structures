// Exercise the actual workbench, input transaction and design report in installed
// Chrome. Local Playwright only. No browser install, external model or remote API.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer } from '../../server/main.mjs';

const [modulePath, executablePath, output] = process.argv.slice(2);
if (!modulePath || !executablePath || !output) {
  throw Error('Specify installed Playwright index.mjs, Chrome executable and a new output folder.');
}
const { chromium } = await import(pathToFileURL(path.resolve(modulePath)).href);
const out = path.resolve(output);
fs.mkdirSync(out, { recursive: false });
const stateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-design-'));
const errors = [];
const summaries = [];
let app, browser, activePage;
const button = (root, name) => root.getByRole('button', { name, exact: true });
const measure = async (root, label) => {
  const metrics = await root.evaluate(panel => {
    const body = panel.querySelector('.ss-p13-body,.ss-work-body');
    const width = body.clientWidth;
    const height = body.clientHeight;
    const overflow = body.scrollWidth - width;
    const bounds = panel.getBoundingClientRect();
    const outside = bounds.left < -1 || bounds.top < -1 || bounds.right > innerWidth + 1 || bounds.bottom > innerHeight + 1;
    const nestedLabels = panel.querySelectorAll('label label').length;
    const unlabeled = Array.from(body.querySelectorAll('input,select,textarea')).filter(n =>
      n.getClientRects().length && !n.labels.length && !n.getAttribute('aria-label') && !n.getAttribute('aria-labelledby')
    ).map(n => n.id || n.tagName);
    return { width, height, overflow, outside, nestedLabels, unlabeled };
  });
  assert.equal(metrics.outside, false, label + ' exceeds the viewport');
  assert.ok(metrics.overflow <= 2, label + ' horizontal overflow ' + metrics.overflow);
  assert.equal(metrics.nestedLabels, 0, label + ' nested labels');
  assert.deepEqual(metrics.unlabeled, [], label + ' unlabeled controls');
  assert.ok(metrics.height >= Math.min(235, root.page().viewportSize().height * .35), label + ' insufficient height ' + metrics.height);
  return metrics;
};
async function exercise(origin, width, height, method) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const page = activePage = await context.newPage();
  page.setDefaultTimeout(6500);
  const file = name => path.join(out, width + '-' + name + '.jpg');
  const shot = name => page.screenshot({ path: file(name), type: 'jpeg', quality: 80 });
  const info = { width, height, method };
  const wb = page.locator('#ssPhase13Workspace'), input = page.locator('#ssDesignInputs'), review = page.locator('#ssDesignReview');
  const nav = review.locator('.ss-ux-nav'), status = review.locator('.ss-review-summary');
  const field = name => input.locator('[data-field="' + name + '"]');
  const tab = id => wb.locator('[data-p13-workspace="' + id + '"]').click();
  const openTool = async name => {
    const menu = page.locator('.ss-design-more > summary');
    if (!await button(page, name).first().isVisible()) await menu.first().click();
    await button(page, name).first().click();
  };
  const readWorkbench = () => page.evaluate(() => {
    const state = window.SStructuresPhase13Workspace.getState();
    return { count: state.elasticCaseCount, id: state.selectedCaseId, status: state.runState.execution, current: state.runState.current };
  });
  const waitForReview = () => page.locator('#ssDesignReview[aria-busy="false"]').waitFor({ timeout: 30000 });
  const close = async panel => {
    const footerClose = button(panel, '닫기').first();
    const headerClose = panel.locator('.ss-work-header button[aria-label$="닫기"]');
    await (await footerClose.isVisible() ? footerClose : headerClose).click();
    await panel.waitFor({ state: 'hidden' });
  };
  page.on('pageerror', error => errors.push(error.message.slice(0, 150)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text().slice(0, 180)); });
  page.on('response', response => {
    if (response.status() >= 400) errors.push([response.status(), new URL(response.url()).pathname]);
  });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(origin + '/') || url.startsWith('blob:' + origin + '/')) return route.continue();
    return route.abort();
  });
  await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.SStructuresAgent?.getElasticContext?.().sources?.length, {}, { timeout: 25000 });
  await page.locator('[data-ss-mode="elastic"]').click();
  if (height > 540) await openTool('탄성 설계 검토');
  await page.locator('#ssPhase13WorkspaceOpen').click();
  assert.equal(await review.isVisible(), false, 'workbench covered an open review');
  assert.equal((await readWorkbench()).count, 0);
  for (const key of ['project', 'model', 'loads', 'analysis', 'results', 'report']) {
    await tab(key);
    info.workbench = await measure(wb, 'workbench ' + key);
  }
  await tab('model');
  await wb.locator('[data-testid="p13-model-surface-practical-editors"]').click();
  await measure(wb, 'practical editors');
  const selectMember = wb.locator('[data-p13-editor-object-id]').first();
  const memberId = await selectMember.getAttribute('data-p13-editor-object-id');
  await selectMember.click();
  assert.equal(await wb.locator('#p13EditorIds').inputValue(), memberId);
  assert.equal(await page.locator('#propPanel').isVisible(), false, 'workbench selection opened duplicate properties');
  await wb.locator('#p13EditorCollection').selectOption('nodes');
  assert.equal(await wb.locator('#p13EditorField').inputValue(), 'support');
  assert.notEqual(await wb.locator('#p13EditorIds').inputValue(), memberId);
  await wb.locator('#p13EditorCollection').selectOption('members');
  await wb.locator('[data-testid="p13-editor-batch-preview"]').click();
  assert.ok(await wb.locator('[data-testid="p13-editor-apply"]').isEnabled());
  await wb.locator('#p13EditorValue').fill('draft');
  assert.equal(await wb.locator('[data-testid="p13-editor-apply"]').count(), 0);
  await shot('editors');
  await tab('analysis');
  await button(wb, '정적 케이스 만들기').click();
  assert.equal(await wb.isVisible(), false);
  info.input = await measure(input, 'input');
  assert.equal(await input.locator('[aria-label="입력 유형"]').inputValue(), 'analysis-case');
  const caseId = await field('id').inputValue(), comboId = await field('comboId').inputValue();
  assert.ok(caseId && comboId);
  await field('pDeltaMethod').selectOption(method);
  const add = button(input, '변경안에 추가'), preview = button(input, '변경안 미리보기'), apply = button(input, '변경안 적용');
  assert.ok(await preview.isDisabled());
  await add.click();
  await preview.click();
  assert.ok(await apply.isEnabled());
  assert.equal((await readWorkbench()).count, 0, 'preview changed the model');
  if (height > 540) {
    await page.locator('#ssPhase13WorkspaceOpen').click();
    assert.equal(await input.isVisible(), false, 'workbench covered the input dialog');
    await page.locator('#ssPhase13WorkspaceClose').click();
    await openTool('설계 입력 변경');
    assert.ok(await apply.isEnabled(), 'window switching lost a current preview');
  }
  await field('name').fill('검토용 ' + method);
  assert.ok(await apply.isDisabled(), 'edited form retained a previous approval');
  await button(input, '1번 변경안 제거').click();
  assert.ok(await preview.isDisabled());
  await add.click();
  await preview.click();
  await apply.click();
  assert.equal((await readWorkbench()).count, 1);
  await button(input, '설계 검토로 이동').click();
  assert.equal(await input.isVisible(), false);
  assert.equal(await review.locator('[aria-label="실행할 해석 케이스 ID"]').inputValue(), caseId);
  const run = button(review, '선택 케이스 실행'), check = button(review, '설계 검토 실행'), report = button(review, '보고서 생성');
  assert.ok(await check.isDisabled());
  assert.ok(await report.isDisabled());
  await run.click(); await waitForReview();
  assert.ok(await check.isEnabled(), await status.textContent());
  assert.equal(await page.locator('#propPanel').isVisible(), false, 'solver reopened duplicate properties');
  const sources = review.locator('.ss-review-sources');
  assert.equal(await sources.locator('input:checked').count(), 1);
  assert.ok((await sources.innerText()).includes(comboId));
  assert.ok((await sources.innerText()).includes(method === 'off' ? '1차' : '직접 P–Δ'));
  await check.click(); await waitForReview();
  assert.ok(await report.isEnabled(), await status.textContent());
  await report.click();
  info.review = await measure(review, 'report');
  await shot('report');
  info.localDownloads = {};
  for (const format of ['HTML', 'JSON', 'CSV']) {
    const save = button(review, format + ' 저장');
    assert.equal(await save.count(), 1);
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    const filename = await download.path();
    const size = fs.statSync(filename).size;
    assert.ok(size > 20 && size < 4 * 1024 * 1024, 'unexpected report size ' + size);
    assert.ok(download.suggestedFilename().endsWith('.' + format.toLowerCase()));
    if (format === 'JSON') assert.ok(JSON.parse(fs.readFileSync(filename, 'utf8')));
    if (format === 'HTML') assert.match(fs.readFileSync(filename, 'utf8'), /<html|<!doctype/i);
    info.localDownloads[format] = size;
    await download.delete();
  }
  await close(review);
  await openTool('탄성 설계 검토');
  assert.ok(await report.isEnabled(), 'reopening a current review discarded the report');
  await sources.locator('input:checked').uncheck();
  assert.ok(await check.isDisabled()); assert.ok(await report.isDisabled());
  assert.equal(await button(review, 'HTML 저장').count(), 0);
  await sources.locator('input').first().check();
  await check.click(); await waitForReview();
  assert.ok(await report.isEnabled());
  const section = review.locator('#ssPracticalDesign');
  const checks = section.locator('#ssPracticalCheckResults');
  await button(nav, '상세 검토').click();
  await button(section, '제공 상세 검토').click();
  await checks.locator('.ss-practical-checks').waitFor({ timeout: 20000 });
  info.checks = await section.locator(':scope > [role="status"]').first().textContent();
  assert.match(info.checks, /상세 검토 [1-9]\d*건/);
  assert.ok(await checks.locator('[data-status]').count());
  assert.equal(await checks.evaluate(e => e.scrollWidth - e.clientWidth), 0, 'practical results overflow');
  const trace = button(checks, '계산값·근거 전수 보기').first();
  await trace.click();
  const details = checks.locator('pre[data-check-detail]');
  await details.waitFor();
  assert.ok((await details.innerText()).length > 10);
  assert.equal(await checks.evaluate(e => e.scrollWidth - e.clientWidth), 0, 'trace overflow');
  await trace.click();
  assert.equal(await details.count(), 0);
  await button(nav, '검토 결과').click();
  await shot('check-results');
  for (const name of ['상세 검토', '사용성', '부착 후 변형', '이음', '보완안', '도면·출력', '검토 결과']) {
    await button(nav, name).click();
    await measure(review, name);
    if (name !== '보완안') continue;
    const kind = section.locator('[aria-label="후보 대상 종류"]');
    for (const type of ['foundation', 'connection', 'member']) {
      await kind.selectOption(type);
      assert.equal(await section.locator('[aria-label^="기초 후보 BxL"]').isVisible(), type === 'foundation');
      assert.equal(await section.locator('[aria-label="허용 피복 후보"]').isVisible(), type === 'member');
      assert.equal(await section.locator('[aria-label="허용 스터럽 간격"]').isVisible(), type !== 'foundation');
    }
    assert.equal(await section.evaluate(s => Array.from(s.querySelectorAll('input,textarea,select')).filter(e =>
      e.getClientRects().length && !e.labels.length && !e.getAttribute('aria-labelledby')).length), 0);
    await shot('candidates');
  }
  await close(review);
  await page.locator('#ssPhase13WorkspaceOpen').click(); await tab('analysis');
  assert.equal((await readWorkbench()).id, caseId);
  assert.equal((await readWorkbench()).current, true);
  if (width <= 540) assert.ok(await wb.locator('.ss-p13-case-picker').isVisible());
  await page.locator('#ssPhase13RunSelected').click();
  await page.waitForFunction(() => !window.SStructuresPhase13Workspace.getState().busy);
  assert.equal((await readWorkbench()).current, true);
  assert.equal(await page.evaluate(() => window.SStructuresElasticResultPopup.getState().open), false);
  await tab('results'); await measure(wb, 'computed results');
  await wb.locator('.ss-p13-drawer-heading').click(); await measure(wb, 'expanded records');
  await page.locator('#ssPhase13WorkspaceClose').click();
  await openTool('설계 입력 변경');
  await button(input, '설계 입력 실행취소').click();
  assert.equal((await readWorkbench()).count, 0);
  await close(input);
  await openTool('탄성 설계 검토');
  assert.ok(await run.isDisabled()); assert.ok(await check.isDisabled()); assert.ok(await report.isDisabled());
  assert.equal(await sources.locator('input:checked').count(), 0);
  assert.equal(await checks.locator('[data-status]').count(), 0, 'undo retained previous detail rows');
  await close(review);
  await openTool('설계 입력 변경');
  await button(input, '설계 입력 다시실행').click();
  assert.equal((await readWorkbench()).count, 1);
  assert.equal((await readWorkbench()).current, false);
  await close(input); await openTool('탄성 설계 검토');
  assert.ok(await run.isEnabled()); assert.ok(await check.isDisabled()); assert.ok(await report.isDisabled());
  await review.locator('[aria-label="실행할 해석 케이스 ID"]').focus();
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  await context.close();
  activePage = null;
  summaries.push(info);
  console.log('PASS', width, height, method, info.workbench.height, info.input.height, info.review.height);
}

try {
  app = await startServer({ env: {}, host: '127.0.0.1', stateRoot, configPath: path.join(stateRoot, 'missing.json') });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  browser = await chromium.launch({ executablePath, headless: true, args: ['--disable-background-networking'] });
  for (const dims of [[844, 390, 'off'], [1366, 768, 'off'], [1024, 660, 'direct'], [390, 736, 'direct'], [360, 640, 'off']]) {
    await exercise(origin, ...dims);
  }
  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ browser: browser.version(), summaries, errors }, null, 2));
} catch (error) {
  if (activePage) await activePage.screenshot({ path: path.join(out, 'failure.jpg'), type: 'jpeg' }).catch(() => {});
  console.error(error.message.slice(0, 500), error.stack?.split('\n').filter(l => l.includes('verify-design-windows')).slice(-2), errors.slice(0, 4));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await app?.close?.();
  if (app?.server.listening) app.server.close();
  if (path.dirname(stateRoot) === path.resolve(os.tmpdir()) && /^ss-design-[a-z0-9]{6}$/i.test(path.basename(stateRoot)) && !fs.lstatSync(stateRoot).isSymbolicLink()) {
    fs.rmSync(stateRoot, { recursive: true, force: true });
  }
}
