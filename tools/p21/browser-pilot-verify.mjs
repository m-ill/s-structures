// node tools/p21/browser-pilot-verify.mjs <private run directory> [--full-chunks]
// node tools/p21/browser-pilot-verify.mjs --summary <published summary.json>
// The second command checks the published metadata only, without opening any
// private files. It cannot certify the contents of a screenshot or report.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assess, classify } from './browser-pilot.mjs';
import { RECONSTRUCTION } from './browser-pilot-input.mjs';
import { archivedPilotSha256, checkArtifact, checkProjection, checkReadout, checkSave, checkSolves, comparable,
  digest, formats, isDigest, reconstructionSha256, reviewSources, sha256 } from './browser-pilot-checks.mjs';

const readJson = async (folder, name) => JSON.parse(await readFile(join(folder,name + '.json'),'utf8'));
const resultIds = ['A-D-ONLY','A-ULS-G1','A-MAX-EX-P','A-DIRECT-X','A-MAX-EY-P','A-DIRECT-Y'];
const steps = ['import','basis','loads','combinations','validation','first-order','direct-x','direct-y',
  ...resultIds,'review','report','product-pdf','save','restore'];

export function verifyBrowserSummary(summary, {candidate, verifiedGitObjects, requiredChannels = [], requireFullChunks = false} = {}) {
  assert.equal(summary.schema,'p21-browser-pilot-v2');
  assert.match(summary.candidate,/^[a-f0-9]{40}$/);
  if (candidate) assert.equal(summary.candidate,candidate);
  if (verifiedGitObjects) assert.deepEqual(summary.verifiedGitObjects,verifiedGitObjects);
  for (const key of ['src','server','index.html','package.json']) {
    assert.match(summary.verifiedGitObjects[key],/^[a-f0-9]{40}$/);
  }
  assert.ok([RECONSTRUCTION,'archived-pilot-r5'].includes(summary.inputKind));
  assert.equal(summary.inputFileSha256,summary.inputKind === RECONSTRUCTION ? reconstructionSha256 : archivedPilotSha256);
  assert.ok(isDigest(summary.inputHash));
  assert.equal(summary.codexInternalBrowser,'NOT_RUN');
  if (requireFullChunks) assert.equal(summary.fullNativeChunks,true);
  const sessions = new Map();
  for (const environment of summary.environments) {
    const {channel,route} = environment, id = channel + '-' + route;
    assert.ok(['chrome','msedge'].includes(channel) && ['ui','native'].includes(route));
    assert.equal(sessions.has(id),false);
    const entry = summary.digests[id];
    assert.equal(entry.inputHash,summary.inputHash);
    assert.equal(entry.paritySha256,summary.paritySha256);
    assert.equal(entry.captures,steps.length);
    assert.equal(entry.counts.analyses,22);
    assert.equal(entry.counts.physicalGroups,66);
    assert.equal(entry.counts.combinations,20);
    assert.equal(entry.counts.reportFormats,3);
    assert.ok(entry.counts.reviewChecks > 0);
    if (route === 'native') {
      if (summary.fullNativeChunks) assert.ok(isDigest(entry.digests.chunks));
      assert.equal(entry.toolCalls.start_workflow_checkpoint, 4, 'save/restore with idempotent replay');
      assert.ok(entry.toolCalls.get_workflow_checkpoint_job >= 2, 'poll both jobs to completion');
    }
    sessions.set(id,{...entry,route,environment});
  }
  for (const channel of requiredChannels) assert.ok(sessions.has(channel + '-ui') && sessions.has(channel + '-native'));
  assert.equal(sessions.size,Object.keys(summary.digests).length);
  assert.deepEqual(summary.counts,{sessions:sessions.size,completed:sessions.size,captures:steps.length * sessions.size});
  const {checks,blockers} = assess(sessions,true);
  assert.deepEqual(blockers,[]);
  assert.deepEqual(summary.blockers,blockers);
  assert.deepEqual(summary.checks,checks);
  assert.ok(Object.values(checks).every(s => s === 'PASS'));
  return checks;
}

