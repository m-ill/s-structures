// Explicit declared input for the three-storey example only. Production never
// guesses a slab thickness, load pattern or tributary area from member IDs.
export function rc31LoadBasis(roofHead=.06) {
 return {
  mode:'derive',reference:'3층 시험용 입력 · 탄성 골조의 하중 가정값',
  deadCase:'D',unitWeight:24,slab:.15,roofHead,
  floors:[3.6,6.6,9.6].map((z,i)=>({
   z,area:36,dead:i===2?6:8,variableCase:i===2?'S':'L',variable:i===2?1:2,axis:'x',
   strips:[9,18,9].map((area,j)=>({
    memberId:'BX'+(i+1)+j,area,...(j===0&&i!==2?{variable:4}:{})
   }))
  })),
  seismic:{x:.15,y:.15},
  wind:{x:1,y:1,widthX:5,widthY:7.2}
 };
}
