import { asset, element } from '../api/dom.js';
import { site } from '../data/site.js';

export function createProfileAvatar(className) {
  const avatar = element('img', {
    className,
    attributes: { src: asset(site.assets.avatar), alt: '' },
  });
  if (!site.mapMyVisitors?.enabled) return avatar;

  return element('a', {
    className: 'profile-avatar-link',
    attributes: {
      href: `https://mapmyvisitors.com/web/${encodeURIComponent(site.mapMyVisitors.siteId)}`,
      target: '_blank',
      rel: 'noreferrer',
      'aria-label': 'Open visitor statistics on MapMyVisitors',
      title: 'Visitor statistics · MapMyVisitors estimates visitor locations from IP addresses.',
    },
  }, avatar);
}
