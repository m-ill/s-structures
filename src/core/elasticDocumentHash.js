import { stableHash } from './stableHash.js';

// The session handle changes when the app reopens a project. The digest
// identifies one set of numerical data, independent of rendering and session.
// It is not a signature, an approval, or a substitute for matching the input.
export function elasticDocumentHash(packet) {
  const {kind = 'static', version, summary, source, memberId, tables, rows, page, binding} = packet;
  return stableHash({
    version, kind, input:source.modelInputHash, caseId:source.caseId ?? null,
    method:source.method ?? summary.method, comboId:source.comboId ?? null,
    options:binding?.optionsHash ?? null, units:packet.units ?? null,
    memberId:memberId ?? null, axes:packet.stationAxes ?? null,
    ...(packet.mode == null ? {} : {mode:packet.mode}),
    summary, warnings:packet.warnings ?? [], modelWarnings:packet.modelWarnings ?? [],
    window:page ? [page.offset, page.total] : null, data:tables ?? rows,
  });
}
