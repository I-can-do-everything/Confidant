// Frozen copy of src/core/anomalies.ts as shipped before the detection benchmark. Do not edit: it is the baseline.
/**
 * Unusual-activity detection. Each detector is simple and explainable:
 *  - Robust z-score (median/MAD) of a charge within its category
 *  - Charge far above what you usually pay that merchant
 *  - Possible duplicate charge (same merchant + amount within 2 days)
 *  - Large first-time charge at a new merchant
 *  - Bank fees (overdraft, foreign transaction, late, interest)
 */
import { CATEGORY_MAP, isSpending } from '../../../src/core/categories';
import type { Recurring } from './recurring';
import type { Txn } from '../../../src/core/types';
import { median, quantile } from '../../../src/core/types';

export type AnomalyKind = 'outlier' | 'merchant-spike' | 'duplicate' | 'new-merchant' | 'fee' | 'price-increase';

export interface Anomaly {
  id: string;
  kind: AnomalyKind;
  txnId: string;
  date: number;
  merchant: string;
  amount: number;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
}

export const ANOMALY_LABELS: Record<AnomalyKind, string> = {
  outlier: 'Unusually large',
  'merchant-spike': 'Higher than usual',
  duplicate: 'Possible duplicate',
  'new-merchant': 'New merchant',
  fee: 'Bank fee',
  'price-increase': 'Price increase',
};

