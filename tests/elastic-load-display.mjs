import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inputLoadOptions,drawInputLoad,installInputLoadDisplay} from '../src/ui/indexLoadDisplay.js';
import {arrangeDrawingLabels} from '../src/ui/indexDrawingLabels.js';
import {describeLoadInput} from '../src/ui/indexLoadList.js';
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

test('screen layout preserves result labels and accounts for every input on a crowded drawing',()=>{
  const fixed={x:60,y:45,w:38,text:'1.42 NG'};
  const result={x:60,y:45,w:55,text:'δ 0.29mm'};
  const rows=[...Array.from({length:50},(_,i)=>({...fixed,w:66,text:i+' kN',loadId:'P'+i})),fixed,result];
  const before=structuredClone(rows);
  const layout=arrangeDrawingLabels(rows,320,130);
  const {placed,omitted}=layout;
  assert.ok(omitted.length>0 && omitted.length<50);
  assert.ok(omitted.every(r=>r.loadId));
  assert.deepEqual(placed.filter(p=>!p.row.loadId).map(p=>p.row),[fixed,result]);
  assert.deepEqual(new Set([...placed.map(p=>p.row),...omitted]),new Set(rows));
  assert.equal(placed.length+omitted.length,rows.length);
  for(const [i,p] of placed.entries()){
    assert.ok(p.x>=2 && p.y>=10 && p.x+p.w+2<=320 && p.y+3<=130);
    for(const q of placed.slice(0,i))assert.ok(Math.abs(p.y-q.y)>=13 || p.x+p.w+4<=q.x || q.x+q.w+4<=p.x);
  }
  assert.deepEqual(rows,before,'drawing must not rewrite the label anchors or values');
  assert.deepEqual(arrangeDrawingLabels(rows,320,130),layout);
  const saturated=arrangeDrawingLabels(Array.from({length:15},()=>({...fixed})),82,40);
  assert.equal(saturated.placed.length,15,'never hide a result or failed check');
});

test('load list preserves raw units, zero, sign, displayed precision and missing fields',()=>{
  const cases=[
    [{type:'nodal',node:'N',dir:'-z',P:0},'0 kN'],
    [{type:'point',P:-7,t:0.6},'-7 kN'],
    [{type:'nmoment',M:-0.125},'-0.125 kN·m'],
    [{type:'mmoment',M:6,at:0.5},'6 kN·m'],
    [{type:'udl',w:2},'2 kN/m'],
    [{type:'udl-partial',w:1,from:0,to:0.9},'1 kN/m'],
    [{type:'trapezoid',w1:0,w2:9},'0 kN/m → 9 kN/m'],
    [{type:'temperature',dT:-20},'-20 °C'],
    [{type:'tgradient',dTtop:-3,dTbot:2,h:0.32},'상부 -3 °C · 하부 2 °C'],
    [{type:'pressure',q:3},'q 3 kN/m²'],
    [{type:'shellPressure',pressure:-7},'pressure -7 kN/m²'],
    [{type:'nodal',P:null},'미입력·확인 필요'],
    [{type:'point',P:''},'미입력·확인 필요'],
  ];
  for(const [row,value] of cases)assert.equal(describeLoadInput(row).amount,value);
  assert.match(describeLoadInput(cases[0][0]).where,/절점 N · -z/);
  const load=Object.freeze({type:'nodal',P:6.912000000000002});
  assert.equal(describeLoadInput(load).amount,'6.912 kN');
  assert.equal(describeLoadInput(load,true).amount,String(load.P)+' kN');
});
