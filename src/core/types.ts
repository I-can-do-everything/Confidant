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
}

export const DAY_MS = 86_400_000;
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
