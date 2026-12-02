import test from 'node:test';
import assert from 'node:assert/strict';
import { nextToken, transition } from '../../app/src/main/assets/js/queue.js';

test('nextToken uses the greater of cloud and local', () => {
    assert.equal(nextToken(4, 2), 5);
    assert.equal(nextToken(2, 7), 8);
});

test('waiting can complete as no-show', () => {
    assert.equal(transition({ status: 'waiting' }, 'no-show').status, 'no-show');
});

test('completed cannot return to waiting', () => {
    assert.throws(() => transition({ status: 'completed' }, 'waiting'), /invalid transition/);
});

test('transition records status history', () => {
    const updated = transition({ status: 'waiting', statusHistory: [] }, 'in-consultation');
    assert.equal(updated.statusHistory.length, 1);
    assert.ok(updated.updatedAt);
});
