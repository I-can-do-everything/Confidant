/**
 * Recurring payment and subscription detection.
 *
 * For every merchant, look at the gaps between consecutive charges, find the
 * schedule that explains most of them (weekly ... annual), and score how regular
 * the timing and the amounts are. Then project the next charge, annualize the
 * cost, flag price increases and spot subscriptions that have stopped.
 *
 * Version 2 (measured in docs/EVALUATION.md, "Recurring payments and alerts"):
 *  - A merchant that bills several plans at once (two Apple plans, a Kindle plan
 *    among Amazon shopping) is split into price tiers, and each tier is checked
 *    on its own. Tiers that follow one another in time are joined again, so a
 *    price change stays one series.
 *  - A missed charge (a gap of two or three periods) no longer breaks a series,
 *    and a stray extra charge (a duplicate) is ignored when measuring the gaps.
 *  - Twice-monthly and four-weekly schedules are recognised, chosen by the
 *    average period rather than by the first schedule that fits.
 *  - Weekly charges must keep a steady amount (a Saturday grocery shop is a
 *    habit, not a bill), while monthly bills that drift with the seasons
 *    (heating, electricity) are accepted when each bill is close to the last.
 *  - A price rise is measured between the last two runs of identical amounts,
 *    so an introductory price before them does not hide it.
 *  - Two charges must have the same amount, and a series of three whose amounts
 *    vary is accepted only for bills (utilities, rent, insurance, fees, taxes,
 *    income). Weekly charges may stray at most 25% from the typical amount.
 *    These rules came from the app's own sample data (seeds 1 to 30), where
 *    random purchases at a cinema or a hardware shop happened to fit a schedule.
 */
import type { Txn } from './types';
import { median, minMax } from './types';

export type Cadence = 'weekly' | 'biweekly' | 'semimonthly' | 'fourweekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export const CADENCES: { id: Cadence; days: number; tol: number; label: string; minCount: number; maxSkip: number }[] = [
  { id: 'weekly', days: 7, tol: 2.5, label: 'Weekly', minCount: 4, maxSkip: 3 },
  { id: 'biweekly', days: 14, tol: 3.5, label: 'Every 2 weeks', minCount: 3, maxSkip: 3 },
  { id: 'semimonthly', days: 15.22, tol: 3.5, label: 'Twice a month', minCount: 6, maxSkip: 3 },
  { id: 'fourweekly', days: 28, tol: 3, label: 'Every 4 weeks', minCount: 5, maxSkip: 3 },
  { id: 'monthly', days: 30.44, tol: 4.5, label: 'Monthly', minCount: 3, maxSkip: 3 },
  { id: 'quarterly', days: 91.31, tol: 10, label: 'Quarterly', minCount: 2, maxSkip: 2 },
  { id: 'semiannual', days: 182.62, tol: 15, label: 'Every 6 months', minCount: 2, maxSkip: 1 },
  { id: 'annual', days: 365.25, tol: 20, label: 'Yearly', minCount: 2, maxSkip: 1 },
];
type CadenceDef = (typeof CADENCES)[number];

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

interface Fit {
  c: CadenceDef;
  reg: number;
  /** Average days per period, counting missed charges. */
  period: number;
  /** Events used for timing (stray extras removed). */
  kept: Txn[];
}

/** Categories whose recurring charges are bills that may vary in amount from one to the next. */
const BILLS = new Set(['utilities', 'housing', 'insurance', 'income', 'fees', 'taxes']);

const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01, 0.005 * Math.max(a, b));

