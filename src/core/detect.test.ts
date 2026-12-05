import { describe, expect, it } from 'vitest';
import { detectAnomalies } from './anomalies';
import { detectRecurring } from './recurring';
import { isoToDay, type Txn } from './types';

let n = 0;
const tx = (date: number | string, merchant: string, amount: number, category = 'subscriptions', description = merchant): Txn => ({
  id: `t${n++}`,
  date: typeof date === 'string' ? isoToDay(date) : date,
  description,
  amount,
  merchant,
  category,
  confidence: 0.9,
  source: 'model',
});
const monthly = (merchant: string, amount: number, day: number, months: number, category = 'subscriptions', from = '2025-01') =>
  Array.from({ length: months }, (_, i) => {
    const [y, m] = from.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + i, day));
    return tx(d.toISOString().slice(0, 10), merchant, -amount, category);
  });

describe('recurring detection v2', () => {
  it('splits two plans billed by one merchant', () => {
    const txns = [...monthly('APPLE SERVICES', 2.99, 3, 10), ...monthly('APPLE SERVICES', 10.99, 17, 10)];
    const rec = detectRecurring(txns);
    expect(rec.map((r) => r.amount).sort((a, b) => a - b)).toEqual([2.99, 10.99]);
    expect(rec.every((r) => r.cadence === 'monthly')).toBe(true);
  });

  it('finds a plan among ordinary shopping at the same merchant', () => {
    const shop = Array.from({ length: 30 }, (_, i) => tx(isoToDay('2025-01-02') + i * 9 + (i % 3), 'AMAZON', -(12 + ((i * 37) % 90) + 0.13 * i), 'shopping'));
    const rec = detectRecurring([...shop, ...monthly('AMAZON', 11.99, 12, 9)]);
    expect(rec).toHaveLength(1);
    expect(rec[0]).toMatchObject({ amount: 11.99, cadence: 'monthly' });
  });

  it('keeps a series across a missed month and a price rise after an introductory price', () => {
    const txns = monthly('AUDIBLE', 15.99, 5, 8);
    txns[0].amount = -0.99;
    txns.splice(3, 1); // a failed charge
    for (const t of txns.slice(5)) t.amount = -17.99;
    const [r] = detectRecurring(txns);
    expect(r.cadence).toBe('monthly');
    expect(r.priceChange).toMatchObject({ from: 15.99, to: 17.99 });
  });

  it('tells twice-monthly from every two weeks, and four-weekly from monthly', () => {
    const semi = Array.from({ length: 12 }, (_, i) => tx(`2025-${String(1 + (i >> 1)).padStart(2, '0')}-${i % 2 ? 28 : 15}`, 'ACME PAYROLL', 2100, 'income'));
    const fortnight = Array.from({ length: 12 }, (_, i) => tx(isoToDay('2025-01-03') + 14 * i, 'NORTHWIND PAYROLL', 1900, 'income'));
    const four = Array.from({ length: 8 }, (_, i) => tx(isoToDay('2025-01-07') + 28 * i, 'PHOTOVAULT', -9.99));
    const rec = detectRecurring([...semi, ...fortnight, ...four]);
    const by = (m: string) => rec.find((r) => r.merchant === m)?.cadence;
    expect(by('ACME PAYROLL')).toBe('semimonthly');
    expect(by('NORTHWIND PAYROLL')).toBe('biweekly');
    expect(by('PHOTOVAULT')).toBe('fourweekly');
  });

  it('accepts a seasonal bill but not a weekly shop with varying baskets', () => {
    const gas = monthly('METRO GAS', 1, 20, 12, 'utilities').map((t, i) => ({ ...t, amount: -Math.round((60 + 45 * Math.cos((2 * Math.PI * i) / 12)) * 100) / 100 }));
    const shop = Array.from({ length: 30 }, (_, i) => tx(isoToDay('2025-01-04') + 7 * i, 'KROGER', -(80 + ((i * 53) % 70)), 'groceries'));
    const rec = detectRecurring([...gas, ...shop]);
    expect(rec.map((r) => r.merchant)).toEqual(['METRO GAS']);
    expect(rec[0].variable).toBe(true);
  });

  it('does not read two equal totals at a busy shop as a yearly plan', () => {
    const shop = Array.from({ length: 40 }, (_, i) => tx(isoToDay('2025-01-02') + i * 8, 'SHELL', -(30 + ((i * 7.31) % 40))));
    shop[3].amount = shop[30].amount = -46.12;
    shop[30].date = shop[3].date + 365;
    expect(detectRecurring(shop)).toEqual([]);
  });
});

