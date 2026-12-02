import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridge } from '../../app/src/main/assets/js/bridge.js';

test('call resolves matching response', async () => {
  const bridge = createBridge({ send: (raw) => {
    const request = JSON.parse(raw);
    queueMicrotask(() => bridge.receive({ id: request.id, ok: true, data: { ok: true } }));
  }});
  assert.deepEqual(await bridge.call('ping'), { ok: true });
});

test('call rejects on timeout', async () => {
  const bridge = createBridge({ send: () => {} });
  await assert.rejects(bridge.call('ping', {}, 5), /timeout/);
});

test('call rejects with the native error message', async () => {
  const bridge = createBridge({ send: (raw) => {
    const request = JSON.parse(raw);
    queueMicrotask(() => bridge.receive({ id: request.id, ok: false, error: 'title is required' }));
  }});
  await assert.rejects(bridge.call('notification.show', {}), /title is required/);
});

test('on receives events and returns an unsubscribe function', () => {
  const bridge = createBridge({ send: () => {} });
  const received = [];
  const off = bridge.on('auth.google.idToken', (payload) => received.push(payload));
  bridge.receive(JSON.stringify({ event: 'auth.google.idToken', payload: { idToken: 'abc' } }));
  assert.deepEqual(received, [{ idToken: 'abc' }]);
  off();
  bridge.receive(JSON.stringify({ event: 'auth.google.idToken', payload: { idToken: 'def' } }));
  assert.equal(received.length, 1);
});

test('unknown response ids are ignored', async () => {
  const bridge = createBridge({ send: () => {} });
  assert.doesNotThrow(() => bridge.receive({ id: 'nope', ok: true, data: {} }));
});
