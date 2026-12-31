// Analytic strips and fictitious rib/deck products. No reference-project input.
import assert from 'node:assert/strict';
import {applyPanelCandidates,reviewPanels} from '../../src/design/garage/plateReview.js';
import {plateReview,plateLoads,plateCatalog} from '../../src/design/garage/plate.js';

const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-7*Math.max(1,Math.abs(y)),x+' vs '+y);
const field=(r,id)=>r.checks.find(x=>x.id===id);
const bar=(bar,spacingMm)=>({bar,spacingMm});
const panel={id:'A',kind:'slab',method:'rcPlate',support:'end',spanM:4.6,supportMm:600,
 depthMm:210,coverMm:32,barX:bar(13,160),barY:bar(10,190),fc:32,fy:400,unitWeight:25,
 deadKPa:6.7,liveKPa:4.2,frameLiveKPa:2.5};
const fac=1.2*6.7+1.6*4.2,original=structuredClone(panel);
const one=plateReview(panel);
assert.deepEqual(panel,original);
assert.equal(one.status,'REVIEW');
near(one.loads.selfKPa,5.25);
near(one.loads.volumeM3,.21*4);
near(one.loads.finishKPa,1.45);
near(one.forces.negativeKNm,fac*16/9);
near(one.forces.positiveKNm,fac*16/14);
near(one.forces.shearKN,1.15*fac*2);
near(one.capacity.shearKN,.75*Math.sqrt(32)/6*(210-32-12.7/2));
near(one.deflection.long,2*one.deflection.sus+one.deflection.instant);
near(plateLoads(panel,{spanM:4.1,supportMm:500}).clearM,3.6);
const imposed=plateReview(panel,{negativeKNm:-480,positiveKNm:38,shearKN:7});
assert.equal(imposed.status,'NG');
near(imposed.forces.negativeKNm,480);
near(imposed.forces.positiveKNm,38);
near(imposed.forces.shearKN,7);
near(imposed.deflection.long,one.deflection.long);
const weak={...panel,barX:bar(10,180)};
assert.equal(field(plateReview(weak),'xArea').status,'NG');
const mixed=plateReview({...weak,barX:{bar:10,alternateBar:13,spacingMm:180}});
near(field(mixed,'xArea').capacity,(71.33+126.7)/2*1000/180);
assert.equal(field(mixed,'xArea').status,'OK');
const alt=plateReview({...panel,barXBottom:bar(10,100)});
near(alt.capacity.negativeKNm,one.capacity.negativeKNm);
assert.notEqual(alt.capacity.positiveKNm,one.capacity.positiveKNm);
const table={...panel,printed:{wu:[fac,3,1],xNegM:[0,3,1]}};
const mark=plateReview(table);
assert.equal(mark.comparisons.length,2);
assert.ok(mark.comparisons.find(z=>z.id==='wu').match);
assert.ok(!mark.comparisons.find(z=>z.id==='xNegM').match);
assert.deepEqual(mark.capacity,one.capacity);
assert.deepEqual(mark.forces,one.forces);
assert.deepEqual(mark.checks,one.checks);

const two={...panel,id:'B',support:'Case4',transSpanM:4.6,transSupportMm:600,beamDepthMm:760,transBeamDepthMm:760};
const square=plateReview(two);
const thin=plateReview({...two,depthMm:86,coverMm:15,beamDepthMm:undefined,barX:bar(10,140),barY:bar(10,140)},
 {spanM:2.1,transSpanM:2.1});
