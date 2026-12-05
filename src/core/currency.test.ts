import { describe, expect, it } from 'vitest';
import { detectAnomalies } from './anomalies';
import { convertTxns, currencyIn, mergeRates, parseRatesFile, rate, rebase, setRate, type FxTable } from './currency';
import { buildTxns, toCsv } from './pipeline';
import { Categorizer } from './classifier';
import { isoToDay, type Txn } from './types';

const close = (a: number | null, b: number) => expect(a).toBeCloseTo(b, 6);

describe('currency detection', () => {
  it('finds codes and unambiguous symbols, and ignores a bare dollar sign', () => {
    expect(currencyIn('Amount (GBP)')).toBe('GBP');
    expect(currencyIn('Withdrawal Amount (INR )')).toBe('INR');
    expect(currencyIn('Betrag (€)')).toBe('EUR');
    expect(currencyIn('PKR 99,784.98')).toBe('PKR');
    expect(currencyIn('$12.00')).toBeUndefined();
    expect(currencyIn('THE AMOUNT')).toBeUndefined();
  });
});

describe('exchange-rate tables', () => {
  const fx: FxTable = { base: 'EUR', rates: { USD: 0.92, GBP: 1.17 } };

  it('converts through the base in either direction', () => {
    close(rate(fx, 'USD', 'EUR'), 0.92);
    close(rate(fx, 'EUR', 'USD'), 1 / 0.92);
    close(rate(fx, 'GBP', 'USD'), 1.17 / 0.92);
    expect(rate(fx, 'JPY', 'USD')).toBeNull();
    expect(rate(fx, 'JPY', 'JPY')).toBe(1);
  });

  it('records a typed rate against the display currency and keeps the others usable', () => {
    const t = setRate(fx, 'JPY', 'USD', 0.0067);
    close(rate(t, 'JPY', 'USD'), 0.0067);
    close(rate(t, 'GBP', 'USD'), 1.17 / 0.92);
    const u = setRate(t, 'EUR', 'USD', 1.1); // the base itself
    close(rate(u, 'EUR', 'USD'), 1.1);
    close(rate(u, 'JPY', 'USD'), 0.0067);
    const v = setRate(u, 'JPY', 'USD', null);
    expect(rate(v, 'JPY', 'USD')).toBeNull();
    // neither side known yet: a new table starts from the display currency
    const w = setRate({ base: 'USD', rates: {} }, 'PKR', 'INR', 0.3);
    close(rate(w, 'PKR', 'INR'), 0.3);
  });

  it('rebases without changing any cross rate', () => {
    const r = rebase(fx, 'GBP');
    expect(r.base).toBe('GBP');
    close(rate(r, 'USD', 'EUR'), 0.92);
    close(rate(r, 'GBP', 'USD'), 1.17 / 0.92);
  });
});

