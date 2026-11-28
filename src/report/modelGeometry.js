import { escapeHtml, renderTable } from './reportFormat.js';

export function renderModelGeometry(data) {
  if (!data) return '';
  const points = new Map(data.points.map(n => [n.id, [(n.x - n.y)*0.8660254, (n.x+n.y)*0.5-n.z]]));
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const [x,y] of points.values()) {
    xmin = Math.min(xmin,x); xmax = Math.max(xmax,x); ymin = Math.min(ymin,y); ymax = Math.max(ymax,y);
  }
  const scale = Math.min(540/(xmax-xmin || 1), 220/(ymax-ymin || 1));
  function project(id) {
    const [x,y] = points.get(id);
    return [280+(x-(xmin+xmax)/2)*scale, 120+(y-(ymin+ymax)/2)*scale];
  }
  const lines = data.lines.filter(([a,b]) => points.has(a) && points.has(b)).map(([a,b]) => {
    const [x,y] = project(a), [u,v] = project(b);
    return '<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'"/>';
  }).join('');
  const supports = new Set(data.supports.map(row => row[0]));
  const faces = (data.faces || []).filter(ids => ids.length >= 3 && ids.every(id => points.has(id)))
    .map(ids => '<polygon points="'+ids.map(id => project(id).join(',')).join(' ')+'"/>').join('');
  const nodes = Array.from(points.keys(), id => {
    const [x,y] = project(id);
    return '<circle cx="'+x+'" cy="'+y+'" r="'+(supports.has(id)?3:1.6)+'" fill="'+(supports.has(id)?'#b85600':'#005596')+'"><title>'+escapeHtml(id)+'</title></circle>';
  }).join('');
  return '<h3>입력 형상과 경계조건</h3>' +
    (nodes ? '<figure><svg viewBox="0 0 560 240" style="width:100%;max-height:250px" role="img" aria-label="입력 모델 등각 투영"><g fill="#d1e3ed" stroke="#7097ae">'+faces+'</g><g stroke="#005596">'+lines+'</g>'+nodes+'</svg><figcaption>절점·선부재·면요소 등각 투영 · 주황색은 지점</figcaption></figure>' : '') +
    renderTable(['지점', '지지 조건', '구속 자유도 (X Y Z RX RY RZ)'], data.supports) +
    renderTable(['재료', '이름', 'E (MPa)', 'G (MPa)'], data.materials) +
    renderTable(['단면', '이름', 'A (m²)', 'Iy (m⁴)', 'Iz (m⁴)'], data.sections);
}
