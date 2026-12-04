import assert from 'node:assert/strict';
import { getStoredLanguage, persistLanguage, supportedLanguages, translate } from '../src/i18n.js';

const expectedCodes = ['fr', 'en', 'zh'];
assert.deepEqual(supportedLanguages.map(({ code }) => code), expectedCodes);
assert.equal(translate('en', 'Marché'), 'Marketplace');
assert.equal(translate('zh', 'Marché'), '市集');
assert.equal(translate('fr', 'Marché'), 'Marché');
assert.equal(translate('en', '  Marché '), '  Marketplace ');

let stored = null;
const storage = {
  getItem(key) { assert.equal(key, 'markethub-language'); return stored; },
  setItem(key, value) { assert.equal(key, 'markethub-language'); stored = value; },
};
assert.equal(getStoredLanguage(storage), 'fr');
assert.equal(persistLanguage('zh', storage), true);
assert.equal(getStoredLanguage(storage), 'zh');
assert.equal(persistLanguage('invalid', storage), false);
assert.equal(getStoredLanguage(storage), 'zh');
assert.equal(getStoredLanguage({ getItem() { throw new Error('storage unavailable'); } }), 'fr');
assert.equal(persistLanguage('en', { setItem() { throw new Error('storage unavailable'); } }), false);

console.log('PASS three supported locales and translations');
console.log('PASS locale persistence, validation, and unavailable-storage fallback');
