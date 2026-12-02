import test from 'node:test';
import assert from 'node:assert/strict';
import { maskRecord } from '../../app/src/main/assets/js/audit.js';

test('maskRecord hides patient name and notes', () => {
    const masked = maskRecord({ name: 'Asha', doctorNotes: 'private', age: 30 });
    assert.equal(masked.name, '•••');
    assert.equal(masked.doctorNotes, '•••');
    assert.equal(masked.age, 30);
});

test('maskRecord leaves unset fields absent', () => {
    const masked = maskRecord({ age: 4 });
    assert.equal(masked.name, undefined);
});