assert.equal(field(thin,'thickness').status,'NG');
near(square.loads.shortShare,.5);
near(square.loads.longShare,.5);
near(square.forces.negativeKNm,.05*16*fac);
near(square.forces.negativeYKNm,.05*16*fac);
near(square.forces.positiveYKNm,(.027*1.2*6.7+.032*1.6*4.2)*16);
near(square.forces.shearYKN,fac);
const mid=plateReview(two,{spanM:4,positiveYKNm:12.25});
near(mid.forces.positiveYKNm,12.25);
near(mid.loads.shortShare+mid.loads.longShare,1);
assert.ok(mid.holds.some(note=>note.includes('손상')));
assert.ok(mid.forces.negativeKNm<fac*3.4**2*.1);
assert.equal(plateReview(two,{transSpanM:11}).status,'NOT_CHECKED');
assert.equal(plateReview(two,{transSpanM:3}).status,'NOT_CHECKED');

const truss={...panel,id:'C',method:'deck',supportMm:700,spanM:3.9,fy:500,unitWeight:23.4,
 deadKPa:10.8,liveKPa:6.2,sheetKPa:.25,workingKPa:2,impact:.4,
 topCoverMm:33,bottomCoverMm:22,deckHeightMm:160,wireFy:500,topWireMm:12,bottomWireMm:10,latticeMm:6,
 trussPitchMm:180,pitchMm:190,wireTensionMPa:215,latticeBucklingMm:137,camberDivisor:250,
 barTop:bar(13,175),barBottom:bar(13,330),extraTop:bar(13,220),distribution:bar(10,175)};
const deck=plateReview(truss);
const projection={...truss,latticeBucklingMm:141.7,worksheetLk1Mm:178.6,inputDigits:{Lk:[1,2],Lk1:[1,2]},
 printed:{lattice:[158.6,1,2],slenderLat:[94.50,2,2]}};
const lat=x=>x.comparisons.find(v=>v.id==='slenderLat');
const sample=plateReview(projection);
assert.equal(lat(sample).match,false);
const uncertain=lat(plateReview({...projection,worksheetLk1Mm:undefined}));
assert.equal(uncertain.match,false);
assert.equal(uncertain.withinResolution,true);
near(uncertain.inputBand[0],141.65*4/6);
near(uncertain.inputBand[1],141.75*4/6);
assert.equal(lat(plateReview({...projection,inputDigits:undefined})).withinResolution,undefined);
assert.equal(lat(plateReview({...projection,inputDigits:{Lk:[0,2]}})).withinResolution,undefined);
assert.equal(lat(plateReview(projection,{spanM:3.9})).withinResolution,undefined);
assert.equal(lat(sample).worksheet.match,true);
assert.equal(lat(sample).worksheet.settingsConfirmed,false);
near(lat(sample).worksheet.projected,127*Math.sqrt(1+(127**2+95**2)/320**2));
assert.deepEqual(sample.checks,plateReview({...projection,worksheetLk1Mm:undefined}).checks);
assert.equal(lat(plateReview(projection,{spanM:projection.spanM})).worksheet,undefined);
for(const mod of [{worksheetLk1Mm:178.8},{latticeBucklingMm:141.6},{printed:{slenderLat:[94.50,2,2]}}])
 assert.equal(lat(plateReview({...projection,...mod})).worksheet,undefined);

const wet=23.4*.21+.25;
near(deck.loads.wetKPa,wet);
near(deck.forces.erectionPositiveKNm,(wet+2+23.4*.21*.4)*3.2**2/8);
near(deck.forces.positiveKNm,1.2*wet*3.2**2/8+(1.2*(10.8-wet)+1.6*6.2)*3.2**2/14);
near(deck.forces.residualMm,deck.forces.pourMm-13);
near(plateReview({...truss,camberDivisor:0}).forces.residualMm,deck.forces.pourMm);
const as=126.7*(1000/175+1000/220);
near(deck.capacity.negativeKNm,.85*as*500*(210-33-9.53-12.7/2-as*500/(2*.85*32*1000))/1e6);
const larger=plateReview({...truss,extraTop:bar(16,220)});
assert.ok(larger.capacity.negativeKNm>deck.capacity.negativeKNm);
assert.equal(field(plateReview(truss,{erectionPositiveKNm:800}),'pourTop').status,'NG');
assert.equal(plateReview({...truss,wireTensionMPa:null}).status,'NOT_CHECKED');

