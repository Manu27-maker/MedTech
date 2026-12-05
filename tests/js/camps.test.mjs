import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endCampPatch, loadCampHistory, sortCampHistory } from '../../app/src/main/assets/js/camps.js';

const app = readFileSync(new URL('../../app/src/main/assets/js/app.js', import.meta.url), 'utf8');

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

test('camp UI actions point at implemented handlers', () => {
    const handlers = [
        'startCampSession',
        'endCampSession',
        'openCampHistoryScreen',
        'renderCampHistory',
        'openPastCamp',
        'reopenCamp',
        'prepareCampForOffline',
        'watchActiveCamp'
    ];

    for (const name of handlers) {
        assert.match(app, new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\('), name + ' must be defined');
    }
});

test('camp creation always leaves the camp screen after saving', () => {
    const start = app.slice(
        app.indexOf('async function startCampSession'),
        app.indexOf('async function showCampSessionView')
    );

    const success = start.slice(start.indexOf('await startCamp'), start.indexOf('\n        } catch (err)'));
    assert.match(start, /campStartInFlight/);
    assert.match(success, /prepareCampForOffline\(\)/);
    assert.match(success, /renderCampBanner\(\)/);
    assert.match(success, /showScreen\('dashboard'\)/);
});

test('camp history pages records that share a timestamp', async () => {
    const records = [
        { id: 'a', createdAt: 100, createdBy: 'u1', name: 'A' },
        { id: 'b', createdAt: 100, createdBy: 'u1', name: 'B' },
        { id: 'c', createdAt: 300, createdBy: 'u1', name: 'C' }
    ];
    const where = (field, op, value) => ({ kind: 'where', field, op, value });
    const collection = (_db, name) => ({ kind: 'collection', name });
    const query = (base, ...constraints) => ({ base, constraints });
    const getDocs = async (q) => {
        let rows = records.slice();
        for (const constraint of q.constraints) {
            if (constraint.kind === 'where' && constraint.op === '==') {
                rows = rows.filter((row) => row[constraint.field] === constraint.value);
            }
            if (constraint.kind === 'where' && constraint.op === '<') {
                rows = rows.filter((row) => row[constraint.field] < constraint.value);
            }
            if (constraint.kind === 'orderBy') {
                const direction = constraint.direction === 'desc' ? -1 : 1;
                rows.sort((left, right) => (left[constraint.field] - right[constraint.field]) * direction);
            }
            if (constraint.kind === 'limit') {
                rows = rows.slice(0, constraint.value);
            }
        }
        return { forEach: (callback) => rows.forEach((row) => callback({ id: row.id, data: () => row })) };
    };

    globalThis.window = {
        MedTech: { currentUser: { uid: 'u1' } },
        firebaseDb: {},
        firebaseFns: { collection, getDocs, query, where }
    };
    try {
        const first = await loadCampHistory({ limit: 2 });
        assert.equal(first.length, 2);
        const second = await loadCampHistory({ limit: 2, after: first[first.length - 1] });
        assert.equal(second.length, 1);
        assert.deepEqual(
            [...first, ...second].map((camp) => camp.id).sort(),
            ['a', 'b', 'c']
        );
    } finally {
        delete globalThis.window;
    }
});
