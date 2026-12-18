// One request per page load, independent of sidebar visibility and chat sessions.
export function recordPageVisit(config, browser = globalThis) {
  if (!config?.enabled || !config.hosts.includes(browser.location.hostname)) return;
  if (browser.navigator?.globalPrivacyControl || browser.navigator?.doNotTrack === '1') return;

  const pixel = browser.document.createElement('img');
  pixel.hidden = true;
  pixel.width = 1;
  pixel.height = 1;
  pixel.alt = '';
  pixel.fetchPriority = 'low';
  pixel.referrerPolicy = 'origin';
  pixel.src = `https://mapmyvisitors.com/map.png?d=${encodeURIComponent(config.widgetKey)}&cl=ffffff`;
  browser.document.body.append(pixel);
}
