/**
 * Currencies: recognising them in statement files, and converting between them
 * with rates the person types in or loads from a file. Nothing here fetches
 * anything: Confidant makes no network calls with your data, and exchange rates
 * are no exception.
 */

/** Currencies offered first in menus, and the only codes looked for in free text such as a column header. */
export const CURRENCY_CODES = [
  'USD', 'EUR', 'GBP', 'INR', 'PKR', 'AUD', 'CAD', 'NZD', 'CHF', 'JPY', 'SGD', 'HKD', 'CNY', 'ZAR', 'BRL', 'MXN',
  'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP', 'NGN',
  'KES', 'BDT', 'LKR', 'NPR', 'IDR', 'MYR', 'THB', 'PHP', 'VND', 'KRW', 'TWD', 'ILS', 'ARS', 'CLP', 'COP', 'PEN',
] as const;
const COMMON = new Set<string>(CURRENCY_CODES);
export const isCommonCurrency = (x: string) => COMMON.has(x);

/**
 * Every ISO 4217 currency in use, plus a few withdrawn recently enough to appear in old
 * statements (HRK, SLL, ZWL). Fund and precious-metal codes are left out. A statement or a
 * currency column may name any of these; only the common ones are guessed from free text.
 */
export const ISO_CURRENCIES: readonly string[] = (
  'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD ' +
  'CAD CDF CHF CLP CNY COP CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP ' +
  'GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD ' +
  'KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO ' +
  'NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL ' +
  'SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV ' +
  'WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG ZWL'
).split(' ');
const KNOWN = new Set<string>(ISO_CURRENCIES);
/** A currency Confidant knows by its ISO 4217 code. */
export const isCurrencyCode = (x: unknown): x is string => typeof x === 'string' && KNOWN.has(x);
/**
 * Any well-formed three-letter code. A currency column may hold codes outside ISO 4217 (BTC in a
 * Revolut export); such rows keep their code, so they wait for a rate instead of being counted
 * in the file's main currency. Intl formats any well-formed code.
 */
