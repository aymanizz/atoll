import assert from 'node:assert/strict';
import test from 'node:test';
import { roundScale } from '../src/chart-scale.ts';

test('uses round axis values that cover the data and include zero', () => {
  assert.deepEqual(roundScale([0, 4200.5]).ticks, [0, 1000, 2000, 3000, 4000, 5000]);
  assert.deepEqual(roundScale([-750.5, 1500.5]).ticks, [-1000, -500, 0, 500, 1000, 1500, 2000]);
  assert.deepEqual(roundScale([-300, -20]).max, 0);
  assert.deepEqual(roundScale([0, 0]).min, 0);
});