describe('alerts v2', () => {
  it('does not call a regular loan instalment unusual', () => {
    const fuel = Array.from({ length: 40 }, (_, i) => tx(isoToDay('2025-01-03') + i * 9, 'SHELL', -(38 + (i % 7)), 'transport'));
    const loan = monthly('MOTORCREDIT AUTO LOAN', 412, 15, 12, 'transport');
    const txns = [...fuel, ...loan];
    const alerts = detectAnomalies(txns, detectRecurring(txns));
    expect(alerts.filter((a) => a.merchant === 'MOTORCREDIT AUTO LOAN')).toEqual([]);
  });

  it('does not flag the same coffee bought on two days, but flags a real double charge', () => {
    const coffee = Array.from({ length: 60 }, (_, i) => tx(isoToDay('2025-01-02') + i * 2 + (i % 2), 'BLUE KETTLE COFFEE', -5.75, 'dining'));
    const shoes = [tx('2025-03-10', 'RUNNERS DEPOT', -129, 'shopping'), tx('2025-03-11', 'RUNNERS DEPOT', -129, 'shopping')];
    const alerts = detectAnomalies([...coffee, ...shoes]);
    expect(alerts.filter((a) => a.kind === 'duplicate').map((a) => a.merchant)).toEqual(['RUNNERS DEPOT']);
  });

  it('scales "higher than usual" with how much a merchant varies', () => {
    const varied = [14, 85, 22, 160, 31, 9, 64, 120, 18, 45, 27, 210];
    const amazon = varied.map((a, i) => tx(isoToDay('2025-01-05') + i * 10, 'AMAZON', -a, 'shopping'));
    const gym = Array.from({ length: 8 }, (_, i) => tx(isoToDay('2025-01-05') + i * 30, 'CITY GYM', -25, 'health'));
    const txns = [...amazon, tx('2025-05-02', 'AMAZON', -240, 'shopping'), ...gym, tx('2025-09-04', 'CITY GYM', -125, 'health')];
    const spikes = detectAnomalies(txns, detectRecurring(txns)).filter((a) => a.kind === 'merchant-spike');
    expect(spikes.map((a) => a.merchant)).toEqual(['CITY GYM']);
  });

  it('needs a fee word for a fee alert', () => {
    const alerts = detectAnomalies([tx('2025-02-01', 'PATREON', -5, 'fees', 'PATREON* MEMBERSHIP'), tx('2025-02-03', 'FEE', -12, 'fees', 'MONTHLY MAINTENANCE FEE')]);
    expect(alerts.filter((a) => a.kind === 'fee').map((a) => a.merchant)).toEqual(['FEE']);
  });

  it('mentions a large first payment to a new payee even when it was filed as a transfer', () => {
    const base = Array.from({ length: 40 }, (_, i) => tx(isoToDay('2025-01-02') + i * 4, 'GROCER', -(40 + (i % 9)), 'groceries'));
    const txns = [...base, tx('2025-04-20', 'CRYPTOFLASH EXCHANGE', -900, 'transfer', 'CRYPTOFLASH EXCHANGE MT'), tx('2025-04-22', 'SAVINGS TRANSFER', -900, 'transfer', 'ONLINE TRANSFER TO SAV 1234')];
    const alerts = detectAnomalies(txns).filter((a) => a.kind === 'new-merchant');
    expect(alerts.map((a) => a.merchant)).toEqual(['CRYPTOFLASH EXCHANGE']);
  });
});

describe('short series of varying amounts (review F5)', () => {
  it('does not call three cinema tickets of different prices a monthly plan', () => {
    const txns = [tx('2025-03-02', 'AMC THEATRES', -65.88, 'entertainment'), tx('2025-04-01', 'AMC THEATRES', -81.4, 'entertainment'), tx('2025-05-02', 'AMC THEATRES', -83.07, 'entertainment')];
    expect(detectRecurring(txns)).toEqual([]);
  });
  it('does not call two near-equal purchases a quarter apart a quarterly plan', () => {
    expect(detectRecurring([tx('2025-06-12', 'REI', -42.32, 'shopping'), tx('2025-09-10', 'REI', -42.86, 'shopping')])).toEqual([]);
  });
  it('still finds three bills of varying size, and three identical charges', () => {
    const bills = [tx('2025-01-05', 'CITY POWER', -75.31, 'utilities'), tx('2025-02-05', 'CITY POWER', -88.22, 'utilities'), tx('2025-03-05', 'CITY POWER', -80.2, 'utilities')];
    expect(detectRecurring(bills).map((r) => r.cadence)).toEqual(['monthly']);
    expect(detectRecurring(monthly('STREAMCO', 9.99, 4, 3, 'entertainment')).map((r) => r.cadence)).toEqual(['monthly']);
  });
});
