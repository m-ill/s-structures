import {outerHoopClosure} from '../../design/rc/outerHoopClosure.js';
import {REBAR_CATALOG_ID,rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';
import {footingBarLayout} from '../../design/foundation/footingBarLayout.js';
import {dimensions as mm} from './projectPlanGeometry.js';
import {accent,at,change,circle,gray,ink,light,line,profile,px,rect,shortened,svg,words} from './projectPlanPen.js';

const positive=x=>Number.isFinite(x)&&x>0;
const value=n=>Number.isFinite(n)?mm(n):'미입력';
const mark=b=>b?.designation||('Ø'+value(b?.diameter));
const pickChanged=(a,b)=>Number(b.changed)-Number(a.changed);

function graphic(title,rows) {
  const w=700/rows.length;
  return svg(700,157,title,rows.map((fn,i)=>
    '<g transform="translate('+at(i*w,0)+')">'+
    (i?line(0,0,0,157,light,.85):'')+fn(w)+'</g>').join(''));
}
function caption(r,title,w,details,shape) {
  const c=r.changed?change:ink;
  const wordsAt=(s,y,size,color,weight=400)=>
    words(w/2+7,y,shortened(s,(w/2-14)/size),size,color,weight,'start');
  return words(11,17,shortened(title,(w-22)/12),12,c,800,'start')+shape+
    details.map((t,i)=>wordsAt(t,41+i*18,i?10.5:11.5,i?gray:ink,i?400:700)).join('');
}

// Use only the registered path for the outer hoop. The sketch does not
// assume a hook, invent a closed rectangle or confer a detailing verdict.
function hoop(r,s,k) {
  if(!r.stirrups?.diameter||!r.tieClosure)return '';
  const path=outerHoopClosure(r,{B:s.b,H:s.h}).path;
  if(path?.status!=='OK'||!path.points.every(([,y,z])=>Math.abs(y)<s.h/2&&Math.abs(z)<s.b/2))return '';
  return '<path d="M'+path.points.map(([,y,z])=>at(k*z,-k*y)).join('L')+
    '" fill="none" stroke="'+accent+'" stroke-width="'+px(k*r.stirrups.diameter)+'" stroke-linecap="round"/>';
}

function section(m,w) {
  const s=m.section,r=m.regions[0],bars=r?.bars||[],tie=r?.stirrups;
  const c=m.changed?change:ink;
  const label=m.kind==='column'?'수직재':m.kind==='slope'?'경사재':'수평재';
  let art='',rows=[];
  if(s) {
    const k=Math.min((w/2-24)/s.b,98/s.h,1e4);
    art=profile(s,k,'#f1f5f6',c,1.1)+(r?hoop(r,s,k):'');
    const counts=new Map();
    for(const b of bars) {
      counts.set(mark(b),(counts.get(mark(b))||0)+1);
      if(![b.z,b.y].every(Number.isFinite)||!positive(b.diameter)||
          Math.abs(b.y)+b.diameter/2>s.h/2+1e-9||Math.abs(b.z)+b.diameter/2>s.b/2+1e-9) {
        art=profile(s,k,'#f1f5f6',c,1.1);
        rows=['주근 좌표 확인'];
        break;
      }
      art+=circle(k*b.z,-k*b.y,k*b.diameter/2,c);
    }
    art='<g transform="translate('+at(w/4+1,90)+')">'+art+'</g>';
    if(!rows.length) {
      const names=[...counts].map(([d,n])=>n+'-'+d);
      if(names.length>2)rows.push('주근 '+bars.length+'개',names.length+'개 규격');
      else if(names.length)rows.push(...names);
    }
    if(tie) {
      const name=r.stirrupCatalogId===REBAR_CATALOG_ID?
        rebarCatalogProduct({diameter:tie.diameter*1000}).designation:mark(tie);
      rows.push('횡근 '+name,'간격 '+value(tie.spacing));
    }
    if(positive(r?.cover))rows.push('피복 '+mm(r.cover));
    if(!r&&!['PIPE','H','BOX'].includes(s.name))rows.push('배근 미입력');
    if(['PIPE','H','BOX'].includes(s.name)) {
      rows.push(s.name,positive(s.web)?'두께 '+mm(s.web):'두께 미입력');
      if(positive(s.flange)&&s.name==='H')rows.push('플랜지 '+mm(s.flange));
    }
    rows.unshift(mm(s.b)+' × '+mm(s.h));
  }else rows=['단면 별도 확인',m.sectionId];
  const range=r&&(m.regions.length>1||r.start!==0||r.end!==1)?' · '+r.start+'–'+r.end+' L':'';
  return caption(m,label+'   '+m.id+range,w,rows,art);
}

function uniqueSections(members) {
  const chosen=[],seen=new Set();
  for(const m of [...members].sort(pickChanged)) {
    const type=m.kind==='beam'?(Math.abs(m.ax.x[0])>=Math.abs(m.ax.x[1])?'X':'Y'):m.kind;
    if(!seen.has(type)) { chosen.push(m);seen.add(type); }
    if(chosen.length===3)return chosen;
  }
  for(const m of members)if(chosen.length<3&&!chosen.some(t=>t.sectionId===m.sectionId))chosen.push(m);
  return chosen;
}

function foundation(f,w,face) {
  const {r,b,h}=f,k=Math.min((w/2-24)/b,102/h);
  let art=rect(-b*k/2,-h*k/2,b*k,h*k,'#f5f8f9',ink,1.1);
  const rows=[mm(b)+' × '+mm(h)];
  for(const axis of ['B','L']) {
    const layout=footingBarLayout(r,face,axis);
    if(layout.status!=='OK') { rows.push(axis+' 검사 필요'); continue; }
    const bar=r.reinforcement[face+axis];
    rows.push(axis+'  '+layout.count+'-'+mark(bar),'최대 간격 '+mm(layout.maximumSpacing));
    const a=layout.bodyLength*k/2;
    for(const p of layout.positions) {
      const c=axis==='B'?ink:accent,d=Math.max(.5,bar.diameter*k);
      const x=(p-b/2)*k,y=(h/2-p)*k;
      art+=axis==='B'?line(-a,y,a,y,c,d):line(x,-a,x,a,c,d);
    }
  }
  if(positive(r.columnWidth)&&positive(r.columnDepth)&&
     Math.abs(f.node.x-f.x)+r.columnWidth/2<=b/2&&Math.abs(f.node.y-f.y)+r.columnDepth/2<=h/2)
    art+=rect((f.node.x-f.x-r.columnWidth/2)*k,(f.y-f.node.y-r.columnDepth/2)*k,r.columnWidth*k,r.columnDepth*k,'none',ink,1.4);
  return caption(f,(face==='bottom'?'하부근   ':'상부근   ')+f.id,w,rows,
    '<g transform="translate('+at(w/4+1,88)+')">'+art+'</g>');
}

const supportNames={fixed:'고정',pin:'핀',roller:'롤러',spring:'스프링',custom:'지정 구속'};
function baseNotes(v,f,w) {
  const data=f?.r;
  const vals=data?[['기초 두께',value(data.thickness)],['피복',value(data.cover)],
    ['기둥 편심 X',value(data.columnOffsetX??0)],['기둥 편심 Y',value(data.columnOffsetY??0)],
    ['지점',f.node.id]]:v.supports.slice(0,5).map(n=>[n.id,supportNames[n.support]||'조건 확인']);
  return words(12,17,data?'기초 형상 · mm':'지점 조건',12,ink,800,'start')+
    vals.map(([k,t],i)=>words(12,43+i*22,shortened(k,(w*.5-16)/11),11,gray,400,'start')+
      words(w-12,43+i*22,shortened(t,(w*.5-16)/11),11,ink,700,'end')).join('');
}
export function planDetails(v) {
  if(v.kind==='foundation') {
    const f=[...v.footings].sort(pickChanged).find(x=>x.b&&x.h);
    if(f)return {title:'대표 기초 배근도',reference:'B는 X방향, L은 Y방향 · 단위 mm',
      art:graphic('기초 상하부 배근',[w=>foundation(f,w,'bottom'),w=>foundation(f,w,'top'),w=>baseNotes(v,f,w)])};
    return {title:'지점 조건',reference:'기초 형상 미표시 · 지점별 상세 입력 확인',
      art:graphic('대표 지점',[w=>baseNotes(v,null,w)])};
  }
  return {title:'대표 부재 단면',reference:'폭 × 높이 · mm / 국부 +y 위, +z 오른쪽 / 주근과 등록된 외곽 띠만 표시',
    art:graphic('대표 부재 단면도',uniqueSections(v.members).map(m=>w=>section(m,w)))};
}