async function verifyCaptures(dir, evidence, manifest, displays) {
  assert.deepEqual(manifest.environment,evidence.environment);
  assert.deepEqual(manifest.entries.map(e => e.stepId),steps);
  for (const [i,entry] of manifest.entries.entries()) {
    assert.equal(entry.projectId,evidence.environment.projectId);
    assert.equal(entry.inputHash,evidence.projection.inputIdentity.inputHash);
    assert.deepEqual(entry.units,evidence.projection.units);
    assert.ok(entry.camera && entry.view && entry.action && entry.expected && entry.actual && Date.parse(entry.timestamp));
    assert.equal(entry.status,entry.stepId === 'product-pdf' && evidence.pdf.status === 'blocked' ? 'BLOCKED' : 'PASS');
    assert.equal(entry.screenshotPath,String(i+1).padStart(2,'0') + '-' + entry.stepId + '.png');
    const png = await readFile(join(dir,entry.screenshotPath));
    assert.equal(sha256(png),entry.sha256);
    assert.equal(png.readUInt32BE(16),evidence.environment.viewport.width);
    assert.equal(png.readUInt32BE(20),evidence.environment.viewport.height);
    if (resultIds.includes(entry.stepId)) {
      const display = displays.find(d => d.result.caseId === entry.stepId);
      assert.equal(entry.runId,display.result.analysisRunId);
      assert.equal(entry.comboId,display.selectedCombo);
      assert.equal(entry.actual.value,display.value);
    }
  }
}

async function verifyChunks(dir, format, bytes, chunks) {
  assert.equal(sha256(await readFile(join(dir,'webmcp.' + format))),sha256(bytes));
  const text = bytes.toString('utf8');
  let offset = 0;
  for (const part of chunks) {
    assert.equal(part.offset,offset);
    assert.ok(part.end > offset && part.end <= text.length);
    assert.equal(sha256(text.slice(offset,part.end)),part.chunkSha256);
    offset = part.end;
  }
  assert.equal(offset,text.length);
}

export function verifyPhysicalRecord(model, row, record) {
  for (const key of ['caseId','analysisRunId','comboId']) assert.equal(record[key],row[key]);
  for (const [key,size] of [['disp',24],['memberResults',39],['reactions',6]]) {
    assert.equal(Object.keys(record[key]).length,size);
    assert.equal(digest(record[key]),row.hashes[key]);
  }
  let dmax = 0;
  const nodes = new Map(model.nodes.map(n => [n.id,n]));
  for (const node of nodes.values()) {
    const value = record.disp[node.id];
    assert.equal(Object.keys(value).length,6);
    assert.ok(Object.values(value).every(Number.isFinite));
    dmax = Math.max(dmax, Math.hypot(value[0],value[1],value[2]));
    if (node.support === 'fixed') assert.ok(record.reactions[node.id]);
  }
  for (const member of model.members) {
    const value = record.memberResults[member.id];
    assert.ok(Object.keys(value.xs).length > 0);
    dmax = Math.max(dmax,value.dmaxM);
  }
  assert.ok(Math.abs(row.dmax - dmax) <= 1e-12, 'maximum displacement mismatch');
  for (const [i,key] of ['rx','ry','rz'].entries()) {
    const total = Object.values(record.reactions).reduce((sum,r) => sum + r[key],0);
    assert.equal(total,row.reactions[i]);
  }
  for (const diaphragm of model.diaphragms) {
    const id = diaphragm.nodeIds[0], ref = nodes.get(id), u = record.disp[id];
    for (const point of diaphragm.nodeIds) {
      const node = nodes.get(point), v = record.disp[point];
      assert.ok(Math.abs(v[0] - u[0] + u[5] * (node.y - ref.y)) <= 1e-9);
      assert.ok(Math.abs(v[1] - u[1] - u[5] * (node.x - ref.x)) <= 1e-9);
      assert.ok(Math.abs(v[5] - u[5]) <= 1e-10);
    }
  }
}

