import { matchPublicationVenue } from './publication-groups.js';

export const publicationIconDirectory = 'assets/icons/';

// A paper-specific logo takes priority; otherwise match venue names, not
// publication types, so under-review papers can still use conference icons.
export function getPublicationIcon(publication, icons = {}) {
  if (typeof publication.logo === 'string' && publication.logo.trim()) {
    return `${publicationIconDirectory}${publication.logo.trim()}`;
  }
  const name = matchPublicationVenue(publication, Object.keys(icons));
  return name === undefined ? null : icons[name];
}
