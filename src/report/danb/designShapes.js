import {esc,header,note} from './reportKit.js';
import {dim,fmt,label,bars,ties} from './designLabels.js';
import {rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';

// Geometric section elevations use native +y up, +z right. This is a
// design cross-section, not a bar bending schedule or shop drawing.
export function drawSection(row) {
  const s=row.spec,k=Math.min(176/s.b,154/s.h),b=s.b*k,h=s.h*k;
  const x=126-b/2,y=97-h/2;
  const rect=(a,c,w,d,fill,stroke='#243443',extra='')=>'<rect x="'+a+'" y="'+c+'" width="'+w+
    '" height="'+d+'" fill="'+fill+'" stroke="'+stroke+'" '+extra+'/>';
  let body='';
  if(s.material==='rc') {
    const dt=rebarCatalogProduct({diameter:s.tie}).diameterMm,t=k*(s.cover+dt/2);
    body=rect(x,y,b,h,'#eff1f2');
    if(Math.min(b,h)>2*t)body+=rect(x+t,y+t,b-2*t,h-2*t,'none','#315b76',
      'stroke-width="'+Math.max(1,dt*k)+'" rx="'+2.5*dt*k+'"');
    for(const p of row.bars)body+='<circle cx="'+(126+p.z*1000*k)+'" cy="'+(97-p.y*1000*k)+
      '" r="'+p.diameter*500*k+'" fill="#172b3d"/>';
  } else if(s.shape==='PIPE') {
    body='<circle cx="126" cy="97" r="'+(b-s.tw*k)/2+'" fill="none" stroke="#344859" stroke-width="'+s.tw*k+'"/>';
  } else {
    const w=s.tw*k,t=s.tf*k;
    body=rect(x,y,b,h,'#344859');
    if(s.shape==='BOX')body+=rect(x+w,y+t,b-2*w,h-2*t,'white');
    else body+=rect(x-1,y+t,(b-w)/2+1,h-2*t,'white','none')+rect(126+w/2,y+t,(b-w)/2+1,h-2*t,'white','none');
  }
  const measure='<g fill="#38434d" font-size="11" text-anchor="middle">'+
    '<text x="126" y="13">'+fmt(s.b,2)+' mm</text><text transform="translate(16 97) rotate(-90)">'+fmt(s.h,2)+' mm</text>'+
    '<text x="126" y="192">'+esc(dim(s))+'</text></g>';
  return '<svg role="img" aria-label="'+esc(row.id+' 단면')+'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 252 198" style="width:100%;max-height:184px">'+body+measure+'</svg>';
}

export function appendSections(pages,result) {
  const rows=new Map();
  for(const r of result.after.rows) {
    const s=r.spec,key=JSON.stringify([r.group,dim(s),bars(s),ties(s),s.cover,s.centroidDepth]);
    if(!rows.has(key))rows.set(key,{r,count:0});
    rows.get(key).count++;
  }
  const entries=[...rows.values()];
  for(let i=0;i<entries.length;i+=6) {
    const cards=entries.slice(i,i+6).map(({r,count})=>{
      const s=r.spec;
      return '<div style="border:1px solid #adb6bf;padding:7px 10px;text-align:center;break-inside:avoid">'+
        '<strong style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+
        esc([r.group,label(s.kind),count+'개'].join(' · '))+'</strong>'+drawSection(r)+
        '<div style="font-size:11px">'+esc(bars(s))+'　'+esc(ties(s))+'</div>'+
        '<div style="font-size:10px;color:#555">'+esc(s.material==='rc'?
          '피복 '+fmt(s.cover,2)+' · 배치 여유 '+s.tolerance+' mm':'강재 항복강도 '+s.fy+' MPa')+'</div></div>';
    });
    pages.push(header(i?null:4,'검토안 단면도','국부축 +y 위 · +z 오른쪽')+
      note('각 도형은 크기에 맞춰 개별 축척으로 표시합니다. RC 주근은 상부 / 하부 + 한쪽 측면 × 2입니다. 외곽 띠만 도시하며 이음·갈고리·보조띠·정착은 별도 상세가 필요합니다.')+
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:9px">'+cards.join('')+'</div>');
  }
}
