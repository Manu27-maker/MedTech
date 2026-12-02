import test from 'node:test';
import assert from 'node:assert/strict';
import { syncStatusFor } from '../../app/src/main/assets/js/sync.js';

test('pending writes are syncing', () => {
    assert.equal(syncStatusFor({ metadata: { fromCache: false, hasPendingWrites: true } }), 'syncing');
});

test('fresh snapshot is synced', () => {
    assert.equal(syncStatusFor({ metadata: { fromCache: false, hasPendingWrites: false } }), 'synced');
});

test('cached read is offline', () => {
    assert.equal(syncStatusFor({ metadata: { fromCache: true, hasPendingWrites: false } }), 'offline');
});
