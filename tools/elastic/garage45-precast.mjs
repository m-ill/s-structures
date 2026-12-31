// Independent, synthetic rectangular sections. No site drawings or field inputs.
import assert from 'node:assert/strict';
import {memberStrainAudit} from '../../src/design/rc/kdsStrain.js';
import {precastLoads,precastReview,precastCatalog,strandSensitivity} from '../../src/design/garage/precast.js';

const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-7*Math.max(1,Math.abs(y)),x+' vs '+y);
const base={id:'S',mark:'S',kind:'slab',method:'hollow',fc:40,castFc:32,fy:400,fys:400,largeFy:500,
 widthMm:1000,depthMm:320,pcDepthMm:240,plankMm:240,toppingMm:80,unitWeight:25,ecOffset:4,castOffset:4,
 pcArea:150000,pcY:120,pcI:960000000,webCount:5,webThicknessMm:40,flangeMm:42,
 strandCoverMm:35,strandTopCoverMm:30,coverMm:30,supportMm:400,seatMm:60,releaseRatio:.75,
 fpu:1860,fpy:1670,strands:[{count:5,face:'bottom',diameterMm:12.7,areaMm2:100}],
 jackingPct:70,initialLossPct:8,additionalLossPct:12,spanM:6.4,tributaryM:1,
 negativeBars:[{bar:13,spacingMm:200}],sustainedLivePct:40,frameLiveKPa:3.5,
 load:{topping:2,finish:1.25,soil:0,working:2,live:5},factors:{dead:1.2,soil:1.2,live:1.6}};
const src=structuredClone(base);
const out=precastReview(base);
assert.deepEqual(src,base);
assert.deepEqual(precastLoads(base),out.loads);
assert.equal(out.designTransferAllowed,false);
assert.ok(out.checks.length>10);
near(out.loads.selfKPa,3.75);
near(out.loads.frameLiveKNm,3.5);
near(out.loads.liveKNm,5);
near(out.loads.deadKPa,7);
near(out.loads.volumeM3,.15*6.12);
near(out.forces.prestress.pe,500*1860*.70*.80/1000);
const layers=precastReview({...base,strands:[{...base.strands[0],count:3,yMm:30},{...base.strands[0],count:2,yMm:60}]});
const sameForce=precastReview({...base,strandCoverMm:42});
near(layers.forces.prestress.bottomY,42);
near(layers.capacity.positiveKNm,sameForce.capacity.positiveKNm);
near(layers.capacity.erectionPositiveKNm,sameForce.capacity.erectionPositiveKNm);
assert.ok(layers.capacity.positiveKNm<out.capacity.positiveKNm);
assert.ok(layers.holds.some(x=>x.includes('좌표 가중 중심')));
near(out.forces.service.mCenter,12*6.12**2/8);
near(out.forces.ultimate.vSeat,(7*1.2+5*1.6)*3);
near(out.forces.ultimate.vCritical,(7*1.2+5*1.6)*(3-.16));
near(out.forces.erection.ultimate.mCenter,(5.75*1.2+2*1.6)*6.12**2/8);
near(out.forces.ultimate.mEdge,-(1.25*1.2+5*1.6)*6**2/24);
near(out.forces.deflection.components.live,5*5*6400**4/(384*out.loads.composite.ecMPa*out.loads.composite.Iz*1e12));
{
const drawing={...base,strandAlternative:{source:'layer sketch',strands:[
 {...base.strands[0],count:3,yMm:30},{...base.strands[0],count:2,yMm:60}]}};
const liveInput={spanM:6.4,deadKPa:7,liveKPa:5};
const extra=strandSensitivity(drawing,liveInput,(item,v,u)=>{
 u.stageStress=[1];v.checks.push({id:'stress',ratio:50,status:'NG'});
});
assert.equal(liveInput.stageStress,undefined);
near(extra.bottomY,42);
near(extra.positiveKNm,sameForce.capacity.positiveKNm);
assert.ok(extra.ng.includes('stress'));
assert.equal(extra.settingsConfirmed,false);
assert.equal(strandSensitivity(drawing,{}),undefined);
assert.equal(strandSensitivity(base,liveInput),undefined);
const wrong=structuredClone(drawing);
wrong.strandAlternative.strands[0].count++;
assert.equal(strandSensitivity(wrong,liveInput).status,'NOT_CHECKED');
const altTop={...base,strands:[...base.strands,{...base.strands[0],face:'top',count:1}],
 strandAlternative:{source:'top sketch',strandTopCoverMm:26}};
assert.equal(strandSensitivity(altTop,liveInput).strandTopCoverMm,26);
assert.equal(strandSensitivity({...base,strandAlternative:altTop.strandAlternative},liveInput).status,'NOT_CHECKED');
}
const changed=precastReview(base,{spanM:7,deadKPa:8,liveKPa:7,positiveKNm:1000,erectionShearKN:1000});
near(changed.loads.deadKNm,8);
near(changed.forces.service.mCenter,15*6.72**2/8);
assert.equal(changed.status,'NG');
assert.ok(changed.checks.some(x=>x.id==='erectShear'&&x.status==='NG'));
assert.equal(precastReview(base,{spanM:.1}).status,'NOT_CHECKED');
assert.equal(precastReview(base,{deadKPa:3,deadKNm:4}).status,'NOT_CHECKED');
assert.equal(precastReview(base,{shearKN:null}).status,'NOT_CHECKED');
assert.equal(precastReview({...base,initialLossPct:99}).status,'NOT_CHECKED');
assert.equal(precastReview({...base,webCount:0}).status,'NOT_CHECKED');
const printed=precastReview({...base,printed:{pe:[0,2,1],'fr.service.vSeat':[36,0,1]}});
assert.deepEqual(printed.capacity,out.capacity);
assert.deepEqual(printed.forces,out.forces);
assert.ok(printed.comparisons.some(x=>!x.match&&x.id==='pe'));
assert.ok(printed.comparisons.some(x=>x.match&&x.id==='fr.service.vSeat'));
const extra=precastReview({...base,extraShear:{legs:2,bar:10,spacingMm:160,fillMm:900}});
assert.equal(extra.capacity.shearKN,out.capacity.shearKN);
assert.ok(extra.checks.some(x=>x.id==='v0.supplement'&&x.status==='REVIEW'));

