import {inside} from '../../design/garage/grid.js';
import {esc} from './reportKit.js';
import {projectPlanCss} from './projectPlans.js';

const compact=v=>Math.round(v*10)/10;
const pair=(p)=>p.map(compact).join(',');
const center=([x,y,u,v])=>[(x+u)/2,(y+v)/2];
function box(points) {
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
const intersects=([x,y,u,v],[x0,y0,x1,y1])=>u>=x0&&v>=y0&&x<=x1&&y<=y1;
// A long bent strip can surround a completely empty drawing tile.
// Intersect its actual edges, not just the extent of the entire strip.
function segmentIn(p,q,b) {
  let low=0,high=1;
  for (let i=0;i<2;i++) {
    const d=q[i]-p[i];
    if(d===0){
      if(p[i]<b[i]||p[i]>b[i+2])return false;
      continue;
    }
    const a=(b[i]-p[i])/d,c=(b[i+2]-p[i])/d;
    low=Math.max(low,Math.min(a,c));
    high=Math.min(high,Math.max(a,c));
    if(low>=high)return false;
  }
  return true;
}
function visible(s,b) {
  if(!intersects(s.box,b))return false;
  if(s.piles?.some(([x,y])=>x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3]))return true;
  if(s.lines?.length)return s.lines.some(line=>line.slice(1).some((p,i)=>segmentIn(line[i],p,b)));
  const a=s.points;
  return a.some((p,i)=>segmentIn(p,a[(i+1)%a.length],b))||
    a.length>2&&inside(center(b),a)&&!s.r.holes?.some(h=>inside(center(b),h));
}
const mm=n=>Math.round(n).toLocaleString('en-US');
const seg=([x,y],[u,v],stroke,w=1,extra='')=>'<path d="M'+pair([x,y])+' L'+pair([u,v])+'" stroke="'+stroke+'" stroke-width="'+compact(w)+'" '+extra+'/>';
const text=(x,y,t,size=10,color='#274252',extra='')=>'<text x="'+compact(x)+'" y="'+compact(y)+
  '" text-anchor="middle" font-size="'+size+'" fill="'+color+'" '+extra+'>'+esc(t)+'</text>';
