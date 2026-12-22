import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {browserSession} from './browser-session.mjs';
import {reconstructionBook} from '../p21/browser-pilot-input.mjs';

// The normal S-Structures server and an isolated browser profile. No remote
// model, assistant invocation or download is required.
const {browser,open,close,file,errors} = await browserSession();
const model = reconstructionBook().pages[0].model;
const observations = {browser:browser.version(),screens:[],errors};
const settle = page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const control = '#ssInputLoadCase';

// Interpose only for this synchronous observation. Capture actual label and
// arrow commands separately from member checks, reactions and other text.
function measure(capture=false) {
  const names = ['drawModel3D','drawLoad3D','label','arrowPx'];
  const original = Object.fromEntries(names.map(name=>[name,window[name]]));
  const frames=[];
  let load, frame;
  window.drawModel3D=function(){
    frame={arrows:0,values:[],other:[]};
    frames.push(frame);
    return original.drawModel3D.apply(this,arguments);
  };
  window.drawLoad3D=function(record){
    load=record;
    try {return original.drawLoad3D.apply(this,arguments);}
    finally {load=null;}
  };
  window.label=function(x,y,text) {
    if (load) frame.values.push(load.id);
    else frame.other.push(text);
    return original.label.apply(this,arguments);
  };
  window.arrowPx=function(){
    if (load) frame.arrows++;
    return original.arrowPx.apply(this,arguments);
  };
  try { if (capture) window.captureJpeg(); else window.draw(); }
  finally { Object.assign(window,original); }
  return frames;
}
function state() {
  const runtime = window.SStructuresNativeRuntime;
  return {
    model:JSON.stringify(runtime.model()), display:window.buildBookData(false).display,
    combo:runtime.activeComboId(),result:JSON.stringify(runtime.displayedResult()),
    camera:runtime.getViewport().camera,selection:window.SStructuresAgent.getSelection().items,
    undo:ST.undoStack.length,redo:ST.redoStack.length,revision:window.__SStructuresResultRevision,
  };
}
function pickPoint() {
  const cv=document.querySelector('#cv').getBoundingClientRect();
  const viewport=window.SStructuresNativeRuntime.getViewport();
  for (const record of window.model().loads) {
    if (record.case!=='D' || record.type!=='nodal') continue;
    const point=viewport.project(window.loadAnchor3(record));
    if (!point) continue;
    for (let dy=18;dy<38;dy++) {
      const [x,y]=[point[0],point[1]-dy];
      if (window.loadAtScreen(x,y)?.id===record.id && !window.nodeAtScreen(x,y)) {
        return {x:x+cv.x,y:y+cv.y,id:record.id};
      }
    }
  }
}
async function desktop(page) {
  const select=page.locator(control), reset=page.locator('#ssResetInputLoadCase');
  const before=await page.evaluate(state);
  const [base]=await page.evaluate(measure);
  assert.equal(base.values.length,138);
  assert.ok(base.arrows>138);
  const counts = {};
  for (const {id} of model.loadCases) {
    await select.selectOption('case:'+id);
    const [current] = await page.evaluate(measure);
    const ids=model.loads.filter(load=>load.case===id).map(load=>load.id);
    assert.deepEqual(current.values,ids);
    assert.deepEqual(current.other,base.other);
    assert.equal(current.arrows,base.arrows);
    counts[id]=ids.length;
  }
  observations.counts=counts;
  await select.selectOption('none');
  const [none] = await page.evaluate(measure);
  assert.deepEqual(none.values,[]);
  assert.equal(none.arrows,base.arrows);
  assert.deepEqual(none.other,base.other);
  await reset.click();
  assert.deepEqual(await page.evaluate(measure),[base]);
  assert.deepEqual(await page.evaluate(state),before);
  await select.selectOption('case:EX');
  const captured = await page.evaluate(measure,true);
  assert.equal(captured[0].values.length,138);
  assert.equal(captured.at(-1).values.length,18);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  assert.equal((await page.evaluate(measure))[0].values.length,138);
  await page.emulateMedia({media:'print'});
  assert.equal(await select.isVisible(),false);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await settle(page);
  assert.equal((await page.evaluate(measure))[0].values.length,18);
  assert.equal(await select.inputValue(),'case:EX');

  const point=await page.evaluate(pickPoint);
  assert.ok(point,'visible D load must be pickable');
  await page.mouse.click(point.x,point.y);
  const edit=page.locator('#ssLoadEditCase');
  await edit.waitFor({state:'visible',timeout:5000});
  assert.ok((await edit.textContent()).includes('D / '+point.id));
  assert.match(await edit.textContent(),/표시 대상 밖/);
  const selected=await page.evaluate(state);
  assert.deepEqual(selected.selection,[{kind:'load',id:point.id}]);
  await page.screenshot({path:file('actual-load-selection.png')});
  await select.selectOption('case:D');
  assert.doesNotMatch(await edit.textContent(),/표시 대상 밖/);
  assert.deepEqual(await page.evaluate(state),selected);
  await reset.click();
  assert.deepEqual(await page.evaluate(state),selected);

  await page.evaluate(()=>window.SStructuresNativeRuntime.setSelection(null,null));
  await select.selectOption('case:L');
  await page.evaluate(()=>window.SStructuresViewerLayers.setModelOnlyMode({enabled:true}));
  await settle(page);
  assert.match(await page.locator('#ssModelOnlyBar output').getAttribute('data-ss-input-values'),/하중값 L/);
  assert.equal((await page.evaluate(measure))[0].values.length,6);
  await page.evaluate(()=>window.SStructuresViewerLayers.setModelOnlyMode({enabled:false}));
  for(const mode of ['elastic','nonlinear','memo','modeling']) {
    await page.locator('[data-ss-mode="'+mode+'"]').click();
    await settle(page);
    assert.equal(await select.inputValue(),'case:L');
    assert.equal((await page.evaluate(measure))[0].values.length,6);
    if(mode==='elastic') {
      const combo=page.locator('#comboSel');
      const previous=await combo.inputValue();
      const next=await combo.evaluate(node=>[...node.options].find(row=>!row.disabled && row.value!==node.value)?.value);
      assert.ok(next);
      await combo.selectOption(next);
      await settle(page);
      assert.equal(await combo.inputValue(),next);
      assert.equal(await select.inputValue(),'case:L');
      assert.equal((await page.evaluate(measure))[0].values.length,6);
      await combo.selectOption(previous);
    }
  }
  await page.evaluate(()=>document.querySelector('[data-res=val]').click());
  assert.equal(await page.locator('#ssLoadDisplayDetail').textContent(),'수치 꺼짐');
  assert.equal((await page.evaluate(measure))[0].values.length,0);
  await page.evaluate(()=>document.querySelector('[data-res=val]').click());
  assert.equal((await page.evaluate(measure))[0].values.length,6);

  // Replacing the model can preserve the JS object and the project name.
  await page.evaluate(m=>{window.SStructuresAgent.setModel(m);},model);
  assert.equal(await select.inputValue(),'');
  await select.selectOption('case:L');
  await page.locator('#newPage').click();
  assert.equal(await select.inputValue(),'');
  await page.locator('#prevPage').click();
  await select.selectOption('case:EY');
  const pages = await page.evaluate(()=>{
    const download=window.downloadPdf;
    let size=0;
    window.downloadPdf=blob=>{size=blob.size;};
    try {document.getElementById('mExportPdfAll').click();}
    finally {window.downloadPdf=download;}
    return {page:ST.cur,pages:ST.pages.length,size};
  });
  assert.ok(pages.size>0 && pages.pages===2 && pages.page===0);
  assert.equal(await select.inputValue(),'case:EY');
  assert.equal((await page.evaluate(measure))[0].values.length,18);
  const duplicate=structuredClone(model);
  const q=duplicate.loads.find(load=>load.type==='udl');
  duplicate.loads=[{...q,id:'A',case:'D'},{...q,id:'B',case:'L'}];
  await page.evaluate(m=>{window.SStructuresAgent.setModel(m);},duplicate);
  await select.selectOption('case:L');
  assert.deepEqual((await page.evaluate(measure))[0].values,['B']);
}

