import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, newId, clampInt, stripUndefined } from '../../app/src/main/assets/js/util.js';

test('escapeHtml escapes markup', () => {
  assert.equal(escapeHtml('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});
test('newId is unique and prefixed', () => {
  const a = newId('pt');
  const b = newId('pt');
  assert.match(a, /^pt-[a-z0-9-]+$/);
  assert.notEqual(a, b);
});
test('clampInt parses and clamps', () => {
  assert.equal(clampInt('5', 0, 10), 5);
  assert.equal(clampInt('99', 0, 10), 10);
  assert.equal(clampInt('x', 0, 10), 0);
});

test('escapeHtml returns empty string for null and undefined', () => {
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
});

test('escapeHtml trims strings before escaping', () => {
  assert.equal(escapeHtml('  hi  '), 'hi');
});

test('escapeHtml escapes ampersand and apostrophe, ampersand first', () => {
  assert.equal(escapeHtml("A & B 'c'"), 'A &amp; B &#39;c&#39;');
  assert.equal(escapeHtml('&lt;'), '&amp;lt;');
});

test('newId uses a default prefix and stays collision resistant', () => {
  const ids = new Set();
  for (let i = 0; i < 1000; i += 1) {
    ids.add(newId());
  }
  assert.equal(ids.size, 1000);
  for (const id of ids) {
    assert.match(id, /^[a-z0-9-]+$/);
  }
});

test('clampInt returns min for non-numeric input', () => {
  assert.equal(clampInt('', 0, 10), 0);
  assert.equal(clampInt(null, 0, 10), 0);
  assert.equal(clampInt(undefined, 0, 10), 0);
  assert.equal(clampInt(Number.NaN, 0, 10), 0);
  assert.equal(clampInt('nope', 3, 10), 3);
});

test('clampInt integer-clamps parsed floats', () => {
  assert.equal(clampInt('5.9', 0, 10), 5);
  assert.equal(clampInt(9.99, 0, 10), 9);
  assert.equal(clampInt('-2.5', 0, 10), 0);
  assert.equal(clampInt(10.5, 0, 10), 10);
});

test('stripUndefined removes undefined fields recursively', () => {
  const clean = stripUndefined({
    name: 'Asha',
    createdAt: undefined,
    nested: { keep: 1, drop: undefined },
    list: [1, undefined, { drop: undefined, keep: 2 }]
  });
  assert.deepEqual(clean, { name: 'Asha', nested: { keep: 1 }, list: [1, { keep: 2 }] });
});

test('stripUndefined leaves class instances untouched', () => {
  class Marker {}
  const marker = new Marker();
  assert.equal(stripUndefined({ marker }).marker, marker);
});