const rect=(cx,cy,b,h,deg=0)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>{
  const c=Math.cos(deg*Math.PI/180),s=Math.sin(deg*Math.PI/180);
  return [cx+(i*c*b-j*s*h)/2,cy+(i*s*b+j*c*h)/2];
});
const circle=(x,y,r,fill,stroke)=>'<circle cx="'+compact(x)+'" cy="'+compact(y)+'" r="'+compact(r)+'" stroke-width=".7" fill="'+fill+'" stroke="'+stroke+'"/>';
const color={slab:'#eff4f4',RC:'#f4f6f6',HCS:'#d2eeea',DECK:'#f5efd9',PC:'#007474',column:'#153746',wall:'#435560',beam:'#435865',pile:'#995029'};
const unit=(v,l)=>l+String(v).padStart(2,'0');
const sameLevel=(f,l)=>f.level===l.id;
export function garageSheets(g) {
  const a=g.layout.axes??{},list=[],detail=[];
  const groups=[...g.piles.caps,...g.piles.mats,...g.piles.walls];
  for (const [i,l] of g.layout.levels.entries()) {
    const under=g.layout.levels[i-1],base=!i;
    const shapes=[];
    const add=(kind,r,points,other={})=>shapes.push({kind,r,points,box:box(points),...other});
    if (l.outline) add('outline',l,l.outline);
    for(const r of [...l.slabs,...l.stairs??[]])add('slab',r,r.polygon);
    for(const r of l.cores??[])add('core',r,r.polygon);
    for(const r of l.voids??[])add('opening',r,r.polygon);
    for(const f of groups.filter(f=>sameLevel(f,l))) {
      const s=f.spec,x=f.centerX??f.x,y=f.centerY??f.y;
      const points=s?rect(x,y,s.width,s.length):f.polygon??[];
      const lines=points.length?[]:f.boundaries??[];
      add('pile',f,points.length?points:lines.length?lines.flat():f.piles.map(p=>[p.x,p.y]),{lines,piles:s?s.piles.map(p=>[x+p.x,y+p.y]):f.piles.map(p=>[p.x,p.y]),diameter:(s??f).diameter});
    }
    const vertical=under??l;
    for(const r of l.beams)add('beam',r,[r.a,r.b]);
    for(const r of vertical.walls)add('wall',r,[r.a,r.b]);
    for(const r of vertical.columns)add('column',r,rect(r.x,r.y,r.b,r.h,r.rotation));
    if (under) for(const r of l.columns) if (!vertical.columns.some(c=>c.x===r.x&&c.y===r.y))
      add('column',r,rect(r.x,r.y,r.b,r.h,r.rotation),{start:true});
    const all=shapes.filter(s=>!['core','opening'].includes(s.kind));
    if(!all.length)continue;
    let [x,y,u,v]=box(all.flatMap(t=>[[t.box[0],t.box[1]],[t.box[2],t.box[3]]]));
    if(u-x<1000) {x-=1200;u+=1200;}
    if(v-y<1000) {y-=1200;v+=1200;}
    const l0={level:l.id,z:l.z,sheet:l.sheet,base,axes:a,shapes,extent:[x,y,u,v],
      title:l.id+' '+(base?'기초 및 기둥 배치도':'구조 평면도'),
      counts:[l.beams.length,vertical.columns.length,vertical.walls.length,l.slabs.length],
      piles:shapes.reduce((n,p)=>n+(p.piles?.length??0),0)};
    list.push(l0);
    const nx=Math.ceil((u-x)/40000),ny=Math.ceil((v-y)/46000);
    if (nx*ny<=1||nx*ny>120) continue;
    const dx=(u-x)/nx,dy=(v-y)/ny,tiles=[];
    for (let j=0;j<ny;j++) for(let k=0;k<nx;k++) {
      const extent=[x+dx*k,v-(j+1)*dy,x+dx*(k+1),v-dy*j];
      if (!all.some(s=>!['slab','outline'].includes(s.kind)&&visible(s,extent)))continue;
      const id=String.fromCharCode(65+Math.floor(k/26)%26).repeat(k>=26?1:0)+String.fromCharCode(65+k%26)+(j+1);
      const part={...l0,extent,tile:id,title:l.id+' 확대 평면도 · '+id};
      detail.push(part);tiles.push(part);
    }
    l0.tiles=tiles;
  }
  const pages=[...list,...detail];
  for(const [i,p] of pages.entries()) {p.code=unit(i+1,'S-');p.number=i+1;}
  return pages;
}

function gridLayout(sheet,screen,width,height){
  const lines=[],labels=[];
  for(const axis of ['x','y']) {
    const X=axis==='x',last=X?0:1,groups=sheet.axes[axis]??[];
    const a=groups.filter(v=>v.mm>=sheet.extent[last]&&v.mm<=sheet.extent[last+2]);
    let prev;
    for(const {id,mm:n} of a) {
      const pos=screen([n,n])[last];
      const point=d=>X?[pos,d]:[d,pos];
      lines.push(seg(point(30),point(X?height-34:width-24),'#a4b3bb',.6,'stroke-dasharray="5 3 1 3"'));
      if (prev&&Math.abs(prev.pos-pos)<23)continue;
      const [cx,cy]=point(19);
      labels.push(circle(cx,cy,10,'#fff','#677e88'),text(cx,cy+3,id,9));
      if (prev&&Math.abs(prev.pos-pos)>35) {
        const mid=(pos+prev.pos)/2;
        labels.push(X?text(mid,39,mm(n-prev.n),9):text(41,mid+3,mm(n-prev.n),9,'#51666d','transform="rotate(-90 41 '+mid+')"'));
      }
      prev={pos,n};
    }
  }
  return [lines.join(''),labels.join('')];
}

