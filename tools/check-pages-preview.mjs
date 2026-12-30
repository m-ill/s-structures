// Fast, mandatory deployment checks. Full engineering qualification is separate.
import {spawnSync} from 'node:child_process';
const checks = [
  // Check the actual checkout before spending time on UI and packaging. The
  // mutation tests below exercise the verifier with its recorded inputs only.
  'tools/check-p21-release-gate.mjs',
  'tests/report-agent-portability.mjs',
  'tests/p11-m6-dual-pdf-export.mjs',
  'tests/agent-harness.mjs',
  'tests/agent-directory.mjs',
  'tests/p25-m8-pages-assets.mjs',
  'tests/ux-workspace-geometry.mjs',
  'tests/m22-native-ribbon.mjs',
  'tests/workbench-model-lifecycle.mjs',
  'tests/viewer-selection.mjs',
  'tests/native-combo-selection.mjs',
  'tests/member-force-query.mjs',
  'tests/elastic-report-access.mjs',
  'tests/elastic-response-access.mjs',
  'tests/elastic-ui-lifecycle.mjs',
  'tests/geometry-patch.mjs',
  'tests/native-viewer-layers.mjs',
  'tests/webmcp-bridge-security.mjs',
  'tests/webmcp-integration.mjs',
  'tests/webmcp-browser-catalog.mjs',
  'tests/p19-m4-host-session.mjs',
  'tests/p25-m9-browser-definitions.mjs',
  'tests/p19-m3-design-workflow.mjs',
  'tests/p25-m9-attachment-ui.mjs',
  'tests/p25-expanded-capacity.mjs',
  'tools/elastic/verify-rc35-evidence.mjs',
  'tools/elastic/rc35-tests.mjs',
  'tests/p21-current-node-evidence.mjs',
  'tests/p21-windows-qualification.mjs',
  'tests/p21-current-gate.mjs',
];
// In this Windows/V8 build the viewer test intermittently terminated in a
// native stack-frame assertion. Another process exited during gate checks.
// Limit helper threads and use the interpreter for the preview
// test subprocesses. Keep the default-engine qualification runs separate.
const engine = process.platform === 'win32' && process.versions.node === '24.16.0'
  ? ['--no-sparkplug', '--no-maglev', '--no-turbofan', '--no-concurrent-recompilation', '--v8-pool-size=1', '--single-threaded-gc'] : [];
if (engine.length) console.log('Windows preview test flags', engine.join(' '));
for (const check of checks) {
  console.log(`\nPreview check: ${check}`);
  const result = spawnSync(process.execPath, [...engine, check], {stdio:'inherit', timeout:120000});
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log('PASS development preview checks; engineering qualification NOT_ESTABLISHED');
