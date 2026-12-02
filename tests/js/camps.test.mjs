import test from 'node:test';
import assert from 'node:assert/strict';
import { endCampPatch, sortCampHistory } from '../../app/src/main/assets/js/camps.js';

test('endCampPatch sets status and endedAt', () => {
    const patch = endCampPatch(1000);
    assert.equal(patch.status, 'ended');
    assert.equal(patch.endedAt, 1000);
    assert.ok(patch.updatedAt);
});

test('history sorts newest first', () => {
    const camps = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 2 }];
    assert.equal(sortCampHistory(camps)[0].id, 'b');
});
