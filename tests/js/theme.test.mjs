// tests/js/theme.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../app/src/main/assets/medtech.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../app/src/main/assets/css/app.css', import.meta.url), 'utf8');
const init = readFileSync(new URL('../../app/src/main/assets/js/theme-init.js', import.meta.url), 'utf8');
const theme = readFileSync(new URL('../../app/src/main/assets/js/theme.js', import.meta.url), 'utf8');

test('html offers a persisted light/dark/system switch', () => {
    assert.match(html, /data-theme-mode="light"/);
    assert.match(html, /data-theme-mode="dark"/);
    assert.match(html, /data-theme-mode="system"/);
    assert.match(html, /data-action="toggle-theme"/);
    assert.match(html, /src="js\/theme-init\.js"/);
    assert.match(html, /src="js\/theme\.js"/);
});

test('theme boot runs before paint with no inline script', () => {
    const script = '<script src="js/theme-init.js"></script>';
    const head = html.slice(0, html.indexOf('</head>'));
    assert.ok(head.includes(script), 'theme-init must load in <head>');
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i.test(html), false);
});

test('dark palette is token overrides, not duplicated rules', () => {
    assert.match(css, /\[data-theme="dark"\] \{\s*color-scheme: dark;/);
    assert.match(css, /\[data-theme="dark"\][\s\S]*?--bg-app: #04141a;/);
    assert.match(css, /\[data-theme="dark"\][\s\S]*?--text-primary: #e9fdfd;/);
});

test('theme preference persists and native bars are notified', () => {
    assert.match(init, /localStorage\.getItem\('medtech_theme'\)/);
    assert.match(init, /prefers-color-scheme: dark/);
    assert.match(theme, /localStorage\.setItem\(THEME_KEY, next\)/);
    assert.match(theme, /bridge\.call\('theme\.apply'/);
    assert.match(theme, /data-theme-mode/);
});
