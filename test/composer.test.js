// the composer (public/js/composer/, public/css/composer.css) is a copy of the project sidcomposer: it is
// changed there and copied with its tools/embed.mjs. A file edited here is found by its hash
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t, addTexts, setLang, missing } from '../public/js/i18n.js';
import en from '../public/js/composer/lang/en.js';
import de from '../public/js/composer/lang/de.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const { files } = JSON.parse(readFileSync(join(pub, 'js/composer/manifest.json'), 'utf8'));

test('the composer is the copy its manifest names', () => {
  for (const [file, hash] of Object.entries(files)) {
    const text = readFileSync(join(pub, file), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(text).digest('hex'), hash, `${file} was changed here: change it in sidcomposer, then node tools/embed.mjs there`);
  }
  const here = readdirSync(join(pub, 'js/composer'), { recursive: true, withFileTypes: true }).filter(e => e.isFile() && e.name !== 'manifest.json');
  assert.equal(here.length, Object.keys(files).filter(f => f.startsWith('js/')).length);
});

test('a module has texts of its own: its numbers do not meet those of the editor or of another module', () => {
  setLang('en');
  addTexts('composer', { en, de });
  addTexts('other', { en: { '§0001': 'Another {0}' } });
  try {
    const editor = t('§0001', 'x');
    assert.equal(t('§composer:0278', 5), 'a song of 5 voices');
    assert.equal(t('§other:0001', 'x'), 'Another x');
    assert.equal(t('§0001', 'x'), editor);
    assert.equal(t('§composer:0316 · §other:0001'), 'Composer · Another {0}');
    setLang('de');
    assert.equal(t('§composer:0278', 5), de['§0278'].replace('{0}', 5));
    assert.equal(t('§other:0001', 'x'), 'Another x');            // no German text: the English one
    assert.ok(missing.has('§other:0001'));
    assert.equal(t('§unknown:0001'), '§unknown:0001');
    assert.throws(() => addTexts('Bad Scope', { en: {} }));
  } finally { setLang('en'); }
});
