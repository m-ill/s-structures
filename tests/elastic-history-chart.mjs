import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMultiSeriesLineChart } from '../src/ui/resultCharts.js';

function plot(points,index) {
  return buildMultiSeriesLineChart([{label:'상대응답',points}],{
    id:'history',signedY:true,selectedIndex:index,xLabel:'시간 (s)',yLabel:'m/s^2',height:198,
  });
}
const coordinates=chart=>chart.svg.match(/<polyline points="([^"]+)"/)[1].split(' ');
test('the time cursor and numeric axes preserve a short signed trace and a zero-only trace',()=>{
  const points=[{x:0,y:0},{x:.01,y:2},{x:.02,y:-1}];
  for(const i of [0,1,2]){
    const chart=plot(points,i);
    assert.equal(chart.plottedPointCount,3);
    assert.equal(chart.pointCount,3);
    assert.match(chart.svg,/data-time-scale="true"/);
    assert.match(chart.svg,/m\/s²/);
    assert.ok(chart.svg.includes('data-time-cursor="'+i+'"'));
    assert.ok(chart.svg.includes('선택 시각 '+points[i].x+' s · '+points[i].y));
  }
  for(const y of [0,-1e-12,9e15]){
    const chart=plot(points.map(p=>({...p,y})),1);
    assert.doesNotMatch(chart.svg,/Infinity|NaN|undefined/);
  }
});
test('a 20,000-step plot retains both extrema in one bin, the selected non-peak and both endpoints',()=>{
  const points=Array.from({length:20000},(_,i)=>({x:i*.001,y:0}));
  points[10001].y=8;
  points[10002].y=-8;
  points[10003].y=3.5;
  const chart=plot(points,10003);
  assert.ok(chart.plottedPointCount<760);
  assert.equal(chart.pointCount,points.length);
  assert.ok(chart.svg.length<25000);
  const trace=coordinates(chart);
  assert.equal(trace.length,chart.plottedPointCount);
  assert.deepEqual([trace[0],trace.at(-1)],['60.0,89.0','426.0,89.0']);
  const high=trace.findIndex(v=>v.endsWith(',22.0'));
  const low=trace.findIndex(v=>v.endsWith(',156.0'));
  const cursor=trace.findIndex(v=>v.endsWith(',59.7'));
  assert.ok(high>0 && high<low && low<cursor);
  assert.ok(chart.svg.includes('data-time-cursor="10003"'));
  assert.match(chart.svg,/선택 시각 10\.003 s · 3\.5/);
});
