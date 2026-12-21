import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { freemem } from 'node:os';

// Poll only the fresh browser's own CDP PID list. Renderer working sets already include
// their dedicated Workers. Shared DLL pages may appear in more than one working set.
const query = String.raw`
$ErrorActionPreference = "Stop"
while ($null -ne ($line = [Console]::ReadLine())) {
  $ids = [int[]]$line.Split(",")
  $rows = @{}
  # One OS snapshot avoids cross-sample skew and repeated process-table reads.
  foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {
    try {
      if ($ids -contains $p.Id) {
        $rows[$p.Id] = "$($p.Id) $($p.WorkingSet64) $($p.PrivateMemorySize64) $($p.PeakWorkingSet64)"
      }
    } finally { $p.Dispose() }
  }
  $result = foreach ($number in $ids) {
    if ($rows.ContainsKey($number)) { $rows[$number] } else { "$number exited" }
  }
  [Console]::WriteLine(($result -join ";"))
}
`;

function processReader() {
  if (process.platform !== 'win32') throw Error('Peak working set probe requires Windows');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', query], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let errorText = '';
  child.stderr.on('data', chunk => { errorText += chunk; });
  child.on('error', error => { errorText += error.message; });
  child.stdin.on('error', error => { errorText += error.message; });
  return {
    async read(pids) {
      if (!pids.length || pids.some(id => !Number.isSafeInteger(id) || id < 1)) throw Error('Invalid browser PID');
      child.stdin.write(pids.join(',') + '\n');
      const timer = setTimeout(() => child.kill(), 5_000);
      try {
        const { value, done } = await lines.next();
        if (done || errorText) throw Error('Process monitor failure: ' + errorText);
        const rows = value.split(';').map(row => {
          const [id, rss, privateBytes, highWater] = row.split(' ').map(Number);
          return { id, rss, privateBytes, highWater };
        });
        if (rows.length !== pids.length || rows.some((row, i) => row.id !== pids[i])) throw Error('PID mismatch');
        return rows;
      } finally { clearTimeout(timer); }
    },
    close: () => child.stdin.end(),
  };
}

function track(sample, periodMs) {
  const errors = [];
  let running;
  function poll() {
    running ??= sample().catch(e => errors.push(e.message)).finally(() => { running = undefined; });
    return running;
  }
  const timer = setInterval(poll, periodMs);
  return {
    poll, errors, finish: async () => { clearInterval(timer); await running; },
  };
}

export async function processMonitor(cdp, write, periodMs) {
  const reader = processReader();
  const stats = {
    periodMs, samples: 0, minFreeBytes: freemem(), maxGapMs: 0, transientExits: 0,
    peakWorkingSetBytes: 0, peakPrivateBytes: 0, peakRendererBytes: 0, rendererHighWaterBytes: 0,
    browserPids: [],
  };
  let previous;
  const monitor = track(async () => {
    const start = performance.now();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const cdpMs = performance.now() - start;
    const ids = new Map(processInfo.map(p => [p.id, p.type]));
    const rows = await reader.read([...ids.keys()]);
    const missing = rows.filter(p => !Number.isFinite(p.rss));
    if (missing.length) {
      const current = (await cdp.send('SystemInfo.getProcessInfo')).processInfo;
      if (missing.some(p => ids.get(p.id) === 'renderer' || current.some(info => info.id === p.id))) {
        throw Error('Missing process memory observation');
      }
      stats.transientExits += missing.length;
    }
    const processes = rows.filter(p => Number.isFinite(p.rss)).map(p => ({ type: ids.get(p.id), ...p }));
    const renderers = processes.filter(p => p.type === 'renderer');
    const browserPid = processes.find(p => p.type === 'browser')?.id;
    if (!browserPid || !renderers.length || processes.some(p => !(p.rss > 0 && p.privateBytes > 0 && p.highWater >= p.rss))) {
      throw Error('Incomplete browser process observation');
    }
    if (!stats.browserPids.includes(browserPid)) stats.browserPids.push(browserPid);
    const sum = (items, key) => items.reduce((value, p) => value + p[key], 0);
    const now = performance.now(), freeBytes = freemem();
    stats.samples++;
    stats.maxGapMs = Math.max(stats.maxGapMs, now - (previous ?? now));
    previous = now;
    stats.minFreeBytes = Math.min(stats.minFreeBytes, freeBytes);
    stats.peakWorkingSetBytes = Math.max(stats.peakWorkingSetBytes, sum(processes, 'rss'));
    stats.peakPrivateBytes = Math.max(stats.peakPrivateBytes, sum(processes, 'privateBytes'));
    stats.peakRendererBytes = Math.max(stats.peakRendererBytes, sum(renderers, 'rss'));
    stats.rendererHighWaterBytes = Math.max(stats.rendererHighWaterBytes, sum(renderers, 'highWater'));
    write({ kind: 'process', atMs: now, latencyMs: now - start, cdpMs, freeBytes, processes, exited: missing.map(p => p.id) });
  }, periodMs);
  await monitor.poll();
  return {
    async stop() {
      await monitor.finish();
      reader.close();
      return { ...stats, errors: monitor.errors };
    },
  };
}

export function naturalHeapMonitor(probe, write, periodMs) {
  const stats = { periodMs, samples: 0, changedTargets: 0, peakUsedBytes: 0, peakBackingStorageBytes: 0 };
  const monitor = track(async () => {
    const start = performance.now();
    const reading = await probe.sample();
    const now = performance.now();
    if (reading.changedTargets) stats.changedTargets++;
    else {
      stats.samples++;
      stats.peakUsedBytes = Math.max(stats.peakUsedBytes, reading.aggregate.usedSize);
      stats.peakBackingStorageBytes = Math.max(stats.peakBackingStorageBytes, reading.aggregate.backingStorageSize);
    }
    write({ kind: 'heap', atMs: now, latencyMs: now - start, ...reading });
  }, periodMs);
  monitor.poll();
  return async () => {
    await monitor.finish();
    return { ...stats, errors: monitor.errors };
  };
}
