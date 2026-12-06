const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const i18n = require('../src/i18n/core');
const en = require('../src/i18n/locales/en');
const de = require('../src/i18n/locales/de');
const fr = require('../src/i18n/locales/fr');

i18n.registerLocale('en', en);
i18n.registerLocale('de', de);
i18n.registerLocale('fr', fr);

function placeholders(str) {
  return [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test('resolveLanguage defaults to English for international locales and honors saved choice', () => {
  assert.equal(i18n.resolveLanguage('de', 'en-US'), 'de');
  assert.equal(i18n.resolveLanguage('fr', 'de-DE'), 'fr');
  assert.equal(i18n.resolveLanguage('', 'de-DE'), 'de');
  assert.equal(i18n.resolveLanguage('', 'fr-CA'), 'fr');
  assert.equal(i18n.resolveLanguage('', 'en-US'), 'en');
  assert.equal(i18n.resolveLanguage('', 'es-ES'), 'en');
  assert.equal(i18n.resolveLanguage(null, ''), 'en');
});

test('all OpenDWS-200 locales define identical keys, non-empty strings, and matching placeholders', () => {
  const enKeys = Object.keys(en).sort();
  for (const [name, dict] of [['de', de], ['fr', fr]]) {
    assert.deepEqual(Object.keys(dict).sort(), enKeys, `Key mismatch in ${name}`);
    for (const k of enKeys) {
      assert.ok(String(dict[k]).trim().length > 0, `Empty value for ${name}.${k}`);
      assert.deepEqual(placeholders(dict[k]), placeholders(en[k]), `Placeholder mismatch in ${name}.${k}`);
    }
  }
});

test('every data-i18n attribute in index.html exists in the English locale', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
  const matches = [...html.matchAll(/data-i18n(?:-(?:html|title|placeholder))?="([^"]+)"/g)];
  assert.ok(matches.length > 20, 'Expected translated attributes in index.html');
  for (const m of matches) {
    assert.ok(Object.prototype.hasOwnProperty.call(en, m[1]), `Missing locale key: ${m[1]}`);
  }
});
