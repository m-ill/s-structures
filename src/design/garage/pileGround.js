import {areaProps} from './strips.js';
import {auditFor,positive,rebar} from './precastCommon.js';
import {minArea,shear} from './plateCommon.js';
import {pileMatStrip} from './pileMatTable.js';

function bar(n){try{return rebar(n);}catch{return null;}}

// Legacy one-metre chart. The rounded lever-arm coefficient, average
// diameter, highest grade for minimum area, and inner depth are worksheet
// conventions inferred from the chart. Never use them for a project check.
export function compareGroundTable(table){
  const item=table??{},r=auditFor(item,{}),{fc,depth,cover,spacings,entries,strengths}=item;
  const c=bar(item.crossBar),rows=[];
  r.result.rows=rows;
  r.hold('원표 대조만 · 지레팔 근사 0.59·교대근 평균 지름·최대 강도 기준 간격·내측 깊이는 추정');
  if(!c||!positive(fc,depth,cover)||depth<=cover+c.diameterMm||fc>40||
      !Array.isArray(spacings)||!spacings.length||!Array.isArray(entries)||!entries.length){
    r.hold('표 단면·재료·간격 확인');return r.result;
  }
  for(const q of entries){
    if(!q?.id||!['major','minor'].includes(q.axis)||!Array.isArray(q.bars)||![1,2].includes(q.bars.length)){
      r.hold('표 배근 방향·규격 확인');continue;
    }
    const bars=q.bars.map(bar),grades=q.bars.map(v=>strengths?.[v]);
    if(bars.some(b=>!b)||grades.some(f=>!positive(f)||f>600)){
      r.hold('표 철근별 강도 확인');continue;
    }
    const mean=f=>bars.reduce((s,b,i)=>s+f(b,i),0)/bars.length;
    const db=mean(b=>b.diameterMm),area=mean(b=>b.areaMm2),tension=mean((b,i)=>b.areaMm2*grades[i]);
    const major=q.axis==='major',d=depth-cover-(major?db/2:db+c.diameterMm/2);
    const limit=Math.min(450,3*depth,1000*area/minArea(depth,Math.max(...grades)));
    const spacing10=10*Math.floor(limit/10+1e-10);
    const label=(major?'주방향 ':'부방향 ')+q.bars.map(n=>'D'+n).join('+');
    const cases=spacings.map((spacing,j)=>{
      const T=tension*1000/spacing;
      const M=.85*T*(d-.59*T/(1000*fc))/1e6;
      const moment=positive(spacing,M)&&spacing>Math.max(...bars.map(b=>b.diameterMm))?M:null;
      r.compare(q.id+'.m'+j,label+' @'+spacing+' 휨',moment,'kN·m/m');
      return {spacing,moment};
    });
    rows.push({id:q.id,d,label,spacing10,cases});
    r.compare(q.id+'.spacing',label+' 최대 간격',spacing10,'mm');
  }
  r.capacity.shear=shear(fc,depth-cover-c.diameterMm/2);
  r.compare('shear','1 m 폭 콘크리트 전단강도',r.capacity.shear,'kN/m');
  if(r.result.comparisons.some(x=>!x.match))r.hold('내수압 슬래브 원표 차이 확인');
  return r.result;
}

const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
function extension(r,d){
  const {anchor:a,bar:diam,cover,depth,spacing,supplement:add}=d,b=bar(diam);
  if(!b||!a||a.bar!==diam||a.fc!==d.fc||a.fy!==d.fy||add?.bar!==diam||add.spacing!==spacing||
     !positive(a.minPitch,a.minCover,a.ordinary,a.top,a.topCast)||cover<a.minCover||spacing/2<a.minPitch||
     spacing/2<=b.diameterMm||depth<=cover+b.diameterMm)return;
  const effective=depth-cover,twelve=12*b.diameterMm;
  const eachEnd=Math.max(effective,twelve,a.ordinary),topEnd=Math.max(effective,twelve,a.top);
  const bottomCast=cover+b.diameterMm,topCast=depth-cover-b.diameterMm/2;
  r.extension={effective,twelve,ordinary:a.ordinary,top:a.top,eachEnd,topEnd,
    bottom:bottomCast>a.topCast?topEnd:eachEnd,upper:topCast>a.topCast?topEnd:eachEnd};
  return r.extension;
}

