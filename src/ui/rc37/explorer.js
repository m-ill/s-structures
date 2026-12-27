import {esc} from '../../report/danb/reportKit.js';
import {moment37} from '../../design/rc31/rc37Scope.js';
import {badge,table,fixed,fmt} from './views.js';

const min=Math.min,max=Math.max;
const choices=(values,selected)=>values.map(([v,k])=>`<option value="${esc(v)}"${String(v)===String(selected)?' selected':''}>${esc(k)}</option>`).join('');
const names=list=>[...new Set(list)].sort().map(k=>[k,k]);
const opt=(key,name,values,s)=>`<label>${name}<select data-field="${key}">${choices(values,s[key])}</select></label>`;
const range=(a,b)=>(a+b)/2;
const labels={overlap:'같은 축 일부 중첩',relocated:'두 모델의 초과 위치 이동',clearBoth:'두 모델 모두 초과 없음',added:'수정 후 발생',removed:'수정 후 해소'};
const fmt6=n=>fixed(n,6);
const groupKey=t=>t.member+'/'+t.combo+'/'+t.offset;

function chart(t,axis,focus,near,x){
 const active=t.zones.filter(z=>z.axis===axis),L=t.length;
 const w=focus?focus.end-focus.start:0;
 const left=near&&w?max(0,focus.start-.55*w):0;
 const right=near&&w?min(L,focus.end+.55*w):L;
 const X=n=>68+650*(n-left)/(right-left);
 const points=[...Array(201)].map((_,i)=>left+(right-left)*i/200);
 points.push(left,right,x);
 for(let i=0;i<=8;i++)points.push(i*L/8);
 for(const z of active)points.push(z.start,z.end,z.x,z.witness?.x);
 const arr=points.filter(v=>Number.isFinite(v)&&v>=left&&v<=right).sort((a,b)=>a-b).map(p=>moment37(t,axis,min(L,p)));
 const high=max(1e-9,...arr.map(v=>max(1.4*Math.abs(v.one),Math.abs(v.two))));
 const Y=y=>220-180*(y/high),d=(v,n=2)=>Number(v.toFixed(n));
 const line=(x1,y1,x2,y2,c='#bdcbd0',dash='')=>`<path d="M${x1} ${y1} L${x2} ${y2}" fill="none" stroke="${c}" stroke-dasharray="${dash||'none'}"/>`;
 const text=(x,y,s,pos='middle')=>`<text x="${x}" y="${y}" font-size="13" fill="#496070" text-anchor="${pos}">${esc(s)}</text>`;
 const poly=(f,c)=>`<polyline fill="none" stroke="${c}" stroke-width="2.6" points="${arr.map(v=>d(X(v.x))+','+d(Y(f(v)))).join(' ')}"/>`;
 let svg='<rect x="68" y="25" width="650" height="195" fill="#f7f9fa"/>';
 for(const z of active){
  const a=max(left,z.start),b=min(right,z.end);
  if(b<=a)continue;
  svg+=`<rect x="${X(a)}" y="25" width="${max(.5,X(b)-X(a))}" height="195" fill="#fae2d3"/>`;
 }
 for(const v of [0,.5,1])svg+=line(68,Y(high*v),718,Y(high*v),'#d5e0e3')+text(61,Y(high*v)+4,d(high*v,high<.001?7:high<1?4:2),'end');
 for(let i=0;i<=4;i++){
  const p=left+(right-left)*i/4;
  svg+=text(X(p),244,fixed(p,near?6:3),i===4?'end':i===0?'start':'middle');
 }
 for(const x of [t.lo,t.hi])if(x>left&&x<right)svg+=line(X(x),23,X(x),220,'#758997','5 4');
 const p=moment37(t,axis,x);
 svg+=poly(v=>Math.abs(v.one)*1.4,'#0a766e')+poly(v=>Math.abs(v.two),'#a74729');
 svg+=line(X(x),22,X(x),222,'#162e40','3 2');
 for(const [y,c]of [[Math.abs(p.one)*1.4,'#0a766e'],[Math.abs(p.two),'#a74729']])
  svg+=`<circle cx="${X(x)}" cy="${Y(y)}" r="4" fill="${c}" stroke="white"/>`;
 svg+=text(69,15,'kN·m','start')+text(715,15,'i단에서의 거리 (m)','end');
 return {left,right,p,svg:`<svg viewBox="0 0 760 255" role="img" aria-label="${t.member} ${axis}의 같은 위치 1.4배 한계와 총모멘트">${svg}</svg>`};
}

