import {esc,note} from './reportKit.js';
import {n,caption} from './garageLayout.js';

const ink='#1e3e53',teal='#00726b',rust='#a6431a',grey='#a3b9c4';
const text=(x,y,t,color=ink,align='middle')=>
  '<text x="'+x+'" y="'+y+'" fill="'+color+'" text-anchor="'+align+'" font-size="11">'+esc(t)+'</text>';
const line=(a,b,c,d,s=grey,w=1)=>
  '<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+s+'" stroke-width="'+w+'"/>';
const dot=(x,y,s,r=4)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+s+'" stroke="white"/>';
const graphic=(name,h,t)=>'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+esc(name)+
  '" viewBox="0 0 666 '+h+'" style="display:block;width:100%;height:'+h+'px;background:#f6f9fa">'+t+'</svg>';
const finite=Number.isFinite;
const safe=s=>String(s).length<=18;

export function centroidFigure(ctx,rows){
  const forms=new Set(rows.map(([r])=>r));
  if(forms.size!==1)return;
  const [r,c]=rows[0],p=c.inputResolution[0],s=c.commonCentroid;
  if(!safe(r.mark))return;
  const [lo,hi]=p.band,x=v=>64+538*(v-lo)/(hi-lo),m=x(p.value),e=x(s.mm);
  if(!(hi>lo&&s.mm>lo&&s.mm<hi))return;
  const d=Math.min(9,p.digits+1),right=e>m;
  let t=line(64,69,602,69,'#d7e8e9',22)+line(m,25,m,85,ink)+line(e,55,e,116,teal,2);
  for(let j=0;j<=10;j++)t+=line(64+53.8*j,61,64+53.8*j,77,grey);
  t+=dot(m,69,ink)+dot(e,69,teal)+text(m,17,'표시 도심  '+p.value.toFixed(p.digits)+' mm')+
    text(64,97,lo.toFixed(d))+text(602,97,hi.toFixed(d))+
    text(e,133,'양립 예시  '+n(s.mm,9)+' mm',teal,right?'end':'start');
  const list=(ctx.result.studies?.strands??[]).filter(v=>v.detail===r.id&&v.page===r.page&&
    v.base?.bottomY===p.value&&v.base.count===s.count&&v.study?.count===s.count&&finite(v.study.bottomY));
  const ys=new Set(list.map(v=>v.study.bottomY));
  let height=154;
  if(ys.size===1){
    const y=list[0].study.bottomY;
    const a=Math.min(y,lo),b=Math.max(y,hi),u=v=>64+538*(v-a)/(b-a);
    t+=line(24,155,642,155)+text(28,181,'도면과 계산표 비교  /  같은 가닥 수',ink,'start')+
      line(64,216,602,216)+line(u(lo),216,u(hi),216,'#9bcac4',16)+
      dot(u(p.value),216,ink)+dot(u(y),216,rust)+
      text(y<p.value?602:64,249,'계산표  '+n(p.value,6)+' mm',ink,y<p.value?'end':'start')+
      text(y<p.value?64:602,249,'도면  '+n(y,6)+' mm',rust,y<p.value?'start':'end')+
      text(333,282,'도면 − 계산표  '+n(y-p.value,6)+' mm   /   '+
        (y<lo||y>hi?'표시 범위 밖':'표시 범위 안 또는 경계'),rust);
    height=306;
  }
  ctx.pages[ctx.pages.length-1]+=caption('도심 대조',r.mark+' · 보 밑면에서 잰 높이 (mm)')+
    graphic('도심의 반올림 범위와 검산 예시',height,t)+
    note('띠는 도심의 인쇄 구간, 점은 계산표 또는 대조값입니다. 각 그림은 구간에 맞춰 확대했습니다. 실제 강선 단면이나 허용 시공오차를 나타내지 않습니다.');
}

function append(ctx,title,description,height,html){
  if(ctx.stack?.page!==ctx.pages.length||ctx.stack.cost+height+92>860)return;
  ctx.pages[ctx.pages.length-1]+=caption(title,description)+graphic(title,height,html);
  ctx.stack.cost+=height+92;
}