const rib={...panel,id:'D',method:'deepDeck',support:'interior',depthMm:370,spanM:7.1,supportMm:700,
 tributaryM:.8,ribHeightMm:225,ribPitchMm:400,ribTopMm:170,ribBottomMm:130,topCoverMm:31,bottomCoverMm:38,
 supportRows:2,shoreGapMm:800,criticalOffsetMm:160,sheetKPa:.3,workingKPa:2.2,deadKPa:9.4,liveKPa:5.3,
 baseBar:bar(10,400),extraTop:bar(16,200),extraBottom:bar(16,400),distribution:bar(10,200),
 profile:{fy:275,es:205000,i:7250000,zTop:70000,zBottom:61400,webArea:680,cv:.58,omegaV:1.65},
 sustainedLive:.25,longDivisor:360,frequencyHz:5};
const deep=plateReview(rib);
const q=1.2*9.4+1.6*5.3;
near(deep.loads.toppingKPa,.145*25);
near(deep.loads.ribKPa,.225*.15/.4*25);
near(deep.loads.wetKPa,.3+25*(.145+.225*.15/.4));
near(deep.forces.positiveKNm,q*6.4**2/16);
near(deep.forces.supportKNm,q*6.4**2/11);
near(deep.forces.negativeKNm,q*(6.4-.32)**2/11);
near(deep.forces.erectionNegativeKNm,(deep.loads.wetKPa+2.2)*2.8**2/9);
near(deep.forces.pourMm,1.2*(deep.loads.wetKPa+2.2)*.8*2800**4/185/205000/7250000);
near(deep.deflection.instant,deep.deflection.total-deep.deflection.dead);
near(deep.deflection.long,deep.deflection.instant+deep.deflection.sus*deep.deflection.lambda);
near(deep.deflection.igN,300*370**3/12);
assert.ok(deep.deflection.sus>deep.deflection.dead);
assert.equal(plateReview({...rib,supportRows:1}).status,'NOT_CHECKED');
assert.equal(field(plateReview(rib,{negativeKNm:400}),'negative').status,'NG');
assert.equal(field(plateReview(rib,{erectionShearKN:1400}),'fv').status,'NG');
for(const input of [null,{}, {...rib,profile:{}},{...truss,pitchMm:0},{...panel,spanM:.5},{...panel,method:'toString'}]){
 assert.equal(plateReview(input).status,'NOT_CHECKED');
}
for(const a of [{spanM:0},{deadKPa:0},{liveKPa:-3},{negativeKNm:Infinity},{shearKN:-1},{supportMm:NaN}]){
 assert.equal(plateReview(panel,a).status,'NOT_CHECKED');
}
// Fabricated load ledger: the short and long directions are intentionally
// reversed, and the schedule contains incompatible printed defaults.
const tagged={...weak,mark:'strip',spanM:18,liveKPa:20,printed:{wu:[1,0,1]},reference:{negativeKNm:90},
 candidate:{barX:bar(13,145),rationale:'Tighter longitudinal steel'}};
const tiles=[{...tagged},{...two,mark:'grid',page:1},{...two,id:'B2',mark:'grid',page:2,transSpanM:6.8}];
const load={values:{E:5.25,D:1.45,L:2.5,W:2.4},designLive:4.2,thickness:210};
const d1={spanM:4.6,supportMm:600,clearM:4,area:7},d2={spanM:6.9,supportMm:700,clearM:6.2,area:7};
const plan=(id,calc='strip',span='X')=>({id,mark:calc,calc,material:'RC',depth:210,span});
const g={material:{weight:25},plates:{slabs:tiles},layout:{levels:[{id:'L',slabs:[
 plan('i'),plan('j','grid','XY'),{...plan('k'),bearing:'ground'},plan('e'),
 {...plan('pin','grid','XY'),source:{calculation:1}},plan('w','grid','XY'),plan('u'),plan('v')],
 stairs:[{...plan('t'),role:'stair',equivalentMm:210}]}]}};