/** Find the schedule that explains the gaps between these charges, if any. */
function fitCadence(events: Txn[], fixedPrice: boolean): Fit | null {
  let best: Fit | null = null;
  let bestScore = -Infinity;
  for (const c of CADENCES) {
    // Drop stray extras: a charge far closer to the previous one than the schedule allows.
    const kept: Txn[] = [];
    for (const t of events) {
      const prev = kept[kept.length - 1];
      if (prev && t.date - prev.date < Math.max(1, 0.25 * c.days)) continue;
      kept.push(t);
    }
    // A schedule that has to ignore many charges to fit is the wrong schedule (a monthly plan read as yearly).
    if (kept.length < c.minCount || events.length - kept.length > Math.max(1, 0.25 * events.length)) continue;
    const gaps = kept.length - 1;
    const gap = (i: number) => kept[i + 1].date - kept[i].date;
    const fits = (g: number, k: number) => k <= c.maxSkip && Math.abs(g - k * c.days) <= c.tol * (k === 1 ? 1 : 1.5);
    const ks = Array.from({ length: gaps }, (_, i) => Math.max(1, Math.round(gap(i) / c.days)));
    const hit = ks.map((k, i) => fits(gap(i), k));
    // A charge that posted a few days late makes one gap long and the next short; their sum still fits.
    // Only for a fixed price: purchases of varying size at random intervals would pass too often.
    for (let i = 0; fixedPrice && i < gaps - 1; i++) {
      if (hit[i] && hit[i + 1]) continue;
      const g = gap(i) + gap(i + 1);
      const k = Math.max(2, Math.round(g / c.days));
      if (Math.min(gap(i), gap(i + 1)) >= 0.25 * c.days && fits(g, k) && k <= 2 * c.maxSkip) {
        hit[i] = hit[i + 1] = true;
        const k1 = Math.max(1, Math.round(gap(i) / c.days));
        ks[i] = Math.min(k1, k - 1);
        ks[i + 1] = k - ks[i];
      }
    }
    let hits = 0;
    let single = 0;
    let periods = 0;
    for (let i = 0; i < gaps; i++) {
      periods += ks[i];
      if (hit[i]) {
        hits++;
        if (ks[i] === 1) single++;
      }
    }
    const reg = hits / gaps;
    if (reg < 0.75 || single < 0.5 * gaps) continue;
    // The average period is measured over the whole run, so its error shrinks as the run grows:
    // a long fortnightly run cannot pass for a twice-monthly one.
    const period = (kept[kept.length - 1].date - kept[0].date) / periods;
    if (Math.abs(period - c.days) > Math.min(c.tol, (2 * c.tol) / periods + 0.25)) continue;
    // Close schedules (biweekly and twice-monthly, four-weekly and monthly) both fit
    // most series, so the average period over the whole run decides between them.
    const score = 0.25 * reg - Math.abs(period - c.days) / c.days;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = { c, reg, period, kept };
    }
  }
  return best;
}

/**
 * Decide whether a set of charges at one merchant is one recurring series.
 * Returns null when the timing or the amounts are not regular enough.
 */
function series(events: Txn[], all: Txn[], key: string, today: number): Recurring | null {
  const steady = events.slice(1).filter((t, k) => Math.abs(t.amount - events[k].amount) < 0.005).length;
  const fit = fitCadence(events, steady >= 0.7 * (events.length - 1));
  if (!fit) return null;
  const { c, reg, kept } = fit;
  const amounts = kept.map((t) => Math.abs(t.amount));

  // Price change: the last run of identical amounts against the run just before it.
  let priceChange: Recurring['priceChange'] = null;
  let stepAt = 0;
  let oneOff = false;
  let i = amounts.length - 1;
  while (i > 0 && same(amounts[i - 1], amounts[amounts.length - 1])) i--;
  if (i > 0) {
    let j = i - 1;
    while (j > 0 && same(amounts[j - 1], amounts[i - 1])) j--;
    if (i - j >= 2) {
      const from = amounts[i - 1];
      const to = amounts[i];
      // One last charge far from a steady price is a one-off (an error, an add-on), not a new price.
      oneOff = i === amounts.length - 1 && Math.abs(to / from - 1) > 0.5;
      if (!oneOff && to > from * 1.03 && to - from >= 0.5) priceChange = { from, to, date: kept[i].date, pct: to / from - 1 };
      stepAt = oneOff ? j : i;
    }
  }
  // Frequent schedules give more charges to judge the amounts by.
  const window = c.days < 20 ? 12 : 6;
  const recent = amounts.slice(Math.max(stepAt, amounts.length - window), oneOff ? -1 : undefined);
  const typical = median(recent);
  const spread = median(recent.map((a) => Math.abs(a - typical))) / typical;
  const maxDev = Math.max(...recent.map((a) => Math.abs(a - typical) / typical));
  const variable = spread > 0.02 || maxDev > 0.1;
  if (c.id === 'weekly') {
    // Weekly bills (a meal kit, a newspaper) cost the same each week; a weekly shop does not.
    if (spread > 0.1 || maxDev > 0.25) return null;
  } else if (spread > 0.25) {
    // Seasonal bills (heating, electricity) drift slowly: each bill is close to the one before even
    // though the year's range is wide. Purchases that merely vary jump around instead, so their
    // bill-to-bill change is as large as their overall spread.
    const logs = amounts.map((a) => Math.log(a));
    const mid = median(logs);
    const logSpread = median(logs.map((x) => Math.abs(x - mid)));
    const step = median(logs.slice(1).map((x, k) => Math.abs(x - logs[k])));
    const seasonal = c.days >= 28 && c.days <= 100 && reg >= 0.85 && amounts.length >= 6 && step <= 0.35 && step <= 0.8 * logSpread;
    if (!seasonal) return null;
  }
  // A cadence inferred from only two charges needs the same amount both times to be believable.
  if (kept.length < 3 && !same(amounts[0], amounts[1])) return null;
  // Three charges of varying size at a shop, a cinema or a pharmacy line up with some schedule
  // by chance quite often. With so few charges, a varying amount is believed only for bills.
  if (kept.length < 4 && variable && !BILLS.has(mode(kept.map((t) => t.category)))) return null;

  const last = kept[kept.length - 1];
  const since = today - last.date;
  const p = c.days;
  const status: Recurring['status'] = since <= p + c.tol * 2 ? 'active' : since <= p * 2 + c.tol ? 'overdue' : 'stopped';
  const direction = key.endsWith('|in') ? 'in' : 'out';
  const category = mode(kept.map((t) => t.category));
  const subscription =
    direction === 'out' && !variable && (category === 'subscriptions' || ((category === 'health' || category === 'entertainment') && p >= 28) || /coursera|udemy|masterclass|skillshare/i.test(last.merchant));
  const amount = variable || oneOff ? typical : Math.abs(last.amount);
  return {
    merchant: last.merchant,
    category,
    cadence: c.id,
    cadenceLabel: c.label,
    periodDays: p,
    direction,
    count: kept.length,
    amount,
    lastAmount: Math.abs(last.amount),
    lastDate: last.date,
    nextDate: Math.round(last.date + p),
    annualCost: amount * (365.25 / p),
    regularity: reg,
    variable,
    status,
    priceChange,
    txnIds: all.map((t) => t.id),
    subscription,
  };
}