try {
  for (const [width,height] of [[1440,960],[844,390],[390,844],[320,568]]) {
    const page=await open({width,height});
    await page.evaluate(m=>{window.SStructuresAgent.setModel(m);},model);
    await settle(page);
    const select=page.locator(control);
    assert.equal(await select.count(),1);
    assert.equal(await select.inputValue(),'');
    if(width===1440) await desktop(page);
    else {
      await page.locator('[data-ss-mode="elastic"]').click();
      await settle(page);
      await select.selectOption('case:EY');
      assert.equal((await page.evaluate(measure))[0].values.length,18);
      await select.scrollIntoViewIfNeeded();
      const bounds=await select.boundingBox();
      assert.ok(bounds && bounds.width>68 && bounds.x>=0 && bounds.x+bounds.width<=width+1);
      const cv=await page.locator('#cv').boundingBox();
      assert.ok(cv.height>=100 && bounds.y+bounds.height<cv.y);
      if (width===844) assert.ok(cv.height>=174);
      await page.screenshot({path:file('load-values-'+width+'.png')});
      await select.selectOption('');
      assert.equal((await page.evaluate(measure))[0].values.length,138);
    }
    observations.screens.push({width,height});
    await page.close();
  }
  assert.deepEqual(errors,[]);
  observations.passed=true;
  console.log('PASS load values, native picks, results, print, model reset and responsive layout',observations);
} finally {
  writeFileSync(file('observations.json'),JSON.stringify(observations,null,2));
  await close();
}