// A straight pretensioned product. Check an independent critical cut and
// keep the unreinforced worksheet value separate from the staged result.
const hollowDetail={normalWeight:true,uniformTop:true,bearingCompression:true,roughnessMm:6,bondStartMm:0};
const filled={legs:2,bar:13,spacingMm:100,fillMm:900,hookBar:13,grouted:true,cores:5,filled:2};
const spec={...base,hollowDetail,extraShear:filled};
const real=precastReview(spec),hs=real.capacity.hollowShear;
const {critical:cut}=hs.pour;
near(cut.x,.12);
near(cut.d,205);
near(cut.demand,(1.2*5.75+1.6*2)*(3-.12));
const reduced=500*1860*.7*.8*180/(50*12.7);
near(cut.peKN,reduced/1000);
near(cut.fpc,reduced/150000);
near(cut.fpcc,reduced*(1/150000+85*120/960000000));
near(cut.vcw,.75*(.29*Math.sqrt(40)+.3*reduced/150000)*200*205/1000);
near(cut.capacity,Math.min(cut.vci,cut.vcw));
assert.ok(hs.pour.governing.ratio>=cut.ratio);
near(hs.finished.pc,.75*Math.sqrt(40)*200*205/6000);
near(hs.finished.cast,.75*Math.sqrt(32)*1000*80/6000);
near(hs.finished.demand,(1.2*7+1.6*5)*(3-.16));
near(hs.finished.vs,Math.min(.75*(2*126.7/100)*400*285/1000,hs.finished.limit));
near(hs.finished.fill.weightKN,(.240-.150)*2/5*1.8*25);
near(hs.finished.extent,.84);
near(hs.finished.after,(1.2*7+1.6*5)*(3-.84));
assert.ok(real.screens.some(x=>x.id==='v0.shear'));
assert.ok(real.checks.every(x=>x.id!=='v0.shear'));
assert.ok(real.checks.some(x=>x.id==='hcs.pour'&&x.status==='REVIEW'));
const spaced=precastReview({...spec,extraShear:{...filled,spacingMm:140}});
assert.equal(spaced.checks.find(x=>x.id==='hcs.pitch').status,'NG');
near(spaced.capacity.hollowShear.finished.vs,0);
const delay={count:2,diameterMm:9.5,face:'bottom',areaMm2:55,bondStartMm:100};
const mixed=precastReview({...spec,strands:[...base.strands,delay]});
near(mixed.capacity.hollowShear.pour.critical.peKN,(reduced+110*1860*.7*.8*80/(50*9.5))/1000);
near(mixed.capacity.hollowShear.pour.transfers[1].length,475);
assert.equal(precastReview({...spec,hollowDetail:{...hollowDetail,bondStartMm:-9}}).status,'NOT_CHECKED');
assert.equal(precastReview({...spec,hollowDetail:{...hollowDetail,uniformTop:false}}).screens,undefined);
assert.equal(precastReview({...spec,extraShear:{...filled,grouted:false}}).capacity.hollowShear.finished.vs,0);
const direct=precastReview(spec,{erectionShearKN:500});
assert.equal(direct.screens,undefined);
assert.ok(direct.checks.some(x=>x.id==='erectShear'&&x.status==='NG'));

