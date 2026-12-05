import test from 'node:test';
import assert from 'node:assert/strict';
import {
    escapeHtml,
    maskRecord,
    parsePatientPath,
    matchesCamp,
    summarizeCamps,
    validateDeleteName,
    formatDate
} from '../../admin-web/src/helpers.js';

test('admin escapeHtml neutralizes markup', () => {
    assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
    assert.equal(escapeHtml(null), '');
});

test('admin maskRecord hides sensitive fields without mutating the source', () => {
    const source = { id: 'p1', name: 'Asha', phone: '999', notes: 'private note', doctorNotes: 'private', age: 31 };
    const masked = maskRecord(source);
    assert.equal(masked.name, '•••');
    assert.equal(masked.phone, '•••');
    assert.equal(masked.notes, '•••');
    assert.equal(masked.doctorNotes, '•••');
    assert.equal(masked.age, 31);
    assert.equal(source.name, 'Asha');
});

test('admin parsePatientPath accepts only personal patient documents', () => {
    assert.deepEqual(parsePatientPath('users/u1/patients/p1'), { uid: 'u1', id: 'p1' });
    assert.equal(parsePatientPath('camps/c1/patients/p1'), null);
    assert.equal(parsePatientPath('users/u1/patients/p1/extra/x'), null);
    assert.equal(parsePatientPath(''), null);
});

test('admin camp search matches name, location, id, and owner', () => {
    const camp = { id: 'CAMP-1', name: 'Rural Eye Camp', location: 'K R Puram', createdBy: 'uid-99' };
    assert.equal(matchesCamp(camp, 'eye'), true);
    assert.equal(matchesCamp(camp, 'puram'), true);
    assert.equal(matchesCamp(camp, 'camp-1'), true);
    assert.equal(matchesCamp(camp, 'uid-99'), true);
    assert.equal(matchesCamp(camp, 'dental'), false);
    assert.equal(matchesCamp(camp, '   '), true);
});

test('admin camp summary counts active, ended, and registered patients', () => {
    const summary = summarizeCamps([
        { status: 'active', patientCount: 4 },
        { status: 'ended', patientCount: 2 },
        { patientCount: 3 }
    ]);
    assert.deepEqual(summary, { total: 3, active: 2, ended: 1, patients: 9 });
});

test('admin delete confirmation requires the exact camp name', () => {
    assert.equal(validateDeleteName('New camp', ' New camp '), true);
    assert.equal(validateDeleteName('New camp', 'new camp'), false);
    assert.equal(validateDeleteName('New camp', ''), false);
    assert.equal(validateDeleteName('', ''), false);
});

test('admin formatDate renders timestamps and an empty placeholder', () => {
    assert.equal(formatDate(null), '—');
    assert.match(formatDate(Date.UTC(2026, 11, 5, 12)), /2026/);
});
