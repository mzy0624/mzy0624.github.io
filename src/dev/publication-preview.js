const contentTypes = { pdf: 'application/pdf', code: 'application/zip', poster: 'image/png' };

// Keep the submit payload free of resolved paths, BibTeX text and temporary URLs.
export async function createPublicationPreview(entry, publication, change, uploads = {}) {
  const { record, removeFiles = [] } = change;
  const resources = { official: record.resources?.official || null };
  const urls = [];
  function dispose() {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  }

  try {
    for (const key of ['pdf', 'code', 'poster', 'bib']) {
      const file = uploads[key];
      let value = record.resources?.[key] || null;
      if (file && key === 'bib') {
        value = (await file.text()).trim();
        if (!value.startsWith('@')) throw new Error('Choose a BibTeX file starting with @.');
      } else if (file) {
        value = URL.createObjectURL(file.slice(0, file.size, contentTypes[key]));
        urls.push(value);
      } else if (!value && entry?.files[key] && !removeFiles.includes(key)) {
        // Even after a draft ID change, existing attachments still live at the old paths.
        value = entry.record.resources?.[key]
          ? entry.localResources?.[key]
          : publication.resources[key];
        if (!value) throw new Error(`Cannot preview the local ${key} file. Replace it or keep the URL.`);
      }
      resources[key] = value;
    }
    return { publication: { ...record, resources }, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
