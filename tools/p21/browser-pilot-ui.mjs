import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkReadout, formats, sha256 } from './browser-pilot-checks.mjs';

export const saveJson = (dir, name, value) =>
  writeFile(join(dir, name), JSON.stringify(value, null, 2) + '\n');
export const reportPath = (dir, format) => join(dir, 'original-report.' + format);

export function captureLog(page, dir, environment) {
  const entries = [];
  async function take(stepId, action, expected, actual, row = {}, status = 'PASS') {
    const state = await page.evaluate(() => {
      const engine = window.SStructuresEngine;
      const viewport = window.SStructuresNativeRuntime?.getViewport();
      return {inputHash:engine.getWorkflowInputIdentity().inputHash, units:engine.getCurrentModel().units,
        camera:viewport?.camera, view:document.querySelector('[data-ss-mode][aria-selected="true"]')?.dataset.ssMode,
        managedBytes:engine.getResourceState().totalBytes, peakManagedBytes:engine.getResourceState().peakBytes};
    });
    const screenshotPath = String(entries.length + 1).padStart(2, '0') + '-' + stepId + '.png';
    const timestamp = new Date().toISOString();
    const png = await page.screenshot({path:join(dir,screenshotPath),animations:'disabled'});
    entries.push({stepId,action,expected,actual,status,defectId:status === 'PASS' ? null : stepId,
      projectId:environment.projectId, runId:row.analysisRunId ?? row.designRunId ?? null,
      method:row.method ?? null, comboId:row.comboId ?? null, caseId:row.caseId ?? null,
      ...state, timestamp, screenshotPath, sha256:sha256(png)});
    await saveJson(dir, 'capture-manifest.json', {environment,entries});
    return entries.at(-1);
  }
  return {take,entries};
}

