import {esc,header,note,table} from './reportKit.js';
import {fmt} from './projectLabels.js';

export const bookCss=`
#report.rep3 .page .pj-body{color:#162b3a;line-height:1.55;overflow-wrap:anywhere}
#report.rep3 .page .pj-body .pj-strip{display:flex;align-items:center;justify-content:space-between;border-top:2px solid #173548;border-bottom:1px solid #bdccd0;padding:9px 0;font-size:11px}
#report.rep3 .page .pj-body .pj-strip a{font-weight:bold;color:#026c70;text-decoration:none}
#report.rep3 .page .pj-body h2{font-size:17px;border:0;white-space:normal;overflow:visible;margin:17px 0 8px;display:flex;gap:12px;padding:0}
#report.rep3 .page .pj-body h2 :is(.st,.sn){font-size:16px;font-weight:800;color:#16394a}
#report.rep3 .page .pj-body h2 .sn{color:#047578}
#report.rep3 .page .pj-body h2 .ref{margin-left:auto;color:#4a616e}
#report.rep3 .page .pj-body :is(.note,.notebox){margin:6px 0 10px;line-height:1.6;color:#435b6a;font-size:11px;word-break:normal}
#report.rep3 .page .pj-body .notebox{border:0;border-left:3px solid #168487;background:#edf6f5;padding:10px 13px}
#report.rep3 .page .pj-body .pj-alert{background:#fff3e6;color:#783c14;border-left:3px solid #b66228;padding:11px 13px;margin:9px 0;font-size:11.5px}
#report.rep3 .page .pj-body .pj-kicker{color:#45606a;letter-spacing:.6px;font-weight:bold}
#report.rep3 .page .pj-body .pj-name{font-size:22px;font-weight:800;margin:4px 0 14px;letter-spacing:-.4px}
#report.rep3 .page .pj-body table.t{border-top:1.5px solid #244456;border-bottom:1px solid #95adb7;margin:7px 0 10px;table-layout:fixed}
#report.rep3 .page .pj-body table.t :is(th,td){font-size:10.8px;line-height:1.35;border-color:#dae3e7;padding:5px 4px;word-break:normal;white-space:normal;overflow-wrap:anywhere}
#report.rep3 .page .pj-body table.t th{font-size:10.5px;background:#eef3f5;color:#1d3c50}
#report.rep3 .page .pj-body tr:nth-child(even) td{background:#f9fbfc}
#report.rep3 .page .pj-body .pj-toc{display:grid;grid-template-columns:1fr 1fr;gap:2px 26px}
#report.rep3 .page .pj-toc a{display:flex;justify-content:space-between;gap:22px;border-bottom:1px dotted #9eb6bc;color:#164b5d;text-decoration:none;padding:8px 0;font-weight:700;font-size:12px}
#report.rep3 .page .pj-toc b{color:#027477}
#report.rep3 .page .pj-path{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#17394b;color:white;padding:12px 14px;margin:10px 0}
#report.rep3 .page .pj-path b{font-size:12px;color:white}
#report.rep3 .page .pj-path span{color:#8cd4d8}
#report.rep3 .page .pj-body .pj-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0 15px}
#report.rep3 .page .pj-body .pj-stat{background:#f1f6f7;border-top:2px solid #247981;padding:11px 12px;color:#3c5563}
#report.rep3 .page .pj-stat strong{display:block;font-size:19px;color:#16394a;font-weight:800;line-height:1.8}
#report.rep3 .page .pj-stat strong.pj-warn{color:#9e391e}
#report.rep3 .page .pj-body .pj-text{font-size:11.5px;line-height:1.7}
#report.rep3 .page .pj-body .pj-cartouche{font-family:var(--mono);letter-spacing:.2px;color:#486573;border-top:1px solid #bccbd3;padding-top:8px}
#report.rep3 .page .pj-body .pj-rule{padding:12px 14px;background:#f0f5f6;margin:8px 0;color:#173a4d;font-variant-numeric:tabular-nums;font-size:12px}
#report.rep3 .page .pj-body .pj-rule strong{color:#006569;font-size:12px}
#report.rep3 .page .pj-body .pj-num{color:#ac4126;font-weight:bold}
`;
export {esc,header,note,table};
export const short=(s,n=38)=>String(s??'—').length>n?String(s).slice(0,n-1)+'…':String(s??'—');
export const alertLine=s=>'<div class="pj-alert">'+esc(s)+'</div>';
export const rule=(name,x)=>'<div class="pj-rule"><strong>'+esc(name)+'</strong>　'+esc(x)+'</div>';
export const pathLine=pieces=>'<div class="pj-path">'+pieces.map(x=>'<b>'+esc(x)+'</b>').join('<span>→</span>')+'</div>';
export const stats=rows=>'<div class="pj-row">'+rows.map(([label,value,hint,warning])=>'<div class="pj-stat">'+esc(label)+
 '<strong'+(warning?' class="pj-warn"':'')+'>'+esc(value)+'</strong>'+esc(hint)+'</div>').join('')+'</div>';
export const scientific=n=>Number.isFinite(n)?n.toExponential(2):'—';
export const vector=(name,v)=>[name,...(v||Array(6).fill(null)).map(x=>fmt(x,3))];
export const vectorHead=['구분','Fx','Fy','Fz','Mx','My','Mz'];
export const vectorWidths=[22,13,13,13,13,13,13];
export const cutHead=['위치 x (m)','N','Vy','Vz','T','My','Mz'];
export const cutRow=d=>vector(fmt(d.x,3)+(d.side==='left'?' 좌':d.side==='right'?' 우':''),
 [d.N,d.Vy,d.Vz,d.T,d.My,d.Mz]);

// Split tables by the printed cell width, repeat the captions and keep every
// row. Long record IDs are handled at their actual type width.
export function chunks(rows,widths,budget=30){
 const pages=[];
 let page=[],used=0;
 for(const row of rows){
  const units=Math.max(1,...row.map((v,i)=>{
   const em=Array.from(String(v??'—')).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.58),0);
   return Math.ceil(em/Math.max(2,widths[i]*.56-.9));
  }));
  if(page.length&&used+units>budget){pages.push(page);page=[];used=0;}
  if(units>36)throw Error('REPORT_LABEL_TOO_LONG');
  page.push(row);used+=units;
 }
 if(page.length)pages.push(page);
 return pages;
}
export function grids(ctx,no,title,subtitle,head,rows,widths,desc='',budget=30,targets=null){
 const pieces=chunks(rows,widths,budget);
 pieces.forEach((part,i)=>{
  let anchors='';
  if(targets)for(const [id] of part){
   const target=targets.get(id);
   if(target){
    anchors+='<div id="pj-target-'+target+'"></div>';
    targets.delete(id);
   }
  }
  ctx.add(anchors+header(no,title,subtitle+(pieces.length>1?'　'+(i+1)+' / '+pieces.length:''))+
   (desc?note(desc):'')+table(head,part,true,widths)+note('전체 '+rows.length+'행 · 이 쪽 '+part.length+'행'));
 });
}
