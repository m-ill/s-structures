import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkArtifact, checkBook, checkSave, checkSolves, formats, isDigest, reviewSources, sha256 } from './browser-pilot-checks.mjs';
import { nativeCheckpoint, openNativeSession, runNativeCases, verifyNativeSources, nativeReview, readNativeArtifact } from './browser-pilot-native.mjs';
import { observeProject, observeSolves, observeReview } from './browser-pilot-observations.mjs';
import { captureLog, pilotUI, reportPath, saveJson } from './browser-pilot-ui.mjs';

async function verifyNativeFiles(call, handle, dir, review, fullChunks) {
  const chunks = {};
  for (const format of formats) {
    const manifest = review.artifactManifest[format];
    if (fullChunks) {
      chunks[format] = [];
      const bytes = await readNativeArtifact(call, handle, format, manifest, part => {
        chunks[format].push(part);
        if (chunks[format].length % 500 === 0) {
          console.log(format,'WebMCP characters',part.end,'/',manifest.totalCharacters);
        }
      });
      await writeFile(join(dir, 'webmcp.' + format), bytes);
      await saveJson(dir,'webmcp-chunks.json',chunks);
      continue;
    }
    const text = await readFile(reportPath(dir,format), 'utf8');
    for (const offset of [0,Math.max(0,text.length - 12000)]) {
      const chunk = await call('get_report_artifact', {handle,format,offset});
      for (const key of ['sha256','byteLength','totalCharacters','reportSnapshotHash','completeness','format']) {
        assert.equal(chunk[key], manifest[key]);
      }
      assert.equal(chunk.stale, false);
      assert.equal(chunk.offset, offset);
      assert.equal(chunk.content, text.slice(offset, offset + 12000));
      assert.equal(chunk.chunkSha256, sha256(chunk.content));
      if (offset) assert.equal(chunk.nextOffset, null);
    }
  }
}

async function verifyNativeProject(call, project) {
  const info = await call('get_project_context');
  assert.deepEqual(info.inputIdentity, project.inputIdentity);
  assert.deepEqual(info.counts, project.counts);
  assert.deepEqual(info.units, project.units);
  assert.deepEqual(info.capabilities.filter(c => c.kind), project.capabilities);
  assert.deepEqual(info.cases.filter(c => c.kind === 'static').map(c => c.id), project.caseIds);
  assert.equal(info.limits.externalQualification, 'NOT_CLAIMED');
}

