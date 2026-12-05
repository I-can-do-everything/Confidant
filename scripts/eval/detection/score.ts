/**
 * Scores one detector pair (recurring + alerts) on generated ledgers.
 *
 * Recurring: a detected item is right when at least half of its lines belong to
 * one true series and it covers at least half of that series' lines. A second
 * item that matches an already matched series counts as wrong (the person sees
 * the same bill twice). Recall counts the true series that a detector could
 * possibly find: those with enough lines for their schedule and without wildly
 * varying amounts (card payments are optional: finding them is neither credit
 * nor a mistake).
 *
 * Alerts: an alert is right when the line it points at is a planted problem;
 * a price-increase alert is right when its series really rose in price within
 * ten days of the date it gives. Alerts on legitimate large one-offs and on
 * trial conversions are "neutral": counted as false alarms in the strict
 * precision and left out of the lenient one.
 */
import { Categorizer } from '../../../src/core/classifier';
import { buildTxns } from '../../../src/core/pipeline';
import type { Txn } from '../../../src/core/types';
import { MIN_EVENTS, TRUTH_CADENCES, generateLedger, type Ledger, type TruthAnomaly, type TruthCadence } from './generate';

export interface RecurringLike {
  merchant: string;
  cadence: string;
  amount: number;
  status: string;
  priceChange: { date: number } | null;
  txnIds: string[];
}
export interface AnomalyLike {
  kind: string;
  txnId: string;
  date: number;
  severity: 'high' | 'medium' | 'low';
}
export interface Detectors {
  name: string;
  recurring: (txns: Txn[], asOf?: number) => RecurringLike[];
  anomalies: (txns: Txn[], recurring: never[]) => AnomalyLike[];
}

/** Raw counts for one ledger; everything else is derived from sums of these. */
export interface Counts {
  seeds: number;
  years: number;
  detected: number;
  correct: number;
  eligible: number;
  found: number;
  cadenceRight: number;
  amountRight: number;
  statusRight: number;
  merged: number;
  byTruthCadence: Record<string, { eligible: number; found: number; cadenceRight: number }>;
  byDetectedCadence: Record<string, { detected: number; correct: number }>;
  priceTruth: number;
  priceFound: number;
  priceFlagged: number;
  priceFlaggedRight: number;
  alerts: Record<string, { n: number; right: number; neutral: number; shown: number; shownRight: number; shownNeutral: number }>;
  planted: Record<string, { n: number; caught: number; caughtShown: number }>;
}

const empty = (): Counts => ({
  seeds: 0,
  years: 0,
  detected: 0,
  correct: 0,
  eligible: 0,
  found: 0,
  cadenceRight: 0,
  amountRight: 0,
  statusRight: 0,
  merged: 0,
  byTruthCadence: Object.fromEntries(TRUTH_CADENCES.map((c) => [c, { eligible: 0, found: 0, cadenceRight: 0 }])),
  byDetectedCadence: {},
  priceTruth: 0,
  priceFound: 0,
  priceFlagged: 0,
  priceFlaggedRight: 0,
  alerts: {},
  planted: {},
});

let model: Categorizer | null = null;
export function ledgerTxns(l: Ledger): Txn[] {
  model ??= new Categorizer();
  return buildTxns(
    l.rows.map((x) => ({ date: x.date, description: x.description, amount: x.amount })),
    model,
  );
}