export function pilotUI(page, dir, take) {
  const panel = page.locator('#ssDesignReview');
  const button = name => panel.getByRole('button',{name,exact:true});
  const status = panel.locator('.ss-review-summary[role="status"]');
  // The startup camera targets the small example. Use the normal zoom
  // control and middle-button pan so the third storey is visible too.
  async function frameModel(reserveResults = false) {
    const canvas = page.locator('#cv');
    const bounds = () => page.evaluate(reserve => {
      const v = window.SStructuresNativeRuntime.getViewport();
      const nodes = window.SStructuresEngine.getCurrentModel().nodes;
      const points = nodes.map(n => v.project([n.x,n.y,n.z]));
      if (points.some(p => !p)) return {zoom:true};
      const x = points.map(p => p[0]), y = points.map(p => p[1]);
      const w = v.width - (reserve ? 460 : 0), h = v.height;
      return {zoom:Math.max(...x) - Math.min(...x) > w - 160 || Math.max(...y) - Math.min(...y) > h - 130,
        dx:(w - Math.max(...x) - Math.min(...x))/2, dy:(h - Math.max(...y) - Math.min(...y))/2};
    },reserveResults);
    for (let step = 0; step < 10; step++) {
      const {zoom,dx,dy} = await bounds();
      if (zoom) {
        await page.locator('#zoomOut').click();
        continue;
      }
      if (Math.abs(dx) < 16 && Math.abs(dy) < 16) break;
      const box = await canvas.boundingBox();
      const x = box.x + box.width * 0.45, y = box.y + box.height * 0.4;
      await page.mouse.move(x,y);
      await page.mouse.down({button:'middle'});
      await page.mouse.move(x + dx,y + dy,{steps:3});
      await page.mouse.up({button:'middle'});
    }
  }
  async function showReview() {
    if (await panel.isVisible()) return;
    const tools = page.locator('.ss-design-more');
    if (!await tools.evaluate(menu => menu.open)) await tools.locator('summary').first().click();
    await tools.getByRole('button',{name:'탄성 설계 검토',exact:true}).click();
    await panel.waitFor({state:'visible'});
  }
  async function complete(expected) {
    await page.waitForFunction(() => document.querySelector('#ssDesignReview')?.getAttribute('aria-busy') === 'false');
    assert.equal((await status.innerText()).trim(), expected);
  }
  async function inspectSetup(inputHash) {
    for (const [step,label] of [['basis','기본설정'],['loads','하중·질량'],['combinations','하중조합'],['validation','모델검증']]) {
      await page.locator(`[data-ss-elastic-step="${step}"]`).click();
      const dialog = page.locator('#ssElasticWorkflow');
      await dialog.waitFor({state:'visible'});
      assert.ok((await dialog.innerText()).includes(label));
      const captured = await take(step, label + ' 조회', '입력 유지', '화면 열림');
      assert.equal(captured.inputHash, inputHash);
      await page.locator('#ssEwClose').click();
    }
  }
  async function run(caseIds) {
    await showReview();
    await panel.getByRole('textbox',{name:'실행할 해석 케이스 ID'}).fill(caseIds.join(', '));
    await button('선택 케이스 실행').click();
    await complete('해석 완료. 검토할 조합과 기록을 확인하세요.');
    await status.scrollIntoViewIfNeeded();
  }
  async function readDisplays(rows) {
    if (await panel.isVisible()) await button('닫기').last().click();
    const selector = page.locator('#ssElasticResultCaseSelect');
    // Runs launched in the review window close the result popup. Open the
    // stored static result through the ribbon without re-running a case.
    if (!await selector.isVisible()) {
      await page.locator('.ss-results-more > summary').click();
      await page.locator('#ssElasticAnalysis-static').click();
      await selector.waitFor({state:'visible'});
    }
    const values = [];
    for (const id of ['A-D-ONLY','A-ULS-G1','A-MAX-EX-P','A-DIRECT-X','A-MAX-EY-P','A-DIRECT-Y']) {
      const row = rows.find(r => r.caseId === id);
      await selector.selectOption(id);
      await page.waitForFunction(id => window.SStructuresResultSelection.getState().activeCaseId === id, id);
      const text = await page.locator('#ssElasticResultPopup').innerText();
      const label = row.method === 'direct' ? /절점 성분 최대 증폭\s+([.\d]+)/ : /최대 변위\s+([.\d]+)\s*mm/;
      const match = text.match(label);
      assert.ok(match, 'missing result or unit: ' + id);
      const displayed = {result:await page.evaluate(() => window.SStructuresAgent.getDisplayedResult()),
        selectedCombo:await page.locator('#comboSel').inputValue(), value:Number(match[1])};
      checkReadout(row, displayed);
      values.push(displayed);
      const unit = row.method === 'direct' ? 'component amplification' : 'mm';
      await take(id, '결과 케이스 선택', {comboId:row.comboId,unit}, {value:displayed.value,unit}, row);
    }
    await page.locator('#ssElasticResultClose').click();
    return values;
  }
  async function createReview(sources) {
    await showReview();
    const labels = panel.locator('.ss-review-sources label:has(input[type=checkbox]:checked)');
    const selected = await labels.evaluateAll(rows => rows.map(label => ({
      comboId: label.querySelector('span').textContent.split(' · ')[0],
      analysisRunId: label.querySelector('small').textContent.replace(/^실행 ID /, ''),
    })));
    const byCombo = (a,b) => a.comboId.localeCompare(b.comboId);
    assert.deepEqual(selected.sort(byCombo), [...sources].sort(byCombo));
    await button('설계 검토 실행').click();
    await complete('예비 설계 검토 완료. 결과 조회와 보고서 생성을 사용할 수 있습니다.');
    await status.scrollIntoViewIfNeeded();
    await take('review','예비검토 실행','조합별 완료 기록 1개',{selected:selected.length});
    return downloadReview();
  }
  async function downloadReview() {
    await button('보고서 생성').click();
    assert.equal((await status.innerText()).trim(), '작업 완료');
    let designRunId;
    for (const format of formats) {
      const [download] = await Promise.all([
        page.waitForEvent('download'), button(format.toUpperCase() + ' 저장').click(),
      ]);
      const file = download.suggestedFilename();
      assert.ok(file.endsWith('.' + format));
      designRunId ??= file.slice(0, -format.length - 1);
      assert.equal(file, designRunId + '.' + format);
      await download.saveAs(reportPath(dir,format));
    }
    return designRunId;
  }
  async function productPdf(native, handle, capability) {
    // A capability flag alone is not an exported PDF. Record this separately
    // from the normal three text formats and the external screenshot report.
    const pdfButton = button('예비 검토 PDF 자동 저장');
    await pdfButton.scrollIntoViewIfNeeded();
    const disabled = await pdfButton.isDisabled();
    if (!capability.automaticPdf) {
      assert.equal(disabled,true);
      assert.equal(capability.pdf?.code,'PDF_PAGE_LIMIT');
      assert.equal(capability.pdf.maxPages,400);
      assert.ok(capability.pdf.minimumPages > capability.pdf.maxPages);
      const explanation = await pdfButton.evaluate(b => [b.title,b.parentElement.innerText].join(' '));
      assert.ok(explanation.includes('400') && explanation.includes('PDF_PAGE_LIMIT'));
      if (!native) return {status:'blocked',code:capability.pdf.code,disabled,minimumPages:capability.pdf.minimumPages};
    } else assert.equal(disabled,false);
    let download;
    const listener = value => { download = value; };
    page.on('download', listener);
    try {
      if (native) await native.call('export_report_pdf', {handle,requestId:'pilot-pdf'});
      else {
        await pdfButton.click();
        await page.waitForFunction(() => {
          const text = document.querySelector('#ssDesignReview .ss-work-body > [role="status"]')?.textContent;
          return text?.startsWith('차단');
        }, null, {timeout:1000}).catch(() => {});
        if ((await status.innerText()).startsWith('차단')) throw Error(await status.innerText());
      }
      if (!download) download = await page.waitForEvent('download',{timeout:60000});
      const path = reportPath(dir,'pdf');
      await download.saveAs(path);
      const bytes = await readFile(path);
      assert.equal(bytes.subarray(0,5).toString(), '%PDF-');
      assert.ok(bytes.subarray(-128).includes('%%EOF'));
      return {status:'downloaded', byteLength:bytes.length, sha256:sha256(bytes)};
    } catch (error) {
      const code = error.message.match(/\bPDF_[A-Z_]+\b/)?.[0];
      return {status:code ? 'blocked' : 'failed',code:code || 'DOWNLOAD_UNVERIFIED',disabled,reason:error.message.slice(0,300)};
    } finally {
      page.off('download', listener);
    }
  }
  return {frameModel,inspectSetup,run,readDisplays,createReview,downloadReview,productPdf};
}
