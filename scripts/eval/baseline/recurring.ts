// Frozen copy of src/core/recurring.ts as shipped before the detection benchmark (Confidant 2.0 detectors). Do not edit: it is the baseline.
/**
 * Recurring payment and subscription detection.
 *
 * For every merchant, look at the gaps between consecutive charges, find the
 * cadence that explains most of them (weekly ... annual), and score how regular
 * the timing and the amounts are. Then project the next charge, annualize the
 * cost, flag price increases and spot subscriptions that have stopped.
 */
import type { Txn } from '../../../src/core/types';
import { median, minMax } from '../../../src/core/types';

export type Cadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export const CADENCES: { id: Cadence; days: number; tol: number; label: string; minCount: number }[] = [
  { id: 'weekly', days: 7, tol: 1.5, label: 'Weekly', minCount: 4 },
  { id: 'biweekly', days: 14, tol: 2.5, label: 'Every 2 weeks', minCount: 3 },
  { id: 'monthly', days: 30.44, tol: 4.5, label: 'Monthly', minCount: 3 },
  { id: 'quarterly', days: 91.3, tol: 10, label: 'Quarterly', minCount: 2 },
  { id: 'semiannual', days: 182.6, tol: 15, label: 'Every 6 months', minCount: 2 },
  { id: 'annual', days: 365.25, tol: 20, label: 'Yearly', minCount: 2 },
];

export interface Recurring {
  merchant: string;
  category: string;
  cadence: Cadence;
  cadenceLabel: string;
  periodDays: number;
  direction: 'out' | 'in';
  count: number;
  /** Typical (median) absolute amount of recent charges. */
  amount: number;
  lastAmount: number;
  lastDate: number;
  nextDate: number;
  annualCost: number;
  /** 0..1: how consistent the timing is. */
  regularity: number;
  /** Amount varies more than a few percent (utilities, phone bills). */
  variable: boolean;
  status: 'active' | 'overdue' | 'stopped';
  priceChange: { from: number; to: number; date: number; pct: number } | null;
  txnIds: string[];
  /** Heuristic: fixed-price digital/membership charges. */
  subscription: boolean;
}

/**
 * @param asOf "today" for status purposes; defaults to the latest transaction date.
 */
export function detectRecurring(txns: Txn[], asOf?: number): Recurring[] {
  if (!txns.length) return [];
  const today = asOf ?? minMax(txns.map((t) => t.date)).max;
  const groups = new Map<string, Txn[]>();
  for (const t of txns) {
    if (t.category === 'cash') continue;
    const key = `${t.merchant}|${t.amount < 0 ? 'out' : 'in'}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(t);
  }

  const out: Recurring[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date - b.date);
    // collapse same-day duplicates (split payments) into one event
    const events: Txn[] = [];
    for (const t of list) {
      const prev = events[events.length - 1];
      if (prev && prev.date === t.date) continue;
      events.push(t);
    }
    if (events.length < 2) continue;
    const gaps = events.slice(1).map((t, i) => t.date - events[i].date);

    let best: { c: (typeof CADENCES)[number]; reg: number } | null = null;
    for (const c of CADENCES) {
      if (events.length < c.minCount) continue;
      const hits = gaps.filter((g) => Math.abs(g - c.days) <= c.tol).length;
      const reg = hits / gaps.length;
      if (reg >= 0.75 && (!best || reg > best.reg + 1e-9)) best = { c, reg };
    }
    if (!best) continue;
    const { c, reg } = best;

    const amounts = events.map((t) => Math.abs(t.amount));
    // step change: a run of identical amounts that replaced a different stable amount
    let priceChange: Recurring['priceChange'] = null;
    let stepAt = 0;
    const same = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) < 0.02;
    for (let i = amounts.length - 1; i >= 1; i--) {
      if (!amounts.slice(i).every((a) => same(a, amounts[amounts.length - 1]))) break;
      if (!same(amounts[i - 1], amounts[i])) {
        const before = amounts.slice(Math.max(0, i - 3), i);
        if (before.length >= 2 && before.every((a) => same(a, before[before.length - 1]))) {
          const from = before[before.length - 1];
          const to = amounts[i];
          if (to > from * 1.03 && to - from >= 0.5) priceChange = { from, to, date: events[i].date, pct: to / from - 1 };
          stepAt = i;
        }
        break;
      }
    }
    const recent = amounts.slice(Math.max(stepAt, amounts.length - 6));
    const typical = median(recent);
    const spread = median(recent.map((a) => Math.abs(a - typical))) / typical;
    // purchases at a shop every week with wildly different totals aren't a bill
    const maxDev = Math.max(...recent.map((a) => Math.abs(a - typical) / typical));
    if (spread > 0.25 || (maxDev > 1 && c.id === 'weekly')) continue;
    const variable = spread > 0.02 || maxDev > 0.1;
    // a cadence inferred from only two charges needs identical amounts to be believable
    if (events.length < 3 && variable) continue;

    const last = events[events.length - 1];
    const since = today - last.date;
    const status: Recurring['status'] = since <= c.days + c.tol * 2 ? 'active' : since <= c.days * 2 + c.tol ? 'overdue' : 'stopped';

    const direction = key.endsWith('|in') ? 'in' : 'out';
    const category = mode(events.map((t) => t.category));
    const subscription =
      direction === 'out' && !variable && (category === 'subscriptions' || ((category === 'health' || category === 'entertainment') && c.days >= 28) || /coursera|udemy|masterclass|skillshare/i.test(last.merchant));
    out.push({
      merchant: last.merchant,
      category,
      cadence: c.id,
      cadenceLabel: c.label,
      periodDays: c.days,
      direction,
      count: events.length,
      amount: variable ? typical : Math.abs(last.amount),
      lastAmount: Math.abs(last.amount),
      lastDate: last.date,
      nextDate: Math.round(last.date + c.days),
      annualCost: (variable ? typical : Math.abs(last.amount)) * (365.25 / c.days),
      regularity: reg,
      variable,
      status,
      priceChange,
      txnIds: list.map((t) => t.id),
      subscription,
    });
  }
  return out.sort((a, b) => b.annualCost - a.annualCost);
}

function mode(xs: string[]): string {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
