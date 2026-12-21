// From the repository root, with Playwright installed in tmp/p21 or P21_PLAYWRIGHT_ROOT:
// node tools/p21/browser-pilot.mjs --reconstruction --channel chrome,msedge --out tmp/p21/combo/run-1
// Use a fresh private output directory. Only summary.json is designed for publication.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { arch, platform, release } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { extractProductModel } from '../../src/ui/indexNativePersistence.js';
import { RECONSTRUCTION, reconstructionBook } from './browser-pilot-input.mjs';
import { archivedPilotSha256, checkBook, comparable, digest, formats, isDigest, reconstructionSha256, sha256 } from './browser-pilot-checks.mjs';
import { runSession } from './browser-pilot-session.mjs';
import { saveJson } from './browser-pilot-ui.mjs';

const git = (...args) => execFileSync('git', args, {encoding:'utf8', windowsHide:true}).trim();
const paths = ['src','server','index.html','package.json'];
function candidateState() {
  const candidate = git('rev-parse','HEAD');
  const verifiedGitObjects = Object.fromEntries(paths.map(file => [file,git('rev-parse',candidate + ':' + file)]));
  const clean = !git('status','--porcelain','--untracked-files=all','--',...paths,'assets');
  return {candidate,verifiedGitObjects,clean};
}

// Only tracked application modules/assets can be requested. Neither the
// private input nor the result directory is exposed by this loopback server.
async function loopback() {
  const files = new Set(git('ls-files','-z','--','index.html','src','assets').split('\0').filter(Boolean));
  const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
    '.mjs':'text/javascript','.json':'application/json','.wasm':'application/wasm','.ttf':'font/ttf','.svg':'image/svg+xml'};
  const server = createServer((req,res) => {
    let file;
    try { file = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1)); }
    catch { return res.writeHead(400).end(); }
    if (req.method !== 'GET' || !files.has(file)) return res.writeHead(404).end();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type',types[extname(file)] || 'application/octet-stream');
    createReadStream(file).on('error',() => res.destroy()).pipe(res);
  });
  await new Promise((done,fail) => server.once('error',fail).listen(0,'127.0.0.1',done));
  return {origin:'http://127.0.0.1:' + server.address().port, close:() => server.close()};
}

export function classify(input, reconstruction) {
  const inputFileSha256 = sha256(input);
  assert.equal(inputFileSha256, reconstruction ? reconstructionSha256 : archivedPilotSha256, 'unapproved pilot bytes');
  const model = extractProductModel(JSON.parse(input.toString('utf8').replace(/^\uFEFF/,'')));
  checkBook(model);
  return {inputFileSha256,model,inputKind:reconstruction ? RECONSTRUCTION : 'archived-pilot-r5'};
}

function completeSession(key, result) {
  const env = result.environment;
  if (!env?.version || key !== env.channel + '-' + result.route || result.route !== env.route) return false;
  if (![result.inputHash,result.paritySha256,result.checkpointSha256].every(isDigest) ||
      !(result.byteLength > 0) || !(result.captures >= 19) ||
      !['evidence','restored','physical','captures','checks','report',...formats].every(k => isDigest(result.digests?.[k]))) return false;
  if (result.productPdf?.status !== 'downloaded' && !(result.productPdf?.status === 'blocked' &&
      result.productPdf.code === 'PDF_PAGE_LIMIT')) return false;
  if (result.route === 'ui') return !env.webMCPFlag && Object.keys(result.toolCalls).length === 0;
  return env.host === 'Chromium CDP WebMCP' && result.toolCalls?.list_sstructures_tools >= 2 &&
    result.toolCalls.start_workflow_checkpoint === 4 && result.toolCalls.get_workflow_checkpoint_job >= 2 &&
    ['describe_sstructures_tool','read_sstructures_tool','execute_sstructures_tool'].every(k => result.toolCalls[k] > 0);
}

