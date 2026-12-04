// Match venue names, not publication types: an under-review preprint can
// still use its conference's icon. Mapping and assets live in profile content.
export function getPublicationIcon(publication, icons = {}) {
  const venue = `${publication.venueShort || ''} ${publication.venue || ''}`;
  for (const [name, icon] of Object.entries(icons)) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i').test(venue)) {
      return icon;
    }
  }
  return null;
}
