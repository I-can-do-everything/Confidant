/**
 * Unusual-activity detection. Each detector is simple and explainable:
 *  - Robust z-score (median/MAD) of a charge within its category
 *  - Charge far above what you usually pay that merchant
 *  - Possible duplicate charge (same merchant + amount within 2 days)
 *  - Large first-time charge at a new merchant
 *  - Bank fees (overdraft, foreign transaction, late, interest)
 *
 * Version 2 (measured in docs/EVALUATION.md, "Recurring payments and alerts"):
 *  - A charge that is a regular instalment of a recurring bill (a car loan
 *    filed under transport, the first premium of a new insurance policy) is not
 *    "unusual", so the amount and new-merchant rules skip it.
 *  - "Higher than usual" scales with how much a merchant's charges already vary:
 *    2.5 times the usual at a fixed-price merchant, far more at a shop whose
 *    baskets range from a few dollars to a few hundred.
 *  - Two identical charges are not a likely duplicate when that exact amount is
 *    what you always pay there (the same coffee every morning).
 *  - A fee alert needs a fee word in the description, not only the category,
 *    so a mis-filed membership does not raise one.
 */
import { CATEGORY_MAP, isSpending } from './categories';
import type { Recurring } from './recurring';
import type { Txn } from './types';
import { median, quantile } from './types';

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

/**
 * "Higher than usual" fires above exp(z x spread) times the usual charge, and at least 2.5 times it.
 * The spread is shrunk towards `prior` (a typical shop's spread of log amounts) with the weight of
 * `priorN` charges, so a merchant with a short history is not judged on a lucky streak.
 * Chosen on the development ledgers of the detection benchmark (scripts/eval/detection).
 */
export const SPIKE = { z: 3.5, prior: 0.7, priorN: 8 };
/** A first charge from a merchant is mentioned from max(floor, quantile q of all spending) upwards. */
export const NEW_MERCHANT = { floor: 200, q: 0.95 };

/** How amounts are written in alert text; the app passes its display-currency formatter. */
export type MoneyFormat = (x: number) => string;
const usd: MoneyFormat = (x) => '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Charges that are ordinary instalments of a recurring series: a repeated fixed price, or within the usual range of a varying bill. */
function routineIds(txns: Txn[], recurring: Recurring[]): Set<string> {
  const byId = new Map(txns.map((t) => [t.id, t]));
  const out = new Set<string>();
  for (const r of recurring) {
    const xs = r.txnIds.map((id) => byId.get(id)).filter((t): t is Txn => !!t);
    const amounts = xs.map((t) => Math.abs(t.amount));
    const cap = 1.5 * quantile(amounts, 0.9);
    const seen = new Map<number, number>();
    for (const a of amounts) seen.set(Math.round(a * 100), (seen.get(Math.round(a * 100)) ?? 0) + 1);
    for (const t of xs) {
      const a = Math.abs(t.amount);
      if (r.variable ? a <= cap : (seen.get(Math.round(a * 100)) ?? 0) >= 2) out.add(t.id);
    }
  }
  return out;
}

/** Words that a fee or interest line carries, whatever category it was filed under. */
const FEE_WORDS = /\b(fees?|charges?|interest|overdraft|nsf|penalty|commission|maintenance|service charge|returned item|finance charge)\b/i;

