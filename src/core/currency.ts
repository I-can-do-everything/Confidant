/**
 * Currencies: recognising them in statement files, and converting between them
 * with rates the person types in or loads from a file. Nothing here fetches
 * anything: Confidant makes no network calls with your data, and exchange rates
 * are no exception.
 */

/** ISO 4217 codes Confidant recognises in files and offers in menus (common first). */
export const CURRENCY_CODES = [
  'USD', 'EUR', 'GBP', 'INR', 'PKR', 'AUD', 'CAD', 'NZD', 'CHF', 'JPY', 'SGD', 'HKD', 'CNY', 'ZAR', 'BRL', 'MXN',
  'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP', 'NGN',
  'KES', 'BDT', 'LKR', 'NPR', 'IDR', 'MYR', 'THB', 'PHP', 'VND', 'KRW', 'TWD', 'ILS', 'ARS', 'CLP', 'COP', 'PEN',
] as const;
const KNOWN = new Set<string>(CURRENCY_CODES);
export const isCurrencyCode = (x: unknown): x is string => typeof x === 'string' && KNOWN.has(x);

/** Symbols that name one currency without doubt. A bare "$" or "Rs" does not, so it is not here. */
const SYMBOLS: [RegExp, string][] = [
  [/€/, 'EUR'],
  [/£/, 'GBP'],
  [/₹/, 'INR'],
  [/₨|\bPKR\b/, 'PKR'],
  [/A\$|AU\$/, 'AUD'],
  [/C\$|CA\$|CAD\$/, 'CAD'],
  [/NZ\$/, 'NZD'],
  [/US\$|USD\$/, 'USD'],
  [/¥/, 'JPY'],
  [/₺/, 'TRY'],
  [/zł/, 'PLN'],
];

