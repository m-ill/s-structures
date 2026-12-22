// Axonometric line diagram from the same snapshot as the tables. Connect
// displaced nodes with chords; do not imply interpolation of internal curvature.
export function deformationFigure(nodes, members, {relative=false}={}) {
  if (members.length > 380 || !members.length || !nodes.length || !nodes.every(n => n.point)) return '';
  const index = new Map(nodes.map(n => [n.id,n]));
  const pos = n => n.point;
  const delta = n => [n.ux,n.uy,n.uz];
  const extents = axes => Math.max(...axes) - Math.min(...axes);
  const size = Math.max(...[0,1,2].map(k => extents(nodes.map(n => pos(n)[k]))));
  const peak = Math.max(...nodes.map(n => n.magnitude));
  if (!(size > 0)) return '';
  const gain = peak > 0 ? Math.min(1e7, size * 0.065 / peak) : 0;
  const project = ([x,y,z]) => [x-0.62*y, -z+0.28*x+0.42*y];
  const points = nodes.flatMap(n => [
    project(pos(n)), project(pos(n).map((v,i) => v + delta(n)[i]*gain)),
  ]);
  const x = points.map(p=>p[0]), y = points.map(p=>p[1]);
  const scale = Math.min(590/Math.max(extents(x),1e-12),125/Math.max(extents(y),1e-12));
  const cx = (Math.max(...x)+Math.min(...x))/2, cy = (Math.max(...y)+Math.min(...y))/2;
  const draw = (id, displaced) => {
    const node = index.get(id);
    const [u,v] = project(pos(node).map((p,i)=>p + (displaced ? gain*delta(node)[i] : 0)));
    return (320+(u-cx)*scale).toFixed(2)+' '+(73+(v-cy)*scale).toFixed(2);
  };
  if (!members.every(m=>index.has(m.from)&&index.has(m.to))) return '';
  const lines = displaced => members.map(m=>'M'+draw(m.from,displaced)+'L'+draw(m.to,displaced)).join(' ');
  const before = '<path d="'+lines(false)+'" stroke="#333" stroke-width="1.4"/>';
  const after = gain ? '<path d="'+lines(true)+'" stroke="#1d4ed8" stroke-width="1.6" stroke-dasharray="5 2"/>' : '';
  return '<div class="fig2"><svg viewBox="0 0 640 147" fill="none" width="100%" role="img" aria-label="'+(relative?'입력 골조와 상대 모드 형상':'입력 골조와 변형 후 절점 연결선')+'">'+
    before+after+'</svg></div><div class="note">검정 실선은 입력 골조'+
    (relative ? (gain ? ', 파란 점선은 선택 모드의 병진 성분을 확대한 상대 형상입니다. 부재 내부 곡률은 생략합니다.' : '입니다. 해당 모드의 병진 성분이 없습니다.') :
      gain ? ', 파란 점선은 절점 변위 '+Number(gain.toPrecision(4))+'배를 반영한 연결선입니다. 부재 내부 변형곡선은 생략합니다.' : '입니다. 절점 이동이 없습니다.')+'</div>';
}
