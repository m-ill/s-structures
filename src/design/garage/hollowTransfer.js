// Historical sheet diagnostic only. The sheet gives Nu/Ag but does not
// identify either operand. Never replace the per-strand model or a check.
export function hollowTransferStudy(r){
 const o=r?.item,rows=r?.result?.comparisons;
 if(r?.model!==false||o?.kind!=='slab'||o.method!=='hollow'||!Array.isArray(rows)||
  !rows.some(v=>v.id==='vcConstructP'))return;
 const meta={settingsConfirmed:false,designTransferAllowed:false,method:'hollow-transfer'};
 const skip=hold=>({...meta,status:'NOT_CHECKED',hold});
 const positive=x=>Number.isFinite(x)&&x>0;
 const get=(id,unit)=>{
  const a=rows.filter(v=>v.id===id);
  const v=a[0];
  if(a.length!==1||v.basis!=='worksheet'||v.unit!==unit||!positive(v.printed)||
   !Number.isInteger(v.digits)||v.digits<0||v.digits>10||!Number.isInteger(v.page)||v.page<1||
   Math.abs(Number(v.printed.toFixed(v.digits))-v.printed)>1e-9)return;
  const h=.5*10**(-v.digits);
  if(v.printed>h)return {v,band:[v.printed-h,v.printed+h]};
 };
 const a=get('vcConstruct','kN'),b=get('vcConstructP','kN'),l=get('transfer','mm'),p=get('pe','kN');
 if(!a||!b||!l||!p||a.v.page!==b.v.page||l.v.page!==p.v.page)return skip('같은 형식의 전달 길이·유효 긴장력·전단 두 칸과 표시 자릿수 확인');
 const t=r.forces?.prestress,H=o.pcDepthMm,d=H-o.coverMm,bw=o.webCount*o.webThicknessMm;
 const groups=o.strands,assumedBondStart=o.hollowDetail?.bondStartMm===undefined;
 if(![H,o.coverMm,d,o.fc,o.pcArea,o.webThicknessMm,bw,t?.pe,t?.fpe,t?.transfer].every(positive)||
  !Number.isInteger(o.webCount)||o.webCount<=0||bw*H>o.pcArea||o.pcUpperHeightMm||
  !Array.isArray(groups)||!Array.isArray(t.groups)||t.groups.length!==groups.length||
  !assumedBondStart&&o.hollowDetail.bondStartMm!==0)return skip('웹·유효깊이·긴장재와 부착 시작점 확인');
 let first,area=0,byGroup=0;
 const diameters=new Set();
 for(const [i,g] of groups.entries()){
  const s=t.groups[i];
  if(!g||!s||!['top','bottom'].includes(g.face)||!Number.isInteger(g.count)||g.count<0||
   (g.bondStartMm??0)!==0||!positive(g.diameterMm)||s.diameterMm!==g.diameterMm||
   !(g.count?positive(s.area):s.area===0))return skip('가닥 수·직경·부착 시작점 확인');
  if(g.face==='bottom'&&!first)first=g;
  if(!g.count)continue;
  diameters.add(g.diameterMm);
  area+=s.area;
  byGroup+=s.area*t.fpe/1000*Math.min(1,d/(.145*t.fpe/3*g.diameterMm));
 }
 if(!first?.count||!positive(area))return skip('하부 첫 긴장재의 실제 가닥과 지름 확인');
 const mixed=diameters.size>1;
 const transferMm=.145*t.fpe/3*first.diameterMm;
 const inBand=(x,v)=>x>=v.band[0]&&x<v.band[1];
 const transferMatch=inBand(transferMm,l);
 if(!transferMatch||!inBand(t.pe,p)||Math.abs(transferMm-t.transfer)>1e-7||
  Math.abs(area*t.fpe/1000-t.pe)>1e-7||d>=transferMm)
  return {...skip('인쇄 전달 길이·유효 긴장력 또는 전달 구간 내 위험단면 가정 불일치'),transferMm,transferMatch};
 const k=.75*Math.sqrt(o.fc)*d/6000,baseKN=k*bw;
 const webAreaMm2=bw*H,nuKN=t.pe*d/transferMm;
 const addedKN=k*nuKN*1000/(14*H),valueKN=baseKN+addedKN;
 const separateAddedKN=k*byGroup*1000/(14*H);
 if(![baseKN,valueKN,nuKN,addedKN,separateAddedKN].every(positive)||!positive(a.v.computed)||
  Math.abs(a.v.computed-baseKN)>1e-7)return skip('비긴장 전단식·복부 폭 기준 확인');
 // Positive decimal print bins are [low, high). Difference of two bins is open at both ends.
 const incrementBandKN=[b.band[0]-a.band[1],b.band[1]-a.band[0]];
 const intervalCompatible=addedKN>incrementBandKN[0]&&addedKN<incrementBandKN[1];
 const nominalMatch=inBand(valueKN,b);
 const reason=(nuKN*o.pcArea<t.pe*webAreaMm2?'전달길이 감쇠가 웹 단면 축소보다 커서 순단면식보다 감소':
  nuKN*o.pcArea>t.pe*webAreaMm2?'웹 단면 축소 효과가 전달길이 감쇠보다 커서 순단면식보다 증가':'두 효과가 상쇄');
 return {...meta,status:'REVIEW',mixed,assumedBondStart,diameterMm:first.diameterMm,transferMm,transferMatch,transferBandMm:l.band,
  depthMm:d,webAreaMm2,nuKN,baseKN,addedKN,separateAddedKN,valueKN,nominalMatch,baseMatch:inBand(baseKN,a),
  printedIncrementKN:b.v.printed-a.v.printed,baseBandKN:a.band,pressureBandKN:b.band,incrementBandKN,intervalCompatible,reason,
  hold:(assumedBondStart?'부착 시작 0 mm 가정. ':'')+(mixed?'혼합 강선에 하부 첫 직경 일괄 적용. ':'')+'받침길이를 더하지 않은 d와 웹 총면적 가정. Nu·Ag 및 부착 기준점 미확인. 원표 보조 대조 전용'};
}