const tie={bar:13,legs:2,spacingMm:150};
const girder={...base,id:'G',kind:'beam',method:'staged',widthMm:600,depthMm:820,pcDepthMm:600,
 pcUpperWidthMm:250,pcUpperHeightMm:100,slabBearingMm:60,plankMm:240,topCenterMm:65,coverMm:60,
 spanM:7,tributaryM:3,positiveBars:{bar:19,count:3},negativeBars:[{bar:19,count:5}],
 load:{...base.load,panel:4},after:{endDivisor:12,centerDivisor:24,shearDivisor:1},
 effectiveI:18e9,workingStirrup:tie,stirrups:[tie,tie],bracketMm:550,stabilityFactor:1.5};
const beam=precastReview(girder);
const {loads:g}=beam;
const frame={spanM:7.4,supportMm:510,tributaryM:2.1,wetKNm:23,workKNm:4.4,
 deadKNm:29,liveKNm:9,erectionPositiveKNm:58,erectionShearKN:46};
const current=precastReview(girder,frame);
near(current.loads.clearM,6.89);
near(current.loads.pcSpanM,7.01);
near(current.loads.wetKPa*2.1,23);
near(current.loads.workingKPa*2.1,4.4);
near(current.forces.erection.service.pressure*2.1,27.4);
near(current.forces.erection.ultimate.pressure*2.1,23*1.2+4.4*1.6);
near(current.forces.service.pressure*2.1,38);
near(current.forces.ultimate.pressure*2.1,1.2*29+1.6*9);
near(current.forces.erectionPositiveKNm,58);
near(current.forces.erectionShearKN,46);
const onlyLine=precastReview(girder,{...frame,tributaryM:0,wetKNm:7,workKNm:0,deadKNm:7,liveKNm:0});
near(onlyLine.loads.tributaryM,0);
near(onlyLine.loads.selfKNm,8.125);
near(onlyLine.forces.service.pressure,7);
near(onlyLine.forces.erection.ultimate.pressure,8.4);
assert.equal(precastReview(girder,{...frame,wetKNm:35}).status,'NOT_CHECKED');
assert.equal(precastReview(girder,{...frame,workingKPa:3}).status,'NOT_CHECKED');
assert.equal(precastReview(girder,{...frame,workKNm:-.1}).status,'NOT_CHECKED');
const rebuilt=precastReview(base,{spanM:5.3,supportMm:360,workingKPa:2.75,deadKPa:8,liveKPa:5});
near(rebuilt.loads.clearM,4.94);
near(rebuilt.forces.erection.service.pressure,3.75+2+2.75);
near(rebuilt.forces.ultimate.pressure,1.2*8+1.6*5);
const schedule=precastReview({...girder,effectiveI:null,crackedScreen:true});
assert.ok(schedule.forces.deflection.effectiveI>0);
assert.ok(schedule.forces.deflection.effectiveI<g.composite.Iz*1e12);
const scheduleWide=precastReview({...girder,effectiveI:null,crackedScreen:true},{spanM:7.8});
assert.notEqual(schedule.forces.deflection.effectiveI,scheduleWide.forces.deflection.effectiveI);
near(g.pc.A,.325);
near(g.pc.Iy,(500*600**3+100*250**3)/12e12);
near(g.selfKNm,8.125);
near(g.castWebKNm,(480*240-250*100)*25/1e6);
near(g.composite.A,.325+(.48*.24-.25*.1+1.75*.08)*Math.cbrt(36/44));
near(beam.forces.source.live.mSeat,-15*6.6**2/12);
near(beam.forces.source.live.mCenter,15*6.6**2/24);
near(beam.forces.source.self.mCenter,8.125*6.72**2/8);
assert.ok(beam.checks.some(x=>x.id==='overturn'));
near(precastReview(girder,{deadKNm:32,liveKNm:10,erectionPositiveKNm:94}).forces.erectionPositiveKNm,94);
near(precastReview(girder,{deadKNm:32,liveKNm:10}).loads.deadKNm,32);
assert.equal(precastReview({...girder,after:null}).status,'NOT_CHECKED');

