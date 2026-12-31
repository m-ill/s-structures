import {appendTable,esc} from './reportKit.js';
import {levelText,projectGeometry} from './projectPlanGeometry.js';
import {drawProjectView} from './projectPlanDrawing.js';
import {enlargedPlans} from './projectPlanTiles.js';
import {planDetails} from './projectPlanDetails.js';
import {shortened} from './projectPlanPen.js';

export const projectPlanCss=`
#report.rep3 .page .pj-sheet {color:#182d3c;border:1.4px solid #182d3c;margin-top:3px}
#report.rep3 .page .pj-sheet h2 {margin:0;padding:9px 12px;display:flex;gap:12px;align-items:center;border:0;border-bottom:1.5px solid #182d3c}
#report.rep3 .page .pj-sheet h2 .st {font-size:17px;color:#182d3c}
#report.rep3 .page .pj-sheet h2 .sn {color:#006d70;font-weight:800}
#report.rep3 .page .pj-sheet h2 .ref {margin-left:auto;color:#485f6b}
.pj-sheet .pj-key,.pj-sheet .pj-sub {display:flex;align-items:center;justify-content:space-between;border-top:1px solid #a7b9c2;padding:6px 11px;gap:8px}
.pj-sheet .pj-sub {background:#eff4f5;border-bottom:1px solid #a7b9c2;padding-block:5px}
#report.rep3 .page .pj-sheet .pj-sub b {font-size:12px}
.pj-sheet .pj-key em {color:#aa3719;font-style:normal;font-weight:700}
.pj-sheet .pj-notes {border-top:1px solid #a7b9c2;color:#364b59;padding:6px 11px;line-height:1.6}
.pj-sheet .pj-notes b {display:inline-block;margin-right:9px;color:#182d3c}
.pj-sheet a.pj-go:hover text,.pj-sheet a.pj-go:focus text{fill:#006d70;text-decoration:underline}
.pj-sheet .pj-title {display:grid;grid-template-columns:2.2fr 1.7fr .67fr 1fr .7fr;border-top:1.5px solid #182d3c}
.pj-sheet .pj-title div {min-width:0;border-left:1px solid #a7b9c2;padding:6px 9px}
.pj-sheet .pj-title div:first-child {border-left:0}
#report.rep3 .page .pj-sheet .pj-title span {display:block;font-size:9px;color:#485f6b;letter-spacing:.5px}
#report.rep3 .page .pj-sheet .pj-title b {display:block;font-size:11.5px;line-height:1.9;white-space:nowrap}
`;

const keyNames={member:'부재',joint:'접합부',support:'지점',footing:'기초'};
const sub=(name,info)=>'<div class="pj-sub"><b>'+esc(name)+'</b><span>'+esc(info)+'</span></div>';
const sheetId=i=>'S-'+String(i+1).padStart(2,'0');

function legend(v) {
  const {kind,members,joints,footings,supports}=v;
  const info=kind==='floor'?'층 골조 '+members.length+'개 · 등록 접합부 '+joints.length+'곳':
    kind==='foundation'?'지점 표기 '+supports.length+'곳 · 기초 상세 '+footings.length+'건':
    '골조 '+members.length+'개 · 지점 '+supports.length+'곳';
  const changed=[...members,...joints,...footings].filter(x=>x.changed).length;
  const tag=changed?'<em>▲ 변경 '+changed+'건</em>':'';
  const caption=kind==='floor'?'Z = '+levelText(v.z):kind==='foundation'?'■ 지점':'절점 중심선 기준';
  return '<div class="pj-key"><span>'+info+'</span>'+tag+'<span>'+caption+'</span></div>';
}

function registerMissing(index,id,v,items) {
  const point=n=>[n.x,n.y,n.z].map(x=>Number(x.toFixed(6))).join(', ');
  for(const {r,kind} of items)
    index.push([id,keyNames[kind]+(r.changed?' ▲':''),r.id,point(r.a||r.node),r.b?point(r.b):'—']);
}

function notes(v,thin,missing,combined,extension) {
  const one='골조 절점으로 정한 축선 간 거리입니다. 방향은 전역축을 따릅니다. 슬래브·벽체·강체역은 별도 확인하세요.';
  const two=[];
  if(extension)two.push(extension);
  else if(v.kind==='floor'&&v.joints.length)two.push('색 점은 등록 접합부입니다.');
  if(v.projected)two.push('투영선의 교차만으로 부재 연결을 판단할 수 없습니다.');
  if((v.kind==='foundation'&&!v.footings.length)||combined)two.push('기초 치수는 별도 입력이 필요합니다.');
  if(v.members.some(m=>m.kind==='slope'))two.push('경사재는 점선으로 표시했습니다.');
  if(thin)two.push('밀집 축은 일부 생략했습니다.');
  if(missing)two.push('미표기 '+missing+'건은 도면 색인에서 확인하세요.');
  const info=two.length?two.join(' '):'배근의 이음·정착과 접합부 상세는 해당 계산 항목을 확인하세요.';
  return '<div class="pj-notes"><b>주기</b>'+one+'<br>'+info+'</div>';
}

