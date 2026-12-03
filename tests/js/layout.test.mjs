// tests/js/layout.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../app/src/main/assets/css/app.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../app/src/main/assets/js/app.js', import.meta.url), 'utf8');
const activity = readFileSync(new URL('../../app/src/main/java/com/example/medtech/MainActivity.kt', import.meta.url), 'utf8');

test('the native shell applies status, navigation, and IME insets to the root view', () => {
    assert.match(activity, /private lateinit var rootView: FrameLayout/);
    assert.match(activity, /WindowInsetsCompat\.Type\.ime\(\)/);
    assert.match(activity, /maxOf\(bars\.bottom, ime\.bottom\)/);
    assert.match(activity, /ViewCompat\.requestApplyInsets\(rootView\)/);
    assert.match(activity, /rootView\.setBackgroundColor\(barColor\)/);
});

test('web content does not add safe-area padding on top of the native insets', () => {
    assert.doesNotMatch(css, /safe-area-inset-(top|bottom)/);
});

test('floating add button centers its icon in either grid or flex display', () => {
    const block = css.slice(css.indexOf('.fab-add {'), css.indexOf('.fab-add .icon'));
    assert.match(block, /justify-content: center;/);
    assert.match(block, /align-content: center;/);
});

test('focused fields are scrolled above the keyboard', () => {
    assert.match(app, /addEventListener\('focusin'/);
    assert.match(app, /scrollIntoView\(\{ block: 'center'/);
    assert.match(app, /field\.closest\('#ai-chat'\)/);
});
