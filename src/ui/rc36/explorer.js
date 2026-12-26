import {calc,escape36 as esc,fmt,note,panel,table} from './views.js';

const regions={i:'시작 접합부',span:'순경간',j:'끝 접합부',cross:'경계 교차'};
const labels={detail:'기준',R35:'R35',R36:'R36'};
const option=(id,title)=>`<option value="${esc(id)}">${esc(title)}</option>`;
const options=obj=>Object.entries(obj).map(([k,v])=>option(k,v)).join('');
const key=r=>r.combo+' · '+r.memberId;
const filters={base:'기준안 초과',candidate:'변경안 초과',both:'같은 축·위치 겹침',missed:'최대점 검사 누락',
 component:'변경안 축별만 초과',vector:'변경안 합성도 초과',new:'변경안 신규',all:'전체 702쌍'};
export function explorer36(root,d,p){
 const q=d.paired.direct;
 root.innerHTML=panel('1.4배 초과 위치 추적','기본 강도조합 18개 × 39부재 · i단 기준의 물리 좌표로 대조합니다.',
  table(['골조','부재·조합','축','초과 구간','순경간 포함','축별만 초과','합성도 초과'],
   Object.keys(labels).map(k=>[labels[k],q[k].cases,q[k].axes,fmt(q[k].intervals),q[k].spanCases,q[k].onlyComponent,q[k].vectorCases]))+
  note('영점 부근에서 1차 모멘트가 작아도 판정에서 제외하지 않습니다. 합성값은 원인 확인용이며 축별 판정을 바꾸지 않습니다.')+
  (p?'':`<div class="start">${calc('position','702쌍 직접 계산 후 열기')}<span>세 골조의 18개 조합을 브라우저에서 계산합니다.</span></div>`))+
  (p?panel('부재·조합 선택','조합 또는 부재명으로 검색할 수 있습니다. 합성은 같은 좌표에서 양축 모멘트 크기를 비교합니다.',`
  <div class="fields">
   <label>변경안<select id="trial">${options({R36:'R36',R35:'R35'})}</select></label>
   <label>해석 경로<select id="route">${options({direct:'직접 2차',sway:'횡이동 확대'})}</select></label>
   <label>대상<select id="filter">${options(filters)}</select></label>
   <label>검색<input type="search" id="search" placeholder="예: BX11" autocomplete="off"></label>
  </div><div class="picker">
   <button id="prev" aria-label="이전 항목">←</button><select id="case" aria-label="조합과 부재"></select>
   <button id="next" aria-label="다음 항목">→</button><span id="matches" role="status"></span>
  </div><div id="caseView"></div>`,`<button data-save="positions" class="text">비교 CSV ↓</button>`):'');
 if(!p)return;
 const get=id=>root.querySelector('#'+id);
 let list=[],selected='MAX-WX-N · BX11';
 function current(r){return get('trial').value==='R35'?r[get('route').value]:r.trial[get('route').value];}
 function show(){
  const k=get('trial').value,m=get('route').value,i=get('case').selectedIndex;
  const r=list[i],view=get('caseView');
  get('matches').textContent=(r?i+1:0)+' / '+list.length+'쌍';
  get('prev').disabled=i<=0;
  get('next').disabled=i>=list.length-1||!r;
  get('case').disabled=!r;
  if(!r){view.innerHTML=note('일치하는 결과가 없습니다. 대상 또는 검색어를 바꿔 주세요.');return;}
  selected=key(r);
  const v=current(r),rows=[];
  for(const id of ['detail',k])for(const axis of ['My','Mz','vector']){
   for(const z of r[id][m][axis])rows.push([labels[id],axis==='vector'?'합성':axis,regions[z.area],
    fmt(z.start*1000,6),fmt(z.end*1000,6),fmt((z.end-z.start)*1000,6),
    z.x===undefined?'—':fmt(z.x*1000,6),z.amount===undefined?'—':fmt(z.amount,8)]);
  }
  const common=v.common.map(w=>w.axis+' '+fmt(w.start*1000,6)+' ~ '+fmt(w.end*1000,6)+' mm');
  const tests=[['기준 → '+k,v.fromDetail],[k+' → 기준',v.fromTrial]].filter(([,pt])=>pt);
  view.innerHTML=`<h3>${esc(selected)} <small>부재 길이 ${fmt(r.length)} m</small></h3>`+
   note(common.length?'같은 축에서 겹치는 범위  '+common.join(', '):'같은 축에서 겹치는 초과 구간이 없습니다.',!!common.length)+
   (rows.length?table(['골조','축','범위','시작 (mm)','끝 (mm)','폭 (mm)','초과점 (mm)','초과량 (kN·m)'],rows):note('두 안 모두 초과 구간이 없습니다.'))+
   (tests.length?'<h3>최대 초과점을 반대편 안에서 다시 검사</h3>'+
    table(['좌표 출처 → 검산안','축','좌표 (mm)','1차 (kN·m)','2차 (kN·m)','1.4배'],
     tests.map(([source,pt])=>[source,pt.axis,fmt(pt.x*1000,6),fmt(pt.first,8),fmt(pt.second,8),pt.exceeds?'초과':'이 점에서 이내'])):'')+
   note('두 안의 부재 최대점이 서로 다른 구간에 있을 수 있습니다. 같은 축의 모든 구간을 확인해야 합니다.');
 }
 function refresh(){
  const f=get('filter').value,m=get('route').value,k=get('trial').value,search=get('search').value.trim().toUpperCase();
  list=p.rows.filter(r=>{
   if(!key(r).includes(search))return false;
   const a=r.detail[m],b=r[k][m],v=current(r);
   return {base:a.worst,candidate:b.worst,both:v.common.length,
    missed:v.common.length&&!v.fromDetail?.exceeds&&!v.fromTrial?.exceeds,
    component:b.worst&&!b.vector.length,vector:b.vector.length,new:!a.worst&&b.worst,all:true}[f];
  });
  get('case').innerHTML=list.map(r=>option(key(r),key(r))).join('');
  if(list.some(r=>key(r)===selected))get('case').value=selected;
  show();
 }
 for(const f of ['trial','route','filter'])get(f).onchange=refresh;
 get('search').oninput=refresh;
 get('case').onchange=show;
 for(const [id,delta]of [['prev',-1],['next',1]])get(id).onclick=()=>{get('case').selectedIndex+=delta;show();};
 refresh();
}