function titleBlock(v,model,o,id) {
  const fields=[['프로젝트',o.project||model.projectName||'프로젝트명 미입력',18],
    ['도면명',v.kind==='foundation'?v.title:v.title+' · '+v.label,15],['축척','NTS',4],['개정',o.revision||o.sourceId||'검토용',7],['도면번호',id,5]];
  return '<div class="pj-title">'+fields.map(([k,t,max])=>'<div><span>'+k+'</span><b title="'+esc(t)+'">'+
    esc(shortened(t,max))+'</b></div>').join('')+'</div>';
}

function start(id,v,head) {
  return '<article class="pj-sheet" data-plan-sheet="'+id+'" data-plan-kind="'+v.kind+'">'+
    '<h2><span class="sn">'+id+'</span><span class="st">'+esc(head)+'</span>'+
    '<span class="ref">단비 구조계산서　/　검토용 · 시공 사용 불가</span></h2>';
}
const compact=(grid,v,next)=>grid.y.size===1&&v.kind==='floor'&&next?.kind==='foundation'&&!next.footings.length;
function sheet(model,options,views,i,grid,index) {
  const [v,base]=views,id=sheetId(i),head=v.title+' · '+shortened(v.label,17);
  const extra=[];
  const items=views.map(p=>{
    const d=drawProjectView(p,grid,base?276:622);
    const {groups,missing}=base?{groups:[],missing:d.missing}:enlargedPlans(p,d,grid);
    registerMissing(index,id,p,missing);
    for(const [n,rows] of groups.entries()) {
      const tag=sheetId(i+n+1);
      extra.push(start(tag,v,v.title+' 확대도 · '+id)+
        rows.map(r=>sub('구간 '+r.label,'원도 '+id+' / '+shortened(v.label,20))+r.art).join('')+
        '<div class="pj-notes">경계의 부재는 양쪽 구간에 표시됩니다. 구간 밖까지 이어지는 부재는 원도에서 확인하세요.'+
        '<br>치수는 모델 축선 간 거리입니다. 원도에 연결된 표기 및 변경 범례를 따릅니다.</div>'+
        titleBlock(v,model,options,tag)+'</article>');
    }
    return {...d,missing,html:(p===v?'':sub(p.title,p.label))+d.art+legend(p)};
  });
  const detail=planDetails(v),missing=items.reduce((n,t)=>n+t.missing.length,0);
  const extension=extra.length?'확대 구간도 '+sheetId(i+1)+'–'+sheetId(i+extra.length)+'.':'';
  const main=start(id,v,head)+items.map(t=>t.html).join('')+sub(detail.title,detail.reference)+detail.art+
    notes(v,items.some(t=>t.thin),missing,!!base,extension)+titleBlock(v,model,options,id)+'</article>';
  return [main,...extra];
}

// Unframed reportKit page bodies. The drawings lead the same report as the
// analysis. The preview and the exported pages share a single geometry owner.
export function projectPlanPages(model,options={}) {
  const {grid,views}=projectGeometry(model,options),pages=[],index=[];
  if(options.targets)grid.targets=options.targets;
  for(let i=0;i<views.length;i++) {
    const v=views[i],next=views[i+1],parts=[v];
    if(compact(grid,v,next)) {
      parts.push(next);i++;
    }
    pages.push(...sheet(model,options,parts,pages.length,grid,index));
  }
  pages[0]+='<style>'+projectPlanCss+'</style>';
  if(index.length)appendTable(pages,null,'도면 색인','기호 중첩 및 장문 표기',
    ['도면','종류','식별자','시작 또는 절점 X, Y, Z (m)','끝 X, Y, Z (m)'],index,
    '각 도면의 축선 및 실제 절점 좌표로 위치를 찾습니다. ▲는 변경된 항목입니다.',1,32,[9,10,31,25,25]);
  return pages;
}

export function projectDrawing(model,options={}) {
  const {grid,views}=projectGeometry(model,options);
  const i=options.index??0,v=views[i];
  if(!Number.isInteger(i)||!v)throw Error('PLAN_VIEW_REQUIRED');
  grid.rowTargets=options.rowTargets;
  return {views:views.map(p=>p.title+' · '+p.label),index:i,
   art:drawProjectView(v,grid,compact(grid,v,views[i+1])?276:622).art};
}
export function projectPlanPreview(model,options={}) {
  return projectDrawing(model,options).art;
}
