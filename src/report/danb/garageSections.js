import {esc,header,note} from './reportKit.js';
import {short} from './projectLayout.js';
import {n,pg} from './garageLayout.js';

// Scale each detail from its own dimensions. No hole profile, cage offset,
// splice or tie shape is invented when the data only describe a centroid.
const blue='#183b50',green='#007572',grey='#b7cad0',pc='#cce9e5',cast='#eee5cd',clay='#a95626';
const pt=(x,y)=>n(x,3)+','+n(y,3);
const line=(x,y,a,b,color=blue,dash='')=>'<path d="M'+pt(x,y)+' L'+pt(a,b)+'" stroke="'+color+
  '" stroke-width=".9" stroke-dasharray="'+(dash||'none')+'"/>';
const text=(x,y,t,color=blue)=>'<text x="'+n(x,2)+'" y="'+n(y,2)+'" text-anchor="middle" font-size="10.5" fill="'+color+'">'+esc(t)+'</text>';
const rect=(x,y,w,h,fill=pc,outline=green)=>w>0&&h>0?
  '<rect x="'+n(x,3)+'" y="'+n(y,3)+'" width="'+n(w,3)+'" height="'+n(h,3)+'" stroke="'+outline+'" fill="'+fill+'"/>':'';
const circle=(x,y,r,color,border)=>'<circle cx="'+n(x,3)+'" cy="'+n(y,3)+'" r="'+n(r,3)+'" fill="'+color+'" stroke="'+border+'"/>';
const count=(o,side)=>(o.strands??[]).filter(s=>s.face===side).reduce((s,x)=>s+x.count,0);
const bar=z=>z?'D'+n(z.diameter)+'@'+n(z.spacing):'—';
const good=(...a)=>a.every(v=>v>0&&Number.isFinite(v));
const positiveInt=x=>Number.isInteger(x)&&x>=2&&x<=120;
const dim=(x,y,l,v)=>line(x,y,x+l,y)+line(x,y-4,x,y+4)+line(x+l,y-4,x+l,y+4)+text(x+l/2,y-4,n(v,2));

export function garageSection(o,kind) {
  const cap=kind==='cap';
  const b=cap?o.width:o.widthMm,h=cap?o.length:o.depthMm;
  if(!good(b,h))return {svg:'',lines:['단면 치수 미확정']};
  const scale=Math.min(215/b,147/h),width=b*scale,height=h*scale;
  const mx=162,my=108,x=mx-width/2,y=my-height/2,end=y+height;
  let g=dim(x,y-10,width,b)+
    '<g transform="translate('+n(x-12,3)+' '+n(end,3)+') rotate(-90)">'+dim(0,0,height,h)+'</g>';
  let lines=[];
  if(cap){
    g+=rect(x,y,width,height,'#faf6ef','#8b663f');
    for(const p of o.piles)g+=circle(mx+p.x*scale,my-p.y*scale,o.diameter*scale/2,'#f0d8bf',clay);
    g+=line(mx,y-3,mx,end+3,'#aea8a1','4 3')+line(x-3,my,x+width+3,my,'#aea8a1','4 3');
    const c=o.column;
    if(good(c?.width,c?.length))g+=rect(mx+((c.x??0)-c.width/2)*scale,my-((c.y??0)+c.length/2)*scale,
      c.width*scale,c.length*scale,'#d0e0e8',blue);
    lines=['PHC '+n(o.diameter)+' mm × '+o.piles.length+'본 · 두께 '+n(o.depth),
      'X '+bar(o.bars?.x)+' · Y '+bar(o.bars?.y)+' · 피복 '+n(o.cover),
      '최하단 '+(!c?'미검토':o.firstLayer?o.firstLayer.toUpperCase():'X 가정')+' · 압축 '+n(o.allowCompression)+' kN/본'];
  }else if(kind==='column'){
    const u=o.centerMm,s=o.bars??{},rows=s.rows,cols=(s.count-2*(rows-2))/2;
    g+=rect(x,y,width,height);
    if(positiveInt(rows)&&positiveInt(cols)&&good(u,b-2*u,h-2*u,s.bar)){
      for(let i=0;i<rows;i++)for(let j=0;j<cols;j++) {
        if(i&&i!==rows-1&&j&&j!==cols-1)continue;
        g+=circle(x+scale*(u+(b-2*u)*j/(cols-1)),y+scale*(u+(h-2*u)*i/(rows-1)),
          Math.max(1.6,scale*s.bar/2),blue,blue);
      }
    }
    lines=['주근 '+n(s.count)+'-D'+n(s.bar)+' · 중심 '+n(u)+' mm',
      '띠철근 D'+n(o.tie?.bar)+'@'+n(o.tie?.spacingMm),'fck '+n(o.fc)+' · fy '+n(o.fy)+' MPa'];
  }else {
    const hp=o.pcDepthMm,top=o.toppingMm??0,high=hp*scale,dd=top*scale;
    const bearing=(o.slabBearingMm||0)*scale;
    if(!good(hp)||hp>h)return {svg:'',lines:['제작 단면 치수 미확정']};
    if(kind==='slab') {
      g+=rect(x,y,width,dd,cast,'#ac9265')+rect(x,end-high,width,high);
      const {webCount:k,webSpacingMm:l}=o;
      if(positiveInt(k)&&good(l)&&(k-1)*l<=b)for(let i=0;i<k;i++){
        const u=mx+(i-(k-1)/2)*l*scale;
        g+=line(u,end-high+2,u,end-2,green,'4 3');
      }
      if(good(o.pcY)&&o.pcY<hp){
        const cy=end-o.pcY*scale;
        g+=line(x-3,cy,x+width+3,cy,blue,'9 2 2 2')+text(x+width+16,cy+3,'G');
      }
      lines=['PC '+n(hp)+' + 덧침 '+n(top)+' · 복부 '+n(k)+'개',
        '순면적 '+n(o.pcArea)+' mm² · 도심 '+n(o.pcY,2)+' mm',
        '강연선 상부 '+count(o,'top')+' · 하부 '+count(o,'bottom')+'가닥'];
    }else{
      const rib=(o.pcUpperHeightMm||0)*scale,w=(o.pcUpperWidthMm||0)*scale,base=high-rib;
      g+=rect(x+bearing,y+dd,width-2*bearing,height-dd-base,cast,'#ac9265')+
        rect(x,y,width,dd,cast,'#ac9265')+rect(x,end-base,width,base)+rect(mx-w/2,end-high,w,rib);
      if(count(o,'bottom')>0&&good(o.strandCoverMm)&&o.strandCoverMm<hp){
        const cy=end-o.strandCoverMm*scale;
        g+=line(x+2,cy,x+width-2,cy,clay,'6 3');
      }
      lines=['제작 춤 '+n(hp)+' · 덧침 '+n(top)+' mm',
        '상부 돌출 '+(rib?n(o.pcUpperWidthMm)+' × '+n(o.pcUpperHeightMm):'없음')+' · 받침 '+n(o.slabBearingMm),
        '강연선 '+(o.strands?.length?count(o,'bottom')+'가닥 하부 · 중심 '+n(o.strandCoverMm,2)+' mm':'별도 표기 없음')];
    }
  }
  const svg='<svg viewBox="0 0 324 200" width="100%" role="img" aria-label="'+
    esc('단면 또는 기초 평면 · '+n(b)+' × '+n(h)+' mm')+'" xmlns="http://www.w3.org/2000/svg" '+
    'style="display:block;max-height:196px;font-family:inherit">'+g+'</svg>';
  return {svg,lines};
}

