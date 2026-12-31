import { migrateToCurrent } from '../core/migration.js';
import {installNativeBookFileInput} from './nativeBookFileInput.js';
import { fitOpenedModel, shouldFitOpenedModel } from './indexModelCamera.js';
import { validateModel } from '../core/validation.js';
import { stableHash } from '../core/stableHash.js';
import { workflowModelInput } from '../core/workflowIdentity.js';
import { createIndexStartupSampleModel, INDEX_STARTUP_SAMPLE_VERSION } from '../examples/indexStartupSample.js';

export const INDEX_NATIVE_PERSISTENCE_VERSION = 'p25-native-persistence-v7-book-file-input';
export const INDEX_AUTOSAVE_KEY = 's-structures-autosave-v5';
export const INDEX_LEGACY_AUTOSAVE_KEYS = Object.freeze(['s-structures-autosave-v4', 's-structures-autosave-v3']);
export const PRODUCT_BOOK_FORMAT = 's-structures-product-book';

export function installIndexNativePersistence(target = globalThis, options = {}) {
  if (!target) return null;
  if (target.SStructuresNativePersistence) return target.SStructuresNativePersistence;

  // Keep the local page and its replay inputs only for the exact model that
  // was opened. A subsequent model edit cannot inherit a stored assessment.
  let imported;
  const remember = source => {
    const book = source?.book || source;
    imported = book?.format === PRODUCT_BOOK_FORMAT ? {
      book: cloneJson(book), hash: stableHash(workflowModelInput(getCurrentModel(target, options.bridge))),
      session: target.SStructuresSelection?.session?.()?.sessionId,
    } : null;
  };
  const api = {
    version: INDEX_NATIVE_PERSISTENCE_VERSION,
    autosaveKey: INDEX_AUTOSAVE_KEY,
    fixtureVersion: INDEX_STARTUP_SAMPLE_VERSION,
    getState() {
      return buildNativePersistenceState(target, options.bridge);
    },
    createExample() {
      return createIndexStartupSampleModel();
    },
    loadExample() {
      const model = createIndexStartupSampleModel();
      replaceLiveModel(target, options.bridge, model);
      imported = null;
      return api.getState();
    },
    exportBook(exportOptions = {}) {
      return createProductBook(getCurrentModel(target, options.bridge), exportOptions);
    },
    importBook(input) {
      const source = typeof input === 'string' ? JSON.parse(input) : input;
      const model = extractProductModel(source);
      replaceLiveModel(target, options.bridge, model, source);
      remember(source);
      return api.getState();
    },
    projectSource() {
      if (!imported || imported.session !== target.SStructuresSelection?.session?.()?.sessionId) return null;
      const model = getCurrentModel(target, options.bridge);
      return model && imported.hash === stableHash(workflowModelInput(model)) ? cloneJson(imported.book) : null;
    },
    saveAutosave(saveOptions = {}) {
      const payload = createAutosavePayload(getCurrentModel(target, options.bridge), saveOptions);
      writeAutosave(target, payload);
      return { ...api.getState(), saved: true, autosave: summarizeAutosave(payload) };
    },
    restoreAutosave() {
      const payload = readAutosave(target);
      if (!payload) throw new Error('Native autosave is not available.');
      const model = extractProductModel(payload);
      replaceLiveModel(target, options.bridge, model, payload);
      remember(payload);
      return { ...api.getState(), restored: true, autosave: summarizeAutosave(payload) };
    },
    readAutosave() {
      const payload = readAutosave(target);
      return payload ? summarizeAutosave(payload) : { available: false };
    },
  };

  target.SStructuresNativePersistence = api;
  installNativeBookFileInput(target,api,{budget:options.bridge?.getResourceBudget?.(),getInputHash:()=>options.bridge?.getWorkflowInputIdentity?.().inputHash});
  return api;
}

export function buildNativePersistenceState(target = globalThis, bridge = target?.SStructuresEngine || null) {
  const model = getCurrentModel(target, bridge);
  const autosave = readAutosave(target);
  return {
    version: INDEX_NATIVE_PERSISTENCE_VERSION,
    fixtureVersion: INDEX_STARTUP_SAMPLE_VERSION,
    autosaveKey: INDEX_AUTOSAVE_KEY,
    model: model ? productModelSignature(model) : null,
    autosave: autosave ? summarizeAutosave(autosave) : { available: false },
  };
}

