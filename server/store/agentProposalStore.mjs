import { join } from 'node:path';
import { joinSafe, newId, readJson, withLock, writeJsonAtomicUnlocked } from './fileStore.mjs';

// A revision is the durable apply decision. Reading it avoids a second status
// write that could fail after the model has already been committed.
export function createAgentProposalStore(ctx) {
  const root = join(ctx.config.dataDir, 'projects');
  function transaction(projectId, work) {
    const path = join(joinSafe(root, projectId), 'agent-proposals.json');
    return withLock(path, async () => {
      const rows = await readJson(path, []);
      const revisions = await ctx.projectStore.listRevisions(projectId);
      const applied = new Map(revisions.filter(r => r.proposalId).map(r => [r.proposalId, r]));
      for (const row of rows) {
        const revision = applied.get(row.id);
        if (revision) Object.assign(row, { status: 'applied', rev: revision.rev,
          decidedBy: revision.author, decidedAt: revision.savedAt, note: revision.note });
      }
      return work(rows, revisions.at(-1), () => writeJsonAtomicUnlocked(path, rows));
    });
  }
  return {
    list(projectId, callback = rows => rows) {
      return transaction(projectId, callback);
    },
    submit(projectId, input, notify) {
      return transaction(projectId, async (rows, latest, save) => {
        const row = { ...input, baseModelHash: input.baseModelHash === undefined
          ? await ctx.projectStore.revisionModelHash(projectId, latest) : input.baseModelHash,
          id: newId(), projectId, status: 'pending', createdAt: new Date().toISOString() };
        rows.push(row);
        await save();
        notify('submitted', row);
        return row;
      });
    },
    decide(projectId, id, action) {
      return transaction(projectId, (rows, latest, save) => action(rows.find(row => row.id === id), save));
    },
  };
}