const column={id:'C',kind:'column',method:'tied',widthMm:450,depthMm:650,pcDepthMm:650,
 fc:35,fy:500,fys:400,spanM:3.2,kx:1,ky:1,cmx:.6,cmy:.6,unitWeight:25,centerMm:65,
 bars:{bar:22,count:12,rows:4},tie:{bar:10,spacingMm:150,crossX:1,crossY:1,crossBar:10,crossFy:400},
 reference:{compressionKN:980,mxKNm:180,myKNm:35,shearXKN:85,shearYKN:95,compressionXKN:680,compressionYKN:750}};
const col=precastReview(column);
near(col.capacity.steelRatio,12*387.1/(450*650));
near(col.capacity.shearXKN,.75*(Math.sqrt(35)/6*(1+680000/(14*450*650))*650+3*71.33*400/150)*385/1000);
near(col.capacity.proportional.p*col.capacity.proportional.ratio,980);
near(col.capacity.proportional.rawM,col.capacity.proportional.rawP*Math.hypot(180,35)/980);
// The optional plot reconstruction is a secondary audit only. In particular,
// an interpolated moment at the cap must never change a KDS resistance.
const plotInput={...column,worksheetCurve:{sectors:32,intervals:14,power:1.25,transition:2.5},
 printed:{mStrength:[1,0],pStrength:[1,1],pmRatio:[1,1]}};
const plotted=precastReview(plotInput),chart=plotted.capacity.worksheetCurve;
assert.deepEqual(plotted.checks,col.checks);
assert.deepEqual(plotted.capacity.proportional,col.capacity.proportional);
near(chart.p*chart.axialRatio,980);
near(chart.m*chart.ratio,Math.hypot(180,35));
near(chart.ratio,chart.axialRatio);
const rowM=plotted.comparisons.find(c=>c.id==='mStrength');
near(rowM.computed,col.capacity.proportional.m);
near(rowM.worksheet.value,chart.m);
near(rowM.worksheet.delta,chart.m-1);
assert.equal(rowM.worksheet.settingsConfirmed,false);
assert.equal(rowM.worksheet.match,false);
const small=precastReview({...plotInput,reference:{...column.reference,mxKNm:0,myKNm:-1}});
near(small.capacity.worksheetCurve.p,col.capacity.compressionKN);
assert.ok(small.capacity.worksheetCurve.m>small.capacity.proportional.m);
const pure=precastReview({...plotInput,reference:{...column.reference,mxKNm:0,myKNm:0}});
near(pure.capacity.worksheetCurve.ratio,0);
near(pure.capacity.worksheetCurve.axialRatio,980/col.capacity.compressionKN);
const actualColumn=precastReview(plotInput,column.reference);
assert.equal(actualColumn.capacity.worksheetCurve,undefined);
assert.ok(!actualColumn.comparisons.some(c=>c.worksheet));
assert.equal(precastReview({...plotInput,worksheetCurve:{...plotInput.worksheetCurve,sectors:1e9}}).capacity.worksheetCurve,undefined);
const dense={...column,bars:{...column.bars,bar:25}};
const mild={...column.reference,compressionKN:500,mxKNm:55,myKNm:20};
const low=precastReview(dense,mild);
assert.equal(low.checks.find(x=>x.id==='pm').status,'OK');
assert.equal(low.checks.find(x=>x.id==='minStrain').status,'NG');
const strainAudit=memberStrainAudit({kind:'column',b:450,h:650,fc:35,fy:500,initialColumnQualified:true},
 [{N:-1900,comboType:'strength'}],{columnStrain:'combined'});
