// Runs against the local S-Structures server only. Supply installed binaries
// and a local Playwright module. This verifier never installs a browser.
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import { verifyPrint } from './verify-print.mjs';
import { browserSession } from './browser-session.mjs';
import { reconstructionBook, RECONSTRUCTION } from '../p21/browser-pilot-input.mjs';

const {browser,errors,requests,captureErrors,open,close,file} = await browserSession();
let page;
const reports=[];
const screenshot=name=>page.screenshot({path:file(name+'.png')});
const fetchModel=()=>page.evaluate(()=>window.SStructuresAgent.getElasticContext().modelInputHash);
const desk=s=>page.locator('#ssElasticDesk').locator(s);
async function ready() {
  await page.waitForFunction(()=>{
    const root=document.querySelector('#ssElasticDesk > div')?.shadowRoot;
    return root && (!root.querySelector('#save').disabled || root.querySelector('#status').classList.contains('error'));
  });
  const status=await desk('#status').innerText();
  assert.ok(await desk('#save').isEnabled(),status);
  return status;
}
async function download(id,name) {
  const wait=page.waitForEvent('download');
  await desk(id).click();
  await (await wait).saveAs(file(name));
}
async function verifyReport(name,expected) {
  const status=await ready();
  const inputHash=await fetchModel();
  await screenshot(name);
  await download('#json',name+'.json');
  await download('#save',name+'.html');
  const packet=JSON.parse(fs.readFileSync(file(name+'.json'),'utf8'));
  assert.equal(packet.designTransferAllowed,false);
  assert.equal(packet.source.modelInputHash,inputHash);
  if(expected.method) {
    assert.equal(packet.source.method,expected.method);
    assert.equal(packet.source.comboId,expected.comboId);
    assert.equal(packet.summary.equilibrium.status,'PASS');
    if(expected.member)assert.ok(packet.tables.stations.length);
  } else {
    assert.equal(packet.kind,expected.kind);
    assert.equal(packet.page.total,expected.rows);
    assert.equal(packet.rows.length,expected.rows);
    assert.equal(packet.page.nextOffset,null);
    if (expected.step!=null)assert.ok(packet.rows.every(r=>r.step===expected.step));
  }
  const copied=JSON.parse(await desk('#request').inputValue());
  const readback=await page.evaluate(async ({name,arguments:args})=>{
    const api=window.SStructuresWebMcp;
    const value=await api.call({session:api.session,nonce:api.nonce,project:api.project},name,args);
    return {ok:value.ok,code:value.code,sourceId:value.source?.sourceId,rows:value.rows?.slice(0,2)};
  },copied);
  assert.ok(readback.ok,readback.code);
  assert.equal(readback.sourceId,packet.source.sourceId);
  if(packet.rows)assert.deepEqual(readback.rows,packet.rows.slice(0,2));
  const exported=file(name+'.html');
  const layout=await verifyPrint({browser,captureErrors,file,desk,name});
  assert.equal(await fetchModel(),inputHash);
  reports.push({name,status,layout,sourceId:readback.sourceId,bytes:fs.statSync(exported).size});
  console.log('PASS',name,layout.sheets,status);
  return packet;
}
try {
  page=await open({width:1440,height:960});
  await page.waitForFunction(()=>window.SStructuresAgent?.getElasticContext?.().sources?.length);
  assert.equal(requests.length,0,'Report fonts must be fetched on demand only');
  const model=reconstructionBook().pages[0].model;
  model.projectName='복원 3층 골조 · 시험용';
  await page.evaluate(m=>{window.SStructuresAgent.setModel(m);},model);
  await page.waitForFunction(()=>window.SStructuresAgent.getElasticContext().sources.some(s=>s.comboId==='D-ONLY'));
  const initial=await fetchModel();
  await page.locator('[data-ss-mode="elastic"]').click();
  const trigger=page.locator('[data-ss-action-proxy="mElasticReport"]');
  await trigger.click();
  await verifyReport('linear',{method:'off',comboId:'D-ONLY'});
  await desk('#member').selectOption('C100');
  await verifyReport('stations',{method:'off',comboId:'D-ONLY',member:true});
  await desk('#close').click();
  const directSource=await page.evaluate(async()=>{
    const engine=window.SStructuresEngine;
    const job=engine.startAnalysisRun({caseId:'A-DIRECT-X',computeTarget:'cpu'});
    await engine.getProductAnalysisService().wait(job.id);
    const ctx=window.SStructuresAgent.getElasticContext({limit:25});
    return ctx.sources.find(s=>s.caseId==='A-DIRECT-X' && s.method==='direct' && s.comboId==='MAX-EX-P');
  });
  assert.ok(directSource?.available,JSON.stringify(directSource) || 'Direct result not found');
  await trigger.click();
  await desk('#source').selectOption(directSource.sourceId);
  const legacyDirect=await verifyReport('direct',{method:'direct',comboId:'MAX-EX-P'});
  await desk('#mode').selectOption('responseSpectrum');
  await desk('#compute').click();
  await verifyReport('spectrum',{kind:'responseSpectrum',rows:540});
  await desk('#mode').selectOption('linearTha');
  await desk('#seriesFormat').selectOption('pairs');
  await desk('#accelerations').fill('0,0\n0.02,0.2\n0.05,-0.3');
  await desk('#compute').click();
  assert.match(await desk('#status').innerText(),/DYNAMIC_HISTORY_TIME_INVALID/);
  assert.ok(!await desk('#save').isEnabled());
  await desk('#accelerations').fill('0,0\n0.02,0.2\n0.04,-0.3\n0.06,0.12\n0.08,-0.1\n0.1,0');
  await desk('#compute').click();
  await verifyReport('history',{kind:'linearTha',rows:270});
  await desk('#integration').selectOption('direct');
  await desk('#filters > summary').click();
  await desk('#entities').selectOption('nodes');
  await desk('#step').fill('3');
  await desk('#compute').click();
  await verifyReport('selected-step',{kind:'linearTha',rows:144,step:3});
  assert.equal(await fetchModel(),initial);
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.getElementById('ssElasticDesk').offsetWidth<390);
  const fits=await desk('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1);
  assert.ok(fits);
  await screenshot('narrow');
  await page.evaluate(()=>{
    const a=window.SStructuresAgent, m=a.getModel();
    m.projectName='수정한 시험 입력'; a.setModel(m);
  });
  await desk('#json').click();
  assert.match(await desk('#status').innerText(),/STALE_INPUT|ELASTIC_SOURCE_STALE/);
  assert.equal(await desk('#save').isEnabled(),false);
  await desk('#close').click();
  await page.setViewportSize({width:1440,height:960});
  await page.evaluate(m=>{window.SStructuresAgent.setModel(m);},model);
  await page.waitForFunction(()=>window.SStructuresAgent.getElasticContext().sources.some(s=>s.comboId==='D-ONLY'));
  assert.equal(await fetchModel(),initial);
  const advanced=async()=>{
    const setup=page.locator('.ss-setup-more>summary');
    if(await setup.isVisible())await setup.click();
    await page.locator('[data-ss-elastic-step]').first().click();
    await page.locator('.ss-ew-nav-step').nth(5).click();
    await page.locator('#ssEwFrameGeometry').waitFor({state:'visible'});
  };
  await advanced();
  const choice=page.locator('#ssEwFrameGeometry');
  assert.equal(await choice.inputValue(),'standard');
  assert.ok(await page.locator('#ssEwFrameShear').isChecked());
  const shearMode='timoshenko-consistent-v1';
  await choice.selectOption(shearMode);
  assert.equal(await fetchModel(),initial,'selecting a draft must not edit the model');
  await page.locator('#ssEwApplyFrame').click();
  assert.equal(await choice.inputValue(),shearMode);
  const shearInput=await fetchModel();
  assert.notEqual(shearInput,initial);
  assert.ok(await page.evaluate(()=>!window.SStructuresEngine.getLastResult()));
  assert.ok(await page.evaluate(()=>!window.SStructuresAgent.getElasticContext({limit:25}).sources.some(s=>s.available)));
  await screenshot('shear-selection');
  await page.locator('#ssEwClose').click();
  const shearSource=await page.evaluate(async()=>{
    const e=window.SStructuresEngine;
    const job=e.startAnalysisRun({caseId:'A-DIRECT-X',computeTarget:'cpu'});
    const record=await e.getProductAnalysisService().wait(job.id);
    const source=window.SStructuresAgent.getElasticContext({limit:25}).sources.find(
      s=>s.caseId==='A-DIRECT-X'&&s.method==='direct'&&s.comboId==='MAX-EX-P');
    return source || {error:record?.reason||record?.status};
  });
  assert.ok(shearSource?.available,JSON.stringify(shearSource));
  await trigger.click();
  await desk('#source').selectOption(shearSource.sourceId);
  const shearDirect=await verifyReport('shear-direct',{method:'direct',comboId:'MAX-EX-P'});
  assert.ok(legacyDirect.summary.warnings.includes('TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED'));
  assert.equal(shearDirect.summary.warnings.includes('TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED'),false);
  assert.equal(shearDirect.summary.direct.elasticGeometricStiffness,shearMode);
  assert.equal(shearDirect.summary.direct.timoshenkoConsistentCount,39);
  assert.notEqual(shearDirect.summary.maximum.magnitude,legacyDirect.summary.maximum.magnitude);
  assert.match(fs.readFileSync(file('shear-direct.html'),'utf8'),/전단변형 일관식/);
  await desk('#close').click();
  await advanced();
  assert.equal(await choice.inputValue(),shearMode);
  await choice.selectOption('standard');
  await page.locator('#ssEwApplyFrame').click();
  assert.equal(await fetchModel(),initial);
  assert.ok(await page.evaluate(()=>!window.SStructuresAgent.getElasticContext({limit:25}).sources.some(s=>s.available&&s.method==='direct')));
  await page.locator('#ssEwClose').click();
  assert.deepEqual(errors,[]);
  const observations={version:2,browser:browser.version(),fixture:RECONSTRUCTION,modelInputHash:initial,shearInput,
    reports,assets:[...new Set(requests)],errors};
  fs.writeFileSync(file('observations.json'),JSON.stringify(observations,null,2)+'\n');
  console.log('PASS',browser.version(),reports.length,'local reports, responsive viewport, invalid time grid, stale input');
} catch (error) {
  console.error(error.message.slice(0,430),error.stack?.split('\n').filter(l=>l.includes('verify-browser.mjs')).slice(-2),errors.slice(0,3));
  if(page)await screenshot('error').catch(()=>{});
  process.exitCode=1;
} finally {
  await close();
}
