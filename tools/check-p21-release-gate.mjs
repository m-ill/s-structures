import { checkRelease } from './p21/release-evidence.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--ci' || !args[1])) {
    throw Error('Usage: node tools/check-p21-release-gate.mjs [--ci <downloaded-artifacts>]');
  }
  console.log(JSON.stringify(checkRelease(args[1]), null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, scope: 'development-preview', failure: error.message.slice(0, 1500) }, null, 2));
  process.exitCode = 1;
}