export function assess(sessions, eligible) {
  const ui = 'normal-browser-parity', native = 'native-browser-pilot-save-restore';
  const checks = {[ui]:'BLOCKED',[native]:'BLOCKED'};
  const blockers = [];
  if (!eligible) blockers.push('EXPLORATORY_OR_CHANGED_CANDIDATE');
  const all = [...sessions.values()];
  const pairs = [...sessions.keys()].filter(key => key.endsWith('-ui'));
  const complete = pairs.length > 0 && all.length === 2 * pairs.length &&
    pairs.every(key => sessions.has(key.replace(/-ui$/, '-native')));
  if (!complete) blockers.push('INCOMPLETE_BROWSER_PAIR');
  if (complete && all.some(s => s.failure)) {
    checks[ui] = 'FAIL';
    checks[native] = all.some(s => s.failure && s.route === 'native') ? 'FAIL' : 'BLOCKED';
    blockers.push('BROWSER_EXECUTION_FAILED');
  } else if (complete && ![...sessions].every(([key,s]) => completeSession(key,s))) {
    blockers.push('INCOMPLETE_BROWSER_EVIDENCE');
  } else if (complete) {
    const matches = all.every(s => s.paritySha256 === all[0].paritySha256 && s.inputHash === all[0].inputHash);
    if (!matches) {
      checks[ui] = 'FAIL';
      blockers.push('NUMERIC_OR_STATUS_MISMATCH');
    } else if (eligible) checks[ui] = 'PASS';
    if (eligible) checks[native] = 'PASS';
  }
  return {checks,blockers};
}

async function execute(chromium, options) {
  const {channel,route,origin,out,bytes,model,fullChunks} = options;
  const id = channel + '-' + route, dir = join(out,id);
  await mkdir(dir);
  const args = route === 'native' ? ['--enable-blink-features=WebMCP'] : [];
  const environment = {channel,route,headless:true,host:route === 'native' ? 'Chromium CDP WebMCP' : 'Playwright Chromium',
    webMCPFlag:args[0] || null, viewport:{width:1536,height:960}, os:platform(), release:release(), arch:arch(),
    backend:'CPU', node:process.version, checkpoint:route === 'native' ? 'WebMCP' : 'product bridge',
    projectId:model.projectId || model.meta?.projectId || model.meta?.id};
  let browser;
  try {
    browser = await chromium.launch({channel,headless:true,args});
    environment.version = browser.version();
    const result = await runSession({browser,origin,dir,environment,bytes,model,fullChunks});
    const projection = comparable(result);
    const paritySha256 = digest(projection);
    const {inputIdentity,checkpoint,review,rows,ratio,toolCalls,captures,pdf,workerPaths} = result;
    const evidence = {environment,paritySha256,projection,checkpoint,review,rows,ratio,toolCalls,captures,pdf,workerPaths};
    await saveJson(dir,'evidence.json',evidence);
    return {route,environment,inputHash:inputIdentity.inputHash,paritySha256,toolCalls,captures,
      counts:{analyses:rows.length,combinations:new Set(rows.map(r => r.comboId)).size,
        physicalGroups:rows.reduce((n,r) => n + Object.keys(r.hashes).length,0),
        reviewChecks:review.summary.checkCount,reportFormats:Object.keys(review.artifactManifest).length},
      byteLength:checkpoint.byteLength,checkpointSha256:checkpoint.sha256,
      productPdf:{status:pdf.status,code:pdf.code,byteLength:pdf.byteLength,sha256:pdf.sha256},
      digests:{evidence:sha256(await readFile(join(dir,'evidence.json'))),
        restored:sha256(await readFile(join(dir,'restored.json'))),
        physical:sha256(await readFile(join(dir,'physical-results.ndjson'))),
        chunks:route === 'native' && fullChunks ? sha256(await readFile(join(dir,'webmcp-chunks.json'))) : null,
        captures:sha256(await readFile(join(dir,'capture-manifest.json'))),
        report:review.reportSnapshotHash,checks:review.checks,
        ...Object.fromEntries(formats.map(f => [f,review.artifactManifest[f].sha256]))}};
  } catch (error) {
    const failure = error.stage || 'browser-or-launch';
    console.error(id,'failed at',failure);
    await saveJson(dir,'error.json',{failure,message:error.message,stack:error.stack});
    return {route,environment,failure};
  } finally {
    await browser?.close();
  }
}

