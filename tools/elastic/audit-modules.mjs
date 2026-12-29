#!/usr/bin/env node
// Read-only reachability audit. No bundling, model runs, package installation
// or Git archive operations. A missing path is actionable; a file seen only
// from tests may still be an intentional compatibility or research module.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { posix as path } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = new Set(process.argv.slice(2));
const text = file => readFileSync(path.join(root, file), 'utf8');
const exists = file => existsSync(path.join(root, file));
const isCode = file => /\.[cm]?js$/i.test(file);
const byName = (a, b) => a.localeCompare(b, 'en');
const unique = list => [...new Set(list)].sort(byName);
const pages = readdirSync(root).filter(f => f.endsWith('.html')).sort(byName);
const modules = new Map(), outgoing = new Map(), incoming = new Map();
const missing = [], nativeDifferences = [], additionalRoutes = [], repeatedImports = [];
const deploymentFiles = new Set();
const skip = new Set(['node_modules', 'tmp', 'archive', 'evidence', 'dist', 'output', '.git']);
for (const directory of ['src', 'server', 'desktop', 'tests', 'tools', 'verification']) walk(directory);
const src = [...modules.keys()].filter(file => file.startsWith('src/')).sort(byName);
const ui = src.filter(file => file.startsWith('src/ui/'));
const srcFiles = [...deploymentFiles].sort(byName);
const nestedPages = new Set(srcFiles.filter(f => f.endsWith('.html')));

function walk(dir) {
  for (const item of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = dir + '/' + item.name;
    if (item.isDirectory() && !skip.has(item.name)) walk(file);
    if (!item.isFile() || item.name === '.gitkeep' || file === 'tools/elastic/audit-modules.mjs') continue;
    if (isCode(file)) modules.set(file, text(file));
    if (file.startsWith('src/')) deploymentFiles.add(file);
  }
}