async function verifySession(dir, model, entry, environment, fullChunks) {
  async function boundFile(name,key) {
    const file = await readFile(join(dir,name));
    assert.equal(sha256(file),entry.digests[key],name);
    return file.toString('utf8');
  }
  const evidence = JSON.parse(await boundFile('evidence.json','evidence'));
  const after = JSON.parse(await boundFile('restored.json','restored'));
  const manifest = JSON.parse(await boundFile('capture-manifest.json','captures'));
  const raw = (await boundFile('physical-results.ndjson','physical')).trimEnd().split('\n');
  const project = await readJson(dir,'project'), rows = await readJson(dir,'solves'), review = await readJson(dir,'review');
  const displays = await readJson(dir,'display');
  assert.deepEqual(evidence.environment,{...environment,projectId:project.projectId});
  assert.deepEqual(evidence.toolCalls,entry.toolCalls);
  assert.equal(evidence.captures,entry.captures);
  assert.equal(project.inputIdentity.inputHash,entry.inputHash);
  assert.equal(evidence.ratio,checkSolves(model,rows));
  assert.deepEqual(evidence.rows,rows);
  assert.deepEqual(evidence.review,review);
  assert.deepEqual(after,{project,rows,review});
  assert.deepEqual(evidence.projection,comparable({...project,rows,review}));
  assert.equal(digest(evidence.projection),entry.paritySha256);
  assert.equal(evidence.paritySha256,entry.paritySha256);
  assert.equal(raw.length,rows.length);
  for (const [i,line] of raw.entries()) verifyPhysicalRecord(model,rows[i],JSON.parse(line));
  assert.deepEqual(displays.map(d => d.result.caseId),resultIds);
  for (const d of displays) checkReadout(rows.find(r => r.caseId === d.result.caseId),d);
  await verifyCaptures(dir,evidence,manifest,displays);
  const saved = await readJson(dir,'checkpoint-save'), {inspected,restored} = await readJson(dir,'checkpoint-restore');
  checkSave(saved,inspected,restored,entry.inputHash,review.designRunId);
  assert.equal(saved.sha256,entry.checkpointSha256);
  assert.equal(saved.byteLength,entry.byteLength);
  assert.deepEqual(saved,evidence.checkpoint);
  assert.deepEqual([...review.sourceAnalysisRunIds].sort(),reviewSources(rows).map(s => s.analysisRunId).sort());
  assert.equal(review.qualification,'preliminary');
  assert.equal(review.designTransferAllowed,false);
  assert.equal(review.capability.automaticFinalPdf,false);
  assert.equal(review.summary.checkCount,entry.counts.reviewChecks);
  assert.equal(review.checks,entry.digests.checks);
  assert.equal(review.reportSnapshotHash,entry.digests.report);
  const chunks = fullChunks && environment.route === 'native' ?
    JSON.parse(await boundFile('webmcp-chunks.json','chunks')) : null;
  for (const format of formats) {
    const bytes = await readFile(join(dir,'original-report.' + format));
    checkArtifact(bytes,review.artifactManifest[format],format,entry.digests.report);
    assert.equal(sha256(bytes),entry.digests[format]);
    if (chunks) await verifyChunks(dir,format,bytes,chunks[format]);
  }
  const pdf = await readJson(dir,'product-pdf');
  assert.deepEqual(pdf,evidence.pdf);
  assert.equal(pdf.status,entry.productPdf.status);
  if (pdf.status === 'blocked') {
    assert.equal(pdf.disabled,true);
    assert.equal(review.capability.automaticPdf,false);
    assert.equal(pdf.code,review.capability.pdf.code);
    assert.equal(review.capability.pdf.maxPages,400);
    assert.ok(review.capability.pdf.minimumPages > 400);
  } else {
    assert.equal(sha256(await readFile(join(dir,'original-report.pdf'))),entry.productPdf.sha256);
  }
}

export async function verifyPilotDirectory(dir, options = {}) {
  const summary = await readJson(dir,'summary');
  const checks = verifyBrowserSummary(summary,options);
  const {model} = classify(await readFile(join(dir,'input-book.json')),summary.inputKind === RECONSTRUCTION);
  const projection = await readJson(dir,'projection');
  assert.equal(digest(projection),summary.paritySha256);
  checkProjection(model,projection.rows);
  for (const env of summary.environments) {
    const id = env.channel + '-' + env.route;
    await verifySession(join(dir,id),model,summary.digests[id],env,summary.fullNativeChunks);
  }
  return checks;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {values,positionals} = parseArgs({allowPositionals:true,options:{
    summary:{type:'string'},'full-chunks':{type:'boolean'},'both-channels':{type:'boolean'},
  }});
  assert.ok(values.summary ? !positionals.length : positionals.length === 1,'Specify a run directory or --summary <file>');
  const summary = JSON.parse(await readFile(values.summary || join(positionals[0],'summary.json'),'utf8'));
  const options = {requiredChannels:values['both-channels'] ? ['chrome','msedge'] : [],requireFullChunks:values['full-chunks']};
  verifyBrowserSummary(summary,options);
  for (const path of ['src','server','index.html','package.json']) {
    const object = execFileSync('git',['rev-parse',summary.candidate + ':' + path],{encoding:'utf8',windowsHide:true}).trim();
    assert.equal(summary.verifiedGitObjects[path],object);
  }
  if (!values.summary) await verifyPilotDirectory(positionals[0],options);
  console.log(values.summary ? 'Published browser metadata verified.' : 'Browser originals and metadata verified.');
}