async function main() {
  const {values:args} = parseArgs({options:{input:{type:'string'},out:{type:'string'},
    reconstruction:{type:'boolean'},channel:{type:'string',default:'chrome,msedge'},
    'full-chunks':{type:'boolean'},parallel:{type:'boolean'},exploratory:{type:'boolean'}}});
  assert.ok(args.out && Boolean(args.input) !== Boolean(args.reconstruction),
    'Specify --out <new private directory> and either --reconstruction or --input <archived pilot>');
  const channels = args.channel.split(',');
  assert.ok(channels.length === new Set(channels).size && channels.every(c => ['chrome','msedge'].includes(c)));
  const before = candidateState();
  assert.ok(before.clean || args.exploratory,'candidate has uncommitted product changes');
  const require = createRequire(resolve(process.env.P21_PLAYWRIGHT_ROOT || 'tmp/p21','package.json'));
  const {chromium} = require('playwright');
  const bytes = args.reconstruction ? Buffer.from(JSON.stringify(reconstructionBook())) : await readFile(args.input);
  const {inputFileSha256,model,inputKind} = classify(bytes,args.reconstruction);
  const out = resolve(args.out);
  await mkdir(dirname(out),{recursive:true});
  await mkdir(out);
  await writeFile(join(out,'input-book.json'),bytes);
  const sessions = new Map(), {origin,close} = await loopback();
  const fullChunks = !!args['full-chunks'];
  // Each channel gets a fresh browser process per route. Concurrent channels
  // test functional parity only; they never qualify as timing measurements.
  async function runChannel(channel) {
    for (const route of ['ui','native']) {
      sessions.set(channel + '-' + route, await execute(chromium,{channel,route,origin,out,model,bytes,fullChunks}));
    }
  }
  try {
    if (args.parallel) await Promise.all(channels.map(runChannel));
    else for (const channel of channels) await runChannel(channel);
  } finally { close(); }
  const after = candidateState(), all = [...sessions.values()];
  const eligible = !args.exploratory && before.clean && after.clean && before.candidate === after.candidate;
  const {checks,blockers} = assess(sessions,eligible);
  let paritySha256 = null;
  if (checks['normal-browser-parity'] === 'PASS') {
    const first = sessions.keys().next().value;
    const {projection} = JSON.parse(await readFile(join(out,first,'evidence.json'),'utf8'));
    paritySha256 = digest(projection);
    assert.equal(paritySha256,all[0].paritySha256);
    await saveJson(out,'projection.json',projection);
  }
  const summary = {schema:'p21-browser-pilot-v2',candidate:before.candidate,
    verifiedGitObjects:eligible ? before.verifiedGitObjects : null,inputKind,inputFileSha256,
    inputHash:all.find(r => r.inputHash)?.inputHash || null,paritySha256,
    environments:all.map(({environment:{projectId,...publicFields}}) => publicFields),
    checks,blockers,codexInternalBrowser:'NOT_RUN',fullNativeChunks:fullChunks,parallelChannels:!!args.parallel,
    counts:{sessions:all.length,completed:all.filter(r => !r.failure).length,
      captures:all.reduce((sum,r) => sum + (r.captures || 0),0)},
    digests:Object.fromEntries([...sessions].map(([key,{environment,route,...result}]) => [key,result]))};
  await saveJson(out,'summary.json',summary);
  console.log(JSON.stringify({checks,blockers,counts:summary.counts}));
  if (Object.values(checks).some(s => s !== 'PASS')) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
