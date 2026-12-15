import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const translations = readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8');

assert.match(app, /className="account-button" onClick=\{\(\) => void openMenuProfile\(\)\} aria-label=\{t\("Ouvrir mon profil"\)\}/);
assert.doesNotMatch(app, /className="account-button" onClick=\{logout\}/);
assert.match(app, /className="app-menu-logout" onClick=\{\(\) => \{ setMobileMenuOpen\(false\); void logout\(\); \}\}/);
assert.match(translations, /\['Ouvrir mon profil', 'Open my profile', '打开我的个人资料'\]/);

console.log('PASS profile control opens the signed-in profile; logout stays in explicit account actions');