export function garagePlan(sheet,{index,live=false,targets,selected,legend=true}={}) {
  const width=680,height=764,pad=53;
  const [x,y,u,v]=sheet.extent,scale=Math.min((width-2*pad)/(u-x),(height-2*pad)/(v-y));
  const screen=([a,b])=>[width/2+scale*(a-(x+u)/2),height/2-scale*(b-(y+v)/2)];
  const path=points=>'M'+points.map(p=>pair(screen(p))).join(' L')+'Z';
  const clip='ga'+sheet.number;
  const [grid,axis]=gridLayout(sheet,screen,width,height);
  const border=[x-500,y-500,u+500,v+500];
  const [lo,hi]=[screen([border[0],border[3]]),screen([border[2],border[1]])];
  const group=(id,svg,label,essential=false)=>{
    const k=index?.get(id);
    const content='<title>'+esc(label)+'</title>'+svg;
    if (live&&k!=null)return '<g class="pg-hit" data-trace-row="'+k+'"'+(essential?' role="button" tabindex="0"':'')+'>'+content+'</g>';
    const page=targets?.get(id);
    return page?'<a href="#pj-page-'+page+'">'+content+'</a>':'<g>'+svg+'</g>';
  };
  let layers='',tags='',zones='';
  const crowded=[];
  const detail=!sheet.tiles||!!sheet.tile;
  const tag=(s,raw,ink)=>{
    const [cx,cy]=screen(center(s.box));
    const v=String(raw??'').slice(0,18);
    if (!v||cx<pad-4||cy<pad-4||cx>width-pad+4||cy>height-pad+4)return;
    const w=5.5*v.length+7,h=12;
    for(const [dx,dy] of [[0,0],[0,-11],[0,11],[11,-7],[-11,7],[0,-21],[0,21]]){
      const x=cx+dx,y=cy+dy,area=[x-w/2,y-h/2,x+w/2,y+h/2];
      if(area[0]<30||area[2]>width-8||area[1]<33||area[3]>height-22||crowded.some(q=>intersects(q,area)))continue;
      crowded.push(area);
      const rot=dx||dy?seg([cx,cy],[x,y],ink,.6):'';
      const t=text(x,y+3.4,v,10,ink,'font-weight="700" stroke="#fff" stroke-width="2.8" paint-order="stroke"');
      tags+=group(s.r.id,rot+t,s.r.id+' '+(s.r.mark??''));
      break;
    }
  };
  const active=sheet.shapes.filter(s=>visible(s,border));
  for(const s of active) {
    const {r,points,kind}=s,pc=r.material==='PC',ink=r.id===selected?'#ae3018':pc?color.PC:color[kind];
    let svg='';
    if(kind==='outline'||kind==='core'||kind==='opening'){
      const fill=kind==='core'?'#dce4e9':'#fff';
      svg='<path d="'+path(points)+'" stroke="'+(kind==='opening'?'#bb6244':'#68808f')+'" fill="'+fill+'" stroke-width="1"/>';
    } else if(kind==='slab'){
      svg='<path d="'+path(points)+(r.holes??[]).map(path).join('')+'" fill-rule="evenodd" fill="'+(r.id===selected?'#ffc994':color[r.material]??color.slab)+'" stroke="#acbdbe" stroke-width=".45"/>';
    } else if(kind==='beam'||kind==='wall'){
      svg=seg(screen(points[0]),screen(points[1]),ink,Math.max((r.width??r.t)*scale,kind==='wall'?1.8:1));
      if(live)svg+=seg(screen(points[0]),screen(points[1]),'transparent',7);
    } else if(kind==='column'){
      svg='<path d="'+path(points)+'" stroke="'+ink+'" stroke-width=".85" fill="'+(s.start?'#fff':ink)+'"/>';
    } else if(kind==='pile'){
      svg=!r.spec&&!r.polygon?.length?s.lines.map(line=>line.slice(1).map((b,i)=>seg(screen(line[i]),screen(b),ink)).join('')).join(''):
        '<path d="'+path(points)+'" fill="#f9ecdf" stroke="'+ink+'" stroke-width="1"/>';
      for (const p of s.piles) {
        const [cx,cy]=screen(p);
        svg+=circle(cx,cy,Math.max(.68,s.diameter*scale/2),'#fff',ink);
      }
    }
    layers+=group(r.id,svg,r.id+' '+(r.mark??''),detail&&['beam','column','pile'].includes(kind));
  }
  for(const kind of ['core','pile','beam','column','slab','wall'])for(const s of active)if(s.kind===kind){
    if(kind==='core'){tag(s,s.r.id,'#536678');continue;}
    if(!detail)continue;
    const r=s.r;
    const id=r.id.split('-').at(-1);
    tag(s,kind==='pile'||kind==='column'?id:kind==='slab'?r.mark:r.mark||id,kind==='pile'?color.pile:r.material==='PC'?color.PC:'#203746');
  }
  if(!detail&&legend)for(const part of sheet.tiles??[]){
    const [a,b,c,d]=part.extent,p=screen([a,d]),q=screen([c,b]);
    const k=part.number-1;
    const shape='<rect x="'+compact(p[0])+'" y="'+compact(p[1])+'" width="'+compact(q[0]-p[0])+'" height="'+compact(q[1]-p[1])+'" stroke="#51878b" stroke-width=".7" stroke-dasharray="4 2" fill="transparent"/>'+
      '<rect x="'+compact(p[0]+1)+'" y="'+compact(p[1]+1)+'" width="24" height="14" fill="#104c56"/>'+text(p[0]+13,p[1]+11,part.tile,10,'white');
    zones+=live?'<g class="pg-tile" role="button" tabindex="0" data-tile="'+k+'">'+shape+'</g>':
      '<a href="#pj-page-'+(k+1)+'">'+shape+'</a>';
  }
  const metre=[1,2,5,10,20,50,100,200].filter(n=>n*scale*1000<=125).at(-1)??.5;
  const w=metre*scale*1000;
  const bar=seg([54,747],[54+w,747],'#233d4c',2)+seg([54,742],[54,751],'#233d4c')+
    seg([54+w,742],[54+w,751],'#233d4c')+text(54+w/2,741,metre+' m',10);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 764" width="100%" role="group" aria-label="'+esc(sheet.title)+'" style="display:block;font-family:inherit;font-size:10px">'+
    '<defs><clipPath id="'+clip+'"><rect x="'+compact(lo[0])+'" y="'+compact(lo[1])+'" width="'+compact(hi[0]-lo[0])+'" height="'+compact(hi[1]-lo[1])+'"/></clipPath></defs>'+
    '<g clip-path="url(#'+clip+')">'+layers+grid+tags+zones+'</g>'+axis+bar+text(574,751,'X →　Y ↑　　치수 mm',10)+'</svg>';
}

