// Playwright, fresh browser profile. Run against the static development preview.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.argv[2] || 'http://127.0.0.1:5173/index.html');
  await page.waitForFunction(() => document.documentElement.dataset.uiStartup === 'ready');
  const [x,y] = await page.evaluate(() => {
    window.changes = [];
    for (const type of ['selectionChanged','modelChanged']) window.addEventListener(type, e => changes.push(e.detail));
    const runtime = window.SStructuresNativeRuntime;
    const model = runtime.model();
    const member = model.members.find(row => row.id === 'e13');
    const [a,b] = [member.n1,member.n2].map(id => model.nodes.find(row => row.id === id));
    const [x,y] = runtime.getViewport().project(['x','y','z'].map(key => (a[key]+b[key])/2));
    const box = document.getElementById('cv').getBoundingClientRect();
    return [box.x+x,box.y+y];
  });
  const camera = () => page.evaluate(() => SStructuresNativeRuntime.getViewport().camera);
  const pose = await camera();
  const card = () => page.evaluate(() => ({
    item: SStructuresAgent.getSelection().items[0]?.id,
    viewer: SStructuresAgent.getViewerState().selection?.id,
    agent: SStructuresAgent.getSnapshot().agent.selection.id,
    result: SStructuresEngine.getResultSelection().selectedEntity?.id,
    detail: document.getElementById('propResult')?.dataset.memberId,
    title: document.querySelector('#propPanel h3')?.textContent.split(' ')[1],
    section: document.querySelector('#propPanel select[onchange*=secId]')?.value,
  }));
  const expectCard = async (id, section='h300') => assert.deepEqual(await card(),
    {item:id,viewer:id,agent:id,result:id,detail:id,title:id,section});
  const command = (action, input) => page.evaluate(([name, args]) => {
    SStructuresAgent.execute(name,args);
  }, [action, input]);
  await page.mouse.click(x,y);
  await expectCard('e13');
  assert.equal(await page.evaluate(() => changes.at(-1).source),'viewer');
  await command('selectEntity',{type:'member',id:'e15'});
  await expectCard('e15');
  await command('nativeSelectMember',{memberId:'e12'});
  await expectCard('e12');
  await command('focusEntity',{type:'member',id:'e16'});
  await expectCard('e16');
  assert.deepEqual(await camera(),pose);
  await command('selectByIds',{ids:['e13','e15'],source:'integration',requestId:'multi'});
  assert.deepEqual(await page.evaluate(() => [changes.at(-1).requestId, ...ST.multi.members]),['multi','e13','e15']);
  await command('clearSelection');
  assert.ok(await page.locator('#propPanel').isHidden());
  await page.mouse.click(x,y);
  await expectCard('e13');
  const comparison = await page.evaluate(() => {
    const a = SStructuresAgent;
    const selector = document.getElementById('comboSel');
    const canvas = document.getElementById('cv');
    // Repeated getImageData on the native canvas can switch Chromium from
    // accelerated to software drawing mid-comparison. Read an isolated copy.
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d',{willReadFrequently:true});
    const pixels = () => {
      ctx.clearRect(0,0,copy.width,copy.height);
      ctx.drawImage(canvas,0,0);
      return ctx.getImageData(0,0,copy.width,copy.height).data;
    };
    function difference(a,b) {
      let count = 0, peak = 0;
      for (let i=0;i<a.length;i+=4) {
        const delta = Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),
          Math.abs(a[i+2]-b[i+2]),Math.abs(a[i+3]-b[i+3]));
        if (delta) { count++; peak = Math.max(peak,delta); }
      }
      return {count,peak};
    }
    // Edge can round a few antialiased edge pixels by one color level.
    // A switch to a different load case must have a much larger effect.
    const equivalent = ({count,peak}) => count <= 8 && peak <= 1;
    const set = comboId => a.execute('setNativeCombo',{comboId}).nativeControlResult;
    const cases = ['KDS22-ST-01','ENV','SLS1'];
    const data = cases.map(comboId => {
      const result = set(comboId);
      const image = pixels();
      const native = SStructuresNativeRuntime.displayedResult();
      const shown = a.getDisplayedResult();
      const visual = a.getResultVisuals();
      const force = visual.members.find(m => m.id === 'e13').maxForces.mz;
      const reaction = visual.reactions.find(n => n.nodeId === 'e1').force[2];
      const title = document.getElementById('propResult').innerText.split('\n')[0];
      set(comboId === 'SLS1' ? cases[0] : 'SLS1');
      const other = difference(pixels(),image);
      selector.value = comboId;
      selector.dispatchEvent(new Event('change',{bubbles:true}));
      const manual = difference(pixels(),image);
      if (!equivalent(manual)) throw new Error(comboId + ' manual rendering differs ' + JSON.stringify(manual));
      return [
        result.comboId, selector.value, title.includes(comboId),
        shown.resultId, visual.resultId, shown.inputHash === result.inputHash,
        force === native.memberResults.e13.Mzmax, reaction === native.reactions.e1.rz,
        other.count > 100 && other.peak > 30,
      ];
    });
    const previous = pixels();
    const rejected = [];
    for (const id of ['missing','ENV']) {
      if (id === 'ENV') selector.addEventListener('change',e => e.preventDefault(),{once:true});
      try { set(id); } catch (error) { rejected.push(error.code); }
    }
    return {data,rejected,unchanged:equivalent(difference(pixels(),previous)) && selector.value === 'SLS1'};
  });
  assert.deepEqual(comparison.data,['KDS22-ST-01','ENV','SLS1'].map(id => {
    const resultId = id === 'ENV' ? 'ENVELOPE' : id;
    return [id,id,true,resultId,resultId,true,true,true,true];
  }));
  assert.deepEqual(comparison.rejected,['COMBINATION_NOT_FOUND','COMBINATION_CHANGE_CANCELLED']);
  assert.ok(comparison.unchanged);
  const summary = () => page.evaluate(() => {
    const a = SStructuresAgent, display = a.getDisplayedResult();
    const results = a.getResults();
    const current = results.byCombo.SLS1.memberResults.e13;
    return [display.comboId, results.model.members.find(member => member.id === 'e13').secId, current.Mzmax, current.dmaxM];
  });
  const before = await summary();
  const change = undo => page.evaluate(undo => {
    const a = SStructuresAgent;
    const requestId = 'review-h200';
    const receipt = undo ? a.undoDesignInputChanges({expectedRequestId:requestId}) :
      a.applyDesignInputChanges(a.previewDesignInputChanges({requestId,units:a.getModel().units,
        commands:[{type:'member-assignment',memberIds:['e13'],secId:'h200'}]}));
    let code;
    a.getSnapshot();
    try { a.getResults(); } catch (error) { code = error.code; }
    return [receipt.ok,receipt.notificationWarning,code,a.getDisplayedResult(),changes.at(-1).affectedMemberIds,
      changes.at(-1).inputHash === a.getWorkflowInputIdentity().inputHash];
  },undo);
  for (const undo of [false,true]) {
    assert.deepEqual(await change(undo),[true,undefined,'RESULT_REQUIRED',null,['e13'],true]);
    const section = undo ? 'h300' : 'h200';
    await expectCard('e13',section);
    await command('runAnalysis');
    await expectCard('e13',section);
    const after = await summary();
    assert.equal(after[1],section);
    if (undo) assert.deepEqual(after,before);
    else {
      assert.equal(after[0],'SLS1');
      assert.notEqual(after[2],before[2]);
      assert.notEqual(after[3],before[3]);
    }
  }
  const runId = await page.evaluate(async () => {
    const a = SStructuresAgent;
    a.addAnalysisCase({id:'static-1',kind:'static',settings:{comboId:'SLS1',pDeltaMethod:'off'}});
    const run = await a.runElasticWorkflow({plan:a.planElasticWorkflow({caseIds:['static-1']}),requestId:'solve'});
    if (!run.ok) throw new Error(run.code);
    SStructuresElasticResultPopup.openForCase('static-1','forces');
    return run.steps[0].analysisRunId;
  });
  const bad = await page.evaluate(() => SStructuresElasticResultPopup.selectMember('No-such-member'));
  assert.equal(bad.code,'MEMBER_NOT_FOUND');
  assert.equal(bad.selectedMemberId,null);
  assert.equal(bad.displayedMemberId,null);
  assert.equal(await page.locator('#ssElasticMemberForceSvg').count(),0);
  await page.evaluate(() => SStructuresElasticResultPopup.selectMember('e15'));
  await expectCard('e15');
  assert.equal(await page.locator('#ssElasticMemberForceSvg').count(),1);
  const replacement = await page.evaluate(analysisRunId => {
    const a = SStructuresAgent, old = a.getSelection();
    const query = {analysisRunId,comboId:'SLS1',memberId:'e15',limit:1};
    const found = a.getMemberForces(query).ok;
    a.setModel(a.getModel());
    return [found, a.getMemberForces(query).ok, old.modelId !== a.getSelection().modelId, a.getSelection().items,
      SStructuresElasticResultPopup.getState().selectedMemberId];
  },runId);
  assert.deepEqual(replacement,[true,false,true,[],null]);
  const rerun = await page.evaluate(async oldRun => {
    const a = SStructuresAgent;
    a.updateAnalysisCase('static-1',{settings:{comboId:'SLS1',pDeltaMethod:'direct'}});
    const run = await a.runElasticWorkflow({plan:a.planElasticWorkflow({caseIds:['static-1']}),requestId:'solve'});
    if (!run.ok) throw new Error(run.code);
    SStructuresElasticResultPopup.openForCase('static-1','forces');
    a.selectByIds({kind:'frame',ids:['e13']});
    const shown = a.execute('setNativeCombo',{comboId:'SLS1'}).nativeControlResult;
    const sample = a.getMemberForces({...shown,memberId:'e13',limit:1});
    const envelope = a.execute('setNativeCombo',{comboId:'ENV'}).nativeControlResult;
    return [shown.analysisRunId !== oldRun,shown.analysisRunId === run.steps[0].analysisRunId,
      shown.resultId,sample.ok,sample.method,sample.designTransferAllowed,envelope.resultId,envelope.referenceOnly];
  },runId);
  assert.deepEqual(rerun,[true,true,'PDELTA:SLS1',true,'direct',false,'PDELTA_ENVELOPE',true]);
  // An ordinary click inside a single projected panel resolves its typed ID.
  // Overlapping panels require an explicit choice, even when their IDs match.
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.uiStartup === 'ready');
  const panelPoint = async collections => page.evaluate(names => {
    const a = SStructuresAgent, next = a.getModel();
    for (const name of names) next[name] = [{id:'same-panel',nodeIds:['e1','e3','e4','e2']}];
    a.setModel(next);
    const [x,y] = SStructuresNativeRuntime.getViewport().project([3,0,1.5]);
    const box = document.getElementById('cv').getBoundingClientRect();
    return [box.x+x,box.y+y];
  },collections);
  const selectedItems = () => page.evaluate(() => SStructuresAgent.getSelection().items);
  await page.mouse.click(...await panelPoint(['walls']));
  assert.deepEqual(await selectedItems(),[{kind:'wall',id:'same-panel'}]);
  await page.mouse.click(...await panelPoint(['walls','plates']));
  assert.deepEqual(await selectedItems(),[]);
  await command('selectByIds',{kind:'plate',ids:['same-panel']});
  assert.deepEqual(await selectedItems(),[{kind:'plate',id:'same-panel'}]);
  const canvasBox = await page.locator('#cv').boundingBox();
  await page.mouse.click(canvasBox.x+35,canvasBox.y+70);
  assert.deepEqual(await selectedItems(),[]);
  assert.deepEqual(errors,[]);
  console.log('PASS real click, selection, h300/h200/undo, popup, document replacement and typed panels');
} finally { await browser.close(); }