describe('rate files', () => {
  it('reads the ECB daily XML (rates per euro)', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope><Cube><Cube time='2026-12-04'><Cube currency='USD' rate='1.0812'/><Cube currency='GBP' rate='0.8411'/><Cube currency='INR' rate='92.10'/></Cube></Cube></gesmes:Envelope>`;
    const { fx, count } = parseRatesFile(xml, 'USD');
    expect(count).toBe(3);
    expect(fx.asOf).toBe('2026-12-04');
    close(rate(fx, 'EUR', 'USD'), 1.0812);
    close(rate(fx, 'GBP', 'USD'), 1.0812 / 0.8411);
  });

  it('reads the ECB CSV, a JSON base-and-rates file and simple lists', () => {
    const ecb = parseRatesFile('Date, USD, JPY, GBP, \n04 December 2026, 1.0812, 162.5, 0.8411, \n', 'USD').fx;
    close(rate(ecb, 'EUR', 'JPY'), 162.5);
    expect(ecb.asOf).toBe('2026-12-04');
    const json = parseRatesFile('{"base":"USD","date":"2026-12-04","rates":{"EUR":0.925,"PKR":278.5,"XXX":5}}', 'EUR').fx;
    close(rate(json, 'USD', 'PKR'), 278.5);
    expect(Object.keys(json.rates).sort()).toEqual(['EUR', 'PKR']);
    const list = parseRatesFile('base,GBP\nUSD,1.27\nEUR,1.17\n', 'USD').fx;
    close(rate(list, 'GBP', 'USD'), 1.27);
    const pairs = parseRatesFile('from,to,rate\nGBP,USD,1.27\nEUR,USD,1.08\n', 'EUR').fx;
    close(rate(pairs, 'GBP', 'USD'), 1.27);
    close(rate(pairs, 'EUR', 'GBP'), 1.08 / 1.27);
  });

  it('says so when a file has no rates', () => {
    expect(() => parseRatesFile('hello,world\n', 'USD')).toThrow(/No exchange rates/);
    expect(() => parseRatesFile('{oops', 'USD')).toThrow(/could not be read as JSON/);
  });

  it('merges a file into the existing table when the two can be linked', () => {
    const old: FxTable = { base: 'USD', rates: { PKR: 0.0036 } };
    const merged = mergeRates(old, parseRatesFile('base,EUR\nUSD,1.08\n', 'EUR').fx);
    close(rate(merged, 'PKR', 'USD'), 0.0036);
    close(rate(merged, 'EUR', 'USD'), 1.08);
  });
});

describe('multi-currency ledgers', () => {
  const tx = (id: string, amount: number, currency?: string): Txn => ({ id, date: isoToDay('2026-03-01'), description: id, amount, merchant: id, category: 'shopping', confidence: 0.9, source: 'model', currency });

  it('converts into the display currency, keeps the imported amount and counts what has no rate', () => {
    const fx: FxTable = { base: 'USD', rates: { GBP: 1.25 } };
    const { txns, missing } = convertTxns([tx('a', -10, 'USD'), tx('b', -10, 'GBP'), tx('c', -10, 'INR'), tx('d', -5)], fx, 'USD');
    expect(txns.map((t) => [t.id, t.amount, t.currency, t.orig])).toEqual([
      ['a', -10, 'USD', undefined],
      ['b', -12.5, 'USD', { amount: -10, currency: 'GBP' }],
      ['d', -5, undefined, undefined],
    ]);
    expect(missing).toEqual({ INR: 1 });
  });

  it('stores the file currency on import and exports each amount in its own currency', () => {
    const built = buildTxns([{ date: isoToDay('2026-03-01'), description: 'TESCO', amount: -20 }, { date: isoToDay('2026-03-02'), description: 'CAFE', amount: -3, currency: 'EUR' }], new Categorizer(), 'UK', 'GBP');
    expect(built.map((t) => t.currency)).toEqual(['GBP', 'EUR']);
    const shown = convertTxns(built, { base: 'USD', rates: { GBP: 1.25, EUR: 1.1 } }, 'USD').txns;
    const lines = toCsv(shown, (c) => c).trim().split('\n');
    expect(lines[1]).toMatch(/,-20\.00,GBP,/);
    expect(lines[2]).toMatch(/,-3\.00,EUR,/);
  });

  it('writes alert amounts in the display currency', () => {
    const shoes = [tx('x', -129, 'EUR'), { ...tx('y', -129, 'EUR'), date: isoToDay('2026-03-02') }].map((t) => ({ ...t, merchant: 'RUNNERS DEPOT' }));
    const eur = (x: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR' }).format(x);
    const [a] = detectAnomalies(shoes, [], eur).filter((x) => x.kind === 'duplicate');
    expect(a.title).toContain('€129.00');
    expect(a.title).not.toContain('$');
  });
});

describe('rate fixes from the review', () => {
  it('clears only the link between the base currency and the display currency (F7)', () => {
    const fx: FxTable = { base: 'USD', rates: { EUR: 1.1, GBP: 1.3 } };
    const cleared = setRate(fx, 'USD', 'EUR', null);
    expect(rate(cleared, 'USD', 'EUR')).toBeNull();
    close(rate(cleared, 'GBP', 'EUR'), 1.3 / 1.1);
    // Clearing a currency that is not the base removes only that one.
    const g = setRate(fx, 'GBP', 'EUR', null);
    expect(rate(g, 'GBP', 'EUR')).toBeNull();
    close(rate(g, 'USD', 'EUR'), 1 / 1.1);
  });

  it('reads a file against a base outside the common list correctly (F6)', () => {
    const { fx } = parseRatesFile('{"base":"UAH","rates":{"USD":0.024,"EUR":0.022}}', 'USD');
    expect(fx.base).toBe('UAH');
    close(rate(fx, 'EUR', 'USD'), 0.024 / 0.022);
  });

  it('refuses a file whose base it does not recognise instead of reading it against the display currency (F6)', () => {
    expect(() => parseRatesFile('{"base":"XXQ","rates":{"USD":0.024,"EUR":0.022}}', 'USD')).toThrow(/not a currency code/);
    expect(() => parseRatesFile('base,XXQ\nEUR,0.9', 'USD')).toThrow(/not a currency code/);
  });

  it('links FROM,TO pairs through each other and lists the ones it could not use (F6)', () => {
    const r = parseRatesFile('EUR,USD,1.1\nGBP,EUR,1.2\nCHF,SEK,10', 'USD');
    close(rate(r.fx, 'GBP', 'USD'), 1.32);
    expect(r.ignored).toEqual(['CHF to SEK']);
    expect(parseRatesFile('{"base":"USD","rates":{"EUR":0.9,"BTC":0.00001}}', 'USD').ignored).toEqual(['BTC']);
  });
});

describe('assumed currencies (F4)', () => {
  it('marks rows whose file named no currency, and only those', () => {
    const model = new Categorizer();
    const raw = [
      { date: isoToDay('2025-01-02'), description: 'SHOP', amount: -5 },
      { date: isoToDay('2025-01-03'), description: 'HOTEL', amount: -50, currency: 'ISK' },
    ];
    const [a, b] = buildTxns(raw, model, undefined, 'USD', true);
    expect(a).toMatchObject({ currency: 'USD', ccyAssumed: true });
    expect(b.currency).toBe('ISK');
    expect(b.ccyAssumed).toBeUndefined();
    expect(buildTxns(raw, model, undefined, 'USD', false)[0].ccyAssumed).toBeUndefined();
  });
});
