// Agent setModel and native Book imports replace the live object's contents.
// Compare document IDs before replacement. A selection session ID changes on
// every setModel call, even when the caller only edited a load or section.
function opensDrawing(current, next) {
  if (!next?.nodes?.length) return false;
  if (!current?.nodes?.length) return true;
  const projectId = model => model.projectId || model.meta?.projectId;
  const modelId = model => model.modelId || model.meta?.id || model.id;
  let sameDocument = false;
  for (const id of [projectId, modelId]) {
    const before = id(current), after = id(next);
    if (before && after) {
      if (before !== after) return true;
      sameDocument = true;
    }
  }
  if (sameDocument) return false;
  // Legacy drawings often have no IDs. Treat reordered nodes and property
  // edits as the same drawing, without hashing the model or its results.
  if (current.nodes.length !== next.nodes.length) return true;
  const ids = new Set(current.nodes.map(node => node.id));
  return next.nodes.some(node => !ids.has(node.id));
}

function hasCamera(value) {
  return !!(value?.viewerState?.camera || value?.camera || value?.cam);
}

export function shouldFitOpenedModel(current, next, input) {
  if (!opensDrawing(current, next) || hasCamera(next)) return false;
  const book = input?.book || input;
  const pages = book?.pages;
  const page = Array.isArray(pages) && (pages.find(p => p?.id === book.activePageId)
    || pages[book.cur || 0] || pages[0]);
  return !hasCamera(input) && !hasCamera(book) && !hasCamera(page);
}

export function fitOpenedModel(target, model, openedNodes) {
  // Run synchronously only after a successful load. No delayed fit may move
  // the camera after an edit, a second open or an intervening user pan.
  if (model.nodes !== openedNodes || (typeof target.model === 'function' && target.model() !== model)
    || target.SStructuresViewerState?.camera || target.viewerState?.camera) return;
  try {
    target.SStructuresViewerLayers?.fitToModel?.({ reserveLabels: true });
  } catch (error) {
    // An optional viewer adapter cannot invalidate a committed model.
    target.console?.warn?.('Viewer could not fit the opened drawing.', error);
  }
}
