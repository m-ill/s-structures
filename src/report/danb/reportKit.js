import { reportBrand } from './brand.js';
import { printStyle } from './printStyle.js';
import { danbFonts, previewFonts } from './reportFonts.js';

export const DANB_TEMPLATE = 'danb-structure-1.8.0-rep3';
export const esc = value => String(value ?? '—').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
export const number = value => {
  if (value == null) return '—';
  if (!Number.isFinite(value)) throw new Error('REPORT_VALUE_NOT_FINITE');
  if (value === 0) return '0';
  return Math.abs(value) < 1e-4 || Math.abs(value) >= 1e7
    ? value.toExponential(3) : String(Number(value.toPrecision(7)));
};
export function header(i, title, ref = '') {
  return '<h2>' + (i ? '<span class="sn">'+String(i).padStart(2,'0')+'</span>' : '') +
    '<span class="st">'+esc(title)+'</span>' + (ref ? '<span class="ref">'+esc(ref)+'</span>' : '')+'</h2>';
}
export function note(text, box = false) {
  return '<div class="'+(box ? 'notebox':'note')+'">'+esc(text)+'</div>';
}
export function keyValues(rows) {
  const withNote = rows.some(row=>row[2]);
  return '<table class="t rep wrap">'+rows.map(([key,val,n])=>'<tr><td class="k">'+esc(key)+
    '</td><td class="v">'+esc(val)+'</td>'+(withNote?'<td class="n">'+esc(n ?? '')+'</td>':'')+'</tr>').join('')+'</table>';
}
function card([label, value, unit, info], big) {
  return '<div class="kc'+(big?' big':'')+'"><div class="k">'+esc(label)+(unit?' ('+esc(unit)+')':'')+
    '</div><div class="v">'+esc(value)+'<small>'+esc(info ?? '')+'</small></div></div>';
}
export function cover({ title, badge, project, key, value, big, sub }) {
  const fields = [['프로젝트',project || '프로젝트명 미입력'],[key,value]];
  return '<div class="rtitle"><div class="trow"><div><div class="t1">'+esc(title)+
    '</div></div><div class="kbadge">'+esc(badge)+'</div></div>'+
    '<table class="t rep tb" style="table-layout:fixed"><tr>'+fields.map(([k,v],i)=>
      '<td class="k" style="width:14%">'+esc(k)+'</td><td class="v"'+(i?'':' style="width:36%" data-notr')+'>'+esc(v)+'</td>'
    ).join('')+'</tr></table></div><div><div class="kcards two">'+big.map(c=>card(c,true)).join('')+
    '</div><div class="kcards sub'+(sub.length===5?' n5':'')+'">'+sub.map(c=>card(c,false)).join('')+'</div></div>';
}
function validateWidths(head, widths) {
  // Only accept complete numeric percentages. Never interpolate report input as CSS.
  if (widths !== null && (!Array.isArray(widths) || widths.length !== head.length ||
      !Array.from(widths).every(n=>Number.isInteger(n) && n>0) || widths.reduce((a,b)=>a+b,0)!==100)) {
    throw new Error('REPORT_COLUMN_WIDTHS_INVALID');
  }
}

export function table(head, rows, wide = true, widths = null) {
  validateWidths(head,widths);
  const cols = widths ? '<colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup>' : '';
  const cells = values => values.map(v=>'<td'+(typeof v==='number'?' class="num"':'')+'>'+
    esc(typeof v==='number'?number(v):v)+'</td>').join('');
  return '<table class="t rep2'+(wide?' wide':'')+'">'+cols+'<thead><tr>'+
    head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+cells(row)+'</tr>').join('')+'</tbody></table>';
}

// Keep row groups on the same sheet, repeat column headings and never
// discard rows to meet a page budget. Extra-long labels cost additional lines.
export function appendTable(pages, no, title, ref, columns, rows, description, group = 1, lineBudget = 39, widths = null) {
  validateWidths(columns,widths);
  const width = Math.floor(112/columns.length);
  // Reserve extra lines for narrower columns without relaxing the existing page budget.
  const sizes = widths?.map(w=>Math.min(width, Math.floor(112*w/100)));
  const cost = row => Math.max(1,...row.map((v,i) => Math.ceil([...String(typeof v==='number'?number(v):v??'')]
    .reduce((a,c)=>a + (c.charCodeAt(0)>255?2:1),0) / (sizes?.[i] ?? width))));
  let chunk = [], lines = 0, start = 0;
  const flush = () => {
    const heading = start ? header(null, title+' (계속)',ref) : header(no,title,ref);
    pages.push(heading + note(description) + table(columns,chunk,true,widths) +
      note((start+1)+'–'+(start+chunk.length)+' / '+rows.length+'행'));
    start += chunk.length; chunk = []; lines = 0;
  };
  for (let i=0;i<rows.length;i+=group) {
    const next = rows.slice(i,i+group), n = next.reduce((a,r)=>a+cost(r),0);
    if (n>39) throw new Error('REPORT_LABEL_TOO_LONG');
    if (chunk.length && lines+n>Math.min(39,lineBudget)) flush();
    chunk.push(...next);
    lines += n;
  }
  if (chunk.length) flush();
}
export function framePages(content, sourceId, appendix = null) {
  return content.map((body,i) => {
    const id = appendix && i >= appendix.from ? appendix.sourceId : sourceId;
    const footer = '<div class="pfoot"><span class="l brand">'+reportBrand(i+1)+
      '<small>S-Structures · '+esc(id.slice(0,12))+'</small></span><span class="c"></span>'+
      '<span class="r">'+(i+1)+' / '+content.length+'</span></div>';
    return '<div class="page'+(i?' cont':'')+'"><div class="rhead"><div class="meta"></div>'+
      '<div class="meta right"></div></div>'+body+footer+'</div>';
  });
}
export async function standaloneReport(report, {preview=false}={}) {
  if (!report?.ok || report.template !== DANB_TEMPLATE || !report.pages?.length) throw new Error('REPORT_REQUIRED');
  const fonts = preview ? {css:previewFonts(),notice:''} : await danbFonts();
  const guard = "default-src 'none'; img-src data:; font-src "+(preview ? "'self'" : "data:")+"; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const wrap = '.page td,.page th,.page .note,.page .notebox,.page .kc .v{overflow-wrap:anywhere;white-space:normal}'+
    '.page .t.tb td.v{white-space:normal}.page table.t.rep2.wide :is(td,th){overflow-wrap:anywhere}'+
    '.page .kcards .kc{min-width:0}.page .kc.big .v small{font-size:10.5px}';
  return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+guard+
    '"><title>'+esc(report.title)+'</title>'+fonts.notice+'<style>'+fonts.css+'\n'+printStyle+'\n'+wrap+
    '</style></head><body class="report-view"><main id="report" class="rep3">'+report.pages.join('\n')+'</main></body></html>';
}
