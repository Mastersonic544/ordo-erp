export const tunisiaVatRates = [7, 13, 19] as const;

export type PriceBasis = 'taxIncluded' | 'taxExcluded';

export function parseVatRate(value: string) {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(normalized)) throw Error('Enter a TVA rate between 0 and 100%.');
  const [whole, fraction = ''] = normalized.split('.');
  const rate = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (rate > 10_000) throw Error('Enter a TVA rate between 0 and 100%.');
  return rate;
}

export function splitVat(amount: number, basis: PriceBasis, rate: number) {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('Enter a non-negative amount in millimes.');
  }
  if (!Number.isInteger(rate) || rate < 0 || rate > 10_000) throw new RangeError('Invalid TVA rate.');
  const divisor = BigInt(basis === 'taxIncluded' ? 10_000 + rate : 10_000);
  // Round the VAT once on the line total to the nearest millime.
  const vat = Number((BigInt(amount) * BigInt(rate) + divisor / 2n) / divisor);
  const net = basis === 'taxIncluded' ? amount - vat : amount;
  const gross = net + vat;
  if (!Number.isSafeInteger(gross)) throw new RangeError('The total is too large.');
  return { net, vat, gross };
}
