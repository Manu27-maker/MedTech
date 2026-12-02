import test from 'node:test';
import assert from 'node:assert/strict';
import { reminderSchema, vaccinationSchema } from '../../app/src/main/assets/js/reminders.js';

test('reminderSchema fills stable id and timestamps', () => {
    const reminder = reminderSchema({ title: 'BP', freq: 'Monthly' });
    assert.match(reminder.id, /^rem-/);
    assert.equal(reminder.frequency, 'Monthly');
    assert.equal(reminder.title, 'BP');
    assert.ok(reminder.createdAt);
    assert.ok(reminder.updatedAt);
});

test('reminderSchema keeps existing id', () => {
    assert.equal(reminderSchema({ id: 'fixed', title: 'X' }).id, 'fixed');
});

test('vaccinationSchema fills id and status', () => {
    const vax = vaccinationSchema({ title: 'Flu', status: 'Done' });
    assert.match(vax.id, /^vax-/);
    assert.equal(vax.status, 'Done');
});