// Traces describe pairs of reinforcement symbols, not bar counts. Extend
// the depicted axes in both directions. Keep step and edge terminations open.
function traceRows(r,extras){
  const seen=new Set(),{bottom,upper,topEnd}=r.extension;
  for(const region of extras){
    if(!Array.isArray(region?.pairs)||!['x','y'].includes(region.axis)){
      r.holds.push('보강근 영역과 방향 확인');continue;
    }
    for(const pair of region.pairs){
      if(!Array.isArray(pair)||pair.length!==2){r.holds.push('상하부 표시선 대응 확인');continue;}
      const trial=[];
      for(const t of pair){
        if(!t?.edge||seen.has(t.edge)||!Array.isArray(t.points)||t.points.length!==2||!t.points.every(point))break;
        const [a,b]=t.points,dx=b[0]-a[0],dy=b[1]-a[1],drawn=Math.hypot(dx,dy);
        if(!positive(drawn)||Math.abs(region.axis==='x'?dy:dx)>1)break;
        const length=Math.max(bottom,upper);
        const start=[a[0]-length*dx/drawn,a[1]-length*dy/drawn];
        const end=[b[0]+length*dx/drawn,b[1]+length*dy/drawn];
        trial.push({id:region.id,edge:t.edge,axis:region.axis,layer:t.layer,points:t.points,drawn,start,end,
          extended:drawn+2*length,atStep:drawn+2*topEnd,ambiguous:region.ambiguous===true,status:'NOT_CHECKED'});
      }
      if(trial.length!==2||trial[0].edge===trial[1].edge){r.holds.push('중복·누락 또는 표시선 좌표 확인');continue;}
      trial.forEach(t=>seen.add(t.edge));
      r.rows.push(...trial);
    }
  }
}

function strengths(d,extra){
  const spacing=extra?d.spacing/2:d.spacing;
  const strip=axis=>pileMatStrip({...d,bars:[d.bar],crossBar:d.bar,spacing,axis});
  return {supplement:extra,spacing,major:strip('major'),minor:strip('minor'),designTransferAllowed:false};
}

// OCR/text values on a source contour are comparison observations, not
// finite-element results for this project. Printed limits never select bars.
function contours(input,r){
  const {table,maps}=input;
  if(!Array.isArray(maps?.fields))return;
  const ref=maps.reference;
  const i=table?.entries?.findIndex?.(q=>q?.axis===ref?.axis&&Array.isArray(q?.bars)&&
    q.bars.length===ref?.bars?.length&&q.bars.every((n,j)=>n===ref.bars[j]));
  const chart=compareGroundTable(table);
  const row=i>=0?chart.rows.find(v=>v.id===table.entries[i]?.id):null;
  const m=row?.cases.find(v=>v.spacing===ref.spacing)?.moment;
  r.maps=[];
  for(const f of maps.fields){
    const a=f?.values;
    if(!Array.isArray(a)||![f.nx,f.ny].every(k=>Number.isInteger(k)&&k>0)||
        a.length!==f.nx*f.ny||!a.every(Number.isFinite)||!Number.isFinite(f.min)||!Number.isFinite(f.max)){
      r.holds.push('원도 분포도 행·열 및 숫자 확인');continue;
    }
    const min=a.reduce((s,x)=>Math.min(s,x)),max=a.reduce((s,x)=>Math.max(s,x));
    const valid=positive(m);
    r.maps.push({page:f.page,axis:f.axis,combo:f.combo,count:a.length,min,max,
      minMatch:Math.abs(min-f.min)<=.5+1e-9,maxMatch:Math.abs(max-f.max)<=.5+1e-9,
      reference:valid?m:null,thresholdMatch:valid&&Math.abs(f.hi-m)<=.05&&Math.abs(f.lo+m)<=.05,
      above:valid?a.filter(x=>x>m).length:null,below:valid?a.filter(x=>x< -m).length:null,
      status:'NOT_CHECKED'});
  }
  r.holds.push('원도 정수 표시값·범례와 표의 대조 · 실좌표·기초판 경계와 직접 대응 불가');
}

