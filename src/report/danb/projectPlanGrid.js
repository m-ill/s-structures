import {dimensions} from './projectPlanGeometry.js';
import {ink,gray,light,line,circle,rect,words,width} from './projectPlanPen.js';

const W=700;

function extents(v) {
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  const xs=new Set(),ys=new Set();
  function add(x,y,b=0,h=0) {
    x0=Math.min(x0,x-b/2); y0=Math.min(y0,y-h/2);
    x1=Math.max(x1,x+b/2); y1=Math.max(y1,y+h/2);
  }
  function node(n,w=0) {
    xs.add(n[v.x]); ys.add(n[v.y]); add(n[v.x],n[v.y],w,w);
  }
  for(const m of v.members) {
    const d=m.section?Math.hypot(m.section.b,m.section.h):0;
    node(m.a,d);node(m.b,d);
  }
  for(const j of v.joints)node(j.node);
  for(const n of v.supports)node(n);
  for(const f of v.footings)add(f.x,f.y,f.b,f.h);
  const ordered=set=>[...set].sort((a,b)=>a-b);
  return {xs:ordered(xs),ys:ordered(ys),x0,x1,y0,y1};
}

// Thin only the annotations. Never add the dimensions of hidden intermediate
// axes as if they formed one bay. Overall centreline length remains explicit.
function chain(coords,labels,screen,vertical,end) {
  const tick=vertical?((a,b,c,d,...style)=>line(b,a,d,c,...style)):line;
  const word=(p,h,t,font,weight)=>vertical?words(h,p,t,font,ink,weight,'middle',-90):words(p,h,t,font,ink,weight);
  const axes=coords.map((v,i)=>({p:screen(v),v,i,label:labels.get(v)}));
  const last=axes.at(-1),first=axes[0],span=Math.abs(first.p-last.p);
  const selected=[first];
  for(const r of axes.slice(1,-1))
    if(Math.min(Math.abs(r.p-selected.at(-1).p),Math.abs(r.p-last.p))>31)selected.push(r);
  if(span>31)selected.push(last);
  const total=axes.length>2||axes.length>selected.length;
  let omitted=axes.length>selected.length,out='';
  const marked=new Set(selected);
  for(const a of axes)if(!marked.has(a))out+=tick(a.p,79,a.p,end,light,.45,'5 4');
  if(span>0) {
    const t=dimensions(last.v-first.v);
    if(total) {
      out+=tick(first.p,55,last.p,55,gray,.75);
      if(span>=width(t)*10+4) out+=word((first.p+last.p)/2,46,t,10.5,700);
      else omitted=true;
    }
    out+=tick(first.p,76,last.p,76,gray,.75);
  }
  for(const [i,r] of selected.entries()) {
    const {p,label}=r,outer=r===first||r===last;
    out+=tick(p,total&&!outer?60:38,p,83,gray,.65)+tick(p,83,p,end,light,.74,'9 4 2 4');
    if(span>0) {
      out+=tick(p-3,79,p+3,73,ink,1.15);
      if(outer&&total)out+=tick(p-3,58,p+3,52,ink,1.15);
    }
    out+='<g data-plan-axis="'+label+'">'+circle(vertical?23:p,vertical?p:23,14,'white',ink,.9)+
      (vertical?words(23,p,label,label.length>3?8.4:10,ink,700):words(p,23,label,label.length>3?8.4:10,ink,700))+'</g>';
    const next=selected[i+1];
    if(!next||next.i!==r.i+1)continue;
    const t=dimensions(next.v-r.v);
    if(width(t)*10.5+4>Math.abs(p-next.p)){omitted=true;continue;}
    out+=word((p+next.p)/2,67,t,10.5,400);
  }
  return {out,omitted};
}

function compass(v) {
  return '<g aria-label="모델 전역축">'+circle(32,51,18,'white',light,.8)+
    line(20,51,61,51,ink,1.3)+line(32,63,32,22,ink,1.3)+
    '<path d="M32 18l-3 9h6Z M66 51l-9-3v6Z" fill="'+ink+'"/>'+
    words(32,12,'+'+v.y.toUpperCase(),10,ink,700)+words(71,40,'+'+v.x.toUpperCase(),10,ink,700)+'</g>';
}
function scaleBar(k,h) {
  const base=10**Math.floor(Math.log10(120/k)),n=[5,2,1].find(m=>m*base*k<=120)||1;
  const length=n*base,a=length*k/2,y=h-18;
  return rect(24,y,a,4,ink,ink,.8)+rect(24+a,y,a,4,'white',ink,.8)+
    words(24,y-9,0,10,gray)+words(24+a*2+7,y+1,Number(length.toPrecision(5))+' m',10.5,ink,700,'start');
}

export function prepareGrid(v,grid,height) {
  const {xs,ys,x0,x1,y0,y1}=extents(v);
  const dx=x1-x0,dy=y1-y0;
  const scale=dx||dy?Math.min(dx?(W-180)/dx:Infinity,dy?(height-147)/dy:Infinity):1;
  const X=n=>372+(n-x0-dx/2)*scale,Y=n=>height/2+25-(n-y0-dy/2)*scale;
  const point=n=>[X(n[v.x]),Y(n[v.y])];
  const hor=chain(xs,grid[v.x],X,false,height-40),vert=chain(ys,grid[v.y],Y,true,W-23);
  const dimensionsText=[[xs,v.x],[ys,v.y]].filter(([coords])=>coords.length>1)
    .map(([c,k])=>k.toUpperCase()+' '+dimensions(c.at(-1)-c[0])).join('     /     ');
  const info=dimensionsText?'축선 간 전체 치수     '+dimensionsText+' mm':'단일 축선';
  const out=compass(v)+hor.out+vert.out+(dx||dy?scaleBar(scale,height):'')+
    words(W-20,height-17,info,10.5,gray,700,'end');
  return {out,scale,point,X,Y,height,omitted:hor.omitted||vert.omitted};
}
