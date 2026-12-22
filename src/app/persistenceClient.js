import { migrateToCurrent } from '../core/migration.js';
import { stableHash } from '../core/stableHash.js';
import { productModelSignature } from '../ui/indexNativePersistence.js';

export const PERSISTENCE_CLIENT_VERSION = 'p3-persistence-client-v2';

// migrateToCurrent(null) creates a default model. Neither a broken revision
// nor an empty bridge reply is permission to create a new server model.
function requireModel(model) {
  const version = Number(model?.schemaVersion);
  if (!Number.isInteger(version) || version < 1 || !Array.isArray(model?.nodes) || !Array.isArray(model?.members)) {
    throw new Error('Server revision requires a model with nodes, members and a schema version.');
  }
  return model;
}

/**
 * L3 (server project) layer. L1 (browser local) and L2 (file export/import)
 * already exist in src/ui/indexNativePersistence.js — this module adds the
 * server round trip and keeps all three layers on the same signature check
 * (PERSISTENCE_PLAN.md).
 */
export function createPersistenceClient(api) {
  return {
    version: PERSISTENCE_CLIENT_VERSION,

    async saveToServer(projectId, inputModel, { note, parentRev } = {}) {
      const model = migrateToCurrent(requireModel(inputModel));
      const signature = productModelSignature(model);
      const result = await api.post(`/api/projects/${projectId}/revisions`, {
        body: { model, note: note || '', parentRev: parentRev ?? null },
      });
      return {
        rev: result.revision.rev,
        lineageWarning: result.lineageWarning,
        latestRev: result.latestRev ?? result.lineage?.latestRev ?? null,
        lineage: result.lineage || null,
        signature,
      };
    },

    async loadFromServer(projectId, rev, expectedHash = null) {
      const result = await api.get(`/api/projects/${projectId}/revisions/${rev}`);
      const raw = requireModel(result?.model);
      // The server hashes the saved schema. Verify it before migration.
      if (expectedHash != null && stableHash(raw) !== expectedHash) {
        throw new Error('The saved model does not match its revision.');
      }
      const model = migrateToCurrent(raw);
      return { model, signature: productModelSignature(model) };
    },

    async latestRevision(projectId) {
      const path = `/api/projects/${projectId}`;
      const [{ project }, { revisions }] = await Promise.all([api.get(path), api.get(path + '/revisions')]);
      if (project?.id !== projectId || project.deleted || !Array.isArray(revisions)
        || project.revisionCount !== revisions.length
        || revisions.some((entry, index) => entry?.rev !== index + 1)) {
        throw new Error('The project and revision history disagree.');
      }
      return revisions.at(-1) ?? null;
    },

    async listRevisions(projectId) {
      const result = await api.get(`/api/projects/${projectId}/revisions`);
      return result.revisions;
    },
  };
}
