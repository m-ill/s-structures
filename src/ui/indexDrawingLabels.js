// Native labels use an 11 px Segoe UI font with 2 px of horizontal padding.
// Work in CSS pixels so the same layout applies across device pixel ratios.
const font = '11px "Segoe UI", sans-serif';
const cell=64;
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
const isLoad=r=>r.loadId!=null;

// Keep result labels ahead of input loads. Never omit a check, failure,
// deformation, member ID or reaction to make room for a load annotation.
export function arrangeDrawingLabels(labels,width,height) {
  const occupied=new Map();
  const columns=Math.ceil(width/cell)+2;
  function visit({x,y,w},write=false) {
    const a=Math.floor((x-3)/cell), b=Math.floor((x+w+3)/cell);
    const c=Math.floor((y-12)/cell), d=Math.floor((y+4)/cell);
    const box=write?{x,y,w}:null;
    for(let i=a;i<=b;i++)for(let j=c;j<=d;j++){
      const key=i+j*columns;
      const bin=occupied.get(key);
      if (write) {if(bin) bin.push(box); else occupied.set(key,[box]);}
      else if(bin)for(const prev of bin) {
        if (Math.abs(prev.y-y)<15 && prev.x<x+w+6 && prev.x+prev.w+6>x) return true;
      }
    }
    return false;
  }
  // Leave space for the fixed work-plane and deformation-scale captions.
  visit({x:0,y:height-12,w:137},true);
  visit({x:0,y:height-28,w:137},true);
  const placed=[], omitted=[];
  function candidate(row,x,y) {
    x=clamp(x,4,width-row.w-5);y=clamp(y,13,height-7);
    const next={row,x,y,w:row.w};
    if(visit(next))return false;
    visit(next,true);
    placed.push(next);
    return true;
  }
  function pack(group,load) {
    const retry=[];
    for(const row of group) if(!candidate(row,row.x,row.y)) retry.push(row);
    for (const row of retry) {
      const {x,y,w}=row;
      let moved=false;
      for(let level=1;level<=(load?3:7);level++){
        const gap=level*16;
        if(candidate(row,x,y-gap)||candidate(row,x,y+gap)||
          candidate(row,x-w-gap+9,y)||candidate(row,x+gap,y)) {moved=true;break;}
        for(const dx of [-w-7,16,-w-gap,2*gap]){
          if(candidate(row,x+dx,y-gap)||candidate(row,x+dx,y+gap)){moved=true;break;}
        }
        if (moved) break;
      }
      // Compact views can have free space to one side but no room along
      // the diagonals. Check the intervening slots before giving up.
      if (!load && !moved) {
        for(const step of [32,64,96,128]) {
          for(const dy of [0,-16,16,-32,32,-48,48,-64,64,-80,80]) {
            if(candidate(row,x+step,y+dy)||candidate(row,x-w-step,y+dy)) {
              moved=true;
              break;
            }
          }
          if(moved)break;
        }
      }
      if(!moved){
        if(load)omitted.push(row);
        else {
          // On a saturated canvas keep a result at its native anchor.
          const fixed={row,x:clamp(x,4,width-w-5),y:clamp(y,13,height-7),w};
          placed.push(fixed);
          visit(fixed,true);
        }
      }
    }
  }
  pack(labels.filter(row=>!isLoad(row)),false);
  pack(labels.filter(isLoad),true);
  return {placed,omitted};
}

// Keep a small, per-view measurement cache. A new frame owns all coordinates.
export function createDrawingLabels(target) {
  const context=target.document.getElementById('cv')?.getContext?.('2d');
  const nativeLabel=target.label;
  if (!context || typeof nativeLabel!=='function' || typeof target.Path2D!=='function') return null;
  const widths=new Map();
  target.document.fonts?.addEventListener?.('loadingdone',()=>widths.clear());
  let frame=null,loadId=null;
  let latest={labels:new Map(),visibleIds:[],omitted:0};
  function labelWidth(text){
    if(!widths.has(text)){
      const prev=context.font;
      let width;
      try {
        context.font=font;
        width=Math.ceil(context.measureText(text).width);
      } finally {context.font=prev;}
      if(widths.size>=4096)widths.clear();
      widths.set(text,width);
    }
    return widths.get(text);
  }
  target.label=function(x,y,text,color){
    if (frame && Number.isFinite(x) && Number.isFinite(y)){
      const w=labelWidth(text);
      if(x+w>=0 && y>=0 && x<frame.width && y<frame.height+10){
        if(loadId!=null)frame.labels.set(loadId,String(text));
        if (frame.arrange && frame.height>24 && w+10<frame.width) {
          frame.rows.push({x,y,w,text,color,loadId});
          return;
        }
        if(loadId!=null)frame.visible.add(loadId);
      }
    }
    return nativeLabel.apply(this,arguments);
  };
  function paint(view) {
    if(!view.rows.length)return;
    const {placed}=arrangeDrawingLabels(view.rows,view.width,view.height);
    // Draw leaders first. They must never cover text or modify hit targets.
    context.save();
    try {
      context.setLineDash([]);
      context.lineWidth=0.9;
      context.globalAlpha=0.8;
      for(const {row,x,y,w} of placed) {
        if(x===row.x && y===row.y)continue;
        const u=clamp(row.x,x-2,x+w+2), v=clamp(row.y,y-10,y+3);
        context.strokeStyle=row.color||'#315175';
        const path=new target.Path2D();
        path.moveTo(row.x,row.y);
        path.lineTo(u,v);
        context.stroke(path);
      }
      context.globalAlpha=1;
      for(const {row,x,y} of placed) {
        if (row.loadId!=null)view.visible.add(row.loadId);
        nativeLabel.call(target,x,y,row.text,row.color);
      }
    } finally {context.restore();}
  }
  function draw(viewport,arrange,original,self,args){
    const before=frame;
    frame={arrange,width:viewport.width,height:viewport.height,rows:[],labels:new Map(),visible:new Set()};
    try {
      const result=original.apply(self,args);
      paint(frame);
      latest={labels:frame.labels,visibleIds:[...frame.visible],omitted:frame.labels.size-frame.visible.size};
      return result;
    } finally {frame=before;}
  }
  function load(id,original,self,args) {
    const before=loadId;
    loadId=id==null?null:String(id);
    try {return original.apply(self,args);}
    finally {loadId=before;}
  }
  return {draw,load,state:()=>latest};
}
