import {esc,header,note} from './reportKit.js';
import {bookCss,short} from './projectLayout.js';

export const garageCss=bookCss+`
#report.rep3 .page .pg-cuts{display:grid;grid-template-columns:1fr 1fr;gap:14px 18px;margin:14px 0}
#report.rep3 .page .pg-cut{border-top:1px solid #95b9bf;font-size:11px;color:#2d4556;line-height:1.52;break-inside:avoid}
#report.rep3 .page .pg-cut b{display:block;color:#006864;padding:6px 8px;background:#f2f7f8;font-size:11.5px}
#report.rep3 .page .pg-cut>div{border-left:2px solid #d1e5e5;margin:2px 4px 7px;padding:0 9px}
#report.rep3 .page .pg-cut svg{height:182px}

#report.rep3 .page .pj-body.pg .pj-row:has(> :nth-child(4)){grid-template-columns:repeat(4,minmax(0,1fr))}
#report.rep3 .page .pj-body.pg table.pg-table{width:100%;margin:10px 0 7px;font-variant-numeric:tabular-nums}
#report.rep3 .page .pj-body.pg table.pg-table :is(td,th){text-align:right;font:10.6px/1.28 "Nanum Gothic",sans-serif;padding:3px 3px;vertical-align:middle;word-break:break-all}
#report.rep3 .page .pj-body.pg table.pg-table th{font-weight:800;padding:6px 3px;border-block:1px solid #b9cbd2}
#report.rep3 .page .pj-body.pg table.pg-table :is(td,th):first-child{text-align:left;padding-left:5px;font-weight:700}
#report.rep3 .page .pj-body.pg table.pg-table .ng{background:#fdf0e8;color:#a23818;font-weight:800}
#report.rep3 .page .pj-body.pg table.pg-table .hold{color:#89520c;font-weight:700}
#report.rep3 .page .pg b{font-weight:800}
#report.rep3 .page .pg .pg-step{line-height:1.6;font-size:12px;margin:12px 0;color:#3a515f}
#report.rep3 .page .pg .pg-hash{font:10px/1.6 monospace;letter-spacing:0}
#report.rep3 .page .pj-body.pg .pj-toc a{font-size:11px;line-height:1.3;gap:8px;padding:2px 0}
#report.rep3 .page .pg a{color:#006768;text-decoration:none}
#report.rep3 .page .pj-sheet .pj-key,#report.rep3 .page .pj-sheet .pj-notes{font-size:10.8px}
`;
export const state={OK:'OK',NG:'NG',NOT_CHECKED:'미검토',REVIEW:'확인'};
export const type={slab:'바닥판',beam:'보',column:'기둥',wall:'벽체',joint:'접합부',foundation:'기초'};
export const family={beamColumn:'RC 보·기둥',precast:'PC·중공판',slab:'일반 판',cap:'파일캡',mat:'매트',wall:'벽체',ground:'지반판'};
export const cases={dead:'D',strength:'U',service:'S',erection:'C'};
export const n=(v,d=1)=>!Number.isFinite(v)?'—':Math.abs(v)>9999999||v!==0&&Math.abs(v)<.5*10**-d?
 (Math.abs(v)<1e-7?'0':v.toExponential(1)):String(+v.toFixed(Math.min(9,d)));
export const pc=(v,d=1)=>Number.isFinite(v)?n(100*v,d)+'%':'—';
export const pair=(a,b)=>n(a)+' / '+n(b);
export const idOf=r=>r.id;
export const pg=x=>Number.isInteger(x)&&x>0?'p.'+x:'—';
export const caption=(name,a)=>'<div class="pg-step"><b>'+esc(name)+'</b>　'+esc(a)+'</div>';
const txt=x=>String(x??'—');
const cell=x=>'<td'+(x==='NG'?' class="ng"':x==='미검토'?' class="hold"':'')+'>'+esc(x)+'</td>';
export function grid(head,widths,rows) {
  if(Math.abs(widths.reduce((a,b)=>a+b,0)-100)>1e-5||widths.length!==head.length||rows.some(a=>a.length!==head.length))
    throw Error('계산서 표 너비 · '+head.join(' / '));
  return '<table class="t rep2 pg-table"><colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+
    '</colgroup><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(r=>'<tr>'+r.map(cell).join('')+'</tr>').join('')+'</tbody></table>';
}
const units=t=>[...txt(t)].reduce((a,c)=>a+(/[WM@]/.test(c)?1:/[0-9A-Z]/.test(c)?.69:/[a-z]/.test(c)?.58:/[ -~]/.test(c)?.43:1),0);
export function contents(ctx,no,title,subtitle,head,widths,rows,desc='',targets=false) {
  if (!rows.length)return;
  let group=[],height=0,sets=[];
  for (const row of rows) {
    const lines=Math.max(1,...row.map((v,i)=>Math.ceil(units(v)/(widths[i]*.642-.9))));
    const cost=7+14*lines;
    if (height+cost>790&&group.length) {
      sets.push(group);group=[];height=0;
    }
    group.push(row);height+=cost;
  }
  if(group.length)sets.push(group);
  for(const [i,set] of sets.entries()){
    const num=ctx.pages.length+1;
    if (targets) for(const row of set)if(!ctx.targets.has(row[0]))ctx.targets.set(row[0],num);
    const start=set[0][0],end=set.at(-1)[0];
    const range=targets?'　'+short(start,21)+' ~ '+short(end,21):'';
    const block=header(no,title,(sets.length>1?(i+1)+' / '+sets.length+'　':'')+subtitle)+
     (desc?note(desc):'')+grid(head,widths,set)+note('이 쪽 '+set.length+'행 / 총 '+rows.length+'행'+range);
    // Group short, consecutive diagnostic tables. Do not move bookmarks,
    // drawing destinations or a table fragment across page boundaries.
    if(ctx.stack&&!targets&&sets.length===1) {
      const cost=height+156+Math.ceil(units(desc)/57)*23;
      if(ctx.stack.page===num-1&&ctx.stack.cost+cost<=860){
        ctx.pages[num-2]+='<div style="height:15px"></div>'+block;
        ctx.stack.cost+=cost;
        continue;
      }
      ctx.stack={page:num,cost};
    }
    ctx.pages.push(block);
  }
}
export const placed=(v)=>[...v.members,...v.panels,...v.walls,...v.joints,...v.foundations.rows];