// Named imports, re-exports, side-effect imports and multiline lists.
// Optionally compare every source module with the Node parser by enabling
// --experimental-vm-modules. Parsing never links or evaluates a module.
const staticEdge = /(?:^|[;\n}])\s*(?:import\s*(?:(?:(?:[\w$]+)\s*,?\s*)?(?:\{[^{}]*\}|\*\s*as\s+[\w$]+)?\s*from\s*)?|export\s*(?:\{[^{}]*\}|\*\s*(?:as\s+[\w$]+)?)\s*from\s*)['"]([^'"]+)['"]/g;
const dynamicEdge = /\bimport\s*\(\s*['"\x60]([^'"\x60\n]+)['"\x60]\s*[,)]/g;
const urlEdge = /\bnew\s+URL\s*\(\s*['"\x60]([^'"\x60\n]+)['"\x60]\s*,\s*import\.meta\.url/g;
const workerEdge = /\bnew\s+(?:Shared)?Worker\s*\(\s*['"\x60]([^'"\x60\n]+)['"\x60]/g;
function link(file, route, specifier) {
  const spec = specifier.split(/[?#]/)[0];
  if (!spec || /^(?:[a-z]+:|\/\/)/i.test(spec) || spec.includes('$' + '{')) return;
  if (!spec.startsWith('.') && !spec.startsWith('/') && ['static', 'dynamic'].includes(route)) return;
  const dest = spec.startsWith('/') ? spec.slice(1) : path.join(path.dirname(file), spec);
  if (dest.startsWith('../')) return;
  const owned = file.startsWith('src/') || pages.includes(file) || /^(desktop|server)\//.test(file);
  if (owned && !exists(dest)) missing.push({ file, route, specifier, dest });
  if (!modules.has(dest) && !nestedPages.has(dest)) return;
  if (!outgoing.has(file)) outgoing.set(file, new Set());
  if (!incoming.has(dest)) incoming.set(dest, new Set());
  outgoing.get(file).add(dest);
  incoming.get(dest).add(file);
  if (owned && route !== 'static') additionalRoutes.push({ file, route, dest });
}

function parse(file, source) {
  const statics = [...source.matchAll(staticEdge)];
  if (file.startsWith('src/') && vm.SourceTextModule) {
    const module = new vm.SourceTextModule(source, { identifier: file });
    const native = unique(module.moduleRequests?.map(r => r.specifier) ?? module.dependencySpecifiers);
    const found = unique(statics.map(m => m[1]));
    if (native.join('\n') !== found.join('\n')) nativeDifferences.push({ file, native, found });
  }
  const imported = new Set();
  for (const m of statics) {
    link(file, 'static', m[1]);
    if (!file.startsWith('src/ui/') || !/\bimport\b/.test(m[0])) continue;
    if (imported.has(m[1])) repeatedImports.push({ file, specifier: m[1] });
    imported.add(m[1]);
  }
  for (const [label, pattern] of [['dynamic', dynamicEdge], ['url', urlEdge], ['worker', workerEdge]]) {
    for (const m of source.matchAll(pattern)) link(file, label, m[1]);
  }
  // This package fetches its helper filenames via read(name) instead of
  // importing their Node-only code into the browser.
  if (file === 'src/agentHarness/package.js') {
    for (const m of source.matchAll(/\bread\s*\(\s*['"]([^'"]+\.mjs)['"]\s*\)/g)) link(file, 'package', m[1]);
  }
}
for (const [file, source] of modules) parse(file, source);
// Only a real edge from another page or module makes a nested page
// reachable. Merely being present in the release is not an entry point.
for (const file of [...pages, ...nestedPages]) {
  const html = text(file);
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*['"]([^'"]+\.html(?:[?#][^'"]*)?)['"]/gi)) {
    const dest = path.join(path.dirname(file), m[1].split(/[?#]/)[0]);
    if (nestedPages.has(dest) || /^src\/ui\//.test(dest)) link(file, 'navigation', m[1]);
  }
  for (const m of html.matchAll(/<link\b[^>]*?href\s*=\s*['"]([^'"]+\.css(?:\?[^'"]*)?)['"]/gi)) {
    link(file, 'stylesheet', m[1]);
  }
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const spec = /\bsrc\s*=\s*['"]([^'"]+)['"]/.exec(m[1])?.[1];
    if (spec) link(file, 'script', spec);
    else parse(file, m[2]);
  }
}

function trace(entries) {
  const queue = unique(entries), prev = new Map(queue.map(file => [file, null]));
  for (const file of queue) {
    for (const dependency of outgoing.get(file) || []) {
      if (prev.has(dependency)) continue;
      queue.push(dependency);
      prev.set(dependency, file);
    }
  }
  return prev;
}
const fromDir = name => [...modules.keys()].filter(f => f.startsWith(name + '/'));
const roots = {
  index: ['index.html'], app: ['app.html'], m3: ['m3.html'],
  otherPages: pages.filter(f => !['index.html','app.html','m3.html'].includes(f)),
  server: ['server/main.mjs'], desktop: ['desktop/main.mjs', 'desktop/preload.mjs'],
  api: ['src/index.js', 'src/elastic.js'],
  facades: src.filter(f => /^src\/.+\/index\.js$/.test(f)),
  utilities: fromDir('tools'), verification: fromDir('verification'), tests: fromDir('tests'),
};
for (const file of Object.values(roots).flat()) {
  if (!exists(file)) missing.push({ file, route: 'entry', dest: file });
}
const reach = Object.entries(roots).map(([key, entries]) => [key, trace(entries)]);
const groups = file => reach.filter(([, tree]) => tree.has(file)).map(([key]) => key);
const operational = new Set(['index', 'app', 'm3', 'otherPages', 'server', 'desktop', 'api']);
const indirect = src.filter(file => !groups(file).some(key => operational.has(key)));
const noRoute = indirect.filter(file => !groups(file).length);
const testOnly = indirect.filter(file => groups(file).join(',') === 'tests');
const uiOutsideIndex = ui.filter(file => !groups(file).includes('index'));
const byGroup = Object.fromEntries(reach.map(([key, tree]) => [key, src.filter(f => tree.has(f)).length]));
const describe = file => ({
  file, bytes: statSync(path.join(root, file)).size, routes: groups(file),
  callers: unique(incoming.get(file) || []),
});

// Inspect actual deployment rules separately. A broad src/ copy rule is not a
// caller. New rules that cannot be recognized must be reviewed, not guessed.
const release = text('tools/build-release.mjs');
const server = text('server/staticAssets.mjs');
const pagesBuild = text('tools/build-pages.py');
function permitted(source, extensionSet) {
  if (extensionSet == null) return { recognized: false, excluded: null };
  const extensions = unique([...extensionSet.matchAll(/['"](\.[a-z0-9]+)['"]/gi)].map(m => m[1]));
  return {
    recognized: extensions.length > 0, extensions,
    excluded: srcFiles.filter(f => !extensions.includes(path.extname(f)) &&
      !source.includes("'" + f + "'") && !source.includes('"' + f + '"')),
  };
}
const delivery = {
  server: permitted(server, /SOURCE_EXTENSIONS\s*=\s*new Set\(\[([^\]]*)\]/.exec(server)?.[1]),
  release: permitted(release, /path\.startsWith\(['"]src\/['"]\)\s*&&\s*\[([^\]]*)\]/.exec(release)?.[1]),
  pages: permitted(pagesBuild, /extensions\s*=\s*\{([^}]*)\}/.exec(pagesBuild)?.[1]),
  runtimeCopiesSrc: /roots\s*=\s*\[[^\]]*['"]src['"]/.test(text('tools/export-runtime.py')),
  publicationCopiesSrc: /runtime\s*=[^\n]+startswith\(\(['"]src\/['"]/.test(text('tools/package-publication.py')),
};
const deliveryOk = ['server','release','pages'].every(key => delivery[key].recognized && !delivery[key].excluded.length)
  && delivery.runtimeCopiesSrc && delivery.publicationCopiesSrc;

// Isolated opt-in DOM fixture, without native browser state or network I/O.
// Compare listener registrations only on controls present after setup.
// Distinct event listeners may intentionally do different jobs.
async function probeUi() {
  const { createFakeIndexDocument, buildNativeIndexShell } = await import('../../tests/helpers/fakeIndexDom.mjs');
  const { createCantileverTipLoad } = await import('../../src/index.js');
  const { installIndexEngineBridge } = await import('../../src/ui/indexBridge.js');
  const doc = createFakeIndexDocument(), { model } = createCantileverTipLoad();
  buildNativeIndexShell(doc);
  const menu = /<div\b[^>]*\bid="menuDrop"[^>]*>([\s\S]*?)<\/div>/i.exec(text('index.html'))?.[1] || '';
  const targets = new Set();
  for (const [, tag, attributes] of menu.matchAll(/<(a|button)\b([^>]*)>/gi)) {
    const id = /\bid="([^"]+)"/i.exec(attributes)?.[1];
    if (!id) continue;
    targets.add(id);
    if (doc.getElementById(id)) continue;
    const node = doc.createElement(tag);
    for (const [, key, value] of attributes.matchAll(/(id|href|target|rel)="([^"]+)"/gi)) node.setAttribute(key, value);
    doc.getElementById('menuDrop').appendChild(node);
  }
  const registered = new Map();
  const watch = node => {
    const bind = node.addEventListener;
    node.addEventListener = function (type, listener, options) {
      const events = registered.get(this) || new Map();
      if (!events.has(type)) events.set(type, []);
      const site = new Error().stack?.split('\n').find(line => line.includes('/src/'));
      events.get(type).push(site?.split('/src/').pop().replace(/\)$/, '') ?? 'unknown');
      registered.set(this, events);
      return bind.call(this, type, listener, options);
    };
    return node;
  };
  function nodes(parent) {
    return [parent, ...[...parent.children].flatMap(nodes)];
  }
  nodes(doc.documentElement).forEach(watch);
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const node = watch(create(tag));
    if (tag === 'dialog') {
      node.showModal = () => { node.open = true; };
      node.close = () => { node.open = false; };
    }
    return node;
  };
  const target = {
    document: doc, model: () => model, location: new URL('http://127.0.0.1:43817/'),
    getComputedStyle: node => ({ display: node.style?.display || 'block', visibility: 'visible' }),
  };
  doc.defaultView = target;
  const bridge = installIndexEngineBridge(target);
  try {
    await Promise.resolve();
    const actions = [...doc.querySelectorAll('[data-ss-action-proxy]')];
    const brokenActions = actions.filter(node => node.disabled || !targets.has(node.getAttribute('data-ss-action-proxy')))
      .map(node => node.getAttribute('data-ss-action-proxy'));
    const menuLink = doc.getElementById('mOpenSeesReport');
    let intercepted = false;
    menuLink?.dispatchEvent({ type: 'click', preventDefault() { intercepted = true; } });
    const notice = doc.getElementById('ssOpenSeesReview');
    const link = notice?.querySelector('a');
    const localOpenSees = Boolean(intercepted && notice?.open && link?.getAttribute('target') === '_blank'
      && link?.getAttribute('rel')?.includes('noreferrer')
      && link?.getAttribute('href') === 'https://m-ill.github.io/s-structures/reports/opensees/index.html');
    notice?.close();
    const mounted = nodes(doc.documentElement);
    const ids = mounted.map(n => n.id).filter(Boolean);
    const duplicateIds = unique(ids.filter((id, i) => ids.indexOf(id) !== i));
    const sharedEvents = [];
    for (const node of mounted) {
      for (const [event, sites] of registered.get(node) || []) {
        if (sites.length > 1) sharedEvents.push({ id: node.id || null, tag: node.tagName, event, sites });
      }
    }
    return { elements: mounted.length, duplicateIds, sharedEvents, actions: actions.length, brokenActions, localOpenSees };
  } finally {
    await bridge.disposeRuntime();
  }
}

const probe = args.has('--probe-ui') ? await probeUi() : null;
const controlsOk = !probe || (probe.actions > 0 && !probe.duplicateIds.length && !probe.brokenActions.length && probe.localOpenSees);
const ok = !missing.length && !nativeDifferences.length && !noRoute.length && controlsOk && deliveryOk;
const summary = {
  ok, sourceModules: src.length, uiModules: ui.length, byGroup,
  outsideAppServerAndPublicApi: indirect.length, testOnly: testOnly.length,
  noRoute: noRoute.length, brokenRoutes: missing.length, deliveryOk,
  parserChecked: !!vm.SourceTextModule,
};
const result = {
  summary, noRoute, missing, nativeDifferences, delivery,
  alternateUi: uiOutsideIndex.map(describe), repeatedUiImports: repeatedImports,
  indirect: indirect.map(describe), additionalRoutes, probe,
};
if (args.has('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(summary);
  console.log('UI outside index.html', uiOutsideIndex);
  console.log('Reached exclusively by tests', testOnly);
  console.log('No path found', noRoute);
  console.log('Repeated UI import declarations', repeatedImports);
  if (probe) console.log('Mounted UI fixture', JSON.stringify(probe, null, 2));
  if (!ok) console.error({ missing, nativeDifferences, delivery });
}
if (args.has('--strict') && !ok) process.exitCode = 1;
