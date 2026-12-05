import { describe, expect, it } from 'vitest';
import { fromBackup, sanitizeState } from './store';
import { compactMoney } from './format';

const good = { id: 'a1', date: 20500, description: 'CAFE', amount: -4.5, merchant: 'CAFE', category: 'dining', confidence: 0.8, source: 'model' };

describe('backup and storage validation', () => {
  it('accepts a well-formed backup and rebuilds every object', () => {
    const s = fromBackup({ version: 1, txns: [good], corrections: [{ merchant: 'CAFE', category: 'dining' }], budgets: { dining: 120 }, dismissed: ['x'], currency: 'EUR', extra: 1 });
    expect(s).toEqual({ version: 1, txns: [{ ...good, currency: 'EUR', ccyAssumed: true }], corrections: [{ merchant: 'CAFE', category: 'dining' }], budgets: { dining: 120 }, dismissed: ['x'], currency: 'EUR', fx: { base: 'EUR', rates: {} }, demo: false });
  });

  it('gives transactions saved before currencies were tracked the display currency, and keeps exchange rates', () => {
    const s = fromBackup({
      version: 1,
      txns: [good, { ...good, id: 'g', currency: 'GBP' }, { ...good, id: 'z', currency: 'BTC' }, { ...good, id: 'w', currency: 'eur!' }],
      currency: 'EUR',
      fx: { base: 'EUR', rates: { GBP: 1.17, USD: -1, BTC: 2, constructor: 3, toolong: 4 }, asOf: '2026-11-30', source: 'eurofxref-daily.xml' },
    })!;
    // A well-formed code outside ISO 4217 (BTC from a currency column) is kept, so the row keeps
    // waiting for a rate instead of being counted as euros; a malformed one is repaired.
    expect(s.txns.map((t) => t.currency)).toEqual(['EUR', 'GBP', 'BTC', 'EUR']);
    expect(s.txns.map((t) => t.ccyAssumed)).toEqual([true, undefined, undefined, true]);
    expect(s.fx).toEqual({ base: 'EUR', rates: { GBP: 1.17, BTC: 2 }, asOf: '2026-11-30', source: 'eurofxref-daily.xml' });
  });

  it('drops or repairs values that used to crash the app', () => {
    const s = fromBackup({
      version: 1,
      txns: [{ ...good, category: 'constructor', source: 'hacker', confidence: 7 }],
      corrections: [{ merchant: 5 }, { merchant: 'X', category: 'valueOf' }, null, 'str', { merchant: 'OK', category: 'groceries' }],
      budgets: { constructor: 50, toString: 1, dining: 0, groceries: '200', shopping: 80, __proto__: { x: 1 } },
      dismissed: [1, 'ok', {}],
      currency: 'XX',
    })!;
    expect(s.txns[0]).toMatchObject({ category: 'other', source: 'model', confidence: 1 });
    expect(s.corrections).toEqual([{ merchant: 'OK', category: 'groceries' }]);
    expect(s.budgets).toEqual({ shopping: 80 });
    expect(Object.getPrototypeOf(s.budgets)).toBe(Object.prototype);
    expect(s.dismissed).toEqual(['ok']);
    expect(s.currency).toBe('USD');
  });

  it('rejects backups with transactions that cannot be identified', () => {
    for (const bad of [{ ...good, date: 1e12 }, { ...good, date: 20500.5 }, { ...good, date: -1 }, { ...good, amount: Infinity }, { ...good, id: 7 }, null, 'x']) {
      expect(fromBackup({ version: 1, txns: [good, bad] }), JSON.stringify(bad)).toBeNull();
    }
    expect(fromBackup({ version: 2, txns: [] })).toBeNull();
    expect(fromBackup(null)).toBeNull();
  });

  it('repairs data already in this browser instead of discarding all of it', () => {
    const s = sanitizeState({ version: 1, txns: [good, { ...good, id: 'b', date: 1e12 }, good, { ...good, id: 'c', merchant: undefined, description: 'NETFLIX.COM 866' }], demo: true }, false)!;
    expect(s.txns.map((t) => t.id)).toEqual(['a1', 'c']);
    expect(s.txns[1].merchant).toBe('NETFLIX');
    expect(s.demo).toBe(true);
  });
});

describe('number formatting', () => {
  it('abbreviates billions and trillions', () => {
    expect(compactMoney(2_500_000)).toBe('$2.5M');
    expect(compactMoney(-3_200_000_000)).toBe('−$3.2B');
    expect(compactMoney(99_999_999_999_999)).toBe('$100T');
    expect(compactMoney(5e18)).toBe('$5,000,000T');
  });
});