/** The currency a piece of text names: an ISO code in brackets or on its own, or an unambiguous symbol. */
export function currencyIn(text: string): string | undefined {
  const t = text.slice(0, 200);
  for (const m of t.matchAll(/(?:^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/g)) if (KNOWN.has(m[1])) return m[1];
  for (const [re, code] of SYMBOLS) if (re.test(t)) return code;
  return undefined;
}

// ---------------------------------------------------------------------------
// Conversion

/**
 * Exchange rates against one base currency: `rates[code]` is how many units of
 * `base` one unit of `code` is worth. The base itself is always 1 and need not be listed.
 */
export interface FxTable {
  base: string;
  rates: Record<string, number>;
  /** When the rates were typed or loaded (ISO date), shown so stale rates are noticed. */
  asOf?: string;
  /** Where they came from: "typed" or the name of the file. */
  source?: string;
}

export const EMPTY_FX: FxTable = { base: 'USD', rates: {} };

const valueIn = (fx: FxTable, code: string): number | null => (code === fx.base ? 1 : fx.rates[code] > 0 ? fx.rates[code] : null);

/** Units of `to` per unit of `from`, or null when the table cannot link them. */
export function rate(fx: FxTable, from: string, to: string): number | null {
  if (from === to) return 1;
  const a = valueIn(fx, from);
  const b = valueIn(fx, to);
  return a !== null && b !== null ? a / b : null;
}

/**
 * Record "1 `code` = `x` `display`", or clear that rate when `x` is null. The table keeps its
 * base when it can, so rates typed for one display currency still work after switching to
 * another. When neither currency is in the table yet, the new rate cannot be linked to the
 * old ones, so the table starts again from the display currency.
 */
export function setRate(fx: FxTable, code: string, display: string, x: number | null): FxTable {
  if (code === display) return fx;
  const stamp = { source: 'typed', asOf: today() };
  if (x === null || !(x > 0) || !Number.isFinite(x)) {
    const rates = { ...fx.rates };
    delete rates[code === fx.base ? display : code];
    return { ...fx, rates, ...stamp };
  }
  const d = valueIn(fx, display);
  const c = valueIn(fx, code);
  if (d !== null && code !== fx.base) return { ...fx, rates: { ...fx.rates, [code]: x * d }, ...stamp };
  if (d !== null) {
    // `code` is the base, fixed at 1: express the table against the display currency instead.
    const re = rebase(fx, display);
    return { ...re, rates: { ...re.rates, [code]: x }, ...stamp };
  }
  if (c !== null) return { ...fx, rates: { ...fx.rates, [display]: c / x }, ...stamp };
  return { base: display, rates: { [code]: x }, ...stamp };
}

/** The same table expressed against another base, when the table knows that currency. */
export function rebase(fx: FxTable, base: string): FxTable {
  const b = valueIn(fx, base);
  if (b === null) return fx;
  const rates: Record<string, number> = {};
  for (const code of new Set([fx.base, ...Object.keys(fx.rates)])) {
    const v = valueIn(fx, code);
    if (v !== null && code !== base) rates[code] = v / b;
  }
  return { ...fx, base, rates };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Read exchange rates from a file the person downloaded or wrote themselves.
 * Understood formats:
 *  - the European Central Bank's daily reference rates, as XML (eurofxref-daily.xml)
 *    or as CSV (eurofxref.csv: "Date, USD, JPY, ..." and one row of values), all per euro;
 *  - JSON with a base and a rates object ({"base":"EUR","rates":{"USD":1.08}}), the shape
 *    many free rate services return, optionally with "date";
 *  - a CSV or text list of "CODE,rate" lines against a base named on a "base,CODE" line
 *    (or in a "currency,rate per USD" header), or "FROM,TO,rate" lines.
 * Rates are always "units of the quote currency per one base unit" in these sources,
 * so they are inverted into this table's "base units per one unit of the code".
 */
export function parseRatesFile(text: string, fallbackBase: string): { fx: FxTable; count: number } {
  const t = text.replace(/^﻿/, '').slice(0, 2_000_000);
  let base = fallbackBase;
  let date: string | undefined;
  const perBase: Record<string, number> = {};
  const add = (code: string, v: number) => {
    const c = code.trim().toUpperCase();
    if (isCurrencyCode(c) && Number.isFinite(v) && v > 0 && v < 1e9) perBase[c] = v;
  };

  if (/<Cube\b/i.test(t)) {
    base = 'EUR';
    date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(t)?.[1];
    for (const m of t.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) add(m[1], Number(m[2]));
  } else if (/^\s*[{[]/.test(t)) {
    let j: unknown;
    try {
      j = JSON.parse(t);
    } catch {
      throw new Error('This file starts like JSON but could not be read as JSON.');
    }
    const o = (Array.isArray(j) ? j[0] : j) as Record<string, unknown> | undefined;
    const b = o && (o.base ?? o.base_code ?? o.source);
    if (typeof b === 'string' && isCurrencyCode(b.toUpperCase())) base = b.toUpperCase();
    if (o && typeof o.date === 'string') date = o.date.slice(0, 10);
    const r = o && (o.rates ?? o.conversion_rates ?? o.quotes);
    if (r && typeof r === 'object') for (const [k, v] of Object.entries(r as Record<string, unknown>)) if (typeof v === 'number') add(k.length === 6 && k.startsWith(base) ? k.slice(3) : k, v);
  } else {
    const rows = t.split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, '')));
    const head = rows[0] ?? [];
    // ECB eurofxref.csv: a header of currency codes and one row of values
    if (head.length > 3 && /date/i.test(head[0]) && head.slice(1).filter((h) => isCurrencyCode(h)).length >= 3) {
      base = 'EUR';
      const vals = rows[1] ?? [];
      date = parseLooseDate(vals[0]);
      head.forEach((h, i) => i > 0 && add(h, Number(vals[i])));
    } else {
      for (const r of rows) {
        if (!r[0]) continue;
        const a = r[0].toUpperCase();
        if (/^base$/i.test(a) && isCurrencyCode(r[1]?.toUpperCase())) base = r[1].toUpperCase();
        else if (/^date$/i.test(a) && r[1]) date = parseLooseDate(r[1]);
        else if (r.length >= 3 && isCurrencyCode(a) && isCurrencyCode(r[1]?.toUpperCase()) && Number(r[2]) > 0) {
          // FROM,TO,rate: 1 FROM = rate TO
          const to = r[1].toUpperCase();
          if (!Object.keys(perBase).length && to !== base) base = to;
          if (to === base) add(a, 1 / Number(r[2]));
          else if (a === base) add(to, Number(r[2]));
        } else if (isCurrencyCode(a) && Number(r[1]) > 0) add(a, Number(r[1]));
        else if (/per\s+([A-Z]{3})/i.test(r.join(' '))) base = /per\s+([A-Z]{3})/i.exec(r.join(' '))![1].toUpperCase();
      }
    }
  }
  delete perBase[base];
  const rates: Record<string, number> = {};
  for (const [k, v] of Object.entries(perBase)) rates[k] = 1 / v;
  const count = Object.keys(rates).length;
  if (!count) throw new Error('No exchange rates were found in this file. It should list currency codes such as EUR or GBP with a rate for each.');
  return { fx: { base, rates, asOf: date, source: 'file' }, count };
}

function parseLooseDate(s?: string): string | undefined {
  if (!s) return undefined;
  const iso = /(\d{4}-\d{2}-\d{2})/.exec(s);
  if (iso) return iso[1];
  const d = Date.parse(s);
  return Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : undefined;
}

/** Merge rates from a file into an existing table, keeping the existing base when the two can be linked. */
export function mergeRates(old: FxTable, incoming: FxTable): FxTable {
  if (!Object.keys(old.rates).length) return incoming;
  const re = rebase(incoming, old.base);
  if (re.base !== old.base) return incoming;
  return { ...old, rates: { ...old.rates, ...re.rates }, asOf: incoming.asOf, source: incoming.source };
}

/**
 * Express transactions in the display currency for analysis and display. Transactions already
 * in it (or with no currency, which means the display currency) are passed through untouched;
 * the others are converted at the table's rate and keep their imported amount in `orig`. Those
 * with no usable rate are left out and counted by currency, so the app can say what is missing.
 */
export function convertTxns<T extends { amount: number; currency?: string; orig?: { amount: number; currency: string } }>(
  txns: T[],
  fx: FxTable,
  display: string,
): { txns: T[]; missing: Record<string, number> } {
  const missing: Record<string, number> = {};
  const cache = new Map<string, number | null>();
  const out: T[] = [];
  for (const t of txns) {
    const c = t.currency ?? display;
    if (c === display) {
      out.push(t);
      continue;
    }
    if (!cache.has(c)) cache.set(c, rate(fx, c, display));
    const r = cache.get(c)!;
    if (r === null) {
      missing[c] = (missing[c] ?? 0) + 1;
      continue;
    }
    out.push({ ...t, amount: Math.round(t.amount * r * 100) / 100, currency: display, orig: { amount: t.amount, currency: c } });
  }
  return { txns: out, missing };
}

/** Validate an exchange-rate table from storage or a backup. Anything unusable is dropped. */
export function sanitizeFx(x: unknown, fallbackBase: string): FxTable {
  if (!x || typeof x !== 'object') return { base: fallbackBase, rates: {} };
  const o = x as Record<string, unknown>;
  const base = isCurrencyCode(o.base) ? o.base : fallbackBase;
  const rates: Record<string, number> = {};
  if (o.rates && typeof o.rates === 'object' && !Array.isArray(o.rates))
    for (const [k, v] of Object.entries(o.rates as Record<string, unknown>)) if (isCurrencyCode(k) && k !== base && typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 && v > 1e-9) rates[k] = v;
  const out: FxTable = { base, rates };
  if (typeof o.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.asOf)) out.asOf = o.asOf;
  if (typeof o.source === 'string') out.source = o.source.slice(0, 80);
  return out;
}
