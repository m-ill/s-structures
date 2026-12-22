import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inputLoadOptions,drawInputLoad,installInputLoadDisplay} from '../src/ui/indexLoadDisplay.js';
import {reconstructionBook} from '../tools/p21/browser-pilot-input.mjs';

test('input cases count the original records and never use factored combinations',()=>{
  const model = reconstructionBook().pages[0].model;
  const before = structuredClone(model);
  assert.deepEqual(inputLoadOptions(model).map(({key,count})=>[key,count]),[
    ['',138],['case:D',57],['case:L',6],['case:S',3],['case:EX',18],
    ['case:EY',18],['case:WX',18],['case:WY',18],['none',undefined],
  ]);
  assert.deepEqual(model,before);
  assert.equal(installInputLoadDisplay({}),undefined);
});

test('orphan, unassigned and reserved IDs remain distinct and empty cases are explicit',()=>{
  const model = {
    loadCases:[{id:'none'},{id:'__proto__'},{id:'none'},{id:'empty'}],
    loads:[{case:'none'},{case:'__proto__'},{case:'missing'},{},{case:null}],
  };
  assert.deepEqual(inputLoadOptions(model).map(row=>[row.key,row.count]),[
    ['',5],['case:none',1],['case:__proto__',1],['case:empty',0],['case:missing',1],
    ['unassigned',2],['none',undefined],
  ]);
  assert.equal(inputLoadOptions(null)[0].count,0);
});

test('the filter preserves arrows, handle owner, call arguments and label de-duplication',()=>{
  const D=Object.freeze({case:'D',type:'udl',member:'M',w:5});
  const L=Object.freeze({...D,case:'L'});
  const owner = {}, show = {val:true,react:true}, seen = new Set(), arrows=[], labels=[];
  function draw(load,marker) {
    assert.equal(this,owner);
    assert.equal(marker,42);
    arrows.push(load);
    const key=load.member+':'+load.w;
    if (show.val && !seen.has(key)) {seen.add(key);labels.push(load);}
    return marker;
  }
  for (const filter of ['case:L','none','']) {
    seen.clear(); labels.length=arrows.length=0;
    for (const record of [D,L]) assert.equal(drawInputLoad(show,filter,draw,owner,[record,42]),42);
    assert.deepEqual(arrows,[D,L]);
    assert.deepEqual(labels,filter==='case:L'?[L]:filter?[]:[D]);
    assert.deepEqual(show,{val:true,react:true});
  }
});

test('an interrupted native draw restores the master visibility and respects a prior off state',()=>{
  const show={val:true};
  const draw=()=>{assert.equal(show.val,false);throw new Error('cancelled');};
  assert.throws(()=>drawInputLoad(show,'case:D',draw,null,[{case:'EX'}]),/cancelled/);
  assert.equal(show.val,true);
  show.val=false;
  assert.throws(()=>drawInputLoad(show,'case:D',draw,null,[{case:'D'}]),/cancelled/);
  assert.equal(show.val,false);
});
