import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
export const sha256 = data => createHash('sha256').update(data).digest('hex');
const fixture = 'tests/fixtures/p21-medium.js';

// Serve a single immutable Git snapshot even when another process updates the working tree.
export async function serveCandidate(ref = 'HEAD', workingTree = false) {
  if (!/^(HEAD|[0-9a-f]{7,40})$/.test(ref)) throw Error('Expected HEAD or a commit hash');
  const candidate = git('rev-parse', '--verify', ref + '^{commit}');
  const verifiedGitObjects = Object.fromEntries(['src', 'server', 'index.html', 'package.json'].map(
    p => [p, git('rev-parse', candidate + ':' + p)]
  ));
  const paths = git('ls-tree', '-r', '-z', candidate, '--', 'src', fixture).split('\0')
    .map(line => line.match(/^100(?:644|755) blob ([0-9a-f]{40})\t(.+\.(?:m?js|json|wasm))$/))
    .filter(Boolean);
  const blobs = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root, windowsHide: true, maxBuffer: 128 * 1024 ** 2,
    input: paths.map(([, oid]) => oid + '\n').join(''),
  });
  const tree = new Map();
  let offset = 0;
  for (const [, oid, path] of paths) {
    const end = blobs.indexOf(10, offset);
    const [id, type, count] = blobs.toString('ascii', offset, end).split(' ');
    offset = end + 1 + Number(count);
    if (id !== oid || type !== 'blob' || blobs[offset] !== 10) throw Error('Invalid Git batch for ' + path);
    tree.set('/' + path, blobs.subarray(end + 1, offset++));
  }
  const diagnosticChanges = {};
  if (workingTree) {
    const changed = git('diff', '--name-only', '-z', candidate, '--', 'src', fixture);
    const untracked = git('ls-files', '-oz', '--exclude-standard', '--', 'src', fixture);
    for (const path of [...changed.split('\0'), ...untracked.split('\0')]) {
      if (!/\.(?:m?js|json|wasm)$/.test(path)) continue;
      const absolute = resolve(root, path);
      if (!existsSync(absolute)) {
        diagnosticChanges[path] = 'deleted';
        tree.delete('/' + path);
      } else {
        if (!lstatSync(absolute).isFile()) throw Error('Expected regular source file');
        const contents = readFileSync(absolute);
        diagnosticChanges[path] = sha256(contents);
        tree.set('/' + path, contents);
      }
    }
  }
  const fixtureSha256 = sha256(tree.get('/' + fixture));
  tree.set('/', Buffer.from('<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<title>Phase 21 M browser lifecycle</title><link rel="icon" href="data:,">' +
    '<body><h1>Phase 21 M static analysis</h1><output id="view"></output></body></html>'));
  const requested = new Set(), missing = new Set();
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname, data = tree.get(path);
    if (!data || req.method !== 'GET') {
      missing.add(path);
      res.writeHead(404).end();
      return;
    }
    requested.add(path);
    const mime = path === '/' ? 'text/html' : path.endsWith('.json') ? 'application/json'
      : path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' }).end(data);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    candidate, verifiedGitObjects, fixtureSha256,
    evidence: () => ({ workingTree, diagnosticChanges, requested: [...requested].sort(), missing: [...missing].sort() }),
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}
