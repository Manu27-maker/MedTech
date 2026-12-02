// tests/js/no-remote-assets.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const assetRoot = new URL('../../app/src/main/assets/', import.meta.url);
const files = [
  'medtech.html',
  'js/app.js',
  'js/ui.js',
  'js/util.js',
  'js/firebase-init.js',
  'admin-console.js',
  'css/app.css'
];

test('no remote scripts, styles, or fonts', () => {
  for (const file of files) {
    const text = readFileSync(new URL(file, assetRoot), 'utf8');
    assert.equal(/(src|href)=["']https?:\/\//i.test(text), false, `${file}: remote src/href`);
    assert.equal(/\bsrcset\s*=\s*["'][^"']*https?:\/\//i.test(text), false, `${file}: remote srcset`);
    assert.equal(/@import\s+url\(["']?https?:/i.test(text), false, `${file}: remote @import url`);
    assert.equal(/@import\s+["']https?:/i.test(text), false, `${file}: remote @import`);
    assert.equal(/url\(\s*["']?https?:/i.test(text), false, `${file}: remote css url()`);
    assert.equal(/from\s*["']https?:/i.test(text), false, `${file}: remote ESM import`);
    assert.equal(/import\s*["']https?:/i.test(text), false, `${file}: remote side-effect import`);
    assert.equal(/import\s*\(\s*["']https?:/i.test(text), false, `${file}: remote dynamic import`);
  }
});

test('vendor bundles are committed as app assets', () => {
  for (const file of [
    'vendor/firebase-bundle.js',
    'vendor/qr-bundle.js',
    'vendor/VENDOR.md'
  ]) {
    assert.ok(existsSync(new URL(file, assetRoot)), file);
  }
  const firebaseInit = readFileSync(new URL('js/firebase-init.js', assetRoot), 'utf8');
  assert.match(firebaseInit, /from\s+["']\.\.\/vendor\/firebase-bundle\.js["']/);
  const app = readFileSync(new URL('js/app.js', assetRoot), 'utf8');
  assert.match(app, /from\s+["']\.\.\/vendor\/qr-bundle\.js["']/);
});

const html = readFileSync(new URL('medtech.html', assetRoot), 'utf8');

function cspDirectives() {
  const meta = html.match(
    /<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=(["'])([\s\S]*?)\1/i
  );
  assert.ok(meta, 'medtech.html must declare a Content-Security-Policy meta tag');
  const directives = {};
  for (const part of meta[2].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) directives[name.toLowerCase()] = values;
  }
  return directives;
}

test('CSP restricts scripts to same-origin without inline or eval', () => {
  const directives = cspDirectives();
  const scriptSrc = directives['script-src'];
  assert.ok(scriptSrc, 'CSP must declare script-src');
  assert.ok(scriptSrc.includes("'self'"), "script-src must allow 'self'");
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false, 'script-src must not allow unsafe-inline');
  assert.equal(scriptSrc.includes("'unsafe-eval'"), false, 'script-src must not allow unsafe-eval');
  assert.equal(scriptSrc.includes('*'), false, 'script-src must not use a wildcard');
  for (const token of scriptSrc) {
    assert.match(
      token,
      /^'(self|none|strict-dynamic|unsafe-hashes|wasm-unsafe-eval|report-sample|inline-speculation-rules)'$/,
      `script-src token must be 'self' or a quoted keyword, got: ${token}`
    );
  }
});

test('CSP allows the Firebase endpoints used by the app', () => {
  const directives = cspDirectives();
  assert.ok(directives['default-src'], 'CSP must declare default-src');
  assert.ok(directives['default-src'].includes("'self'"), "default-src must allow 'self'");
  const connectSrc = directives['connect-src'] || [];
  for (const origin of [
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://firestore.googleapis.com'
  ]) {
    assert.ok(connectSrc.includes(origin), `connect-src must allow ${origin}`);
  }
});
