// Centre lines from the same nominal grid used by strength and anchorage.
import {esc} from './reportKit.js';

export function bandPlot(q){
 const {B,L,columnWidth:c,columnDepth:h,cover}=q;
 const scale=280/B,px=x=>+(scale*x).toFixed(3);
 const rect=(x,y,w,d,style)=>'<rect x="'+px(x)+'" y="'+px(y)+'" width="'+px(w)+'" height="'+px(d)+'" '+style+'/>';
 const text=(x,y,t,color='#273f52',size=11,weight=500)=>
  '<text x="'+x+'" y="'+y+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'">'+esc(t)+'</text>';
 function plan(layer,x,title){
  const a=layer.longBars,lo=(B-L)/2;
  const horiz=a.positions.map(y=>'M'+px(cover)+' '+px(L-y)+'H'+px(B-cover)).join('');
  const central=[],outer=[];
  for(const p of layer.positions){
   (p>=lo&&p<=B-lo?central:outer).push('M'+px(p)+' '+px(cover)+'V'+px(L-cover));
  }
  const bars=(segments,color,w)=>'<path d="'+segments+'" stroke="'+color+'" stroke-width="'+w+'" fill="none"/>';
  return '<g transform="translate('+x+' 35)">'+
   text(140,-16,title+' · '+a.designation+' '+a.positions.length+'개 / '+layer.designation+' '+layer.count+'개','#193b55',13,700)+
   rect(0,0,B,L,'fill="#fff3df" stroke="#486880"')+
   rect(lo,0,L,L,'fill="#edf5f8" stroke="#486880" stroke-dasharray="4 3"')+
   bars(horiz,'#7c92a1',.75)+bars(central.join(''),'#126979',1.12)+bars(outer.join(''),'#a04b0e',1.7)+
   rect((B-c)/2,(L-h)/2,c,h,'stroke="#122e48" stroke-width="1.7" fill="#fff" fill-opacity=".84"')+
   text(140,px(L/2)+4,String(c),'#16374e',12,700)+
   text(140,px(L)+17,layer.nominal.counts.join('  /  ')+'개 · L방향 좌측 / 중앙 / 우측')+'</g>';
 }
 return '<svg viewBox="0 0 660 302" style="display:block;width:100%;max-width:735px;margin:0 auto" '+
  'role="img" aria-label="시험 기초 상부와 하부 배근 중심선 평면. 단변 철근의 외측은 주황색, 중앙대는 청록색입니다." text-anchor="middle">'+
  plan(q.top,26,'상부 B / L')+plan(q.bottom,354,'하부 B / L')+'</svg>';
}
