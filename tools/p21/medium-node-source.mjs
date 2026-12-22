import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const originalCommit = 'c66c08e9dc3d026d3851b114831b97e39b3e89f3';
export const referenceCommit = '27eda89a6c708b30aad08d8874bebd896f7d0fde';
const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = 'tests/fixtures/p21-medium.js';
const tracked = ['src', 'server', 'index.html', 'package.json'];
const git = (...args) => execFileSync('git', args, { cwd: root, windowsHide: true, maxBuffer: 128 * 1024 ** 2 });
export const sha256 = data => createHash('sha256').update(data).digest('hex');

// The Worker imports relative to the same immutable snapshot as the bridge.
// A working-tree diagnostic cannot issue an attestation for a Git candidate.
export function nodeSource(mode) {
  if (mode === 'diagnostic') return {
    base: pathToFileURL(root), cleanup() {},
    identity: { candidate: null, verifiedGitObjects: null, fixtureSha256: sha256(readFileSync(join(root, fixture))) },
  };
  const ref = mode === 'baseline' ? originalCommit : mode === 'reference' ? referenceCommit : 'HEAD';
  const candidate = git('rev-parse', '--verify', ref + '^{commit}').toString().trim();
  const verifiedGitObjects = Object.fromEntries(tracked.map(path =>
    [path, git('rev-parse', candidate + ':' + path).toString().trim()]));
  const archive = git('-c', 'core.autocrlf=false', 'archive', '--format=tar', candidate, '--', ...tracked, fixture);
  const scratch = join(root, 'tmp/p21/geometry');
  mkdirSync(scratch, { recursive: true });
  const parent = realpathSync(scratch);
  const copy = mkdtempSync(join(parent, 'node-source-'));
  function cleanup() {
    const owned = realpathSync(copy);
    if (dirname(owned) !== parent || basename(owned) !== basename(copy)) throw Error('Unexpected snapshot path');
    rmSync(owned, { recursive: true, maxRetries: 3 });
  }
  try {
    execFileSync('tar', ['-xf', '-', '-C', copy], { input: archive, windowsHide: true });
    const fixtureSha256 = sha256(readFileSync(join(copy, fixture)));
    if (fixtureSha256 !== sha256(git('show', candidate + ':' + fixture))) throw Error('Fixture archive mismatch');
    return {
      base: pathToFileURL(copy + '/'), cleanup,
      identity: { candidate, verifiedGitObjects, fixtureSha256, archiveSha256: sha256(archive) },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
