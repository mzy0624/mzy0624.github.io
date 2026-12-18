export const publicationGroupDefinitions = Object.freeze([
  Object.freeze({ type: 'conference', heading: 'Conference Paper', venuePrefix: 'In: ' }),
  Object.freeze({ type: 'journal', heading: 'Journal Paper', venuePrefix: 'In: ' }),
  Object.freeze({ type: 'technical-report', heading: 'Technical Report', venuePrefix: '' }),
  Object.freeze({ type: 'preprint', heading: 'Preprint', venuePrefix: '' }),
]);

export const publicationTypes = Object.freeze(publicationGroupDefinitions.map(({ type }) => type));

export const publicationVenueOrder = Object.freeze(['NeurIPS', 'ICML', 'ICLR', 'AAAI', 'IJCAI']);

export function matchPublicationVenue(publication, names) {
  const venue = `${publication.venueShort || ''} ${publication.venue || ''}`;
  return names.find((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i').test(venue);
  });
}

function venuePosition(publication) {
  const index = publicationVenueOrder.indexOf(matchPublicationVenue(publication, publicationVenueOrder));
  return index < 0 ? publicationVenueOrder.length : index;
}

export function getPublicationVenuePrefix(type) {
  return publicationGroupDefinitions.find((group) => group.type === type)?.venuePrefix || '';
}

export function groupPublications(publications, authorName = '') {
  const authorPosition = (publication) => {
    const index = authorName ? publication.authors?.indexOf(authorName) ?? -1 : -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };

  return publicationGroupDefinitions
    .map(({ type, heading }) => ({
      type,
      heading,
      publications: publications
        .filter((publication) => publication.type === type)
        .sort((left, right) => (
          authorPosition(left) - authorPosition(right)
          || Number(right.year) - Number(left.year)
          || venuePosition(left) - venuePosition(right)
        )),
    }))
    .filter(({ publications: groupedPublications }) => groupedPublications.length > 0);
}
