import {esc} from './reportKit.js';
import {label35} from '../../design/rc31/rc35Results.js';
import {scan35} from '../../design/rc31/rc35Intervals.js';

// A local signed M-z diagram around the largest actual exceedance on BX11.
// x is measured from the i end. The shaded range is solved analytically.
export function plot35(r){
 const z=r.summary.direct.maxExcess;
 const c=r.cases.find(q=>q.comboId===z.comboId&&q.offset===z.offset);
 const m=c.members.find(v=>v.memberId===z.memberId),a=m.axes.find(q=>q.axis===z.axis);
 const L=m.length;
 if(!m.memberId.startsWith('B')||!a.udl)return '';
 const range=scan35(L,a.first,a.second,a.udl).zones.find(v=>v.start<=z.x&&v.end>=z.x);
 if(!range)return '';
 const dx=range.end-range.start;
 const lo=Math.max(0,range.start-.55*dx),hi=Math.min(L,range.end+.55*dx);
 const val=(v,x)=>v[0]+(v[1]-v[0])*x/L+a.udl*x*(L-x)/2;
 const at=i=>lo+(hi-lo)*i/96;
 const points=[a.first,a.second].map(v=>Array.from({length:97},(_,i)=>val(v,at(i))));
 const bound=Math.max(...points.flat().map(Math.abs));
 const X=x=>48+596*(x-lo)/(hi-lo),Y=v=>91-57*v/bound;
 const color=['#717981','#164d81'];
 const plot=points.map((p,k)=>'<polyline fill="none" stroke="'+color[k]+'" stroke-width="2" '+
  (k?'':'stroke-dasharray="5 4" ')+'points="'+p.map((v,i)=>X(at(i)).toFixed(2)+','+Y(v).toFixed(2)).join(' ')+'"/>').join('');
 const text=(x,y,t,anchor='start')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+esc(t)+'</text>';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="178" viewBox="0 0 690 178" role="img" aria-label="1차 및 2차 모멘트 영점 부근 확대">'+
  '<rect x="48" y="29" width="596" height="125" fill="#f8f9fa" stroke="#bbc1c5"/>'+
  '<rect x="'+X(range.start)+'" y="29" width="'+(X(range.end)-X(range.start))+'" height="125" fill="#ffe9c7"/>'+
  '<path d="M48 91H644" stroke="#858f98"/>'+plot+
  '<path d="M'+X(z.x)+' 29V154" stroke="#b56428" stroke-dasharray="3 4"/>'+
  '<circle cx="'+X(z.x)+'" cy="'+Y(z.after)+'" r="3" fill="#164d81"/>'+
  '<g font-size="10" fill="#242b32">'+text(48,17,z.memberId+' '+z.axis+' · '+label35(c))+
  text(644,17,'점선 1차   /   실선 직접 2차   /   음영 1.4배 초과','end')+
  text(41,37,bound.toFixed(2),'end')+text(41,94,'0','end')+text(41,150,(-bound).toFixed(2),'end')+
  text(48,169,lo.toFixed(5)+' m')+text(644,169,hi.toFixed(5)+' m','end')+
  text(X(z.x),169,'x = '+z.x.toFixed(6)+' m','middle')+'</g></svg>';
}
