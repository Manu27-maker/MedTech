import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePatients, deleteReminder, migrateLegacyItems, patientSchema, ageInMonths } from '../../app/src/main/assets/js/patients.js';

test('merge keeps local patient when it is newer', () => {
    const local = [{ patientId: 'p1', name: 'Local', updatedAt: 20 }];
    const cloud = [{ patientId: 'p1', name: 'Cloud', updatedAt: 10 }];
    assert.equal(mergePatients(local, cloud)[0].name, 'Local');
});

test('merge uses cloud patient when it is newer', () => {
    const local = [{ patientId: 'p1', name: 'Local', updatedAt: 10 }];
    const cloud = [{ patientId: 'p1', name: 'Cloud', updatedAt: 20 }];
    assert.equal(mergePatients(local, cloud)[0].name, 'Cloud');
});

test('merge removes patients deleted in cloud when authoritative', () => {
    const local = [{ patientId: 'p1', name: 'Local', updatedAt: 20 }];
    assert.deepEqual(mergePatients(local, [], { authoritativeDelete: true }), []);
    assert.equal(mergePatients(local, [])[0].name, 'Local');
});

test('deleteReminder uses id not index', () => {
    const patient = { reminders: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] };
    assert.deepEqual(deleteReminder(patient, 'a').reminders.map((r) => r.id), ['b']);
});

test('legacy arrays gain stable ids', () => {
    const migrated = migrateLegacyItems({
        customReminders: [{ title: 'A' }],
        customVaccinations: [{ title: 'V' }]
    });
    assert.ok(migrated.reminders[0].id);
    assert.ok(migrated.vaccinations[0].id);
    assert.equal(migrated.customReminders, undefined);
    assert.equal(migrated.customVaccinations, undefined);
    assert.equal(migrated.schemaVersion, 3);
});


test('patientSchema keeps dob and optional sex', () => {
    const patient = patientSchema({ name: 'Asha', dob: '2025-01-15', sex: 'female' });
    assert.equal(patient.dob, '2025-01-15');
    assert.equal(patient.sex, 'female');
    assert.equal(patient.schemaVersion, 3);
    assert.ok(patient.createdAt > 0);
});

test('patientSchema preserves an existing createdAt', () => {
    const patient = patientSchema({ patientId: 'p1', name: 'Asha', createdAt: 123 });
    assert.equal(patient.createdAt, 123);
});

test('ageInMonths handles infants', () => {
    assert.equal(ageInMonths({ dob: '2025-01-01' }, new Date('2025-04-01').getTime()), 3);
});
