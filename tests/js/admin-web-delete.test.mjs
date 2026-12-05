import test from 'node:test';
import assert from 'node:assert/strict';
import { runCampDeletion } from '../../admin-web/src/delete.js';

function operations(overrides = {}) {
    const events = [];
    return {
        events,
        readCamp: async () => ({ name: 'Eye Camp', patientCount: 2 }),
        refreshToken: async () => events.push('refresh'),
        deleteSubcollection: async (_campId, name) => { events.push('delete:' + name); return name === 'patients' ? 2 : 3; },
        removeCamp: async () => events.push('delete:camp'),
        audit: async (action, target) => events.push('audit:' + action + ':' + target.metadata.patientCount),
        ...overrides
    };
}

test('deletion removes patients, queue, camp, then writes one audit entry', async () => {
    const ops = operations();
    const result = await runCampDeletion('c1', 'Eye Camp', ops);
    assert.equal(result.patientCount, 2);
    assert.equal(result.queueCount, 3);
    assert.deepEqual(ops.events, ['refresh', 'delete:patients', 'delete:queue', 'delete:camp', 'audit:camp.delete:2']);
});

test('deletion refuses a wrong name before touching any record', async () => {
    const ops = operations();
    await assert.rejects(() => runCampDeletion('c1', 'eye camp', ops), /exactly/);
    assert.deepEqual(ops.events, []);
});

test('a failed audit write does not turn a completed deletion into a failure', async () => {
    const ops = operations({ audit: async () => { throw new Error('audit unavailable'); } });
    const result = await runCampDeletion('c1', 'Eye Camp', ops);
    assert.equal(result.camp.name, 'Eye Camp');
    assert.deepEqual(ops.events, ['refresh', 'delete:patients', 'delete:queue', 'delete:camp']);
});
