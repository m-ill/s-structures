import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PRODUCT_VERSION } from '../src/platform/platformVersion.js';

const build = spawnSync(process.execPath, ['tools/build-release.mjs'], { encoding: 'utf8' });
assert.equal(build.status, 0, build.stderr || build.stdout);
const release = JSON.parse(build.stdout);
const unpackRoot = await mkdtemp(join(tmpdir(), 's-structures-install-smoke-'));
const stateRoot = await mkdtemp(join(tmpdir(), 's-structures-install-state-'));
// A fixed port makes the smoke test fail whenever anything else on the machine
// already listens there, so take a free one from the OS instead.
const port = await freeLoopbackPort();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const expand = expandReleaseArchive(release.zip, unpackRoot);
  assert.equal(expand.status, 0, expand.stderr || expand.stdout);

  const serverPath = join(unpackRoot, 'server', 'main.mjs');
  assert.equal(existsSync(serverPath), true);
  const server = spawn(process.execPath, [serverPath, String(port)], {
    cwd: unpackRoot,
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port),
      S_STRUCTURES_CONFIG: join(stateRoot, 'config.json'), S_STRUCTURES_STATIC_ROOT: '',
      S_STRUCTURES_STATE_DIR: stateRoot, S_STRUCTURES_DATA_DIR: join(stateRoot, 'data'),
      S_STRUCTURES_SECRETS_DIR: join(stateRoot, 'secrets'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  server.stderr.on('data', (chunk) => { stderr += chunk; });

  try {
    await waitForHttp(`${baseUrl}/api/health`, server, () => stderr);
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).data.status, 'ok');

    const root = await fetch(`${baseUrl}/`);
    assert.equal(root.status, 200);
    assert.match(await root.text(), /S-Structures/);

    const index = await fetch(`${baseUrl}/index.html`);
    assert.equal(index.status, 200);
    assert.match(await index.text(), /SStructuresNativeRuntime/);
    const help = await fetch(`${baseUrl}/help.html`);
    assert.equal(help.status, 200);
    assert.match(await help.text(), /data-help-page="02a-elastic-review"/);
    for (const name of ['regular.woff2', 'bold.woff2', 'extra-bold.woff2', 'OFL.txt']) {
      const path = 'assets/fonts/danb/' + name;
      const asset = await fetch(`${baseUrl}/${path}`);
      assert.equal(asset.status, 200, path);
      assert.equal(asset.headers.get('content-type'), name.endsWith('.woff2') ? 'font/woff2' : 'text/plain; charset=utf-8');
      assert.ok(Buffer.from(await asset.arrayBuffer()).equals(await readFile(path)), path);
    }
  } finally {
    await stopServer(server);
  }

  console.log(JSON.stringify({
    ok: true,
    version: 'p4-install-smoke-web',
    productVersion: PRODUCT_VERSION,
    zip: release.zip,
    unpacked: true,
  }, null, 2));
} finally {
  await rm(unpackRoot, { recursive: true, force: true });
  await rm(stateRoot, { recursive: true, force: true });
}

function freeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port: assigned } = probe.address();
      probe.close(() => resolve(assigned));
    });
  });
}

function expandReleaseArchive(zipPath, destinationPath) {
  const candidates = process.platform === 'win32' ? [
    ['tar.exe', ['-xf', zipPath, '-C', destinationPath]],
    // Use the matching Windows PowerShell module even when launched from pwsh.
    ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference='Stop'; Import-Module (Join-Path $PSHOME 'Modules\\Microsoft.PowerShell.Archive\\Microsoft.PowerShell.Archive.psd1') -Force; Expand-Archive -LiteralPath $env:SS_ARCHIVE -DestinationPath $env:SS_DESTINATION -Force"]],
  ] : [
    ['unzip', ['-o', '-q', zipPath, '-d', destinationPath]],
    ['python3', ['-m', 'zipfile', '-e', zipPath, destinationPath]],
  ];
  const failures = [];
  for (const [program, args] of candidates) {
    const result = spawnSync(program, args, {
      encoding: 'utf8', timeout: 120000, windowsHide: true,
      env: { ...process.env, SS_ARCHIVE: zipPath, SS_DESTINATION: destinationPath },
    });
    if (result.status === 0 && existsSync(join(destinationPath, 'server', 'main.mjs'))) return result;
    failures.push(program + ': ' + (result.error?.message || result.stderr || result.stdout || 'server/main.mjs missing'));
  }
  return { status: 1, stderr: failures.join('\n') };
}

async function waitForHttp(url, server, getStderr) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 5000) {
    if (server.exitCode !== null) {
      throw new Error(`Install smoke server exited early with code ${server.exitCode}\n${getStderr()}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await delay(50);
    }
  }
  throw new Error(`Timed out waiting for ${url}\n${getStderr()}`);
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await Promise.race([
    once(child, 'exit'),
    delay(1000).then(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }),
  ]);
}