export const isCurrencyLike = (x: unknown): x is string => typeof x === 'string' && /^[A-Z]{3}$/.test(x);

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
  for (const m of t.matchAll(/(?:^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/g)) if (COMMON.has(m[1])) return m[1];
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
    // Remove only the link between `code` and the display currency. When `code` is the base,
    // every other rate hangs on it, so the table is first expressed against the display
    // currency; deleting the display currency's own entry would cut all of them off.
    const t = code === fx.base ? rebase(fx, display) : fx;
    if (t.base === code) return fx;
    const rates = { ...t.rates };
    delete rates[code];
    return { ...t, rates, ...stamp };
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
 *
 * A file that names a base Confidant does not recognise is refused rather than read against
 * the display currency, which would load every rate wrong by the size of the real exchange
 * rate. Entries that cannot be used (an unknown code, a pair that does not link to the base)
 * are listed in `ignored` so the person can be told.
 */
export function parseRatesFile(text: string, fallbackBase: string): { fx: FxTable; count: number; ignored: string[] } {
  const t = text.replace(/^\uFEFF/, '').slice(0, 2_000_000);
  let base = fallbackBase;
  let date: string | undefined;
  const perBase: Record<string, number> = {};
  const ignored: string[] = [];
  const add = (code: string, v: number, label = code.trim()) => {
    const c = code.trim().toUpperCase();
    if (isCurrencyCode(c) && Number.isFinite(v) && v > 1e-9 && v < 1e9) perBase[c] = v;
    else ignored.push(label);
  };
  const unknownBase = (b: string) =>
    new Error(`This file gives its rates against ${b.slice(0, 12) || 'an unnamed currency'}, which is not a currency code Confidant knows, so nothing was loaded. Rates read against the wrong currency would change every converted amount.`);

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
    if (b !== undefined && b !== null) {
      const code = typeof b === 'string' ? b.trim().toUpperCase() : '';
      if (!isCurrencyCode(code)) throw unknownBase(typeof b === 'string' ? b.trim() : String(b));
      base = code;
    }
    if (o && typeof o.date === 'string') date = o.date.slice(0, 10);
    const r = o && (o.rates ?? o.conversion_rates ?? o.quotes);
    if (r && typeof r === 'object')
      for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
        if (typeof v === 'number') add(k.length === 6 && k.startsWith(base) ? k.slice(3) : k, v, k);
        else ignored.push(k);
      }
  } else {
    const rows = t.split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, '')));
    const head = rows[0] ?? [];
    // ECB eurofxref.csv: a header of currency codes and one row of values
    if (head.length > 3 && /date/i.test(head[0]) && head.slice(1).filter((h) => isCurrencyCode(h)).length >= 3) {
      base = 'EUR';
      const vals = rows[1] ?? [];
      date = parseLooseDate(vals[0]);
      head.forEach((h, i) => i > 0 && h && add(h, Number(vals[i])));
    } else {
      // A "base" line or a "per XXX" header may come after rate lines, so pairs are linked at the end.
      const pairs: { from: string; to: string; x: number; label: string }[] = [];
      for (const r of rows) {
        if (!r[0]) continue;
        const a = r[0].toUpperCase();
        if (/^base$/i.test(a)) {
          const code = (r[1] ?? '').toUpperCase();
          if (!isCurrencyCode(code)) throw unknownBase(r[1] ?? '');
          base = code;
        } else if (/^date$/i.test(a) && r[1]) date = parseLooseDate(r[1]);
        else if (r.length >= 3 && isCurrencyCode(a) && isCurrencyCode(r[1]?.toUpperCase()) && Number(r[2]) > 0) {
          // FROM,TO,rate: 1 FROM = rate TO
          const to = r[1].toUpperCase();
          if (!pairs.length && !Object.keys(perBase).length && to !== base) base = to;
          pairs.push({ from: a, to, x: Number(r[2]), label: `${a} to ${to}` });
        } else if (isCurrencyCode(a) && Number(r[1]) > 0) add(a, Number(r[1]));
        else if (/per\s+([A-Z]{3})\b/i.test(r.join(' '))) {
          const code = /per\s+([A-Z]{3})\b/i.exec(r.join(' '))![1].toUpperCase();
          if (!isCurrencyCode(code)) throw unknownBase(code);
          base = code;
        } else if (/^[A-Z]{3}$/.test(a) && r.length >= 2) ignored.push(a);
      }
      // perBase holds units of a currency per one unit of the base. A pair links to the base
      // directly or through a currency an earlier pair already linked (GBP,EUR after EUR,USD).
      const per = (c: string) => (c === base ? 1 : perBase[c]);
      let left = pairs;
      for (let progress = true; left.length && progress; ) {
        progress = false;
        const next: typeof pairs = [];
        for (const p of left) {
          if (per(p.to) !== undefined && per(p.from) === undefined) add(p.from, per(p.to) / p.x, p.label);
          else if (per(p.from) !== undefined && per(p.to) === undefined) add(p.to, per(p.from) * p.x, p.label);
          else if (per(p.from) === undefined) {
            next.push(p);
            continue;
          }
          progress = true;
        }
        left = next;
      }
      for (const p of left) ignored.push(p.label);
    }
  }
  delete perBase[base];
  const rates: Record<string, number> = {};
  for (const [k, v] of Object.entries(perBase)) rates[k] = 1 / v;
  const count = Object.keys(rates).length;
  if (!count) throw new Error('No exchange rates were found in this file. It should list currency codes such as EUR or GBP with a rate for each.');
  return { fx: { base, rates, asOf: date, source: 'file' }, count, ignored };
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
    for (const [k, v] of Object.entries(o.rates as Record<string, unknown>)) if (isCurrencyLike(k) && k !== base && typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 && v > 1e-9) rates[k] = v;
  const out: FxTable = { base, rates };
  if (typeof o.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.asOf)) out.asOf = o.asOf;
  if (typeof o.source === 'string') out.source = o.source.slice(0, 80);
  return out;
}
