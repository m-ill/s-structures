// Batch comparison for the fixed study model. The records
// are cross-checked in tools/elastic/verify-rc35-evidence.mjs.
import {RC35_FRAMES,require35 as need} from './rc35Models.js';

export function footingRecord(r){
 if(r.trial!=='R35')return null;
 const w=r.foundation.witness;
 need(r.sourceHash===RC35_FRAMES.R35&&w?.selected===false&&w.groundVerified===false&&
  w.options.length===12&&w.nodeId==='N002'&&w.offset===-.05&&w.comboId==='MIN-EY-N','FOOTING_WITNESS');
 return {source:'verification/evidence/rc35/tolerance-R35.json',
  counterexample:'verification/evidence/rc35/footings-R35.json',
  sourceHash:r.sourceHash,selected:false,designTransferAllowed:false,groundVerified:false,
  checks:54000,memberCases:5400,layouts:484,pressureCases:57600,minTrialKPa:.015106,
  minSpacingMm:200,maxDistribution:.9999933,clearFixedMm:2.4895645,clearRegeneratedMm:2.9179188,
  maxRatios:[.328103,.9999664,.3131851,.4484876,.8697528,.9979441,.3030854,.168162,.9459802,.3022875],
  band:{source:'verification/evidence/rc35/band-R35.json',checks:54000,layouts:484,pressureCases:57600,
   minTrialKPa:.5880978,minSpacingMm:200,maxDistribution:.9737799,clearFixedMm:2.4895645,
   clearRegeneratedMm:2.9179188,maxRatios:[.328103,.9722488,.3185051,.4493464,.8697528,.9846767,.324554,.1755215,.9791247,.296547]},
  balance:{source:'verification/evidence/rc35/balance-R35.json',checks:54000,layouts:484,pressureCases:57600,
   minTrialKPa:.3201755,minSpacingMm:205,maxDistribution:.9812001,clearFixedMm:1.2304736,
   clearRegeneratedMm:3.6179188,maxRatios:[.3949969,.9796549,.3185051,.4502085,.8697528,.9874078,.318972,.1747049,.9211474,.2995253]},
  // Stored sweep of *all* corners of the 3890 mm detail. Keep the
  // three-condition records for a like-for-like comparison of alternatives.
  corners:{source:'verification/evidence/rc35/corners-R35.json',
   dimensionsMm:[3890,3170,585],perturbationMm:[5,5,5,10,10],combinations:100,
   corners:32,methods:['first','direct','sway'],supports:6,actions:57600,checks:576000,
   missing:0,over:0,minimumKPa:.3201755,maximumKPa:85.0441879,
   maxRatios:[.3949969,.9812001,.3185051,.4502085,.8697528,.9874078,.3199077,.1748905,.9240578,.2995253],
   continuousBound:false,groundVerified:false,selected:false,designTransferAllowed:false},
  previous:{W:3775,L:3178,H:585,pressureCases:57600,lossOfContact:4,interference:8,layouts:32}};
}