export function createProductBook(inputModel, options = {}) {
  const model = prepareProductModel(inputModel);
  const savedAt = options.savedAt || new Date().toISOString();
  const pageId = options.pageId || 'page-1';
  return {
    format: PRODUCT_BOOK_FORMAT,
    version: hasPracticalInputs(model) ? 2 : 1,
    savedAt,
    activePageId: pageId,
    fixtureVersion: options.fixtureVersion || null,
    pages: [{
      id: pageId,
      title: options.title || 'Page 1',
      model: cloneJson(model),
      strokes: cloneJson(options.strokes || []),
      images: cloneJson(options.images || []),
    }],
    signature: productModelSignature(model),
  };
}

export function createAutosavePayload(inputModel, options = {}) {
  const savedAt = options.savedAt || new Date().toISOString();
  const book = createProductBook(inputModel, {
    ...options,
    savedAt,
  });
  return {
    savedAt,
    book,
    signature: book.signature,
  };
}

export function extractProductModel(input) {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  const source = parsed?.book || parsed;
  if (!source) throw new Error('No product model data.');
  if (source.format === PRODUCT_BOOK_FORMAT && source.version !== undefined && ![1,2].includes(source.version)) throw new Error('PRODUCT_BOOK_VERSION_UNSUPPORTED');
  let inputModel = null;
  if (source.model) inputModel = source.model;
  if (Array.isArray(source.pages)) {
    const page = source.pages.find((item) => item.id === source.activePageId)
      || source.pages[source.cur || 0]
      || source.pages[0];
    if (page?.model) inputModel = page.model;
  }
  if (!inputModel && Array.isArray(source.nodes) && Array.isArray(source.members)) inputModel = source;
  if (!inputModel) throw new Error('Unsupported product model payload.');
  if(source.format===PRODUCT_BOOK_FORMAT&&hasPracticalInputs(inputModel)&&source.version!==2)throw Object.assign(new Error('New design records require product book version 2'),{code:'PRODUCT_BOOK_DETAIL_VERSION_REQUIRED'});
  const model = prepareProductModel(inputModel);
  verifyEmbeddedSignature(model, source.signature || parsed?.signature || null);
  return model;
}

export function productModelSignature(inputModel) {
  const model = prepareProductModel(inputModel);
  return signatureForPreparedModel(model);
}

// Version 2 signed a twice-migrated copy. Its second pass serialized a
// missing number as 0. Preserve that wire representation only for inactive
// fields on validated legacy groups. Never migrate an actual level to 0.
// Old writers could not encode a separate master. Newly edited floors,
// story/elevation selectors and semi-rigid floors use the exact v3 model.
function signatureVersion(model) {
  return model.diaphragms?.some(group => group.masterNodeId != null
    || group.type !== 'rigid' || !Array.isArray(group.nodeIds)) ? 3 : 2;
}

function v2BookModel(model) {
  if (!model.diaphragms?.length) return model;
  const diaphragms = model.diaphragms.map(group => {
    const legacy = { ...group };
    if (legacy.z === null && (Array.isArray(group.nodeIds) || group.storyId != null)) legacy.z = 0;
    if (group.type === 'rigid' && legacy.inPlaneStiffness === null) legacy.inPlaneStiffness = 0;
    return legacy;
  });
  return { ...model, diaphragms };
}

function signatureForPreparedModel(model, version = signatureVersion(model)) {
  return {
    version,
    algorithm: 'SHA-256',
    digest: stableHash(version === 2 ? v2BookModel(model) : model),
    schemaVersion: model.schemaVersion || null,
    nodeCount: model.nodes?.length || 0,
    memberCount: model.members?.length || 0,
    loadCount: model.loads?.length || 0,
    loadCaseCount: model.loadCases?.length || 0,
    combinationCount: model.loadCombinations?.length || 0,
    nodeIds: (model.nodes || []).map((item) => item.id).sort(),
    memberIds: (model.members || []).map((item) => item.id).sort(),
    loadIds: (model.loads || []).map((item) => item.id).sort(),
    bounds: modelBounds(model),
  };
}