export function ledger37(root,q,mesh,s,refresh){
 const route=s.method,study=q[s.track][route],ledger=study.ledger;
 const changes=new Map(q.change[route].rows.map(z=>[z.key,z.type]));
 const sensitive=t=>route==='direct'&&mesh.sensitive.some(a=>a.combo===t.combo&&a.member===t.member);
 const filter=t=>({all:true,over:t.over,gap:!t.over,moved:changes.get(groupKey(t))==='relocated',edge:sensitive(t)})[s.filter];
 const kept=ledger.filter(filter);
 const members=names(kept.map(t=>t.member)),rows=kept.filter(t=>!s.member||s.member===t.member);
 if(!rows.length&&s.member){s.member='';s.index=0;return ledger37(root,q,mesh,s,refresh);}
 const r=rows[s.index]??rows[0];
 if(!r){
  root.innerHTML='<article class="panel"><h2>선택 조건에 해당하는 쌍이 없습니다.</h2><button id="allPairs">전체 보기</button></article>';
  root.querySelector('#allPairs').onclick=()=>{s.filter='all';refresh();};return;
 }
 s.index=rows.indexOf(r);
 const z=r.zones[s.zone]??r.zones[0],axis=z?.axis??(r.fields[s.axis]?s.axis:'Mz');
 const active=s.track==='original'?'proposed':'original';
 const other=q[active][route].ledger.find(v=>groupKey(v)===groupKey(r));
 const showName=s.track==='original'?'R35':'J37';
 const jump=(k,v)=>`<button data-jump="${k}">${v}</button>`;
 const zoom=!!z&&s.near;
 const [start,end]=z?[z.start,z.end]:[0,r.length];
 const labelsList=[['all','전체'],['over','초과'],['gap','초과 없음'],['moved','8분할 위치 이동']];
 if(route==='direct')labelsList.push(['edge','분할에 민감한 4쌍']);
 root.innerHTML=`<article class="panel">
  <div class="row head"><h2>기본 18조합 · ${fmt(ledger.length)}쌍</h2><small>부재·조합별 직접 계산 · ${study.basic.over}쌍 초과</small></div>
  <div class="filters">
   ${opt('track','모델',[['proposed','J37 수정안'],['original','R35 원안']],s)}
   ${opt('method','경로',[['direct','직접 2차'],['sway','횡변위 확대']],s)}
   ${opt('filter','판정',labelsList,s)}
   ${opt('member','부재',[['','전체 부재'],...members],s)}
   ${opt('index','부재 / 조합',rows.map((t,i)=>[i,t.member+' · '+t.combo]),s)}
  </div>
  <div class="pager"><button id="prev" ${s.index?'':'disabled'}>← 이전</button>
   <span>${s.index+1} / ${rows.length}</span>
   <button id="next" ${s.index+1===rows.length?'disabled':''}>다음 →</button>
   <button data-file="members">702쌍 CSV</button><button data-file="zones">${fmt(q.proposed[route].basic.intervals)}구간 CSV · J37</button>
  </div>
 </article>
 <article class="panel">
  <div class="row"><h2>${showName} · ${esc(r.member)} <small>${esc(r.combo)}</small></h2>
   <div class="actions">${badge(r.over?'1.4배 초과':'초과 없음',r.over)}${badge(labels[changes.get(groupKey(r))],false)}</div>
  </div>
  <p>${r.role==='COMPRESSION'?'압축 기둥':'구속 보'} · L = ${fixed(r.length)} m · 면 x = ${fixed(r.lo,4)}, ${fixed(r.hi,4)} m · ${r.clear?'순경간에도 초과 구간 있음':'순경간 초과 없음'}</p>
  ${sensitive(r)?'<p class="warning">두 모델의 초과 구간이 겹치는지는 분할 수에 민감합니다. 두 골조 모두에서 1.4배를 넘습니다.</p>':''}
  <div class="actions intervals">
   ${r.zones.length?r.zones.map((v,i)=>`<button data-zone="${i}" aria-pressed="${v===z}">${v.axis} · ${fixed(1000*(v.end-v.start),4)} mm</button>`).join(''):
    ['My','Mz'].map(k=>`<button data-axis="${k}" aria-pressed="${axis===k}">${k}</button>`).join('')}
   ${z?'<button id="zoom">'+(zoom?'전 길이':'해당 구간 확대')+'</button>':''}
  </div>
  <div class="legend plotkey"><span>1.4 × |MⅠ|</span><span>|MⅡ|</span><span>초과 구간</span></div>
  <div id="chart" title="그래프에서 검산할 위치를 선택하세요"></div>
  <div class="row slider"><label for="station">검산 위치</label><input type="range" min="0" max="5000" id="station"><output id="distance" for="station"></output></div>
  <div class="reading" aria-live="polite"></div>
  <div class="actions">${z?jump('peak','초과 최대점')+jump('witness','비영점 확인'):''}${jump('i','i면')}${jump('j','j면')}</div>
  <p class="muted">그래프의 두 선은 절댓값입니다. 수치에는 부호를 유지합니다. 세로 점선은 지지면과 검산 위치입니다. 확대할 때 세로 축도 바뀝니다.</p>
 </article>
 <article class="panel">
  <div class="row head"><h2>같은 부재·조합의 초과 구간</h2><small>위치 m · 모멘트 kN·m</small></div>
  ${!r.over&&!other.over?'<p>두 모델 모두 초과 구간이 없습니다.</p>':table(['모델','축','시작','끝','최대 Δ','비영점 x','MⅠ','MⅡ','강도비'],
    [r,other].flatMap(v=>v.zones.map(m=>[v===r?showName:active==='original'?'R35':'J37',m.axis,...[m.start,m.end,m.amount,m.witness?.x,m.witness?.first,m.witness?.second,m.witness?.capacityRatio].map(fmt6)])))}
  <p>비영점은 1차 모멘트가 0이 아닌 같은 위치를 뜻합니다. 강도비는 전체 재계산 후 J37의 비영점 위치에서만 표시됩니다.</p>
 </article>`;
 const get=id=>root.querySelector('#'+id);
 const update=(key,value)=>{
  const old=r;
  s[key]=value;s.zone=0;s.x=null;
  if(key==='method'||key==='track'){
   s.filter='all';s.member=old.member;
   s.index=q[s.track][s.method].ledger.filter(a=>a.member===s.member).findIndex(a=>a.combo===old.combo);
  }else if(key!=='index'){
   s.index=0;
   if(key==='filter')s.member='';
  }
  refresh();
  root.querySelector('[data-field="'+key+'"]')?.focus({preventScroll:true});
 };
 for(const v of root.querySelectorAll('select'))v.onchange=()=>update(v.dataset.field,v.dataset.field==='index'?Number(v.value):v.value);
 for(const [k,step]of [['prev',-1],['next',1]])get(k).onclick=()=>update('index',s.index+step);
 for(const btn of root.querySelectorAll('[data-zone]'))btn.onclick=()=>{s.zone=Number(btn.dataset.zone);s.x=null;s.near=true;refresh();};
 for(const btn of root.querySelectorAll('[data-axis]'))btn.onclick=()=>{s.axis=btn.dataset.axis;s.x=null;refresh();};
 if(z)get('zoom').onclick=()=>{s.near=!s.near;s.x=null;refresh();};
 for(const v of root.querySelectorAll('[data-jump]'))v.onclick=()=>{
  const key=v.dataset.jump;
  s.x={peak:z?.x,witness:z?.witness.x,i:r.lo,j:r.hi}[key];
  s.near=key==='peak'||key==='witness';
  refresh();
 };
 const defaults=z?z.witness.x:range(start,end);
 let domain;
 function show(x){
  s.x=x;
  const val=chart(r,axis,z,zoom,x);
  domain=val;
  const {left,right,svg,p}=val;
  get('chart').innerHTML=svg;
  get('station').value=Math.round(5000*(x-left)/(right-left));
  get('station').setAttribute('aria-valuetext',fixed(x,8)+' m');
  get('distance').textContent=fixed(x,8)+' m';
  root.querySelector('.reading').innerHTML=`<span>MⅠ <b>${fixed(p.one,8)}</b></span>
   <span>MⅡ <b>${fixed(p.two,8)}</b></span><span>Δ <b>${fixed(p.extra,8)}</b></span>
   <span>|Ⅱ/Ⅰ| <b>${fixed(p.ratio,5)}</b></span>${badge(p.exceeds?'이 위치 초과':'이 위치 한계 이내',p.exceeds)}`;
 }
 show(s.x==null?defaults:s.x);
 const inspect=t=>show(min(r.length,max(0,domain.left+(domain.right-domain.left)*max(0,min(1,t)))));
 get('station').oninput=e=>inspect(Number(e.target.value)/5000);
 get('chart').onclick=e=>{
  const box=get('chart').querySelector('svg').getBoundingClientRect();
  inspect(((e.clientX-box.left)*760/box.width-68)/650);
 };
}
