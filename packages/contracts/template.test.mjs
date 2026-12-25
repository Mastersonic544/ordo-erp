import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeElements } from './billDefaults.ts';

test('stored bill and label elements stay on the paper and drop unknown types', () => {
  const read = element => normalizeElements([element], ['price', 'logo'], 40, 30, 'center')[0];
  assert.deepEqual(read({ id: 'a', type: 'price', x: 30, y: 99, w: 36 }), { id: 'a', type: 'price', x: 30, y: 30, w: 10, fontSize: undefined, align: 'center' });
  assert.equal(read({ type: 'price', x: 40, w: 36 }).w, 4);
  assert.equal(read({ type: 'logo', h: 8 }).h, 8);
  assert.equal(read({ type: 'script' }), undefined);
  assert.deepEqual(normalizeElements('broken', ['price'], 40, 30, 'left'), []);
});
