export interface Txn {
  id: string;
  date: number; // days since epoch
  description: string;
  amount: number; // negative = money out
  merchant: string;
  category: string;
  confidence: number;
  source: 'rule' | 'model' | 'user';
  account?: string;
  /** ISO 4217 code of `amount`. Stored transactions keep the currency they were imported in. */
  currency?: string;
  /**
   * True when the file did not state a currency and none was chosen, so `currency` is the
   * display currency of the time, assumed. The app offers to relabel such transactions when
   * the display currency changes and no rate links the two.
   */
  ccyAssumed?: boolean;
  /**
   * Set only on the converted copies the app analyzes and shows (never stored): the amount
   * and currency as imported, when `amount` was converted into the display currency.
   */
  orig?: { amount: number; currency: string };
}

export const DAY_MS = 86_400_000;

/**
 * Longest description kept from an imported row. Real bank lines are well under
 * this; the cap keeps a hostile or broken file from making every later text step slow.
 */
export const MAX_DESCRIPTION = 256;

/** Smallest and largest values in a list without spreading it into arguments (which overflows the stack past ~120k items). */
export function minMax(xs: Iterable<number>): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const x of xs) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return { min, max };
}
export const dayISO = (d: number) => new Date(d * DAY_MS).toISOString().slice(0, 10);
export const monthKey = (d: number) => dayISO(d).slice(0, 7);
export const isoToDay = (s: string) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY_MS);

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Stable short id from the transaction's content (duplicates get an occurrence suffix). */
export function txnId(date: number, description: string, amount: number, occurrence: number): string {
  let h = 2166136261;
  const s = `${date}|${description}|${amount}|${occurrence}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
