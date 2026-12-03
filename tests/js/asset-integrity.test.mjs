// tests/js/asset-integrity.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';

const html = readFileSync(new URL('../../app/src/main/assets/medtech.html', import.meta.url), 'utf8');

function attr(node, name) {
  return (node.attrs || []).find((entry) => entry.name === name)?.value;
}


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
test('every screen stays inside the app container', () => {
  const document = parse(html);
  const body = document.childNodes.find((node) => node.tagName === 'html')?.childNodes.find((node) => node.tagName === 'body');
  const container = body.childNodes.find((node) => node.tagName === 'div' && (attr(node, 'class') || '').split(/\s+/).includes('app-container'));
  assert.ok(container, 'app-container must exist');
  const screens = container.childNodes
    .filter((node) => node.tagName === 'div' && (attr(node, 'class') || '').split(/\s+/).includes('screen'))
    .map((node) => attr(node, 'id'));
  assert.deepEqual(screens, [
    'splash', 'auth-screen', 'dashboard', 'camp-session', 'camp-history',
    'scan-qr', 'admin-console', 'admin-camp-detail', 'queue-screen',
    'analytics-screen', 'settings', 'add-member', 'member-hub', 'ai-chat',
    'list-view', 'add-reminder', 'vax-view', 'add-vax', 'emergency'
  ]);
  assert.equal(body.childNodes.filter((node) => node.tagName === 'div' && (attr(node, 'class') || '').split(/\s+/).includes('screen')).length, 0);
});