export function detectAnomalies(txns: Txn[], recurring: Recurring[] = [], format: MoneyFormat = usd): Anomaly[] {
  const fmt = (x: number) => format(Math.abs(x));
  const out: Anomaly[] = [];
  const sorted = [...txns].sort((a, b) => a.date - b.date);
  const spend = sorted.filter((t) => isSpending(t.category, t.amount));
  // Money sent to a payee never paid before is worth a look even when it was filed as a transfer,
  // unless the line itself says it moves money between your own accounts or pays a card.
  const OWN = /\b(transfer|xfer|trnsfr|autopay|payment thank you|card payment|standing order|to sav|to chk|savings|checking)\b/i;
  const outgoing = sorted.filter((t) => t.amount < 0 && (isSpending(t.category, t.amount) || (CATEGORY_MAP[t.category]?.transfer && !OWN.test(t.description))));
  // Charges of weekly series can legitimately land two days apart when one posts late.
  const weeklyIds = new Set(recurring.filter((r) => r.status !== 'stopped' && r.periodDays < 10).flatMap((r) => r.txnIds));
  const routine = routineIds(sorted, recurring);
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
      if (routine.has(t.id)) continue;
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
  // Two histories per merchant: every charge, and only the ones outside its regular plans. A shop that
  // also bills a plan (a Kindle plan among Amazon orders) is judged by its orders when there are enough.
  const history = new Map<string, number[]>();
  const loose = new Map<string, number[]>();
  const p95 = quantile(spend.map((t) => Math.abs(t.amount)), NEW_MERCHANT.q);
  for (const t of outgoing) {
    const all = history.get(t.merchant) ?? [];
    const own = loose.get(t.merchant) ?? [];
    const prev = own.length >= 3 ? own : all;
    const x = Math.abs(t.amount);
    if (routine.has(t.id)) {
      // a regular instalment: part of the history, never an alert
    } else if (prev.length >= 3 && isSpending(t.category, t.amount)) {
      const recent = prev.length > WINDOW ? prev.slice(-WINDOW) : prev;
      const m = median(recent);
      // How much this merchant's charges usually vary (log scale), shrunk towards a typical
      // shop's spread while there are only a few charges to go on.
      const logs = recent.map((v) => Math.log(v));
      const lm = median(logs);
      const s = 1.4826 * median(logs.map((v) => Math.abs(v - lm)));
      const spread = (recent.length * s + SPIKE.priorN * SPIKE.prior) / (recent.length + SPIKE.priorN);
      const times = Math.max(2.5, Math.exp(SPIKE.z * spread));
      if (x > m * times && x - m > 25) {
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
    } else if (prev.length === 0 && x >= Math.max(NEW_MERCHANT.floor, p95) && t.date > (sorted[0]?.date ?? 0) + 30) {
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
    all.push(x);
    history.set(t.merchant, all);
    if (!routine.has(t.id)) {
      own.push(x);
      loose.set(t.merchant, own);
    }
  }

  // 4. duplicates. A "habitual" amount is one paid at this merchant at least three more times in the
  // whole history, besides the pair itself (the history is all there, so early pairs count too).
  const paid = new Map<string, number>();
  const priceKey = (t: Txn) => `${t.merchant}|${Math.round(t.amount * 100)}`;
  for (const t of spend) paid.set(priceKey(t), (paid.get(priceKey(t)) ?? 0) + 1);
  const habitual = new Set(spend.filter((t) => (paid.get(priceKey(t)) ?? 0) >= 5).map((t) => t.id));
  for (let i = 0; i < spend.length; i++) {
    for (let j = i + 1; j < spend.length && spend[j].date - spend[i].date <= 2; j++) {
      const a = spend[i];
      const b = spend[j];
      const usual = habitual.has(a.id);
      // The price you always pay, again on another day or twice in a day for a small sum, is a second visit.
      if (a.merchant === b.merchant && a.amount === b.amount && Math.abs(a.amount) >= 5 && !(weeklyIds.has(a.id) && a.date !== b.date) && !(usual && (a.date !== b.date || Math.abs(a.amount) < 20))) {
        push({
          kind: 'duplicate',
          txnId: b.id,
          date: b.date,
          merchant: b.merchant,
          amount: b.amount,
          // a larger usual price twice in a day is worth a look, but is often a second purchase
          severity: usual ? 'low' : Math.abs(b.amount) >= 50 ? 'high' : 'medium',
          title: `Charged ${fmt(b.amount)} twice by ${b.merchant}`,
          detail: `Identical charges ${b.date === a.date ? 'on the same day' : `${b.date - a.date} day${b.date - a.date === 1 ? '' : 's'} apart`}. If you only bought once, dispute the second charge.`,
        });
      }
    }
  }

  // 5. fees
  for (const t of sorted) {
    if (t.amount < 0 && ((t.category === 'fees' && FEE_WORDS.test(t.description)) || /\b(overdraft|nsf|late fee|foreign (transaction|txn)|fx fee|returned item)\b/i.test(t.description))) {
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
