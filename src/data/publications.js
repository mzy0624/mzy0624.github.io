import publicationRecords from './publications.generated.json' with { type: 'json' };

export const publications = Object.freeze(publicationRecords.map((publication) => Object.freeze({
  ...publication,
  resources: Object.freeze(publication.resources),
})));
