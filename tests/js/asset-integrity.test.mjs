// tests/js/asset-integrity.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../app/src/main/assets/medtech.html', import.meta.url), 'utf8');

test('html has no inline style block', () => {
  assert.equal(/<style[\s>]/i.test(html), false);
});
test('html has no inline script body', () => {
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i.test(html), false);
});
test('html links bundled css and js', () => {
  assert.match(html, /href="css\/app\.css"/);
  assert.match(html, /src="js\/app\.js"/);
});
test('html has no inline event handlers', () => {
  assert.equal(/\son[a-z]+\s*=/i.test(html), false);
});
