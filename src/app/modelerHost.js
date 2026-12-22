import { installHostWebMcp } from './webmcpHost.js';
import { clearElement } from './domUtil.js';
import { buildHash } from './routes.js';
import { createPersistenceClient } from './persistenceClient.js';
import { createModelerBridge } from './modelerBridge.js';
import { createAutosaveScheduler } from './autosaveScheduler.js';
import { latestAutosave, pushAutosave, readEntries } from './autosaveRingBuffer.js';
import { productModelSignature } from '../ui/indexNativePersistence.js';

export const MODELER_HOST_VERSION = 'p4-m7-modeler-host-save-flow';

export function mountModelerHostView(container, ctx) {
  const { document, window, api, params, session, navigate, modelerBridgeFactory } = ctx;
  clearElement(container);

  const projectId = params.projectId || 'local-model';
  const projectBacked = !!params.projectId;
  session.setCurrentProject(projectBacked ? projectId : null);

  const frameUrl = buildModelerFrameUrl(projectId, { projectBacked });
  const host = document.createElement('section');
  host.setAttribute('data-view', 'modeler-host');
  host.setAttribute('data-version', MODELER_HOST_VERSION);
  host.style.display = 'grid';
  host.style.gridTemplateColumns = 'minmax(0, 1fr)';
  host.style.gridTemplateRows = 'auto auto minmax(0, 1fr)';
  host.style.height = '100%';

  const bar = document.createElement('div');
  bar.setAttribute('data-role', 'modeler-host-bar');
  bar.style.display = 'flex';
  bar.style.flexWrap = 'wrap';
  bar.style.overflowWrap = 'anywhere';
  bar.style.alignItems = 'center';
  bar.style.gap = '8px';
  bar.style.padding = '8px 10px';
  bar.style.borderBottom = '1px solid #d7e2ee';
  bar.style.background = '#f8fbff';

  const heading = document.createElement('div');
  heading.setAttribute('data-role', 'modeler-project-id');
  heading.textContent = projectId;
  heading.style.fontWeight = '600';
  heading.style.fontSize = '12px';
  bar.appendChild(heading);

  const status = document.createElement('div');
  status.setAttribute('data-role', 'modeler-host-status');
  status.setAttribute('role', 'status');
  status.textContent = projectBacked ? 'Loading project...' : 'Local modeler iframe mounted';
  status.style.color = '#5f7285';
  status.style.fontSize = '12px';
  bar.appendChild(status);

  const unsaved = document.createElement('div');
  unsaved.setAttribute('data-role', 'modeler-unsaved-status');
  unsaved.textContent = projectBacked ? '' : 'Local';
  unsaved.style.fontSize = '12px';
  bar.appendChild(unsaved);

  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.setAttribute('data-role', 'modeler-save');
  saveButton.textContent = projectBacked ? 'Save revision' : 'Local save only';
  saveButton.disabled = true;
  saveButton.style.marginLeft = 'auto';
  bar.appendChild(saveButton);

  const retry = document.createElement('button');
  retry.type = 'button';
  retry.setAttribute('data-role', 'modeler-retry');
  retry.textContent = 'Retry loading';
  retry.hidden = true;
  bar.appendChild(retry);

  const revisionsLink = document.createElement('button');
  revisionsLink.type = 'button';
  revisionsLink.setAttribute('data-role', 'modeler-revisions-link');
  revisionsLink.textContent = 'Revisions';
  revisionsLink.disabled = !projectBacked;
  revisionsLink.addEventListener('click', () => {
    if (projectBacked) navigate(buildHash('revisions', { projectId }));
  });
  bar.appendChild(revisionsLink);

  const openStandalone = document.createElement('a');
  openStandalone.setAttribute('data-role', 'open-local-modeler');
  openStandalone.href = projectBacked ? './app.html' + buildHash('modeler', { projectId }) : frameUrl;
  openStandalone.target = '_blank';
  openStandalone.rel = 'noopener';
  openStandalone.textContent = projectBacked ? 'Open saved project in new tab' : 'Open standalone';
  bar.appendChild(openStandalone);

  const lineageBanner = document.createElement('div');
  lineageBanner.setAttribute('data-role', 'modeler-lineage-warning');
  lineageBanner.hidden = true;
  lineageBanner.style.padding = '8px 10px';
  lineageBanner.style.background = '#fff7dc';
  lineageBanner.style.borderBottom = '1px solid #ead79d';

  const iframe = document.createElement('iframe');
  iframe.setAttribute('data-role', 'modeler-frame');
  iframe.setAttribute('title', 'S-Structures native modeler');
  iframe.setAttribute('src', frameUrl);
  iframe.style.width = '100%';
  iframe.style.height = '100%';
  iframe.style.gridRow = '3';
  iframe.style.border = '0';
  iframe.style.display = 'block';
  iframe.style.background = '#fff';
  iframe.inert = projectBacked;
  iframe.style.visibility = projectBacked ? 'hidden' : 'visible';

  host.appendChild(bar);
  host.appendChild(lineageBanner);
  host.appendChild(iframe);
  container.appendChild(host);

  const bridge = (modelerBridgeFactory || createModelerBridge)({ window, iframe });
  const persistence = projectBacked ? createPersistenceClient(api) : null;
  const storage = window?.localStorage || null;
  const autosaveScope = `project-${projectId}`;
  const autosaveScheduler = createAutosaveScheduler((reason) => saveAutosave(reason), ctx.autosaveOptions || {});
  let lastSavedRev = null;
  let dirty = false;
  let saving = null;
  let autosaveInFlight = null;
  let mounted = true;
  let generation = 0;
  let ready = !projectBacked;
  let webmcpHost = null;
  let frameDocument = null;

  function current(epoch) {
    return mounted && epoch === generation && (!projectBacked
      || (session.getState().currentProjectId === projectId && iframe.contentDocument === frameDocument));
  }

  function canSave(epoch) {
    return projectBacked && ready && current(epoch);
  }

  function connectTools(epoch) {
    webmcpHost = installHostWebMcp({ window, iframe, projectId, onActivity(name) {
      if (!current(epoch)) return;
      status.textContent = `WebMCP: ${name}`;
      if (name.startsWith('apply_')) markUnsaved();
    } });
    if (projectBacked) webmcpHost.connect();
  }

  async function restoreProject() {
    if (!mounted || !projectBacked || session.getState().currentProjectId !== projectId) return;
    // Each frame document must establish its own baseline. Invalidate pending
    // reads and writes before allowing a reloaded frame to register tools.
    const epoch = ++generation;
    frameDocument = iframe.contentDocument;
    ready = false;
    saving = null;
    lastSavedRev = null;
    dirty = false;
    autosaveScheduler.dispose();
    webmcpHost?.dispose();
    webmcpHost = null;
    iframe.inert = true;
    iframe.style.visibility = 'hidden';
    saveButton.disabled = true;
    retry.hidden = true;
    lineageBanner.hidden = true;
    unsaved.textContent = '';
    status.textContent = 'Loading project...';
    try {
      const frame = iframe.contentWindow;
      if (frame && (!frame.SStructuresAgentCommandBridge || frame.location.origin !== window.location.origin
        || new URL(frame.location.href).searchParams.get('project') !== projectId)) {
        throw new Error('The project frame is not available.');
      }
      const latest = await persistence.latestRevision(projectId);
      if (!current(epoch)) return;
      if (latest) {
        const saved = await persistence.loadFromServer(projectId, latest.rev, latest.modelHash);
        if (!current(epoch)) return;
        await bridge.setModel(saved.model);
        if (!current(epoch)) return;
        const applied = await bridge.getModel();
        if (!current(epoch)) return;
        if (!applied || productModelSignature(applied).digest !== saved.signature.digest) {
          throw new Error('The modeler did not restore the saved model.');
        }
        lastSavedRev = latest.rev;
      }
      connectTools(epoch);
      status.textContent = latest ? `Loaded rev ${latest.rev}` : 'New project';
      unsaved.textContent = latest ? 'Saved' : 'No revisions';
      iframe.inert = false;
      iframe.style.visibility = 'visible';
      ready = true;
      saveButton.disabled = false;
    } catch {
      if (!current(epoch)) return;
      status.textContent = 'Could not load the project. Editing and saving are disabled.';
      retry.hidden = false;
    }
  }

  if (projectBacked) {
    iframe.addEventListener('load', restoreProject);
    retry.addEventListener('click', () => { if (!retry.hidden) restoreProject(); });
  } else {
    connectTools(generation);
  }

  async function saveProjectRevision() {
    const epoch = generation;
    if (!canSave(epoch)) return null;
    if (saving) return saving;
    saveButton.disabled = true;
    status.textContent = 'Saving revision...';
    saving = (async () => {
      try {
        const model = await bridge.getModel();
        if (!canSave(epoch)) return null;
        const result = await persistence.saveToServer(projectId, model, {
          note: 'Saved from modeler host',
          parentRev: lastSavedRev,
        });
        if (!canSave(epoch)) return null;
        lastSavedRev = result.rev;
        dirty = false;
        status.textContent = `Saved rev ${result.rev}`;
        updateUnsavedStatus();
        lineageBanner.hidden = !result.lineageWarning;
        lineageBanner.textContent = result.lineageWarning
          ? `Lineage warning: latest revision is ${result.latestRev}. Open revisions to compare.`
          : '';
        return result;
      } catch (error) {
        if (!canSave(epoch)) return null;
        status.textContent = error.message || 'Failed to save revision.';
        throw error;
      } finally {
        if (canSave(epoch)) {
          saveButton.disabled = false;
          saving = null;
        }
      }
    })();
    return saving;
  }

  function markUnsaved() {
    if (!canSave(generation)) return false;
    dirty = true;
    updateUnsavedStatus();
    autosaveScheduler.notifyChange();
    return true;
  }

  function saveAutosave(reason = 'manual') {
    const epoch = generation;
    if (!canSave(epoch) || !storage) return Promise.resolve(null);
    autosaveInFlight = bridge.getModel()
      .then((model) => canSave(epoch) ? pushAutosave(storage, autosaveScope, { model, reason, savedAt: new Date().toISOString() }) : null)
      .then((entries) => {
        if (canSave(epoch)) updateUnsavedStatus();
        return entries;
      })
      .catch((error) => {
        if (canSave(epoch)) status.textContent = error.message || 'Autosave failed.';
        return null;
      });
    return autosaveInFlight;
  }

  async function flushAutosave() {
    return saveAutosave('flush');
  }

  function updateUnsavedStatus() {
    const latest = storage ? latestAutosave(storage, autosaveScope) : null;
    const autosaveText = latest ? `, autosaved ${latest.payload?.reason || 'change'}` : '';
    unsaved.textContent = dirty ? `Unsaved${autosaveText}` : `Saved${autosaveText}`;
  }

  function onKeydown(event) {
    if (!projectBacked) return;
    const key = String(event?.key || '').toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 's') {
      event.preventDefault?.();
      saveProjectRevision().catch(() => {});
    }
  }

  saveButton.addEventListener('click', () => {
    saveProjectRevision().catch(() => {});
  });
  window?.addEventListener?.('keydown', onKeydown);

  return {
    saveProjectRevision,
    getLastSavedRev() { return lastSavedRev; },
    unmount() {
      if (!mounted) return;
      mounted = false;
      iframe.removeEventListener?.('load', restoreProject);
      window?.removeEventListener?.('keydown', onKeydown);
      autosaveScheduler.dispose();
      webmcpHost?.dispose();
      bridge.dispose?.();
      clearElement(container);
    },
    markUnsaved,
    flushAutosave,
    getAutosaveEntries() { return storage ? readEntries(storage, autosaveScope) : []; },
    getAutosaveInFlight() { return autosaveInFlight; },
  };
}

export function buildModelerFrameUrl(projectId = 'local-model', options = {}) {
  const query = new URLSearchParams();
  query.set('shell', '1');
  query.set('project', projectId || 'local-model');
  query.set('storage', options.projectBacked ? 'server' : 'local');
  return `./index.html?${query.toString()}`;
}
