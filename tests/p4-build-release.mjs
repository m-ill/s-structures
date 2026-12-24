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
const {agentRuntimeFiles}=JSON.parse(await readFile('package.json','utf8'));
for (const file of agentRuntimeFiles) {
  const bytes=await readFile(file);
  assert.equal(manifest.files.find(row=>row.path===file)?.sha256,createHash('sha256').update(bytes).digest('hex'),file);
}
for (const file of ['docs/elastic/README.md','docs/elastic/RC31.md','tools/rc31.mjs', 'tools/elastic/rc31-schedules.mjs']) {
  const bytes=await readFile(file);
  assert.equal(manifest.files.find(row=>row.path===file)?.sha256,createHash('sha256').update(bytes).digest('hex'),file);
}
assert.ok(!manifest.files.some(row=>row.path.startsWith('public/tools/') || row.path.startsWith('tools/elastic/verify-')));
const invoke=(args,input='')=>execFileSync(process.execPath,args,{cwd:result.out,input,encoding:'utf8',timeout:30000,windowsHide:true});
// Resolve all RC31 dependencies from the extracted runtime without a long solve.
assert.equal(invoke(['--input-type=module','-e',`
  import { writeResults } from './tools/rc31.mjs';
  import { createRc31Model } from './src/design/rc31/model.js';
  console.log(typeof writeResults, createRc31Model().members.length);
`]).trim(),'function 39');
const capabilities=JSON.parse(invoke(['tools/sstructures-agent.mjs','capabilities']));
assert.ok(capabilities && !capabilities.error);
const reply=JSON.parse(invoke(['tools/sstructures-mcp.mjs'],JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n'));
for (const name of ['sstructures_elastic_result','sstructures_elastic_response']) {
  assert.ok(reply.result.tools.some(t=>t.name===name),name);
}
const exported=JSON.parse(invoke(['--input-type=module','-e',`
  import { createCantileverTipLoad } from './src/index.js';
  import { buildElasticFile } from './tools/elastic/headless.mjs';
  const {model}=createCantileverTipLoad();
  const report=await buildElasticFile(model,{method:'off',comboId:model.loadCombinations[0].id,channel:'report'});
  console.log(JSON.stringify({ok:report.ok,template:report.template,embedded:report.html?.includes('data:font/woff2;base64,')}));
`]));
assert.deepEqual(exported,{ok:true,template:'danb-structure-1.8.0-rep3',embedded:true});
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
