// tests/js/branding.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const root = new URL('../../app/src/main/res/', import.meta.url);
const manifest = readFileSync(new URL('../../app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
const adaptive = readFileSync(new URL('mipmap-anydpi-v26/ic_launcher.xml', root), 'utf8');
const background = readFileSync(new URL('drawable/ic_launcher_background.xml', root), 'utf8');
const foreground = readFileSync(new URL('drawable/ic_launcher_foreground.xml', root), 'utf8');

test('manifest keeps launcher and round icon entries', () => {
    assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/);
    assert.match(manifest, /android:roundIcon="@mipmap\/ic_launcher_round"/);
});

test('adaptive icon uses the MedTech background and foreground', () => {
    assert.match(adaptive, /android:drawable="@drawable\/ic_launcher_background"/);
    assert.match(adaptive, /android:drawable="@drawable\/ic_launcher_foreground"/);
    assert.match(background, /#FF0E7490/);
    assert.match(background, /#FF04191F/);
    assert.match(foreground, /#FFF0FDFA/);
    assert.match(foreground, /M32,56H42L46,47L54,66L59,53L63,56H76/);
    assert.doesNotMatch(foreground, /M65\.3,45\.828/);
});

test('legacy launcher icons are packaged for every density', () => {
    for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
        for (const name of ['ic_launcher.webp', 'ic_launcher_round.webp']) {
            const path = new URL(`mipmap-${density}/${name}`, root);
            const bytes = readFileSync(path);
            assert.ok(statSync(path).size > 500, `${density}/${name} is too small`);
            assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');
            assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP');
        }
    }
});
