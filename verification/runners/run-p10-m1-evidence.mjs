import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildM1XvalReferenceArtifacts,
  createXvalCaseDefinitions,
  runPathologicalModelBattery,
  runXvalSuite,
  parseXvalReferenceArtifact,
  xv01HandCalculation,
  xv02HandCalculation,
} from '../index.js';
import { stableHash, stableStringify } from '../../src/core/stableHash.js';
import { verifiedM1CrossValidation } from './p10M1RuntimeParity.mjs';

const evidenceRoot = path.resolve('verification', 'evidence', 'validation', 'phase10');
const xvalRoot = path.join(evidenceRoot, 'xv');
const modelRoot = path.resolve('tests', 'fixtures', 'phase10', 'xval');
const cases = createXvalCaseDefinitions();
const artifacts = buildM1XvalReferenceArtifacts(cases);
const crossValidation = verifiedM1CrossValidation(runXvalSuite({ cases, artifacts }));
const pathologicalBattery = runPathologicalModelBattery();
if (crossValidation.status !== 'OK') throw new Error('P10-M1 cross-validation evidence is not green.');
if (pathologicalBattery.status !== 'OK') throw new Error('P10-M1 pathological battery evidence is not green.');

// Fixture models and independent references are inputs to this command.
// Fail before writing either aggregate if the evidence sources have drifted.
for (const definition of cases) {
  const file = path.join(modelRoot, `${definition.caseId}.model.json`);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), definition.model, file);
}
for (const artifact of artifacts) {
  const suffix = artifact.status === 'ready' ? 'hand-calc' : 'pending-reference';
  const file = path.join(xvalRoot, `${artifact.caseId}-${suffix}.json`);
  assert.deepEqual(parseXvalReferenceArtifact(await readFile(file, 'utf8')), artifact, file);
}

const handCalculationCore = {
  version: 'p10-m1-hand-calculation-evidence-v1',
  status: 'OK',
  generatedOn: '2026-07-20',
  cases: {
    'XV-01': xv01HandCalculation(),
    'XV-02': xv02HandCalculation(),
  },
};
const handCalculations = {
  ...handCalculationCore,
  artifactHash: stableHash(handCalculationCore).slice(0, 24),
};

const handFile = path.join(evidenceRoot, 'p10-m1-hand-calculations.json');
assert.deepEqual(JSON.parse(await readFile(handFile, 'utf8')), handCalculations, handFile);
await Promise.all([
  writeJson(path.join(evidenceRoot, 'p10-m1-cross-validation.json'), crossValidation),
  writeJson(path.join(evidenceRoot, 'p10-m1-pathological-battery.json'), pathologicalBattery),
]);

console.log(JSON.stringify({
  ok: true,
  crossValidationArtifactHash: crossValidation.artifactHash,
  pathologicalBatteryArtifactHash: pathologicalBattery.artifactHash,
  handCalculationArtifactHash: handCalculations.artifactHash,
  xvPass: crossValidation.summary.pass,
  xvPending: crossValidation.summary.pending,
  bmPass: pathologicalBattery.summary.pass,
  externallyCrossValidated: crossValidation.releaseQualification.externallyCrossValidated,
}, null, 2));

async function writeJson(file, value) {
  await writeFile(file, `${stableStringify(value)}\n`, 'utf8');
}
