import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin-web/src/index.html', import.meta.url), 'utf8');
const match = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
const directives = new Map((match ? match[1] : '').split(';').map((part) => {
    const [name, ...values] = part.trim().split(/\s+/);
    return [name, values];
}));

test('admin CSP permits the Firebase Google popup helper and frames', () => {
    assert.ok(directives.has('script-src'));
    assert.ok(directives.get('script-src').includes('https://apis.google.com'));
    assert.ok(directives.get('frame-src').includes('https://*.google.com'));
    assert.ok(directives.get('connect-src').includes('https://accounts.google.com'));
    assert.ok(!html.includes('onclick='));
});
