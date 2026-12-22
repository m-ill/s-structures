// Exercise the real editor with an initially disconnected pair of columns.
// The only test setup call replaces the isolated tab's model. All edits go
// through the same preview, validation and apply controls as the user.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createModel } from '../../src/core/model.js';
import { browserSession } from './browser-session.mjs';

function frame() {
  const model = createModel();
  model.nodes = [-2, 2].flatMap((x, i) => [
    { id: `B${i}`, x, y: 0, z: 0, support: 'fixed' },
    { id: `T${i}`, x, y: 0, z: 4 },
  ]);
  model.members = [0, 1].map(i => ({ id: `C${i}`, n1: `B${i}`, n2: `T${i}`, type: 'frame', matId: 'steel', secId: 'rcsq400' }));
  model.loadCases = [{ id: 'D', name: 'Dead', type: 'dead' }, { id: 'W', name: 'Wind', type: 'wind' }];
  model.loadCombinations = [{ id: 'DW', name: 'DW', type: 'strength', factors: { D: 1, W: 1 } }];
  model.loads = [{ id:'H',type:'nodal',node:'T0',case:'W',P:20,dir:'+x' }];
  model.diaphragms = [];
  model.analysisCases = [{id:'COLUMN',kind:'static',name:'Two columns',settings:{comboId:'DW',pDeltaMethod:'off'}}];
  model.analysisSettings.includeSelfWeight = false;
  model.analysisSettings.shearDeformation = false;
  model.analysisSettings.includeShearDeformation = false;
  return model;
}

const {open,browser,file,errors,close} = await browserSession();
const runs = [];
let p;
try {
  for (const [width,height] of [[1366,768],[390,844]]) {
    p=await open({width,height});
    p.setDefaultTimeout(8100);
    await p.waitForFunction(()=>SStructuresAgent?.getElasticContext?.().sources.length);
    await p.evaluate(m=>{ SStructuresAgent.setModel(m); },frame());
    await p.waitForFunction(()=>SStructuresAgent.getElasticContext().sources.some(x=>x.comboId==='DW'));
    const byId = name => p.getByTestId('p13-'+name);
    const model = () => p.evaluate(()=>SStructuresAgent.getModel());
    const openWorkbench = async () => {
      if (await byId('workspace-open').isVisible()) await byId('workspace-open').click();
      else {
        await p.keyboard.press('Control+k');
        await p.getByRole('combobox',{name:'도구 검색'}).fill('실무 워크벤치');
        await p.keyboard.press('Enter');
      }
      await byId('nav-model').click();
      await byId('model-surface-practical-editors').click();
    };
    const master=p.locator('#p13DiaphragmMaster'), slaves=p.locator('#p13DiaphragmSlaves');
    await openWorkbench();
    await p.locator('#p13DiaphragmId').fill('ROOF');
    await master.fill('T0');
    await slaves.fill('');
    await byId('diaphragm-preview').click();
    assert.ok(await byId('editor-apply').isDisabled());
    assert.deepEqual((await model()).diaphragms,[]);
    assert.equal(await master.inputValue(),'T0');
    await slaves.fill('T1');
    await byId('diaphragm-preview').click();
    assert.ok(await byId('editor-apply').isEnabled());
    await slaves.fill('T0');
    assert.equal(await byId('editor-apply').count(),0);
    await slaves.fill('T1');
    await byId('diaphragm-preview').click();
    await byId('editor-apply').scrollIntoViewIfNeeded();
    await p.screenshot({path:file('preview-'+width+'.png')});
    await byId('editor-apply').click();
    const updated=await model();
    assert.equal(updated.diaphragms.length,1);
    const group=updated.diaphragms[0];
    assert.equal(group.id,'ROOF');
    assert.equal(group.masterNodeId,'T0');
    assert.deepEqual(group.nodeIds,['T1']);
    const snapshot = await p.evaluate(()=>{
      const result=window.SStructuresEngine.getLastResult();
      return {hot:result?.ok,cases:result?.byCombo&&Object.keys(result.byCombo),sources:SStructuresAgent.getElasticContext().sources.map(s=>[s.caseId,s.comboId,s.method])}
    });
    assert.deepEqual(snapshot.sources,[]);
    assert.ok(!snapshot.hot);
    await byId('run-selected').click();
    await p.waitForFunction(()=>SStructuresAgent.getElasticContext().sources.some(s=>s.comboId==='DW'),null,{timeout:18500});
    const solved=await p.evaluate(()=>{
      const row=window.__SStructuresAnalysisResults?.COLUMN?.payload?.byCombo?.DW;
      const ctx=SStructuresAgent.getElasticContext();
      return {sources:ctx.sources.map(s=>[s.caseId,s.comboId,s.method]),disp:row?.disp,reactions:row?.reactions,
        resultKeys:Object.keys(window.__SStructuresAnalysisResults||{}),info:ctx.modelInputHash};
    });
    assert.deepEqual(solved.sources,[['COLUMN','DW','off']]);
    const delta = 20 * 4**3 / (6 * 205000000 * (0.4**4/12));
    for (const i of [0,1]) {
      assert.ok(Math.abs(solved.disp['T'+i][0]-delta)<1e-11);
      assert.ok(Math.abs(solved.reactions['B'+i].rx + 10)<1e-9);
      assert.ok(Math.abs(solved.reactions['B'+i].rmy + 40)<1e-9);
    }
    console.log('Verified',width,'px, both columns',solved.disp.T0[0],'m');
    await byId('nav-model').click();
    await byId('model-surface-practical-editors').click();
    await byId('editor-undo').click();
    assert.deepEqual((await model()).diaphragms,[]);
    assert.deepEqual(await p.evaluate(()=>SStructuresAgent.getElasticContext().sources),[]);
    await byId('workspace-close').click();
    runs.push({width,height,snapshot,solved});
    await p.close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',browser.version(),runs.length);
} catch(e) {
  if (p && !p.isClosed()) {
    await p.screenshot({path:file('failure.png')}).catch(()=>{});
    console.log('last', (await p.locator('body').innerText()).slice(-410));
  }
  throw e;
} finally {
  fs.writeFileSync(file('verification.json'),JSON.stringify({browser:browser.version(),runs,errors},null,2)+'\n');
  await close();
}