assert.ok(!precastReview(dense,{...mild,strainAudit}).checks.some(x=>x.id==='minStrain'));
assert.equal(precastReview(dense,{...mild,strainAudit:{...strainAudit}}).checks.find(x=>x.id==='minStrain').status,'NG');
assert.equal(precastReview(column,{compressionKN:1000}).status,'NOT_CHECKED');
assert.equal(precastReview(column,{...column.reference,compressionKN:20000}).status,'NG');
const row={bar:19,layers:[5]};
const station={name:'All Section',top:row,bottom:row,tie,reference:{positiveKNm:115,negativeKNm:30,shearKN:54}};
const ordinary={...column,kind:'beam',method:'ordinary',pcDepthMm:480,clearMm:40,stations:[station]};
const rc=precastReview(ordinary,{...station.reference,erectionPositiveKNm:70,erectionShearKN:50});
near(rc.capacity.positiveKNm,rc.capacity.negativeKNm);
const printedBeam={...ordinary,printed:{'s0.MNeg':[1,2],'s0.MPos':[1,2]}};
const hints=precastReview(printedBeam);
assert.equal(hints.comparisons.length,2);
assert.ok(hints.comparisons.every(x=>x.worksheet?.method==='worksheet-centroid-bisection'&&x.worksheet.settingsConfirmed===false));
assert.deepEqual(hints.checks,precastReview(ordinary).checks);
assert.ok(!precastReview(printedBeam,station.reference).comparisons.some(x=>x.worksheet));
near(rc.forces.erectionShearKN,50);
assert.ok(rc.checks.some(x=>x.id==='stage.M'&&x.status==='REVIEW'));

// Half a displayed unit of input precision never relaxes a printed
// match, overrides a member action or supplies a missing design input.
const seat={...base,inputDigits:{pcArea:[0,3]},printed:{'er.service.vSeat':[23.25003,5,4]}};
const discrepancy=precastReview(seat).comparisons[0];
assert.equal(discrepancy.match,false);
assert.equal(discrepancy.withinResolution,true);
near(discrepancy.inputBand[0],23.25-3*25/2e6);
near(discrepancy.inputBand[1],23.25+3*25/2e6);
assert.equal(precastReview(seat,{spanM:6.4}).comparisons[0].withinResolution,undefined);
const ends={...column,inputDigits:{CmX:[3,7],CmY:[3,7]},printed:{limitX:[34.01,2,8],limitY:[34.03,2,8]}};
const x=precastReview(ends);
const limits=x.comparisons.filter(v=>v.id.startsWith('limit'));
assert.deepEqual(limits.map(v=>v.match),[false,false]);
assert.deepEqual(limits.map(v=>v.withinResolution),[true,false]);
assert.deepEqual(x.checks,col.checks);
const history=(d,l)=>({...ordinary,service:{dead:[0,d,0],live:[0,l,0],sustainedLivePct:40}});
const target=precastReview(history(440.4,119.7)).forces.deflection;
const reference={...history(440,120),inputDigits:{MDL:[0,7],MLL:[0,7]},
 printed:{'deflection.live':[Number(target.live.toFixed(7)),7,8],'deflection.long':[Number(target.long.toFixed(7)),7,8]}};