export function scoreLedger(l: Ledger, d: Detectors, txns = ledgerTxns(l)): Counts {
  const c = empty();
  c.seeds = 1;
  const end = Math.max(...txns.map((t) => t.date));
  c.years = (end - Math.min(...txns.map((t) => t.date)) + 1) / 365.25;
  const rowOf = new Map(txns.map((t, i) => [t.id, l.rows[i]]));
  const idsOf = new Map<string, Set<string>>();
  txns.forEach((t, i) => {
    const s = l.rows[i].series;
    if (!s) return;
    let g = idsOf.get(s);
    if (!g) idsOf.set(s, (g = new Set()));
    g.add(t.id);
  });
  const truth = new Map(l.series.map((s) => [s.id, s]));
  // Two charges of different amounts cannot be told apart from two ordinary purchases, so a
  // series with varying amounts (or an introductory price) needs at least three.
  const eligible = (id: string) => {
    const s = truth.get(id)!;
    const amounts = new Set(l.rows.filter((x) => x.series === id).map((x) => x.amount));
    return !s.optional && idsOf.get(id)!.size >= Math.max(MIN_EVENTS[s.cadence], amounts.size > 1 ? 3 : 0);
  };

  const recurring = d.recurring(txns, end);
  const matched = new Map<string, RecurringLike>();
  for (const r of recurring) {
    c.detected++;
    const dc = (c.byDetectedCadence[r.cadence] ??= { detected: 0, correct: 0 });
    dc.detected++;
    const counts = new Map<string, number>();
    for (const id of r.txnIds) {
      const s = rowOf.get(id)?.series;
      if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    if ([...counts.values()].filter((n) => n >= 2).length >= 2) c.merged++;
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!best) continue;
    const [sid, overlap] = best;
    if (overlap < 0.5 * r.txnIds.length || overlap < 0.5 * idsOf.get(sid)!.size || matched.has(sid)) continue;
    matched.set(sid, r);
    c.correct++;
    dc.correct++;
  }

  for (const s of l.series) {
    if (!eligible(s.id)) continue;
    c.eligible++;
    const bt = c.byTruthCadence[s.cadence];
    bt.eligible++;
    const r = matched.get(s.id);
    if (r) {
      c.found++;
      bt.found++;
      if (r.cadence === s.cadence) {
        c.cadenceRight++;
        bt.cadenceRight++;
      }
      if (Math.abs(r.amount - s.amount) <= (s.variable ? 0.15 : 0.02) * s.amount) c.amountRight++;
      if ((r.status === 'stopped') === s.stopped) c.statusRight++;
    }
    // the most recent step of a series that is still running, when it was a rise
    const inc = s.lastStepIsIncrease ? s.increases[s.increases.length - 1] : undefined;
    if (inc && !s.stopped) {
      c.priceTruth++;
      if (r?.priceChange && Math.abs(r.priceChange.date - inc.date) <= 10) c.priceFound++;
    }
  }
  for (const [sid, r] of matched) {
    if (!r.priceChange) continue;
    c.priceFlagged++;
    const s = truth.get(sid)!;
    if (s.increases.some((x) => Math.abs(x.date - r.priceChange!.date) <= 10)) c.priceFlaggedRight++;
  }
  for (const r of recurring) if (r.priceChange && ![...matched.values()].includes(r)) c.priceFlagged++;

  // ---- alerts
  const alerts = d.anomalies(txns, recurring as never[]);
  const caught = new Map<string, { any: boolean; shown: boolean }>();
  for (const a of alerts) {
    const k = (c.alerts[a.kind] ??= { n: 0, right: 0, neutral: 0, shown: 0, shownRight: 0, shownNeutral: 0 });
    const shown = a.severity !== 'low';
    k.n++;
    if (shown) k.shown++;
    const row = rowOf.get(a.txnId);
    let right = false;
    let neutral = false;
    if (a.kind === 'price-increase') {
      const s = row?.series ? truth.get(row.series) : undefined;
      right = !!s && s.increases.some((x) => Math.abs(x.date - a.date) <= 10);
      neutral = !right && !!row?.series && l.rows.some((x) => x.series === row.series && x.neutral && Math.abs(x.date - a.date) <= 40);
      if (right) {
        const key = `price:${row!.series}`;
        const was = caught.get(key) ?? { any: false, shown: false };
        caught.set(key, { any: true, shown: was.shown || shown });
      }
    } else {
      right = !!row?.anomaly;
      neutral = !right && !!row?.neutral;
      if (right) {
        const was = caught.get(a.txnId) ?? { any: false, shown: false };
        caught.set(a.txnId, { any: true, shown: was.shown || shown });
      }
    }
    if (right) {
      k.right++;
      if (shown) k.shownRight++;
    } else if (neutral) {
      k.neutral++;
      if (shown) k.shownNeutral++;
    }
  }
  txns.forEach((t, i) => {
    const kind = l.rows[i].anomaly as TruthAnomaly | undefined;
    if (!kind) return;
    const p = (c.planted[kind] ??= { n: 0, caught: 0, caughtShown: 0 });
    p.n++;
    const got = caught.get(t.id);
    if (got?.any) p.caught++;
    if (got?.shown) p.caughtShown++;
  });
  for (const s of l.series) {
    const inc = s.lastStepIsIncrease ? s.increases[s.increases.length - 1] : undefined;
    if (!inc || s.stopped || !eligible(s.id)) continue;
    const p = (c.planted['price-increase'] ??= { n: 0, caught: 0, caughtShown: 0 });
    p.n++;
    const got = caught.get(`price:${s.id}`);
    if (got?.any) p.caught++;
    if (got?.shown) p.caughtShown++;
  }
  return c;
}

export function addCounts(a: Counts, b: Counts): Counts {
  return accumulate(structuredClone(a), b);
}