export function roomIntensity(p,zones) {
  if(!p.loadZone)return p;
  const z=zones?.find(t=>t.id===p.loadZone);
  if(!z||z.depth||z.wet)throw Error('기초 추가 하중 구역 · 판 자중 중복 확인 '+p.id);
  return {...p,dead:z.finish+z.soil,live:z.live,liveLow:Math.min(z.live,p.liveLow??z.live)};
}
function roomLoads(r,rooms,zones){
  const used=new Set(),rows=[];
  for(const room of rooms){
    if(!Array.isArray(room?.parts)||!room.parts.length||!room.groupId){r.holds.push('실별 지지 영역 확인');continue;}
    const row={id:room.id,mark:room.mark,groupId:room.groupId,area:0,dead:0,live:0,liveLow:0,adjacent:0};
    let valid=true;
    for(const input of room.parts){
      const p=zones&&input?roomIntensity(input,zones):input;
      if(!p?.id||used.has(p.id)||!positive(p.area)||!Array.isArray(p.polygon)||p.polygon.length<3||
         !p.polygon.every(point)||![p.dead,p.live,p.liveLow].every(x=>Number.isFinite(x)&&x>=0)){
        valid=false;break;
      }
      used.add(p.id);
      let area;
      try{area=areaProps(p).area;}catch{valid=false;break;}
      if(Math.abs(area-p.area)>.000001){valid=false;break;}
      if(p.support!==room.groupId||p.supportKind!=='mat'){row.adjacent+=area;continue;}
      row.area+=area;
      for(const k of ['dead','live','liveLow'])row[k]+=area*p[k];
    }
    if(!valid||!positive(room.area)||Math.abs(row.area+row.adjacent-room.area)>.000001){
      r.holds.push('실 구획·면적 및 하중 확인');continue;
    }
    rows.push(row);
  }
  return rows;
}

// Read-only reference actions. Ground panels are outside the framing ledger.
// The room loads exclude mat self weight and include only the parts on the
// declared mat. These totals must not be added again to the analysis.
export function reviewGroundSlab(input,mesh,zones){
  const {id,design:d,panels,rooms,extras}=input??{};
  const r={id,status:'NOT_CHECKED',rows:[],sections:[],loads:{transfer:false},designTransferAllowed:false,
    holds:['지반판 수압·자중과 실별 추가하중 대조 전용 · 상부 골조와 매트 하중 중복 가산 금지',
      '영구배수·공사 중 부력·차량 경로 지내력 및 단계별 수위 별도 확인']};
  const a=d?.anchor;
  if(!d||!positive(d.depth,d.cover,d.fc,d.fy,d.spacing,d.density,d.gammaWater)||d.depth<=2*d.cover||
      !bar(d.bar)||!Number.isFinite(d.head)||!Array.isArray(panels)||!panels.length||
      panels.some(p=>!p?.id||!positive(p.area)||p.thickness!==d.depth)||new Set(panels.map(p=>p.id)).size!==panels.length){
    r.holds.push('지반판 단면·순면적·수위·재료 확인');return r;
  }
  const area=panels.reduce((s,p)=>s+p.area,0),t=d.depth/1000;
  const self=d.density*t,pressure=d.gammaWater*Math.max(0,d.head+t);
  const net=pressure-self;
  if(!Number.isFinite(area+pressure+self+area*net)||!strengths(d,false).major.area){
    r.holds.push('지반판 물성·면적 단위 확인');return r;
  }
  const roomsRef=roomLoads(r,Array.isArray(rooms)?rooms:[],zones);
  Object.assign(r.loads,{area,self,pressure,net,selfKN:self*area,pressureKN:pressure*area,netKN:net*area,
    atTop:d.gammaWater*Math.max(0,d.head),rooms:roomsRef});
  if(roomsRef.length)r.holds.push('장비 중량·수조 용도와 수심·인접 기초 전달면 재확인');
  if(Array.isArray(mesh?.panels)){
    const ids=new Set(panels.map(p=>p.id)),matches=mesh.panels.filter(p=>ids.has(p?.id));
    const same=matches.length===ids.size&&new Set(matches.map(p=>p.id)).size===ids.size&&
      matches.every(m=>m.ground===true&&Math.abs(m.area-panels.find(p=>p.id===m.id).area)<=.000501);
    r.loads.groundMatched=same;
    if(!same)r.holds.push('상부 해석의 지반판 제외·면적 일치 확인');
  }
  if(positive(d.grid,d.capWidth)&&d.grid>d.capWidth){
    r.loads.service=[d.grid-d.capWidth,d.grid].map(span=>({span,M:net*(span/1000)**2/8,V:net*span/2000}));
    if(positive(d.waterCase?.pressure,d.waterCase?.dead)){
      const q=d.waterCase.pressure*pressure-d.waterCase.dead*self;
      r.loads.waterCase={...d.waterCase,q,strips:r.loads.service.map(({span})=>
        ({span,M:q*(span/1000)**2/8,V:q*span/2000}))};
    }
    r.holds.push('순수압의 단순지지 1 m 띠 참고값 · 실제 연속판·접촉·계수조합 및 국부전단 별도');
  }
  r.sections.push(strengths(d,false));
  if(extension(r,d)){
    r.sections.push(strengths(d,true));
    if(Array.isArray(extras))traceRows(r,extras);
    r.holds.push('표시선은 실제 철근 수량이 아님 · 양단 연장·단차·이음과 교차근 간섭 별도',
      '추가근은 한 간격 중앙에 동일 철근을 끼운 경우만 참고 · 실배근 변경 없음');
  }else if(a||extras?.length)r.holds.push('보강근 정착길이표와 실제 규격·강도 확인');
  contours(input,r);
  r.status='REVIEW';
  return r;
}

