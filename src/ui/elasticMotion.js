const pattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function requireValue(valid, code = 'DYNAMIC_SERIES_REQUIRED') {
  if (!valid) throw Object.assign(new Error(code),{code});
}
function numbers(line) {
  const tokens=line.trim().split(/\s*,\s*|\s+/);
  requireValue(tokens.every(value=>pattern.test(value) && Number.isFinite(Number(value))));
  return tokens.map(Number);
}

// A pasted spreadsheet column of times must never be interleaved with
// acceleration samples. Two-column input explicitly verifies its time grid.
export function elasticMotion(text, format, interval) {
  requireValue(typeof text==='string' && text.trim() && text.length<=64000);
  requireValue(format==='pairs' || format==='values');
  const lines=text.trim().split(/\r\n?|\n/);
  if (format==='pairs') {
    const rows=lines.map(numbers);
    requireValue(rows.length>=2 && rows.every(r=>r.length===2),'DYNAMIC_HISTORY_TIME_INVALID');
    const dt=rows[1][0];
    requireValue(dt>0 && rows.every(([t],i)=>Math.abs(t-i*dt)<=1e-10*Math.max(t,dt)),
      'DYNAMIC_HISTORY_TIME_INVALID');
    return {dt,accelerations:rows.map(r=>r[1])};
  }
  const rows=lines.map(numbers);
  requireValue(rows.length===1 || rows.every(r=>r.length===1),'DYNAMIC_HISTORY_COLUMNS_AMBIGUOUS');
  const accelerations=rows.flat(), dt=Number(interval);
  requireValue(Number.isFinite(dt) && dt>0 && accelerations.length>=2);
  return {dt,accelerations};
}
