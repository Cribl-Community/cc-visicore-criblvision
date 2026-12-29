import assert from 'node:assert/strict';
import test from 'node:test';
import { countByBucket } from './metrics.ts';

test('time buckets without events count as 0', () => {
  assert.deepEqual(countByBucket([100, 105, 130], 100, 130, 10), [
    { t: 100, v: 2 },
    { t: 110, v: 0 },
    { t: 120, v: 0 },
    { t: 130, v: 1 },
  ]);
});