export const legend='청록 PC　│　남색 RC·벽　│　연녹 중공판　│　담황 데크　│　갈색 말뚝';
export function planBook(sheets,targets,name,edition,toc=sheets.length+1) {
  return sheets.map((p,i)=>{
    const [b,c,w,s]=p.counts;
    const sub=p.base?'하부 기초 위치':'보 '+b+' · 바닥판 '+s;
    const field=(k,v)=>'<div><span>'+k+'</span><b>'+esc(v)+'</b></div>';
    const t=p.tiles?.length?'구역 번호를 누르면 확대 평면으로 이동합니다.': '부재를 누르면 해당 검토표로 이동합니다.';
    return (!i?'<style>'+projectPlanCss+'</style>':'')+'<div class="pj-sheet"><div class="pj-sub"><b>'+p.code+'　'+esc(p.title)+
      '</b><span>'+esc(sub)+'　기둥 '+c+'　벽 '+w+(p.piles?'　말뚝 '+p.piles:'')+'</span></div>'+
      garagePlan(p,{targets})+'<div class="pj-key"><span>'+legend+'</span><a href="#pj-page-'+toc+'">계산서 목차</a></div>'+
      '<div class="pj-notes"><b>도면 해석</b>'+t+'　기둥·벽은 하부 층 기준, 빈 표시는 상부 시작입니다. 배근·단차·기초 접속은 상세도와 함께 확인하세요.</div>'+
      '<div class="pj-title">'+field('프로젝트',name.slice(0,21))+field('레벨 / mm',mm(p.z))+field('도면',p.sheet??p.level)+field('개정',edition.slice(0,9))+field('검토용',p.code)+'</div></div>';
  });
}
