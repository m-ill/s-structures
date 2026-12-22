import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { PRODUCT_VERSION } from '../src/platform/platformVersion.js';

const output = execFileSync(process.execPath, ['tools/build-release.mjs'], { encoding: 'utf8' });
const result = JSON.parse(output);
assert.equal(result.ok, true);
assert.equal(result.version, PRODUCT_VERSION);
assert.ok((await stat(result.out)).isDirectory());
assert.ok((await stat(result.zip)).isFile());
assert.ok((await stat(`${result.zip}.sha256`)).isFile());
const manifest = JSON.parse(await readFile(`${result.out}/release-manifest.json`, 'utf8'));
assert.ok(manifest.copied.includes('index.html'));
assert.ok(manifest.copied.includes('server'));
assert.ok(manifest.excluded.includes('tests'));
const web = JSON.parse(await readFile(`${result.out}/public/web-asset-manifest.json`, 'utf8'));
for (const name of ['regular.woff2', 'bold.woff2', 'extra-bold.woff2', 'OFL.txt']) {
  const path = 'assets/fonts/danb/' + name;
  const sha256 = createHash('sha256').update(await readFile(path)).digest('hex');
  assert.equal(web.files.find(row => row.path === path)?.sha256, sha256, path);
  for (const packaged of [path, 'public/' + path]) {
    assert.equal(manifest.files.find(row => row.path === packaged)?.sha256, sha256, packaged);
  }
}

console.log(JSON.stringify({ ok: true, version: 'p4-build-release', zip: result.zip }, null, 2));
