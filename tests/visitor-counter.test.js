import test from 'node:test';
import assert from 'node:assert/strict';
import { recordPageVisit } from '../src/api/visitor-counter.js';

const config = { enabled: true, hosts: ['profile.example'], widgetKey: 'example_key' };

function mockBrowser(hostname, navigator = {}) {
  const images = [];
  return {
    location: { hostname },
    navigator,
    images,
    document: {
      createElement: (tag) => ({ tag }),
      body: { append: (image) => images.push(image) },
    },
  };
}

test('a visit uses only a hidden, low-priority MapMyVisitors image', () => {
  const browser = mockBrowser('profile.example');
  recordPageVisit(config, browser);
  assert.deepEqual(browser.images, [{
    tag: 'img', hidden: true, width: 1, height: 1, alt: '',
    fetchPriority: 'low', referrerPolicy: 'origin',
    src: 'https://mapmyvisitors.com/map.png?d=example_key&cl=ffffff',
  }]);
});

test('no visitor request on local previews, other hosts, or with privacy signals', () => {
  for (const browser of [
    mockBrowser('localhost'), mockBrowser('127.0.0.1'), mockBrowser('profile.example.other'),
    mockBrowser('profile.example', { globalPrivacyControl: true }),
    mockBrowser('profile.example', { doNotTrack: '1' }),
  ]) {
    recordPageVisit(config, browser);
    assert.equal(browser.images.length, 0);
  }
});

test('visitor tracking can be disabled or omitted from a reused template', () => {
  const browser = mockBrowser('profile.example');
  recordPageVisit(undefined, browser);
  recordPageVisit({ ...config, enabled: false }, browser);
  assert.equal(browser.images.length, 0);
});
