// Derived from the public OpenSees comparison. See tools/elastic/rc34-reference.mjs.
export const record={
 "solver": "OpenSees",
 "version": "3.8.0",
 "receipt": "2e15dc3a1975b146b82a600b09897c6350139787aa29ad213b4f5370c75562ac",
 "stages": {
  "trial": {
   "input": "727e0b1c64a81321a33339ba186d9bfaa4e0f357b82e5485abeb8a8f3b5f59bb",
   "axisCount": 1404,
   "zoneCount": 1186,
   "inventory": "f888168246d1e0d403c6128c4014ef530bec8972ce189efd861807ef5773bc4a",
   "signedPeaks": "21c50fed4b6f41024170f98fa88c581ea3939ec0b6944737d0bcc3bc695442de",
   "boundaries": "2380c2be1fa63c65c38b223e3be0515c917da5e14c48d7fe9b05f261a933c586",
   "actions": "440ac177f7c1c3d06a15f9459be9e52bbc6fcf485cb883812cc2fee68865de83",
   "sourceHash": "4cf4c0efec9ce86fc3bfe67c10b943fbf8ad749c061d6c83ba01e53a20e705ee",
   "strength": {
    "memberCasesCompared": 702,
    "axesCompared": 1404,
    "memberCases": 692,
    "exceedingAxes": 928,
    "intervals": 1186,
    "firstZeroIntervals": 1186,
    "physicalEndIntervals": 0
   },
   "absoluteMax": {
    "translationM": 2.5074560483506758e-14,
    "rotationRad": 3.310069232598245e-15,
    "supportForceKN": 4.333173819759395e-10,
    "supportMomentKNm": 8.830056685837917e-10,
    "endForceKN": 4.333173819759395e-10,
    "endMomentKNm": 8.830056685837917e-10,
    "controlMomentKNm": 8.830056685837917e-10,
    "peakMomentKNm": 8.830056685837917e-10,
    "intervalBoundaryM": 1.0840306430281998e-10,
    "intervalPeakKNm": 2.612849636901126e-10,
    "intervalStationM": 3.458899833219675e-11,
    "cutForceKN": 2.7978330763289705e-10,
    "cutMomentKNm": 3.0752289603697136e-10
   }
  },
  "detail": {
   "input": "afcb2a3f082d2c891dce472bcc41d34924aab7e9b4dcdb3c83359e3bf1e61df0",
   "axisCount": 1404,
   "zoneCount": 1186,
   "inventory": "473fee7d462649d83de35247d42eefc0c450e469255200713906350c70889779",
   "signedPeaks": "7903e579ca78b9ffc59707974ffa4189ce5d1d7b7e86050cc0b1bde4ca836d74",
   "boundaries": "82ce14f013ec6dbd32968f19ca3ae9ee5da3809ab5c098d4a77501b7c4b1b2bd",
   "actions": "4f6d1ba4833de8774f7637d9e3d789dbaedc7d1d78a8491079d3ab888508cd49",
   "sourceHash": "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948",
   "strength": {
    "memberCasesCompared": 702,
    "axesCompared": 1404,
    "memberCases": 692,
    "exceedingAxes": 928,
    "intervals": 1186,
    "firstZeroIntervals": 1186,
    "physicalEndIntervals": 0
   },
   "absoluteMax": {
    "translationM": 1.8364650078428468e-14,
    "rotationRad": 2.3343414874699153e-15,
    "supportForceKN": 3.845173068839358e-10,
    "supportMomentKNm": 5.596518803940853e-10,
    "endForceKN": 3.845173068839358e-10,
    "endMomentKNm": 5.596518803940853e-10,
    "controlMomentKNm": 5.596518803940853e-10,
    "peakMomentKNm": 5.596518803940853e-10,
    "intervalBoundaryM": 6.874101288190104e-11,
    "intervalPeakKNm": 1.6731889485033236e-10,
    "intervalStationM": 1.7221113424170653e-11,
    "cutForceKN": 1.5370460459962487e-10,
    "cutMomentKNm": 1.8057733086607186e-10
   }
  }
 },
 "eccentricity": {
  "combinations": 12,
  "storiesAndImportanceFactors": 108,
  "maxAbsoluteDifferences": {
   "translationM": 7.65013052905772e-15,
   "rotationRad": 9.366422568102273e-16,
   "memberEndsKNorKNm": 2.2183144210430328e-10,
   "cutForcesKN": 6.821210263296962e-13,
   "floorAndDriftRatios": 3.823608096809039e-13,
   "elasticDriftM": 3.090626712887179e-15,
   "theta": 6.162605148407607e-15,
   "designDriftM": 1.6996820617620756e-14,
   "driftRatioBound": 3.792799407875691e-13,
   "summary": 2.811917365619365e-13
  },
  "maxFloorRatio": 1.0761718702408347,
  "maxDriftRatio": 1.0761718702408347,
  "maxTheta": 0.003011397504716535,
  "maxDriftRatioBound": 0.19095153069436957,
  "maxEdgeTheta": 0.003108950791525049,
  "designTransferAllowed": false
 },
 "releasedDiaphragmSensitivity": {
  "cases": 378,
  "compressionAbove1e_6KN": 131,
  "tensionAbove1e_6KN": 247,
  "peak": {
   "comboId": "ULS-G1",
   "memberId": "BX31",
   "compressionPositiveKN": 34.740292077107455
  },
  "differentModel": true,
  "designTransferAllowed": false
 }
};