/** Group charges of one merchant into price tiers: identical amounts, to the cent (a plan's price is exact; a busy shop's totals rarely repeat). */
function tiers(events: Txn[]): Txn[][] {
  const byAmount = [...events].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
  const out: Txn[][] = [];
  for (const t of byAmount) {
    const g = out[out.length - 1];
    if (g && Math.abs(Math.abs(g[g.length - 1].amount) - Math.abs(t.amount)) < 0.005) g.push(t);
    else out.push([t]);
  }
  return out.map((g) => g.sort((a, b) => a.date - b.date));
}

const overlaps = (a: Txn[], b: Txn[]) => a[0].date < b[b.length - 1].date && b[0].date < a[a.length - 1].date;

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
    // Collapse same-day charges of the same amount (a split or doubled payment) into one event.
    const events: Txn[] = [];
    for (const t of list) {
      const prev = events[events.length - 1];
      if (prev && prev.date === t.date && same(prev.amount, t.amount)) continue;
      events.push(t);
    }
    if (events.length < 2) continue;

    // Several plans billed side by side show up as price tiers that overlap in time.
    const ts = tiers(events).filter((g) => g.length >= 2);
    const concurrent = ts.some((a, i) => ts.some((b, j) => j > i && overlaps(a, b) && Math.min(a.length, b.length) >= 3));
    const whole = concurrent ? null : series(events, list, key, today);
    if (whole) {
      out.push(whole);
      continue;
    }

    // Tier by tier. Tiers that follow one another (a price change) are joined into one chain first.
    const chains: Txn[][] = [];
    for (const g of [...ts].sort((a, b) => a[0].date - b[0].date)) {
      const gap = median(g.slice(1).map((t, k) => t.date - g[k].date)) || 31;
      const prev = chains.find((ch) => {
        const end = ch[ch.length - 1];
        const ratio = Math.abs(g[0].amount) / Math.abs(end.amount);
        return g[0].date > end.date && g[0].date - end.date <= 2.5 * gap && ratio > 0.6 && ratio < 1.6;
      });
      if (prev) prev.push(...g);
      else chains.push([...g]);
    }
    const used = new Set<string>();
    for (const ch of chains) {
      // Two equal amounts at a busy shop are a coincidence, so a tier needs three charges.
      const s = ch.length >= 3 ? series(ch, ch, key, today) : null;
      if (!s) continue;
      out.push(s);
      for (const t of ch) used.add(t.id);
    }
    // What is left (a bill with a varying amount next to fixed plans, say) gets one more try.
    const rest = events.filter((t) => !used.has(t.id));
    if (used.size || concurrent) {
      const s = rest.length >= 3 ? series(rest, list.filter((t) => !used.has(t.id)), key, today) : null;
      if (s) out.push(s);
    }
  }
  return out.sort((a, b) => b.annualCost - a.annualCost);
}

function mode(xs: string[]): string {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