function verifyEmbeddedSignature(model, expected) {
  if (!expected?.digest) return;
  const version = expected.version ?? 2;
  const supported = version === 2 ? !model.diaphragms?.some(group => group.masterNodeId != null)
    : version === 3 && signatureVersion(model) === 3;
  const actual = signatureForPreparedModel(model, version);
  if (!supported || String(expected.algorithm || '').toUpperCase() !== 'SHA-256' || expected.digest !== actual.digest) {
    const error = new Error('Product model signature mismatch. The saved payload may be incomplete or modified.');
    error.code = 'PRODUCT_MODEL_SIGNATURE_MISMATCH';
    error.expected = expected;
    error.actual = actual;
    throw error;
  }
}

function replaceLiveModel(target, bridge, nextModel, source) {
  const current = getCurrentModel(target, bridge);
  if (!current) throw new Error('Current UI model is not available.');
  const migrated = prepareProductModel(nextModel);
  const fit = shouldFitOpenedModel(current, migrated, source);
  const previous = cloneJson(current);
  try {
    replaceObject(current, migrated);
    const openedNodes = current.nodes;
    target.SStructuresSelection?.replaceModel();
    const analysis = typeof target?.reanalyze === 'function' ? target.reanalyze(true) : null;
    if (analysis?.ok === false) throw new Error('Reanalysis rejected the restored model.');
    if (fit) fitOpenedModel(target, current, openedNodes);
    return current;
  } catch (cause) {
    replaceObject(current, previous);
    target.SStructuresSelection?.replaceModel();
    const error = new Error(`Native persistence commit failed; live model was restored. ${cause?.message || ''}`.trim());
    error.code = 'NATIVE_PERSISTENCE_ROLLBACK';
    error.cause = cause;
    throw error;
  }
}

function getCurrentModel(target, bridge = target?.SStructuresEngine || null) {
  return bridge?.getCurrentModel?.() || (typeof target?.model === 'function' ? target.model() : null);
}

function writeAutosave(target, payload) {
  if(typeof target?.localStorage?.setItem!=='function')throw Object.assign(new Error('AUTOSAVE_STORAGE_UNAVAILABLE'),{code:'AUTOSAVE_STORAGE_UNAVAILABLE'});
  const text=JSON.stringify(payload);
  try {target.localStorage.setItem(INDEX_AUTOSAVE_KEY,text);if(target.localStorage.getItem(INDEX_AUTOSAVE_KEY)!==text)throw new Error('Read-back mismatch');}
  catch(cause){throw Object.assign(new Error('AUTOSAVE_NOT_DURABLE'),{code:'AUTOSAVE_NOT_DURABLE',cause});}
}

function readAutosave(target) {
  const keys = [INDEX_AUTOSAVE_KEY, ...INDEX_LEGACY_AUTOSAVE_KEYS];
  for (const key of keys) {
    try {
      const text = target?.localStorage?.getItem?.(key);
      if (!text) continue;
      const payload = JSON.parse(text);
      extractProductModel(payload);
      return payload;
    } catch (_error) {
      // A corrupt newer autosave must not hide a recoverable legacy payload.
    }
  }
  return null;
}

function summarizeAutosave(payload) {
  if (!payload) return { available: false };
  return {
    available: true,
    savedAt: payload.savedAt || payload.book?.savedAt || null,
    signature: payload.signature || payload.book?.signature || productModelSignature(extractProductModel(payload)),
  };
}

function modelBounds(model) {
  const nodes = model.nodes || [];
  if (!nodes.length) return null;
  const xs = nodes.map((node) => Number(node.x) || 0);
  const ys = nodes.map((node) => Number(node.y) || 0);
  const zs = nodes.map((node) => Number(node.z) || 0);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function prepareProductModel(inputModel) {
  const model = migrateToCurrent(inputModel);
  const validation = validateModel(model);
  if (!validation.ok) {
    const error = new Error(`Product model validation failed: ${validation.errors.map((item) => item.code).join(', ')}.`);
    error.code = 'PRODUCT_MODEL_INVALID';
    error.validation = validation;
    throw error;
  }
  return model;
}

function hasPracticalInputs(model) {
  return !!model?.designDetails||['materials','sections'].some(key=>Array.isArray(model?.[key])&&model[key].some(row=>String(row?.inputContract||'').startsWith('p24-')));
}

function replaceObject(target, source) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, cloneJson(source));
}