// Compare like combinations. Cell positions are not registration points:
// a peak on a different mesh can only be compared as a range diagnostic.
export function comparePileFields(group,plate,sources){
  const id=group?.id;
  const out={id,rows:[],holds:[],status:'NOT_CHECKED',service:null,designTransferAllowed:false};
  const refs=Array.isArray(sources)?sources.filter(x=>x?.id===id):[];
  if(!id||refs.length!==1||!Array.isArray(refs[0]?.fields)){
    out.holds.push('해당 매트의 원도·대응 자료 확인');return out;
  }
  const source=refs[0];
  const pass=plate?.id===id&&Array.isArray(plate.passes)?plate.passes.at(-1):null;
  const fine=pass?.rows?.length===1?pass.rows[0]:null;
  out.source={date:source.date,servicePage:source.servicePage};
  out.holds.push('조합별 절대 극값 참고 · 실제 요소 위치·격자·축부호·경계조건 및 반력 동일성 미확정');
  if(source.note)out.holds.push(source.note);
  if(!fine)out.holds.push('단일 비교 강성의 세분망 결과 필요');
  if(source.parallel!==true)out.holds.push('회전축 미확정 · 축별 수치차 비교 제외');
  for(const f of source.fields){
    const a=f?.values;
    const key={Mxx:'Mx',Myy:'My',Vxx:'Qx',Vyy:'Qy'}[f?.axis];
    if(typeof key!=='string'||!Array.isArray(a)||!a.length||!a.every(Number.isFinite)||
       !Array.isArray(f.lengths)||!f.lengths.every(x=>Number.isInteger(x)&&x>0)||
       f.lengths.reduce((s,x)=>s+x,0)!==a.length||![f.min,f.max].every(Number.isFinite)||f.max<f.min||
       f.unit!==(key.startsWith('M')?'kN·m/m':'kN/m')){
      out.holds.push('원도 성분·셀 개수·범례 확인');continue;
    }
    const min=a.reduce((s,x)=>Math.min(s,x)),max=a.reduce((s,x)=>Math.max(s,x));
    const minMatch=Math.abs(min-f.min)<=.5+1e-9,maxMatch=Math.abs(max-f.max)<=.5+1e-9;
    const v=fine?.peaksByCombo?.strength?.[key];
    const comparable=source.parallel===true&&f.combination==='1.2D+1.6L'&&v?.combo==='strength'&&
      minMatch&&maxMatch&&Number.isFinite(v.value);
    const printed=Math.max(Math.abs(f.min),Math.abs(f.max)),computed=comparable?Math.abs(v.value):null;
    out.rows.push({page:f.page,axis:f.axis,unit:f.unit,count:a.length,combination:f.combination,
      min,max,minMatch,maxMatch,printed,computed,at:comparable?v.at:null,
      delta:comparable?computed-printed:null,ratio:comparable&&printed>0?computed/printed:null,
      scope:comparable?'magnitude-only':'source-only',status:'NOT_CHECKED'});
  }
  const values=fine?.combos?.service?.reactions;
  if(Array.isArray(values)&&Array.isArray(group.piles)&&values.length===group.piles.length&&source.servicePage!=null){
    const sample=[];
    for(const [i,p] of group.piles.entries()){
      const v=values[i],q=p?.reference;
      if(q?.combination!=='D+L'||q.page!==source.servicePage||![v,q.printed,q.distance].every(Number.isFinite)||q.distance<0)continue;
      sample.push({delta:v-q.printed,distance:q.distance});
    }
    if(sample.length)out.service={count:sample.length,total:values.length,
      bias:sample.reduce((s,p)=>s+p.delta,0)/sample.length,
      meanAbsolute:sample.reduce((s,p)=>s+Math.abs(p.delta),0)/sample.length,
      maxOffset:sample.reduce((s,p)=>Math.max(s,p.distance),0),scope:'spatial-reference'};
  }
  if(out.rows.length)out.status='REVIEW';
  return out;
}
