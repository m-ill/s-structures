import {prepareGrid} from './projectPlanGrid.js';
import {projectedWidth} from './projectPlanGeometry.js';
import {accent,at,change,circle,gray,ink,line,profile,px,rect,shapeGroup,svg,width,words} from './projectPlanPen.js';

// Deterministic screen-space packing. A label which cannot be safely placed
// goes to the sheet index with its exact ID and both endpoint grid references.
function placeLabels(labels,boxes,height,targets,rowTargets) {
  let out='';
  const missing=[],shown=[],size=labels.length>65?9.8:11;
  for(const t of labels.sort((a,b)=>Number(!!b.r.changed)-Number(!!a.r.changed))) {
    const {x,y,r,kind,dx=0,dy=0,depth=0}=t;
    const point=!dx&&!dy,vertical=Math.abs(dy)>Math.abs(dx)*2;
    const color=r.changed?change:kind==='joint'?accent:ink;
    const tw=width(r.id)*size+6+(r.changed?10:0),th=16;
    const fits=(cx,cy,w,h)=>{
      const box=[cx-w/2,cy-h/2,cx+w/2,cy+h/2];
      const [l,b,u,d]=box;
      if(l<86||u>697||b<84||d>height-34||boxes.some(a=>a[0]<u+1&&l<a[2]+1&&a[1]<d+1&&b<a[3]+1))return false;
      boxes.push(box);return true;
    };
    let placed=false;
    function label(cx,cy,rotate=false) {
      if(placed||tw>144||!fits(cx,cy,rotate?th:tw,rotate?tw:th))return;
      placed=true;
      const plus=r.changed?5:0;
      const key=kind==='member'?r.id:kind==='joint'?'joint:'+r.node.id:'foundation:'+r.node.id;
      const page=targets?.get(key),row=rowTargets?.get(key);
      const trace=Number.isSafeInteger(row)&&row>=0;
      if(trace)out+='<g role="button" tabindex="0" data-trace-row="'+row+'"><title>선택한 부재의 전달 경로 열기</title>';
      if(page)out+='<a class="pj-go" href="#pj-target-'+page+'"><title>지배 검토표 열기</title>';
      out+='<g transform="translate('+at(cx,cy)+')'+(rotate?' rotate(-90)':'')+'">'+
        rect(-tw/2,-th/2+1,tw,th-2,'white')+
        (r.changed?'<path transform="translate('+at(-tw/2+6,0)+')" d="M-4 4L0 -4L4 4Z" fill="'+change+'"/>':'')+
        words(plus,0,r.id,size,color,700)+'</g>';
      if(page)out+='</a>';
      if(trace)out+='</g>';
    }
    if(point) {
      const pad=t.pad??8,right=pad+tw/2+3,above=pad+th/2+3;
      if(kind==='footing')label(x,y-Math.max(19,t.depth/4));
      if(kind==='joint') {
        const side=x<372?-1:1;
        label(x+side*right,y+18);label(x+side*right,y-18);
        label(x,y+above);label(x,y-above);
      }
      for(const side of [x<372?-1:1,x<372?1:-1]) {
        label(x+side*right,y);
        label(x+side*right,y-12);
        label(x+side*right,y+12);
      }
      label(x,y-above);
      label(x,y+above);
    } else {
      const length=Math.hypot(dx,dy);
      if(length>=tw) {
        for(const offset of [0,-.17,.17]) {
          const u=x+dx*offset,v=y+dy*offset;
          if(depth>th+2)label(u,v,vertical);
          for(const sign of [-10,10,-20,20]) {
            const d=(Math.sign(sign)*depth/2+sign)/length;
            label(u+dy*d,v-dx*d,vertical);
          }
          label(u,v,vertical);
        }
      }
    }
    if(!placed)missing.push(t);
    else shown.push(kind==='support'?r.node:r);
  }
  return {out,missing,shown};
}

function linearElement(m,v,g,x,y,u,w) {
  const {scale}=g,dx=u-x,dy=w-y;
  const slope=m.kind==='slope',c=m.changed?change:ink;
  const depth=slope?0:scale*projectedWidth(m,v,dx,-dy);
  const edge=m.changed?1.75:.95;
  let out;
  if(depth<3)out=line(x,y,u,w,c,m.changed?2.5:1.65,slope?'7 3':'');
  else out=line(x,y,u,w,c,depth)+line(x,y,u,w,m.changed?'#fde1d1':'#e2e9ec',Math.max(1,depth-2*edge));
  return {out,depth};
}

