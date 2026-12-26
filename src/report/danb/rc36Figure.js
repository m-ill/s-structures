// Magnified zone on a *shared* physical axis. Never rescale each row separately.
export function witness36(witness){
 const {cells}=witness;
 const a=cells.map(r=>r[0]),lo=Math.floor(Math.min(...a.map(r=>r.start))*2)/2;
 const hi=Math.ceil(Math.max(...a.map(r=>r.end))*2)/2,n=Math.round((hi-lo)*2);
 if(!Number.isFinite(n)||n<1||n>12||a.length!==3)throw Error('RC36_FIGURE');
 const scale=v=>103+(v-lo)*546/(hi-lo);
 const line=(x,y,j,k,color)=>'<path d="M'+x+' '+y+' L'+j+' '+k+'" fill="none" stroke="'+color+'"/>';
 let grid='',bars='';
 for(let i=0;i<=n;i++){
  const v=lo+i/2,x=scale(v);
  grid+=line(x,25,x,151,'#dbe5e8')+
   '<text x="'+x+'" y="171" text-anchor="middle" font-size="12" fill="#496273">'+v.toFixed(1)+'</text>';
 }
 for(const [i,q]of a.entries()){
  const y=51+39*i,x=scale(q.start),dot=scale(q.x),width=scale(q.end)-x;
  const color=['#466785','#147871','#b75022'][i];
  bars+='<text x="12" y="'+(y+5)+'" font-size="14" font-weight="700" fill="#132f46">'+
   ['기준 상세안','R35','R36'][i]+'</text>'+
   '<rect x="'+x+'" y="'+(y-7)+'" width="'+width+'" height="14" rx="3" fill="'+color+'"/>'+
   '<path d="M'+dot+' '+(y-11)+'v22" stroke="#122e40" stroke-width="2"/>'+
   '<circle cx="'+dot+'" cy="'+y+'" r="4" fill="white" stroke="#122e40" stroke-width="2"/>';
 }
 const left=Math.max(a[0].start,a[2].start),right=Math.min(a[0].end,a[2].end);
 const shade='<rect x="'+scale(left)+'" y="24" width="'+(scale(right)-scale(left))+
  '" height="125" fill="#fae6c1"/>';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 692 190" style="width:100%;display:block" role="img" '+
  'aria-label="BX11 시작점에서 잰 첫 Mz 초과 구간. 기준과 R36이 겹치는 폭 '+(right-left).toFixed(3)+' mm">'+
  '<text x="12" y="15" font-size="12" fill="#496273">시작 절점에서 잰 거리 (mm)</text>'+
  '<text x="655" y="15" text-anchor="end" font-size="12" fill="#8c4617">기준과 R36의 겹침 '+(right-left).toFixed(3)+' mm</text>'+
  shade+grid+bars+'</svg>';
}
