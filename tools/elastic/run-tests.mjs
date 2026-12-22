import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../',import.meta.url));
const tests = readdirSync(path.join(root,'tests')).filter(n=>/^elastic-.+\.mjs$/.test(n)).sort();
if (!tests.length) throw new Error('No elastic regression tests found.');
const failed=[];
for (const name of tests) {
  console.log(name);
  if (process.argv.includes('--list')) continue;
  const result = spawnSync(process.execPath,[path.join('tests',name)],{stdio:'inherit',cwd:root,windowsHide:true});
  if (result.error) throw result.error;
  if (result.status !== 0) failed.push({name,code:result.status,signal:result.signal});
}
if (!process.argv.includes('--list')) {
  console.log(JSON.stringify({executed:tests.length,failed},null,2));
  if (failed.length) process.exitCode=1;
}
