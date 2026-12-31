// Nodal graph elimination. Keep all unconstrained DOFs of a node consecutive.
// The same symbolic pattern can serve successive stiffness stages and load cases.
const fail = (message, node) => { throw new Error(message + (node ? ' · ' + node : '')); };
export function blockPattern(nodes, edges) {
  if (!nodes.length || nodes.length > 8000) fail('골조 절점 수 범위 초과');
  const adj = nodes.map(() => new Set());
  const active = nodes.map(n => [0, 1, 2, 3, 4, 5].filter(j => n.fixed !== true && !n.fixed?.[j]));
  for (const edge of edges) {
    const {i,j,indexDofs}=edge;
    if (indexDofs) {
      if (!indexDofs.length || indexDofs.length>64 ||
          !indexDofs.every(v=>Number.isInteger(v)&&v>=0&&v<nodes.length*6)) fail('요소 연결 자유도 확인');
      const cells=[...new Set(indexDofs.map(k=>Math.floor(k/6)))].filter(h=>active[h].length);
      for (const u of cells) for (const v of cells) if (u!==v) adj[u].add(v);
      continue;
    }
    if (!active[i] || !active[j] || i === j) fail('부재 양단 연결 확인');
    if (active[i].length && active[j].length) { adj[i].add(j); adj[j].add(i); }
  }
  const order = [], fill = [], dof = new Int32Array(6 * nodes.length).fill(-1), original = [];
  let nonzero = 0, work = 0;
  const pending = new Set(adj.keys());
  while (pending.size) {
    let best = Infinity, i;
    for (const a of pending) if (adj[a].size < best) { best = adj[a].size; i = a; if (best < 2) break; }
    const row = [...adj[i]];
    let n = active[i].length + row.reduce((s, j) => s + active[j].length, 0);
    for (const j of active[i]) {
      dof[6*i+j] = original.length;
      original.push(6*i+j);
      nonzero += n;
      work += n * (n + 1) / 2;
      n--;
    }
    if (nonzero > 6000000 || work > 1500000000) fail('희소 인수분해 한도 초과 · 골조 연결 및 구속 확인');
    pending.delete(i);
    for (const a of row) {
      adj[a].delete(i);
      for (const b of row) if (a !== b) adj[a].add(b);
    }
    fill[i] = row;
    order.push(i);
  }
  const col = [];
  for (const i of order) {
    const suffix = [i, ...fill[i]].flatMap(a => active[a].map(b => dof[6*a+b])).sort((a,b) => a-b);
    for (let h = 0; h < active[i].length; h++) col.push(Int32Array.from(suffix.slice(h)));
  }
  return { dof, original, col, nonzero, work };
}

// Symmetrically scaled, positive-definite LDLᵀ. Reject mechanisms without
// injecting artificial springs. Return increments in the original node order.
export function blockLDL(nodes, edges, pattern = blockPattern(nodes, edges)) {
  const { dof, original, col, nonzero, work } = pattern, n = original.length;
  const label = i => nodes[Math.floor(original[i]/6)].id + '/' + ['X','Y','Z','RX','RY','RZ'][original[i]%6];
  const R = col.map(c => new Float64Array(c.length));
  for (const {i, j, kg, indexDofs} of edges) {
    const idx = indexDofs ? indexDofs.map(h=>dof[h]) : [...dof.subarray(i*6,i*6+6), ...dof.subarray(j*6,j*6+6)];
    for (let a=0; a<idx.length; a++) {
      const p = idx[a];
      if (p<0) continue;
      for (let b=0; b<idx.length; b++) {
        const q = idx[b];
        if (q<p) continue;
        const h = col[p].indexOf(q);
        if (h < 0) fail('강성행렬 연결 불일치', label(p));
        R[p][h] += kg[a][b];
      }
    }
  }
  const scale = Float64Array.from(R, (row,i) => {
    if (!(row[0] > 0 && Number.isFinite(row[0]))) fail('미구속 자유도', label(i));
    return 1/Math.sqrt(row[0]);
  });
  const scatter = new Int32Array(n);
  let minPivot = 1, weak = null;
  for (let i=0; i<n; i++) {
    const row = R[i], c = col[i];
    for (let j=0; j<c.length; j++) row[j] *= scale[i]*scale[c[j]];
  }
  for (let i=0; i<n; i++) {
    const row = R[i], c = col[i], d = row[0];
    if (!Number.isFinite(d) || d < 1e-11) fail('불안정 또는 구속 누락', label(i));
    if (d < minPivot) { minPivot = d; weak = label(i); }
    for (let a=1; a<c.length; a++) {
      const f = row[a]/d;
      row[a] = f;
      if (!f) continue;
      const target = R[c[a]], ids = col[c[a]];
      for (let b=0; b<ids.length; b++) scatter[ids[b]] = b;
      target[0] -= f*f*d;
      for (let b=a+1; b<c.length; b++) target[scatter[c[b]]] -= f*row[b];
    }
  }
  function solve(b) {
    const v = Float64Array.from(original, (id,i) => b[id]*scale[i]);
    for (let i=0; i<n; i++) {
      const row = R[i], c = col[i];
      for (let j=1; j<c.length; j++) v[c[j]] -= row[j]*v[i];
      v[i] /= row[0];
    }
    const u = new Float64Array(dof.length);
    for (let i=n-1; i>=0; i--) {
      const row = R[i], c = col[i];
      for (let j=1; j<c.length; j++) v[i] -= row[j]*v[c[j]];
      u[original[i]] = v[i]*scale[i];
    }
    return u;
  }
  return { solve, dof, info: { free:n, nonzero, work, minPivot, weak } };
}