export async function runSession({browser, origin, dir, environment, bytes, model, fullChunks}) {
  const context = await browser.newContext({viewport:environment.viewport, acceptDownloads:true, serviceWorkers:'block'});
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || ['blob:','data:'].includes(url.protocol) ? route.continue() : route.abort();
  });
  const page = await context.newPage(), errors = [], workerPaths = new Set(), toolCalls = {};
  page.setDefaultTimeout(180000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', async dialog => { errors.push(dialog.message()); await dialog.dismiss(); });
  page.on('worker', worker => workerPaths.add(new URL(worker.url()).pathname));
  const {take,entries} = captureLog(page,dir,environment), ui = pilotUI(page,dir,take);
  const nativeMode = environment.route === 'native';
  const ready = () => page.waitForFunction(native => window.SStructuresEngine?.getWorkflowInputIdentity &&
    window.SStructuresWebMcp && (!native || window.SStructuresWebMcp.status === 'registered'),nativeMode);
  const log = step => console.log(environment.channel, environment.route, step);
  let native, stage = 'startup';
  try {
    const cases = checkBook(model);
    await page.goto(origin + '/index.html');
    await ready();
    stage = 'import';
    await page.locator('#fileInput').setInputFiles({name:'pilot.json',mimeType:'application/json',buffer:bytes});
    await page.waitForFunction(() => document.querySelector('#statusTxt').textContent.includes('Book 가져오기 완료'));
    const project = await page.evaluate(observeProject), {projectId,inputIdentity,caseIds} = project;
    const {inputHash} = inputIdentity;
    assert.ok(isDigest(inputHash));
    assert.equal(projectId, environment.projectId);
    assert.deepEqual(project.counts, {nodes:24,members:39,loads:138});
    assert.deepEqual(project.caseIds, cases.map(c => c.id));
    assert.deepEqual(project.combos, model.loadCombinations.map(c => c.id));
    assert.equal(project.massSources, model.massSources.length);
    assert.equal(project.diaphragms, 3);
    assert.deepEqual(Object.values(project.sections).sort(), [18,21]);
    await saveJson(dir,'project.json',project);
    await ui.frameModel();
    await take('import','설계 Book 가져오기','24절점 · 39부재 · 138하중',project.counts);
    if (nativeMode) {
      native = await openNativeSession(page,toolCalls);
      await verifyNativeProject(native.call,project);
      await native.call('set_workspace_view',{view:'elastic'});
    } else await page.locator('[data-ss-mode="elastic"]').click();
    stage = 'setup';
    await ui.inspectSetup(inputHash);
    await ui.frameModel(true);
    assert.deepEqual(await page.evaluate(observeProject), project);
    const batches = [['first-order',caseIds.slice(0,20)], ['direct-x',caseIds.slice(20,21)], ['direct-y',caseIds.slice(21)]];
    for (const [label, ids] of batches) {
      stage = label;
      log(stage);
      let steps;
      if (native) steps = await runNativeCases(native.call,inputHash,ids,'pilot-' + label);
      else await ui.run(ids);
      const solved = await page.evaluate(observeSolves,{caseIds:ids});
      if (steps) for (const row of solved) assert.equal(steps.find(s => s.caseId === row.caseId).analysisRunId, row.analysisRunId);
      await take(label,label + ' 해석',ids.length + '개 완료',{count:solved.length},solved.at(-1));
    }
    stage = 'parity';
    const rows = [];
    for (const caseId of caseIds) {
      const [{raw,...row}] = await page.evaluate(observeSolves,{caseIds:[caseId],retain:true});
      await writeFile(join(dir,'physical-results.ndjson'), raw + '\n', {flag:'a'});
      rows.push(row);
    }
    await saveJson(dir,'solves.json',rows);
    const ratio = checkSolves(model,rows);
    assert.ok([...workerPaths].some(name => name.endsWith('/analysisWorker.js')), 'no analysis Worker');
    if (native) await verifyNativeSources(native.call,inputHash,rows,project.units);
    stage = 'display';
    const displayed = await ui.readDisplays(rows);
    for (const entry of displayed) assert.equal(entry.result.modelInputHash,inputHash);
    await saveJson(dir,'display.json',displayed);
    stage = 'design';
    log(stage);
    const sources = reviewSources([...rows].reverse());
    let designRunId, artifact;
    if (native) {
      const result = await nativeReview(native.call,inputHash,sources);
      designRunId = result.review.designRunId;
      artifact = result.artifact;
      await native.call('set_workspace_view',{view:'design-review'});
      await take('review','WebMCP 예비검토','조합별 완료 기록 1개',{selected:sources.length},{designRunId});
      // createDesignReviewReport returns the existing immutable report for
      // this designRunId. Verify that its snapshot still matches WebMCP.
      assert.equal(await ui.downloadReview(), designRunId);
    } else designRunId = await ui.createReview(sources);
    stage = 'artifacts';
    log(stage);
    const review = await page.evaluate(observeReview,designRunId);
    await saveJson(dir,'review.json',review);
    assert.equal(review.executionStatus,'completed');
    assert.equal(review.qualification,'preliminary');
    assert.equal(review.capability.automaticFinalPdf,false);
    assert.equal(review.capability.designTransferAllowed,false);
    assert.deepEqual([...review.sourceAnalysisRunIds].sort(),sources.map(s => s.analysisRunId).sort());
    for (const format of formats) {
      const file = await readFile(reportPath(dir,format));
      checkArtifact(file, review.artifactManifest[format], format, review.reportSnapshotHash);
    }
    if (native) {
      assert.equal(artifact.reportSnapshotHash,review.reportSnapshotHash);
      assert.deepEqual(artifact.capability,review.capability);
      await verifyNativeFiles(native.call,artifact.handle,dir,review,fullChunks);
    }
    await take('report','원본 파일 저장','HTML · JSON · CSV 전체 해시 검증',review.artifactManifest,review);
    stage = 'product-pdf';
    const pdf = await ui.productPdf(native, artifact?.handle, review.capability);
    await saveJson(dir,'product-pdf.json',pdf);
    await take('product-pdf','제품 PDF 내보내기','예비검토 PDF 다운로드',pdf,review,pdf.status === 'downloaded' ? 'PASS' : 'BLOCKED');
    assert.equal(pdf.status, review.capability.automaticPdf ? 'downloaded' : 'blocked', 'PDF capability mismatch');
    if (pdf.status === 'blocked') assert.equal(pdf.code,review.capability.pdf.code);
    assert.deepEqual(await page.evaluate(observeProject),project);
    stage = 'checkpoint-save';
    log(stage);
    const saved = native ? await nativeCheckpoint(native.call,projectId,'save')
      : await page.evaluate(projectId => window.SStructuresEngine.saveWorkflowCheckpoint({projectId}),projectId);
    await saveJson(dir,'checkpoint-save.json',saved);
    assert.equal(saved.durable,true);
    await take('save','IndexedDB 저장','영속 저장 및 읽기 검사',saved,review);
    stage = 'reload';
    await native?.close();
    const oldSession = await page.evaluate(() => window.SStructuresWebMcp.session);
    await page.reload();
    await ready();
    assert.notEqual(await page.evaluate(() => window.SStructuresWebMcp.session),oldSession);
    assert.equal(await page.evaluate(() => window.SStructuresEngine.listDesignAnalysisSources().length),0);
    if (nativeMode) native = await openNativeSession(page,toolCalls);
    stage = 'restore';
    log(stage);
    const inspected = native ? await native.call('get_workflow_checkpoint',{projectId})
      : await page.evaluate(projectId => window.SStructuresEngine.getWorkflowCheckpoint({projectId}),projectId);
    const restored = native ? await nativeCheckpoint(native.call,projectId,'restore')
      : await page.evaluate(projectId => window.SStructuresEngine.restoreWorkflowCheckpoint({projectId}),projectId);
    await saveJson(dir,'checkpoint-restore.json',{inspected,restored});
    checkSave(saved,inspected,restored,inputHash,designRunId);
    const after = {project:await page.evaluate(observeProject), rows:await page.evaluate(observeSolves,{caseIds}),
      review:await page.evaluate(observeReview,designRunId)};
    await saveJson(dir,'restored.json',after);
    assert.deepEqual(after.project,project);
    assert.deepEqual(after.rows,rows);
    assert.deepEqual(after.review,review);
    if (native) {
      await verifyNativeProject(native.call,project);
      await verifyNativeSources(native.call,inputHash,rows,project.units);
      const resumed = await native.call('get_workflow_context', {limit:1});
      assert.deepEqual(resumed.workflows, [], 'workflow handles belong to the previous document');
      assert.deepEqual(resumed.designRuns, [{designRunId,stale:false}], 'restored design must be discoverable');
      const opened = await native.call('open_report_artifact',{designRunId});
      assert.notEqual(opened.handle, artifact.handle);
      assert.equal(opened.stale,false);
      assert.equal(opened.reportSnapshotHash,review.reportSnapshotHash);
      await verifyNativeFiles(native.call,opened.handle,dir,review,false);
    }
    await ui.frameModel();
    await take('restore','새 문서에서 복원','입력 · 해석 · 예비검토 · 파일 전체 일치',
      {sha256:restored.sha256, cases:rows.length, files:formats},review);
    assert.deepEqual(errors,[]);
    for (const entry of entries) assert.equal(entry.inputHash,inputHash);
    log('verified');
    return {...project,rows,ratio,review,pdf,toolCalls,checkpoint:saved,
      workerPaths:[...workerPaths], captures:entries.length};
  } catch (error) {
    await saveJson(dir,'failure.json',{stage,errors,message:error.message,stack:error.stack,toolCalls});
    await take('failure',stage,'단계 완료',error.message,{},'FAIL').catch(() => {});
    throw Object.assign(error,{stage});
  } finally {
    await context.close();
  }
}
