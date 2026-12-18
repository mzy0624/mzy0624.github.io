import { createPublicationPreview } from './publication-preview.js';

// One change per paper, kept only in this tab. The original version stays
// attached to the change so a later Submit cannot overwrite another edit.
export function createPublicationChanges() {
  const pending = new Set();

  function discard(item) {
    if (pending.delete(item)) item.preview?.dispose();
  }

  async function stage(catalog, entry, change, uploads, previous) {
    const { originalId, record } = change;
    const source = catalog.publications.find(({ id }) => id === originalId);
    if (originalId && entry.version !== catalog.entries.find(({ record }) => record.id === originalId)?.version) {
      throw new Error('This paper changed on disk. Discard the draft and reopen it.');
    }
    if (record && record.id !== originalId && catalog.publications.some(({ id }) => id === record.id)) {
      throw new Error('That publication ID is already in use.');
    }
    const preview = record ? await createPublicationPreview(entry, source, change, uploads) : null;
    if ((previous && !pending.has(previous)) || [...pending].some((item) =>
      item !== previous && ((originalId && item.change.originalId === originalId)
        || (record && item.change.record?.id === record.id)))) {
      preview?.dispose();
      throw new Error('Another draft already uses this paper. Reopen it from the preview.');
    }
    discard(previous);
    const item = { entry, change, uploads, preview };
    pending.add(item);
    return item;
  }

  function publications(catalog) {
    const papers = new Map(catalog.publications.map((paper) => [paper.id, paper]));
    for (const { change, preview } of pending) {
      papers.delete(change.originalId);
      if (preview) papers.set(preview.publication.id, preview.publication);
    }
    return [...papers.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'));
  }

  return { pending, stage, discard, publications };
}
