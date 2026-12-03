// tests/js/navigation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../../app/src/main/assets/js/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../app/src/main/assets/medtech.html', import.meta.url), 'utf8');
const activity = readFileSync(new URL('../../app/src/main/java/com/example/medtech/MainActivity.kt', import.meta.url), 'utf8');

test('screen navigation keeps an in-app back stack', () => {
    assert.match(app, /const ROOT_SCREENS = new Set\(\['splash', 'auth-screen', 'dashboard'\]\)/);
    assert.match(app, /let screenHistory = \[\]/);
    assert.match(app, /screenHistory\.push\(previous\)/);
    assert.match(app, /screenHistory\.length = screenHistory\.lastIndexOf\(id\)/);
    assert.match(app, /window\.MedTechBack = \(\) => navigateBack\(\)/);
});

test('system back is routed through the web screen stack', () => {
    assert.match(activity, /window\.MedTechBack/);
    assert.match(activity, /webView\.evaluateJavascript\(/);
    assert.match(activity, /if \(result != "true"\)/);
    assert.doesNotMatch(activity, /if \(webView\.canGoBack\(\)\) webView\.goBack\(\) else finish\(\)\r?\n\s*}\r?\n\s*}\)/);
});

test('header back buttons use the stack instead of fixed destinations', () => {
    assert.match(app, /'navigate-back': \(\) => navigateBack\(\)/);
    assert.doesNotMatch(html, /class="nav-btn" data-action="show-screen"/);
    assert.match(html, /class="nav-btn" data-action="navigate-back"/);
});
