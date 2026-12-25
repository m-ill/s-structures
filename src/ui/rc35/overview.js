import {esc} from '../../report/danb/reportKit.js';
import {names35} from '../../design/rc31/rc35Results.js';

import {five35} from '../../design/rc31/rc35Five.js';

// Compact, read-only reference. A live run with a different result must flag the change.

// [column width, column ends >5%, direct ends, transferred ends,
//  direct intervals, intervals with a first zero, partial footings (sway), sway >5%, both >5%]
export const reference35=Object.freeze({
 detail:[660,46,12,16,6568,6556,8,86,42],
 S40:[660,28,4,4,6578,6574,8,62,20],
 C675:[675,8,4,8,6570,6566,12,48,0],
 R35:[675,8,0,0,6574,6574,8,50,0]
});
export function matches35(r,f=five35(r).totals.sway){
 const s=r.summary;
 return [Math.round(r.geometry[0].h*1000),s.five,s.direct.ends,s.sway.ends,s.direct.intervals,
  s.direct.zeroes,r.foundation.sway.partial,f.over,f.alsoDirect].every((n,i)=>reference35[r.trial][i]===n);
}
export const fmt=(n,d=3)=>n==null?'—':n.toLocaleString('ko-KR',{maximumFractionDigits:d});
export const article=(title,sub='')=>`<div class="title"><h2>${esc(title)}</h2><span>${esc(sub)}</span></div>`;
export function grid(head,rows,cls=''){
 return `<div class="scroll ${cls}"><table><thead><tr>${head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')}</tr></thead>
 <tbody>${rows.map(a=>'<tr>'+a.map((x,i)=>i?'<td>'+esc(x)+'</td>':'<th scope="row">'+esc(x)+'</th>').join('')+'</tr>').join('')}</tbody></table></div>`;
}
export const stats=items=>'<div class="stats">'+items.map(([label,value,sub,alarm])=>
 `<div><span>${esc(label)}</span><b class="${alarm?'warning':''}">${esc(value)}</b><small>${esc(sub)}</small></div>`).join('')+'</div>';

// Frame centre lines in metres. Projection is illustrative, not a shop drawing.
export function frameSVG(selected='C101'){
 const xy=(i,j,z)=>[168+142*i-70*j,220+46*i+23*j-z*19.4];
 let svg='',accent='';
 const path=(id,a,b,width,col)=>{
  const active=id===selected;
  const line=`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${active?'#ffb752':col}" stroke-linecap="round" stroke-width="${active?7:width}"/>`;
  if(active)accent=line+`<circle cx="${a[0]}" cy="${a[1]}" r="5" fill="white" stroke="#ea902d" stroke-width="3"/>`;
  else svg+=line;
 };
 const levels=[0,3.6,6.6,9.6];
 for(let l=0;l<=3;l++){
  const z=levels[l];
  for(let i=0;i<2;i++)for(let j=0;j<3;j++){
   const a=xy(i,j,z);
   if(!l){svg+=`<path d="M${a[0]} ${a[1]-5}l11 4v5l-11 4-11-4v-5z" fill="#7fabb9"/>`;continue;}
   path('C'+l+i+j,xy(i,j,levels[l-1]),a,4.6,'#a8ccd4');
   if(i===0)path('BX'+l+j,a,xy(1,j,z),3.8,'#72b7b4');
   if(j<2)path('BY'+l+i+j,a,xy(i,j+1,z),3.8,'#699da9');
  }
 }
 return `<svg role="img" aria-label="기둥 18개와 보 21개 중 ${esc(selected)} 부재를 주황색으로 강조" viewBox="0 0 365 331">
  <defs><pattern id="dots" patternUnits="userSpaceOnUse" width="15" height="15"><circle cx="2" cy="2" r=".7" fill="#6e9bb0" opacity=".35"/></pattern></defs>
  <rect width="365" height="331" fill="url(#dots)"/>
  <g fill="#98bfcd" font-size="11">${levels.map((z,i)=>`<text x="325" y="${270-19.4*z}">${i?i+'F':'GL'}</text>`).join('')}</g>
  ${svg}${accent}</svg>`;
}

export function intro35(trial){
 const [,five,direct,sway,zones,zeros,base,magnified,common]=reference35[trial];
 return `<div class="reference"><section>
  <span class="kicker">저장된 검증 결과 · ${esc(names35[trial])}</span>
  <h2>단부와 부재 내부를<br>같은 조합으로 비교합니다</h2>
  <p>세 층에 걸친 기둥 18개와 보 21개를 검토합니다. 직접 2차 해석과 횡이동 확대법은 각각 계산합니다.</p>
  <div class="scope"><span>기본 18</span><span>우발편심 16</span><span>추가 42</span><span>추가 편심 24</span></div>
 </section><figure>${frameSVG()}<figcaption>3층 RC 골조 · 기준 위치 C101</figcaption></figure></div>
 ${stats([['기둥 단부 5% 초과',five+' / '+magnified+'건','직접 / 주 확대 · 공통 '+common+'건',five||magnified],['단부 1.4배 초과',direct+' / '+sway+'건','직접 / 확대',direct+sway],
 ['내부 및 단부 초과 구간',fmt(zones)+'개','1차 영점 포함 '+fmt(zeros)+'개',true],['기초 부분 접촉',base+'건','확대법 600건 중',base]])}
 <section class="panel">${article('네 모델 비교','모델마다 동일한 100개 조합')}
 ${grid(['모델','기둥 폭 (mm)','5% 직접 / 확대','공통 5%','직접 1.4 단부','확대 1.4 단부','직접 초과 구간','확대 부분 접촉'],
 Object.entries(reference35).map(([k,[b,a,d,s,n,,f,v,h]])=>[names35[k],b,a+' / '+v,h,d,s,fmt(n),f]))}
 <p class="muted">재현 시험에서 저장한 결과입니다. 횡구속 판정에는 직접해를 사용하고 확대법은 민감도로 비교합니다. 공통 수는 같은 조합·편심·부재·축·단부가 두 방법에서 모두 5%를 초과한 횟수입니다.</p></section>
 <aside class="notice"><b>설계 전 검토 필요</b> 단부 초과가 없어도 내부 변곡점 부근의 1.4배 초과는 유지됩니다. 후보는 원본에 반영되지 않으며 지반 검토와 제작 승인은 별도로 필요합니다.</aside>`;
}
