import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVatRate, splitVat } from './vat.ts';

test('splits tax-inclusive sales and adds tax to tax-exclusive sales', () => {
  assert.deepEqual(splitVat(11900, 'taxIncluded', 1900), {
    net: 10000, vat: 1900, gross: 11900,
  });
  assert.deepEqual(splitVat(10000, 'taxExcluded', 1300), {
    net: 10000, vat: 1300, gross: 11300,
  });
});

test('rounds tax to the nearest millime and preserves totals', () => {
  assert.deepEqual(splitVat(50, 'taxExcluded', 700), {
    net: 50, vat: 4, gross: 54,
  });
  assert.deepEqual(splitVat(42, 'taxIncluded', 1900), {
    net: 35, vat: 7, gross: 42,
  });
});

test('handles no TVA and parses custom percentage rates exactly', () => {
  assert.deepEqual(splitVat(5000, 'taxIncluded', 0), { net: 5000, vat: 0, gross: 5000 });
  assert.equal(parseVatRate('17,25'), 1725);
  assert.throws(() => parseVatRate('100.01'));
  assert.throws(() => splitVat(1.5, 'taxIncluded', 0), RangeError);
});