const path=(id,dirs)=>({id,level:'L',area:14,load,spanM:4.6,dirs,paths:[],holds:[]});
const mesh={panels:[path('i',[{...d1,area:14}]),path('j',[d2,d1]),path('k',[]),
 {...path('e',[]),offsetArea:5,seated:9},path('pin',[d2,d1]),path('w',[d1,{...d2,spanM:9.1,clearM:8.4}]),
 path('t',[d1]),path('u',[{...d1,clearM:3}]),{...path('v',[d1]),load:{...load,designLive:undefined}}]};
const before=structuredClone({g,mesh});
const rows=reviewPanels(g,mesh),alts=reviewPanels(g,mesh,{candidates:true});
assert.deepEqual({g,mesh},before);
assert.equal(rows.length,9);
near(rows[0].forces.negativeKNm,fac*16/9);
near(rows[0].actions.workingKPa,2.4);
near(rows[0].quantities.frameLiveKN,14*2.5);
assert.equal(rows[0].status,'NG');
assert.equal(alts[0].candidate,true);
assert.equal(alts[0].original.status,'NG');
assert.equal(alts[0].changes[0].key,'barX');
assert.equal(field(alts[0],'xArea').status,'OK');
assert.equal(rows[1].direction,1);
assert.equal(rows[1].detail,'B2');
near(rows[1].clearM,4);
near(rows[1].clearTransM,6.2);
assert.equal(rows[2].ground,true);
near(rows[2].quantities.volumeM3,14*.21);
assert.equal(rows[3].supportStrip,true);
assert.equal(rows[4].detail,'B');
assert.equal(rows[5].oneWayScreen,true);
near(rows[5].forces.negativeKNm,fac*16/9);
assert.equal(rows[6].stair,true);
for(const i of [2,3,6,7,8])assert.equal(rows[i].status,'NOT_CHECKED');
assert.notEqual(plateReview(two,{transSpanM:4.6-1e-10}).status,'NOT_CHECKED');
assert.equal(plateReview(truss,{workingKPa:-1}).status,'NOT_CHECKED');
near(plateReview(truss,{workingKPa:4}).forces.erectionPositiveKNm-deck.forces.erectionPositiveKNm,2*3.2**2/8);

const work=structuredClone(mesh);
work.panels[0].paths=[{id:'left',spanM:4.6,area:7},{id:'right',spanM:4.6,area:7}];
const ambiguous=structuredClone(work);
delete ambiguous.panels[0].paths[1].id;
assert.equal(applyPanelCandidates(g,ambiguous).edits.length,0);
const {input,edits}=applyPanelCandidates(g,work);
assert.equal(edits.length,1);
assert.equal(edits[0].id,'i');
assert.match(edits[0].to,/D13@145/);
assert.deepEqual(g,before.g);
assert.deepEqual(input.plates,g.plates);
assert.equal(applyPanelCandidates(input,work).edits.length,0);
const serialized=JSON.parse(JSON.stringify(input));
const checked=reviewPanels(serialized,work);
assert.equal(checked[0].applied,true);
assert.deepEqual(checked[0].checks,alts[0].checks);
assert.equal(checked[3].applied,undefined);
work.panels[0].load={...load,designLive:70};
assert.equal(reviewPanels(serialized,work)[0].status,'NG');
work.panels[0].paths[0].id='unsupported';
assert.equal(reviewPanels(serialized,work)[0].status,'NOT_CHECKED');
assert.equal(applyPanelCandidates(g,mesh).edits.length,0);

const batch=plateCatalog({slabs:[panel,two,truss,rib]});
assert.equal(batch.length,4);
assert.ok(batch.every(x=>x.checks.length>0&&x.designTransferAllowed===false));
console.log('Verified slab strips, two-way coefficients, truss construction, ribbed topping, strength and deflection.');