/** Adds b into out and returns out. */
function accumulate(out: Counts, b: Counts): Counts {
  for (const k of ['seeds', 'years', 'detected', 'correct', 'eligible', 'found', 'cadenceRight', 'amountRight', 'statusRight', 'merged', 'priceTruth', 'priceFound', 'priceFlagged', 'priceFlaggedRight'] as const) out[k] += b[k];
  for (const [k, v] of Object.entries(b.byTruthCadence)) for (const f of ['eligible', 'found', 'cadenceRight'] as const) out.byTruthCadence[k][f] += v[f];
  for (const [k, v] of Object.entries(b.byDetectedCadence)) {
    const o = (out.byDetectedCadence[k] ??= { detected: 0, correct: 0 });
    o.detected += v.detected;
    o.correct += v.correct;
  }
  for (const [k, v] of Object.entries(b.alerts)) {
    const o = (out.alerts[k] ??= { n: 0, right: 0, neutral: 0, shown: 0, shownRight: 0, shownNeutral: 0 });
    for (const f of Object.keys(v) as (keyof typeof v)[]) o[f] += v[f];
  }
  for (const [k, v] of Object.entries(b.planted)) {
    const o = (out.planted[k] ??= { n: 0, caught: 0, caughtShown: 0 });
    o.n += v.n;
    o.caught += v.caught;
    o.caughtShown += v.caughtShown;
  }
  return out;
}

export const sumCounts = (xs: Counts[]) => xs.reduce(accumulate, empty());

const ratio = (a: number, b: number) => (b ? a / b : NaN);

/** Headline numbers from summed counts. */
export function headline(c: Counts) {
  const al = Object.values(c.alerts).reduce((s, v) => ({ n: s.n + v.n, right: s.right + v.right, neutral: s.neutral + v.neutral, shown: s.shown + v.shown, shownRight: s.shownRight + v.shownRight, shownNeutral: s.shownNeutral + v.shownNeutral }), { n: 0, right: 0, neutral: 0, shown: 0, shownRight: 0, shownNeutral: 0 });
  const pl = Object.values(c.planted).reduce((s, v) => ({ n: s.n + v.n, caught: s.caught + v.caught, caughtShown: s.caughtShown + v.caughtShown }), { n: 0, caught: 0, caughtShown: 0 });
  const rp = ratio(c.correct, c.detected);
  const rr = ratio(c.found, c.eligible);
  return {
    recurringPrecision: rp,
    recurringRecall: rr,
    recurringF1: (2 * rp * rr) / (rp + rr),
    cadenceAccuracy: ratio(c.cadenceRight, c.found),
    amountAccuracy: ratio(c.amountRight, c.found),
    statusAccuracy: ratio(c.statusRight, c.found),
    mergedItems: c.merged,
    priceChangePrecision: ratio(c.priceFlaggedRight, c.priceFlagged),
    priceChangeRecall: ratio(c.priceFound, c.priceTruth),
    alertPrecision: ratio(al.right, al.n),
    alertPrecisionLenient: ratio(al.right, al.n - al.neutral),
    alertRecall: ratio(pl.caught, pl.n),
    shownPrecision: ratio(al.shownRight, al.shown),
    shownPrecisionLenient: ratio(al.shownRight, al.shown - al.shownNeutral),
    shownRecall: ratio(pl.caughtShown, pl.n),
    falseAlarmsPerYear: (al.n - al.right - al.neutral) / c.years,
    shownFalseAlarmsPerYear: (al.shown - al.shownRight - al.shownNeutral) / c.years,
  };
}

export type Headline = ReturnType<typeof headline>;

/** 95% percentile intervals of the headline numbers from resampling whole ledgers. */
export function bootstrap(per: Counts[], reps = 1000, seed = 1): Record<keyof Headline, [number, number]> {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const draws: Headline[] = [];
  for (let i = 0; i < reps; i++) {
    const s = empty();
    for (let j = 0; j < per.length; j++) accumulate(s, per[Math.floor(rnd() * per.length)]);
    draws.push(headline(s));
  }
  const out = {} as Record<keyof Headline, [number, number]>;
  for (const key of Object.keys(draws[0]) as (keyof Headline)[]) {
    const vals = draws.map((d) => d[key]).filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
    out[key] = vals.length ? [vals[Math.floor(vals.length * 0.025)], vals[Math.ceil(vals.length * 0.975) - 1]] : [NaN, NaN];
  }
  return out;
}

export function runSeeds(seeds: number[], ds: Detectors[]): Map<string, Counts[]> {
  const out = new Map<string, Counts[]>(ds.map((d) => [d.name, []]));
  for (const seed of seeds) {
    const l = generateLedger(seed);
    const txns = ledgerTxns(l);
    for (const d of ds) out.get(d.name)!.push(scoreLedger(l, d, txns));
  }
  return out;
}

export type { TruthCadence };
