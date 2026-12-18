export function normalizeText(text) {
  return text
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function lowerFirst(text) {
  if (/^I(?:['’\s]|$)/u.test(text)) return text;
  return text ? `${text[0].toLocaleLowerCase('en-US')}${text.slice(1)}` : text;
}

export function readJsonLines(contents) {
  return contents.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}
