import { element } from '../api/dom.js';
import { selectHeroGreeting } from '../data/hero-greetings.js';
import { site } from '../data/site.js';
import { createProfileAvatar } from './profile-avatar.js';
import { createProfileMenus } from './profile-menus.js';

export function createHeader(profile) {
  return element(
    'header',
    { className: 'site-header' },
    element(
      'div',
      { className: 'header-identity' },
      element(
        'div',
        { className: 'brand' },
        createProfileAvatar('brand-avatar'),
        element('a', {
          className: 'brand-title',
          text: site.owner.name,
          attributes: { href: './', 'aria-label': `${site.owner.name} home` },
        }),
      ),
      createProfileMenus(profile, 'header'),
    ),
  );
}

export function createHero() {
  return element(
    'section',
    { className: 'hero', attributes: { 'aria-labelledby': 'hero-title' } },
    element('h1', { text: selectHeroGreeting(), attributes: { id: 'hero-title' } }),
  );
}
