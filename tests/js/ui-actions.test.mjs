// tests/js/ui-actions.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseActionDataset } from '../../app/src/main/assets/js/ui.js';

test('parses action and data attributes', () => {
  assert.deepEqual(
    parseActionDataset({ action: 'open-member', patientId: 'pt-1' }),
    { action: 'open-member', patientId: 'pt-1' }
  );
});