const bounded=precastReview(reference);
assert.equal(bounded.comparisons.length,2);
for(const c of bounded.comparisons){
 assert.equal(c.match,false);
 assert.equal(c.withinResolution,true);
 const k=c.id.slice('deflection.'.length);
 const values=[439.5,440.5].flatMap(d=>[119.5,120.5].map(l=>precastReview(history(d,l)).forces.deflection[k]));
 near(c.inputBand[0],Math.min(...values));
 near(c.inputBand[1],Math.max(...values));
}
assert.ok(precastReview(reference,station.reference).comparisons.every(v=>v.inputBand===undefined));
assert.ok(precastReview({...reference,inputDigits:{MLL:[0,7]}}).comparisons.every(v=>v.inputBand===undefined));

const c={id:'X',kind:'connection',method:'corbel',widthMm:480,depthMm:420,coverMm:45,
 armMm:150,plateWidthMm:450,plateDepthMm:120,main:{bar:22,count:5},ties:{bar:13,count:3},
 fc:30,fy:500,friction:1.4,reference:{shearKN:405,tensionKN:81}};
near(precastReview(c).capacity.shearKN,.75*(3.3+.08*30)*480*375/1000);
assert.equal(precastReview(c,{erectionShearKN:1200}).status,'NG');
const pl={...c,method:'anchor',plateThicknessMm:30,anchorCount:4,barCount:6,bar:22,anchorFy:400,
 plateFy:250,stressMPa:1.5,factor:1.35,leverMm:90};
const anchor=precastReview(pl);
near(anchor.forces.perAnchorKN,1.5*480*420/4000);
near(anchor.capacity.requiredMm,Math.sqrt(4*anchor.forces.perAnchorKN*1.35*90000/(.9*250*450)));
const panel={...c,method:'panel',spanM:3.4,unitWeight:25,deadFactor:1.2,centerMm:70,klMm:320,Es:200000,
 bars:{bar:22,rows:4,count:12},cases:[{compressionKN:120,exMm:0,eyMm:0}]};
near(precastReview(panel).forces.caseKN[0],(120+1.2*25*3.4*.48*.42)/12);
const shim={...c,method:'shim',plateCount:3,spanM:4,bracketWidthMm:150,bracketHeightMm:270,
 beamDepthMm:800,unitWeight:25,deadFactor:1.2,areaFactor:1.5};
near(precastReview(shim).capacity.bearingKN,.65*.85*30*450*120*3*1.5/1000);
const ledge={...c,method:'ledge',castFc:28,dapDepthMm:360,dapLengthMm:155,ledgeDepthMm:260,
 ledgeLengthMm:155,toppingMm:110,centerMm:55,sideMm:45,bearingWidthMm:300,ledgeArmMm:131,
 girderWidthMm:780,effectiveWidthMm:900,hangerFactor:1.1,
 bars:Object.fromEntries(['as','ah','ash','av','along','hanger','ledge'].map(k=>[k,{bar:16,count:3,legs:2}]))};
const detail=precastReview(ledge,{shearKN:2,erectionShearKN:6});
assert.ok(detail.forces.residualKN<0&&detail.forces.rawDiagonalMm2<0);
assert.equal(detail.capacity.requiredMm2.av,0);
assert.equal(detail.checks.find(x=>x.id==='area.av').status,'REVIEW');
assert.equal(precastReview(ledge,{shearKN:2}).status,'NOT_CHECKED');
const ramp={...c,method:'ramp',widthMm:1000,largeFy:500,load:{dead:6,live:8},spanM:3,factors:{dead:1.2,live:1.6}};
near(precastReview(ramp).forces.positiveKNm,20*9/8);
const book=precastCatalog({slabs:[base],beams:[girder,ordinary],columns:[column],connections:[c,pl,panel,shim,ramp]});
assert.equal(book.length,9);
assert.ok(book.every(x=>x.designTransferAllowed===false&&x.status!=='OK'));
console.log('Checked precast section properties, load stages, force transfer, resistance, serviceability and connection diagnostics.');