const fmt = (x: number) => '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function detectAnomalies(txns: Txn[], recurring: Recurring[] = []): Anomaly[] {
  const out: Anomaly[] = [];
  const sorted = [...txns].sort((a, b) => a.date - b.date);
  const spend = sorted.filter((t) => isSpending(t.category, t.amount));
  const recurringIds = new Set(recurring.filter((r) => r.status !== 'stopped').flatMap((r) => r.txnIds));
  const flagged = new Set<string>();
  const push = (a: Omit<Anomaly, 'id'>) => {
    const id = `${a.kind}:${a.txnId}`;
    if (flagged.has(id)) return;
    flagged.add(id);
    out.push({ id, ...a });
  };

  // 1. category outliers (robust z-score)
  const byCat = new Map<string, Txn[]>();
  for (const t of spend) {
    let g = byCat.get(t.category);
    if (!g) byCat.set(t.category, (g = []));
    g.push(t);
  }
  // Categories mix small and large purchases (coffee vs. a dinner out), so the
  // score is computed on log amounts, and a hit must also clear the category's
  // 90th percentile by a wide margin.
  const LUMPY = new Set(['housing', 'taxes', 'transfer', 'subscriptions', 'insurance', 'education', 'travel']);
  for (const [cat, list] of byCat) {
    if (list.length < 8 || LUMPY.has(cat)) continue;
    const xs = list.map((t) => Math.abs(t.amount));
    const logs = xs.map((x) => Math.log(x));
    const med = median(xs);
    const lmed = median(logs);
    const mad = median(logs.map((x) => Math.abs(x - lmed))) || 0.1;
    const p90 = quantile(xs, 0.9);
    for (const t of list) {
      const x = Math.abs(t.amount);
      const z = (0.6745 * (Math.log(x) - lmed)) / mad;
      if (z > 3.5 && x > 100 && x > p90 * 2.5) {
        push({
          kind: 'outlier',
          txnId: t.id,
          date: t.date,
          merchant: t.merchant,
          amount: t.amount,
          severity: x > p90 * 8 && x > 300 ? 'high' : 'medium',
          title: `${fmt(x)} at ${t.merchant} is far above your usual ${CATEGORY_MAP[cat]?.label.toLowerCase() ?? cat} spending`,
          detail: `Nine in ten of your charges in this category are under ${fmt(p90)} and the typical one is ${fmt(med)}, so this charge is ${(x / p90).toFixed(1)} times that upper mark.`,
        });
      }
    }
  }

  // 2. merchant spikes, 3. new merchant, using only history *before* each charge.
  // The usual amount is the median of the most recent charges at that merchant, not of
  // its whole history: re-sorting the full history for every charge made this quadratic
  // (seconds of frozen page at 10k transactions), and recent charges are the better yardstick anyway.
  const WINDOW = 24;
  const history = new Map<string, number[]>();
  const p95 = quantile(spend.map((t) => Math.abs(t.amount)), 0.95);
  for (const t of spend) {
    const prev = history.get(t.merchant) ?? [];
    const x = Math.abs(t.amount);
    if (prev.length >= 3) {
      const recent = prev.length > WINDOW ? prev.slice(-WINDOW) : prev;
      const m = median(recent);
      if (x > m * 2.5 && x - m > 25) {
        push({
          kind: 'merchant-spike',
          txnId: t.id,
          date: t.date,
          merchant: t.merchant,
          amount: t.amount,
          severity: x > m * 4 ? 'high' : 'medium',
          title: `${fmt(x)} at ${t.merchant}, ${(x / m).toFixed(1)}× your usual`,
          detail: `Your ${prev.length > WINDOW ? `last ${WINDOW}` : `previous ${prev.length}`} charges here had a median of ${fmt(m)}.`,
        });
      }
    } else if (prev.length === 0 && x >= Math.max(200, p95) && t.date > (sorted[0]?.date ?? 0) + 30) {
      push({
        kind: 'new-merchant',
        txnId: t.id,
        date: t.date,
        merchant: t.merchant,
        amount: t.amount,
        severity: x >= p95 * 2 ? 'medium' : 'low',
        title: `First charge from ${t.merchant}: ${fmt(x)}`,
        detail: 'A large charge from a merchant you have not paid before. Check that you recognize it.',
      });
    }
    prev.push(x);
    history.set(t.merchant, prev);
  }

  // 4. duplicates
  for (let i = 0; i < spend.length; i++) {
    for (let j = i + 1; j < spend.length && spend[j].date - spend[i].date <= 2; j++) {
      const a = spend[i];
      const b = spend[j];
      if (a.merchant === b.merchant && a.amount === b.amount && Math.abs(a.amount) >= 5 && !(recurringIds.has(a.id) && a.date !== b.date)) {
        push({
          kind: 'duplicate',
          txnId: b.id,
          date: b.date,
          merchant: b.merchant,
          amount: b.amount,
          severity: Math.abs(b.amount) >= 50 ? 'high' : 'medium',
          title: `Charged ${fmt(b.amount)} twice by ${b.merchant}`,
          detail: `Identical charges ${b.date === a.date ? 'on the same day' : `${b.date - a.date} day${b.date - a.date === 1 ? '' : 's'} apart`}. If you only bought once, dispute the second charge.`,
        });
      }
    }
  }

  // 5. fees
  for (const t of sorted) {
    if (t.amount < 0 && (t.category === 'fees' || /\b(overdraft|nsf|late fee|foreign (transaction|txn)|fx fee|returned item)\b/i.test(t.description))) {
      const overdraft = /overdraft|nsf|returned/i.test(t.description);
      push({
        kind: 'fee',
        txnId: t.id,
        date: t.date,
        merchant: t.merchant,
        amount: t.amount,
        severity: overdraft ? 'high' : 'low',
        title: `${overdraft ? 'Overdraft or returned-payment fee' : 'Bank fee'} of ${fmt(t.amount)}`,
        detail: overdraft
          ? 'Many banks refund a first overdraft fee if you ask. A low-balance alert or overdraft protection can prevent the next one.'
          : 'Fees and interest are often avoidable: ask for a waiver, or switch to a no-fee account or card.',
      });
    }
  }

  // 6. subscription price increases
  for (const r of recurring) {
    if (r.priceChange && r.direction === 'out' && r.status !== 'stopped') {
      const id = r.txnIds[r.txnIds.length - 1];
      push({
        kind: 'price-increase',
        txnId: id,
        date: r.priceChange.date,
        merchant: r.merchant,
        amount: -r.priceChange.to,
        severity: 'medium',
        title: `${r.merchant} went from ${fmt(r.priceChange.from)} to ${fmt(r.priceChange.to)}`,
        detail: `A ${(r.priceChange.pct * 100).toFixed(0)}% increase, which adds ${fmt((r.priceChange.to - r.priceChange.from) * (365.25 / r.periodDays))} a year.`,
      });
    }
  }

  const sev = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => sev[a.severity] - sev[b.severity] || b.date - a.date);
}