function column(m,v,g,x,y) {
  const s=m.section,ax=m.ax,c=m.changed?change:ink;
  if(!s||Math.min(s.b,s.h)*g.scale<3) return {out:rect(x-2,y-2,4,4,c),pad:3};
  const a='xyz'.indexOf(v.x),b='xyz'.indexOf(v.y);
  const tr=[ax.z[a],-ax.z[b],-ax.y[a],ax.y[b],x,y].map(px).join(' ');
  const out='<g transform="matrix('+tr+')">'+profile(s,g.scale,c,c,.7)+'</g>';
  const pad=g.scale*Math.max(s.h*Math.abs(ax.y[a])+s.b*Math.abs(ax.z[a]),s.h*Math.abs(ax.y[b])+s.b*Math.abs(ax.z[b]))/2;
  return {out,pad};
}

function support(n,x,y,ground) {
  if(ground)return rect(x-5,y-5,10,10,ink)+line(x-9,y,x+9,y,accent)+line(x,y-9,x,y+9,accent);
  const tr='<g transform="translate('+at(x,y)+')">',end='</g>';
  if(n.support==='fixed') {
    let bar=line(-13,0,13,0,ink,2);
    for(let i=-8;i<=12;i+=5)bar+=line(i,1,i-5,8,ink,.9);
    return tr+bar+end;
  }
  if(['pin','roller'].includes(n.support))return tr+'<path d="M0 0L-8 11H8Z" fill="white" stroke="'+ink+'"/>'+
    (n.support==='roller'?line(-9,14,9,14):'')+end;
  return tr+circle(0,0,4,'white',ink,1.5)+end;
}

export function drawProjectView(v,grid,height=584) {
  const g=prepareGrid(v,grid,height),labels=[],boxes=[],pads=new Map();
  const block=(x,y,pad)=>boxes.push([x-pad,y-pad,x+pad,y+pad]);
  let base='',lines='',columns='',junctions='',supports='';
  for(const f of v.footings) {
    const x=g.X(f.x),y=g.Y(f.y),w=f.b*g.scale,h=f.h*g.scale;
    const c=f.changed?change:ink;
    const out=w&&h?rect(x-w/2,y-h/2,w,h,'none',c,f.changed?2:1.3)+
      line(x-5,y,x+5,y,gray,.75)+line(x,y-5,x,y+5,gray,.75):circle(x,y,9,'none',c,1.3);
    base+=shapeGroup('footing',f,out);
    labels.push({kind:'footing',r:f,x,y,depth:h});
  }
  for(const m of v.members) {
    const [x,y]=g.point(m.a),[u,w]=g.point(m.b);
    if(u===x&&w===y) {
      const {out,pad}=column(m,v,g,x,y);
      columns+=shapeGroup('member',m,out);
      block(x,y,pad);
      pads.set(m.top.id,pad);
      labels.push({kind:'member',r:m,x,y,pad});
    } else {
      const {out,depth}=linearElement(m,v,g,x,y,u,w);
      lines+=shapeGroup('member',m,out);
      labels.push({kind:'member',r:m,x:(x+u)/2,y:(y+w)/2,dx:u-x,dy:w-y,depth});
    }
  }
  for(const j of v.joints) {
    const [x,y]=g.point(j.node),pad=pads.get(j.node.id)??6,c=j.changed?change:accent;
    const dot=circle(x,y,4.3,c,'white',1.5);
    junctions+=shapeGroup('joint',j,dot);
    block(x,y,5);
    labels.push({kind:'joint',r:j,x,y,pad});
  }
  const ground=v.kind==='foundation';
  for(const n of v.supports) {
    const [x,y]=g.point(n);
    supports+=shapeGroup('support',n,support(n,x,y,ground));
    block(x,y,9);
    if(ground)labels.push({kind:'support',r:{id:n.id,node:n},x,y,pad:9});
  }
  const layout=placeLabels(labels,boxes,height,grid.targets,grid.rowTargets);
  const art=svg(700,height,v.title+' · '+v.label,g.out+base+lines+columns+junctions+supports+layout.out);
  return {art,missing:layout.missing,shown:layout.shown,thin:g.omitted};
}