const titles={beam:'PC 보 단면',slab:'중공판 단면',column:'PC 기둥 단면',cap:'PHC 독립기초 평면'};
const desc={
  beam:'청록은 제작부, 황색은 현장타설부입니다. 주황 점선은 하부 강연선 도심입니다. 유효 플랜지 폭은 경간별 해석 입력을 따릅니다.',
  slab:'중공판은 제품 외곽과 복부 기준선, 도심 G를 표시합니다. 중공 모양과 실제 강연선 배열은 제작도로 확인합니다.',
  column:'철근은 해석에 사용한 주근 중심과 행별 배치를 표시합니다. 띠철근, 이음과 코벨 주근의 간섭은 제작도로 확인합니다.',
  cap:'색 원은 말뚝 외경, 회색 사각형은 기둥입니다. 기초 중심 기준 좌표이며, 최하단은 바닥 쪽 철근입니다. 적층 대안·지반·두부 정착은 별도 확인하세요.'
};
export function sectionCard(o,kind,title) {
  const {svg,lines}=garageSection(o,kind);
  return '<section class="pg-cut"><b>'+esc(short(title,37))+'</b>'+svg+'<div>'+
    lines.map(q=>esc(q)).join('<br>')+'</div></section>';
}

export function garageSectionPages(g,v) {
  const pages=[],groups=new Map();
  for(const f of g.piles.caps) {
    const o=f.spec;
    if(!o)continue;
    const key=JSON.stringify([f.mark,o.width,o.length,o.depth,o.cover,o.diameter,o.allowCompression,
      o.bars,o.column,o.firstLayer??null,o.piles.map(p=>[p.x,p.y]).sort()]);
    const row=groups.get(key)??{o,id:f.id,mark:f.mark,n:0};
    groups.set(key,row);
    row.n++;
  }
  const used=new Map();
  for (const x of [...v.panels,...v.members])if(x.detail&&['PC','HCS'].includes(x.material))
    used.set(x.detail,(used.get(x.detail)??0)+1);
  const units=a=>a.map(o=>({o,id:o.id,mark:o.mark,n:used.get(o.id)??0}));
  for(const [kind,rows] of [['slab',units(g.precast.slabs)],['beam',units(g.precast.beams)],
    ['column',units(g.precast.columns)],['cap',[...groups.values()]]]){
    for(let i=0;i<rows.length;i+=6){
      const cards=rows.slice(i,i+6).map(({o,id,mark,n})=>{
        const source=kind==='cap'?[mark,id]:[id,pg(o.page)];
        return sectionCard(o,kind,[...source,n?'배치 '+n:'대조 전용'].filter(Boolean).join('  ·  '));
      });
      pages.push(header(0,titles[kind],'mm　/　'+(i/6+1)+' of '+Math.ceil(rows.length/6))+
        note(desc[kind])+ '<div class="pg-cuts">'+cards.join('')+'</div>'+
        note('해석 입력에 따른 도식 · 그림마다 축척이 다릅니다. 제작도와 시공 승인용으로 사용할 수 없습니다.',true));
    }
  }
  return pages;
}
