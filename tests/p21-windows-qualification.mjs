import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordExit, checkAttempt, cleanEnvironment } from '../tools/p21/qualify-windows.mjs';

const read = f => JSON.parse(readFileSync(f));
const gate = read('verification/specs/phase21/release-gate.json');
const profile = ['--no-maglev'];
const report = read(gate.evidenceDirectory + 'medium-node.json');
const expected = gate.candidate.commit;
const log = Array.from({ length: 8 }, (_, i) => 'M cycle ' + i + ' elapsed ms 10400\n').join('') +
  'M cancellation stage worker stopped ms 1\n'.repeat(3);
const pass = recordExit({ status: 0 }, log);
assert.equal(pass.exitHex, '0x00000000');
checkAttempt(pass, report, expected, gate, profile);
const result = recordExit({ status: -1073741819 }, log.split('M cycle 4')[0]);
assert.equal(result.exitHex, '0xC0000005');
assert.equal(result.lastCompletedCycle, 3);
assert.equal(result.completedCycles, 4);
assert.equal(result.completedCancellations, 0);
assert.throws(() => checkAttempt(result, undefined, expected, gate, profile), /0xC0000005/);
assert.deepEqual(cleanEnvironment({ Path: 'kept', NODE_OPTIONS: '--no-warnings',
  node_debug: 'opt', NODE_NO_WARNINGS: '1', V8_OPTIONS: '--prof', _NO_DEBUG_HEAP: '1' }), { Path: 'kept' });
for (const invalid of [
  recordExit({ status: 1 }, log), recordExit({ status: 0 }, ''), recordExit({ status: 0 }, log.slice(0,-47)),
  recordExit({ status: 0, signal: 'SIGTERM' }, log),
  recordExit({ status: null, error: { code: 'ETIMEDOUT' } }, log),
]) assert.throws(() => checkAttempt(invalid, report, expected, gate, profile));
assert.throws(() => checkAttempt(pass, undefined, expected, gate, profile));
assert.throws(() => checkAttempt(pass, report, 'f'.repeat(40), gate, profile));
assert.throws(() => checkAttempt(pass, report, expected, gate, []));
console.log('PASS supervised M lifecycle, native exit, partial log, wrong revision and profile checks');