export function stripFigure(ctx,list){
  if(new Set(list.map(t=>t.connected)).size!==1)return;
  const p=ctx.g.piles,q=p.continuity.find(c=>c.id===list[0].connected);
  const piles=[...p.caps,...p.mats,...p.walls].filter(f=>q.ids.includes(f.id)).flatMap(f=>
    f.spec?f.spec.piles.map(v=>[v.x+(f.centerX??f.x),v.y+(f.centerY??f.y)]):f.piles.map(v=>[v.x,v.y]));
  if(!piles.length||piles.length>100||!safe(q.id))return;
  const union=new Map();
  for(const l of list)for(const a of l.added)union.set(a.id,[a.x,a.y]);
  const points=[...q.polygon,...piles,...union.values()];
  const ranges=[0,1].map(i=>{
    const v=points.map(a=>a[i]),l=Math.min(...v),h=Math.max(...v);
    return {mid:(h+l)/2,d:h-l};
  });
  const turn=ranges[1].d>ranges[0].d;
  const [u,v]=turn?[1,0]:[0,1],factor=Math.min(600/ranges[u].d,105/ranges[v].d);
  if(!finite(factor)||factor<=0)return;
  const map=a=>[333+(a[u]-ranges[u].mid)*factor,76+(turn?1:-1)*(a[v]-ranges[v].mid)*factor];
  let body='<polygon points="'+q.polygon.map(a=>map(a).join(',')).join(' ')+'" fill="#e2f1ef" stroke="'+ink+'"/>';
  for(const a of piles)body+=dot(...map(a),ink,4.5);
  if(union.size>80)return;
  const marks=[...union.values()].map(map);
  for(const [i,[x,y]] of marks.entries()){
    const near=Math.min(...marks.map(([a,b],k)=>k===i?Infinity:Math.hypot(x-a,y-b)));
    const r=Math.max(1.6,Math.min(5,near*.35)),w=Math.min(2,r*.67);
    body+=line(x-r,y-r,x+r,y+r,rust,w)+line(x-r,y+r,x+r,y-r,rust,w);
  }
  body+=text(26,155,'● 말뚝 중심 '+piles.length+'개',ink,'start')+
    text(333,155,'× 대안의 추가 지점 합집합 '+union.size+'개',rust)+
    text(640,155,turn?'오른쪽 +Y  /  아래 +X':'오른쪽 +X  /  위 +Y',ink,'end');
  append(ctx,'연결판 배치',q.id+' · 대안 전체의 위치도이며 지점 적용은 위 표를 따릅니다.',172,body);
}

export function reactionFigure(ctx,list){
  const rows=list.flatMap(t=>t.after.plates.map((v,i)=>({id:t.id,b:t.before.plates[i],v})));
  if(!rows.length||rows.length>6||!rows.every(({v,b,id})=>String(id).length<9&&
    [v.limit,v.fine,b.fine].every(y=>finite(y)&&y>0)))return;
  const range=Math.max(...rows.map(({v,b})=>Math.max(Math.abs(v.limit-v.fine),Math.abs(v.limit-b.fine))),.001);
  const x=u=>362+159*u/range;
  const h=rows.length*43+61;
  let plot=line(362,29,362,h-9,ink)+text(362,18,'0 kN')+
    text(169,18,'초과',rust)+text(556,18,'잔여',teal);
  for(const [i,{id,b,v}] of rows.entries()){
    const y=47+i*43,d=v.limit-v.fine,a=v.limit-b.fine,color=d<0?rust:teal;
    plot+=text(20,y+4,id+' / '+n(v.depth)+' mm',ink,'start')+
      line(186,y,538,y,'#d5dfe4')+line(x(a),y,x(d),y,grey,3)+dot(x(a),y,ink,4)+dot(x(d),y,color,6)+
      text(641,y+4,n(d,3)+' kN',color,'end');
  }
  append(ctx,'압축 기준까지의 차이','세분 탄성판 · 작은 점은 원안, 큰 점과 수치는 대안입니다.',h,plot);
}
