// Construct a reviewable proposal at the measured commit. Never overwrite the
// installed gate or a previous proposal. All evidence must already be present.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { manifestPath, readRegular, sha256 } from './regression-evidence.mjs';
import { archive, base, checkout, checks, evidenceFiles, nodePilotScriptSha256, scope, verifyReleaseEvidence } from './release-evidence.mjs';

const [folder, output, ...extra] = process.argv.slice(2);
assert.ok(folder && output && !extra.length, 'Usage: node tools/p21/prepare-gate.mjs <ci-folder> <new-proposal.json>');
const read = path => JSON.parse(readRegular(path));
const binding = checkout(read(manifestPath));
const ci = read(base + 'ci-artifacts.json');
assert.equal(ci.commit, binding.source.commit, 'Run at the commit used to collect measurements');
const proposal = {
  version: 'p21-release-gate-v2', scope, status: 'PASS', engineeringQualification: 'NOT_ESTABLISHED',
  requiredChecks: Object.fromEntries(checks.map(name => [name, 'PASS'])),
  candidate: binding.source, verifiedGitObjects: binding.verifiedGitObjects, inputs: binding.inputs,
  workflow: ci.workflow,
  history: { path: archive, sha256: sha256(readRegular(archive)) },
  evidenceDirectory: base, nodePilotScriptSha256: nodePilotScriptSha256(),
  sha256: Object.fromEntries(evidenceFiles.map(name => [name, sha256(readRegular(base + name, 16 * 1024 ** 2))])),
  remainingConditions: [],
  limitations: [
    'The Book is a synthetic reconstruction. The earlier pilot had a different hash and is unavailable.',
    'The product blocks automatic PDF output over 400 pages. The capture report documents software tests.',
    'The scope covers CPU f64, fixed fixtures and recorded execution profiles. GPU and general capacity remain unverified.',
    'External comparisons, independent pilots and engineering approval remain outstanding.',
  ],
};
const result = verifyReleaseEvidence(proposal, folder);
writeFileSync(output, JSON.stringify(proposal, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result, null, 2));
