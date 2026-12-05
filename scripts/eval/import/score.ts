/**
 * Scores an importer on the statement corpus: a file counts as read correctly
 * only when, with the mapping the importer guessed and nothing changed by hand,
 * every transaction comes out with the right date, the right signed amount and
 * a description that contains the payee, no extra rows appear, and the currency
 * is right whenever the file states it.
 */
import type { Layout, Truth } from './layouts';

export interface Imported {
  date: number;
  description: string;
  amount: number;
  currency?: string;
}
export type Importer = (text: string) => { txns: Imported[]; currency?: string };

export interface FileScore {
  id: string;
  bank: string;
  country: string;
  ok: boolean;
  /** Read correctly apart from the currency, for a fair comparison with an importer that has no notion of currency. */
  okApartFromCurrency: boolean;
  rows: number;
  found: number;
  dates: number;
  amounts: number;
  descriptions: number;
  currency: boolean | null;
  problem: string;
}

const norm = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();

export function scoreFile(l: Layout, text: string, truth: Truth[], importer: Importer): FileScore {
  const base = { id: l.id, bank: l.bank, country: l.country, rows: truth.length };
  let out: { txns: Imported[]; currency?: string };
  try {
    out = importer(text);
  } catch (e) {
    return { ...base, ok: false, okApartFromCurrency: false, found: 0, dates: 0, amounts: 0, descriptions: 0, currency: l.statesCurrency ? false : null, problem: `refused: ${(e as Error).message}` };
  }
  const got = [...out.txns].sort((a, b) => a.date - b.date || a.amount - b.amount);
  const want = [...truth].sort((a, b) => a.date - b.date || a.amount - b.amount);
  // Pair rows in order; with a wrong date format the dates differ but the pairing still shows it.
  let dates = 0;
  let amounts = 0;
  let descriptions = 0;
  const n = Math.min(got.length, want.length);
  for (let i = 0; i < n; i++) {
    if (got[i].date === want[i].date) dates++;
    if (Math.abs(got[i].amount - want[i].amount) < 0.005) amounts++;
    if (norm(got[i].description).includes(norm(want[i].description))) descriptions++;
  }
  const curr = out.txns[0]?.currency ?? out.currency;
  const currency = l.statesCurrency ? curr === l.currency : null;
  const problems: string[] = [];
  if (got.length !== want.length) problems.push(`${got.length} rows instead of ${want.length}`);
  if (dates < want.length) problems.push(`${want.length - dates} wrong dates`);
  if (amounts < want.length) problems.push(`${want.length - amounts} wrong amounts`);
  if (descriptions < want.length) problems.push(`${want.length - descriptions} descriptions without the payee`);
  const okApartFromCurrency = problems.length === 0;
  if (currency === false) problems.push(`currency ${curr ?? 'not found'} instead of ${l.currency}`);
  return { ...base, ok: problems.length === 0, okApartFromCurrency, found: got.length, dates, amounts, descriptions, currency, problem: problems.join('; ') };
}
