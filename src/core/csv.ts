/**
 * Universal bank-statement CSV importer.
 *
 * Handles: quoted fields, , ; tab | delimiters, preamble rows before the header,
 * headerless files, US/EU/ISO/text-month dates, EU decimal commas, currency
 * symbols, (parentheses) negatives, trailing minus, DR/CR markers, separate
 * debit/credit columns, a separate debit/credit "type" column, payer and payee
 * columns, status columns that mark reverted rows, and the currency a file states.
 * OFX/QFX, CAMT.053, MT940 and QIF statements are detected and handed to ./formats.
 */
import { currencyIn, isCommonCurrency, isCurrencyCode, isCurrencyLike } from './currency';
import { parseStructured } from './formats';
import { MAX_DESCRIPTION } from './types';

export type DateFormat = 'YMD' | 'MDY' | 'DMY' | 'TEXT';

export interface ColumnMapping {
  headerRow: number; // -1 when no header
  date: number;
  description: number;
  /** Single signed amount column (-1 when using debit/credit). */
  amount: number;
  debit: number;
  credit: number;
  /** Optional column whose values say DR/CR or debit/credit. */
  type: number;
  dateFormat: DateFormat;
  decimal: '.' | ',';
  /** Multiply amounts by -1 (card statements often list purchases as positive). */
  flipSign: boolean;
  /** Free-text column used when the payee column is empty on a row (-1 or absent when none). */
  memo?: number;
  /** Second payer/payee column: used on rows where the first one names the account holder. */
  payee2?: number;
  /** Column whose values say a row was reverted, declined or failed; such rows are skipped. */
  status?: number;
  /** Column holding each row's ISO currency code. */
  currency?: number;
}

export interface ParsedFile {
  delimiter: string;
  rows: string[][];
  headers: string[];
  mapping: ColumnMapping;
  /** Human-readable notes about what was detected. */
  notes: string[];
  /** ISO 4217 code the file states for the whole account, if it does. */
  currency?: string;
}

export interface RawTxn {
  date: number; // days since epoch (UTC)
  description: string;
  amount: number; // negative = money out
  /** ISO 4217 code of the amount when the file states it. */
  currency?: string;
}

// ---------------------------------------------------------------------------
// Low-level CSV
// ---------------------------------------------------------------------------
export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 30).join('\n');
  const cands = [',', ';', '\t', '|'];
  let best = ',';
  let bestScore = -1;
  for (const d of cands) {
    const counts = parseCsv(sample, d)
      .filter((r) => r.length > 1)
      .map((r) => r.length);
    if (!counts.length) continue;
    // prefer delimiters that give a consistent, >1 column count
    const mode = counts.sort((a, b) => counts.filter((x) => x === b).length - counts.filter((x) => x === a).length)[0];
    const consistency = counts.filter((c) => c === mode).length / counts.length;
    const score = consistency * Math.min(mode, 12);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/** Longest cell kept by the parser. Anything past it is dropped, so one huge cell cannot slow down every later step. */
export const MAX_CELL = 4096;

export function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          if (field.length < MAX_CELL) field += '"';
          i++;
        } else inQuotes = false;
      } else if (field.length < MAX_CELL) field += ch;
    } else if (ch === '"' && field.trim() === '') {
      inQuotes = true;
      field = '';
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (field.length < MAX_CELL) field += ch;
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

const mk = (y: number, m: number, d: number): number | null => {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 2100) return null;
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCDate() !== d) return null;
  return Math.floor(t / 86400000);
};

export function parseDate(s: string, fmt: DateFormat): number | null {
  // Dates are short; the cap and the single search below keep this linear even on hostile input
  // (the former /\s+\d{1,2}:\d{2}.*$/ backtracked quadratically over long runs of spaces).
  let v = s.slice(0, 64).trim().replace(/T.*$/, '');
  const time = v.search(/\s\d{1,2}:\d{2}/);
  if (time >= 0) v = v.slice(0, time).trim();
  if (!v) return null;
  if (fmt === 'TEXT') {
    let m = v.match(/^(\d{1,2})[\s\-./]+([A-Za-z]{3,9})[\s\-.,/]+(\d{2,4})$/);
    if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return mk(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
    m = v.match(/^([A-Za-z]{3,9})[\s\-./]+(\d{1,2}),?[\s\-./]+(\d{2,4})$/);
    if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return mk(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
    return null;
  }
  const m = v.match(/^(\d{1,4})[\-./](\d{1,2})[\-./](\d{1,4})$/) ?? v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [a, b, c] = [+m[1], +m[2], +m[3]];
  if (fmt === 'YMD') return m[1].length === 4 ? mk(a, b, c) : null;
  if (m[1].length === 4) return null;
  return fmt === 'MDY' ? mk(c, a, b) : mk(c, b, a);
}

/**
 * @param prefer Reading to fall back on when month-first and day-first both fit every value and the
 *   order of the rows does not settle it. Callers pass 'DMY' for files that look European.
 */
export function inferDateFormat(values: string[], prefer: 'MDY' | 'DMY' = 'MDY'): { format: DateFormat; rate: number; ambiguous: boolean } {
  const vals = values.filter((v) => v.trim()).slice(0, 200);
  if (!vals.length) return { format: 'YMD', rate: 0, ambiguous: false };
  const rate = (f: DateFormat) => vals.filter((v) => parseDate(v, f) !== null).length / vals.length;
  const scored = (['YMD', 'MDY', 'DMY', 'TEXT'] as DateFormat[]).map((f) => ({ f, r: rate(f) }));
  scored.sort((a, b) => b.r - a.r);
  const mdy = scored.find((s) => s.f === 'MDY')!.r;
  const dmy = scored.find((s) => s.f === 'DMY')!.r;
  let ambiguous = mdy === dmy && mdy > 0.9;
  let best = scored[0];
  if (ambiguous && (scored[0].f === 'MDY' || scored[0].f === 'DMY')) {
    // Tie-breakers, strongest first:
    //  1. dotted dates (01.09.2025) are a European convention -> DMY
    //  2. statements are ordered by date, so the reading whose dates move in
    //     small steps (days, not months) is the right one
    //  3. otherwise the caller's preference: DMY for files with decimal commas or semicolons,
    //     else MDY, the most common in US bank exports (the UI lets users switch)
    const steps = (f: DateFormat) => {
      const ds = vals.map((v) => parseDate(v, f)).filter((d): d is number => d !== null);
      let sum = 0;
      for (let i = 1; i < ds.length; i++) sum += Math.abs(ds[i] - ds[i - 1]);
      return sum;
    };
    let f: DateFormat = 'MDY';
    if (vals.every((v) => /^\s*\d{1,2}\.\d{1,2}\.\d{2,4}/.test(v))) f = 'DMY';
    else {
      const sm = steps('MDY');
      const sd = steps('DMY');
      if (sd < sm * 0.5) f = 'DMY';
      else if (sm < sd * 0.5) f = 'MDY';
      else f = prefer;
      // A handful of rows is weak evidence, so short files keep the "check the months" note.
      if ((sd < sm * 0.5 || sm < sd * 0.5) && vals.length >= 5) ambiguous = false;
    }
    if (f === 'DMY' && vals.every((v) => /\./.test(v))) ambiguous = false;
    best = { f, r: mdy };
  }
  return { format: best.f, rate: best.r, ambiguous };
}

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------
export function parseAmount(raw: string, decimal: '.' | ',' = '.'): number | null {
  let s = raw.trim();
  if (!s || s === '-' || s === '--') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (/DR\.?\s*$/i.test(s) || /-\s*$/.test(s)) neg = true;
  if (/CR\.?\s*$/i.test(s)) neg = false;
  if (/^\s*[-−–]/.test(s) || /^[^\d]*-/.test(s)) neg = !neg;
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (decimal === ',') s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}


/** A cell that is a date (01.02.25, 2025-02-01, 20250201), so its dots are not decimal points. */
const DATE_CELL = /^\d{1,4}[./-]\d{1,2}[./-]\d{2,4}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$|^(?:19|20)\d{6}$/;

export function inferDecimal(values: string[]): '.' | ',' {
  let comma = 0;
  let dot = 0;
  for (const raw of values) {
    const v = raw.trim();
    if (!v || DATE_CELL.test(v) || /[a-z]{3,}/i.test(v.replace(/\b[A-Z]{3}\b|Rs\.?|EUR|GBP/g, ''))) continue;
    if (/\d,\d{1,2}(\D*)$/.test(v)) comma++;
    if (/\d\.\d{1,2}(\D*)$/.test(v)) dot++;
  }
  return comma > dot ? ',' : '.';
}

// ---------------------------------------------------------------------------
// Column inference
// ---------------------------------------------------------------------------
const H = {
  // English first, then the words common in Dutch, German, French, Spanish, Italian, Portuguese and South Asian exports.
  date: /(^|[^a-z])(date|datum|fecha|data|dt)([^a-z]|$)|^(posted|posting|time$)|buchungstag|wertstellung|^valuta|^wert$|boekdatum|transactiedatum|rentedatum/i,
  desc: /(desc|payee|merchant|name|memo|details|narrative|narration|particulars|remarks|transaction|reference|beschreibung|concept|omschrijving|verwendungszweck|buchungstext|libell|naam|mededeling|causale|tegenpartij|auftraggeber|empf|beg[üu]e?nstigt|zahlungspflichtig|counter\s*party|d[ée]tails|observaciones)/i,
  amount: /^(amount|amt|value(?!\s*d)|transaction amount|betrag|importe|sum\b|bedrag|montant|importo|valor(?!\s*d)|bedrag)/i,
  debit: /(debit|d[ée]bit|withdraw|paid out|money out|outflow|spent|charge|soll|uitgaven|^dr\.?$)/i,
  credit: /(credit|cr[ée]dit|deposit|paid in|money in|inflow|received|haben|inkomsten|^cr\.?$)/i,
  balance: /balance|saldo|solde|^bal\.?$|running bal|disponible|kontostand/i,
  type: /^(type|dr\s*\/\s*cr|cr\s*\/\s*dr|debit\s*\/\s*credit|credit\s*\/\s*debit|transaction type|indicator|af\s*\/?\s*bij|soll\s*\/\s*haben)$/i,
  /** Who was paid or who paid: preferred over a free-text memo for the description. */
  payee: /payee|merchant|counter\s*party|tegenpartij|naam|beg[üu]e?nstigt|empf[äa]e?nger|zahlungspflichtig|auftraggeber|beneficiar|b[ée]n[ée]ficiaire|contrepartie|ordenante|(^|\s)(name|nom)(\s|$)/i,
  notPayee: /account|rekening|konto|compte|cuenta|conto|iban|bic|num[ée]ro|nummer|file|card\s*holder|^name\s+on/i,
  idLike: /(^|[^a-z])(id|no\.?|nr\.?|number|iban|bic|chq|cheque|check|ref\.?\s*no|s\s*no\.?|sl\.?\s*no\.?|#)([^a-z]|$)|volgnr|s[ée]quence|mandat|gl[äa]ubiger|kundenreferenz|sammlerreferenz|batch|emoji|receipt|category|address|tags/i,
  status: /^(state|status|transaction status|statut|estado|stato)$/i,
  currency: /^(currency|ccy|curr\.?|w[äa]e?hrung|devise( du compte)?|divisa|munt|moneda)$/i,
};

/**
 * Rows that report a balance rather than a transaction: the whole description is a balance
 * phrase, optionally followed by a date, an amount or a currency ("Ending balance as of
 * 03/31/2025", "Saldo vom 28.02.2025: 1.234,56 EUR"). Only the start is not enough: "NEW
 * BALANCE #0123 BOSTON MA" is a shoe shop, "Saldo Coffee" a café and "Previous balance
 * adjustment credit" a real refund, and dropping them would make spending disappear.
 */
const BALANCE_HEAD = /^(?:(?:opening|closing|beginning|ending|starting|available|previous|new|current|ledger)\s+balance|balance\s+(?:brought|carried)\s+(?:forward|fwd)|balance\s+[bc]\/f|(?:brought|carried)\s+(?:forward|fwd)|[bc]\/f|(?:anfangs|end|alter|neuer)?saldo|(?:(?:alter|neuer|neuester)\s+)?kontostand)/i;
const BALANCE_WORDS = /\b(?:as|of|at|on|per|vom|am|zum|bis|cr|dr|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/gi;
export function isBalanceLine(description: string): boolean {
  const head = BALANCE_HEAD.exec(description);
  if (!head) return false;
  const rest = description
    .slice(head[0].length, head[0].length + 120)
    .replace(BALANCE_WORDS, ' ')
    .replace(/\b[A-Z]{3}\b/g, (c) => (isCurrencyCode(c) ? ' ' : c));
  return /^[\s\d:.,'+\-/()€$£₹¥]*$/.test(rest);
}
/** Status values of rows that never settled. */
const VOID_STATUS = /revert|declin|fail|cancel|reject|storn|void|abgelehnt|annul/i;

const isDateCell = (c: string) => (['YMD', 'MDY', 'DMY', 'TEXT'] as DateFormat[]).some((f) => parseDate(c, f) !== null);

function findHeaderRow(rows: string[][]): number {
  let best = -1;
  let bestHits = 1;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const r = rows[i];
    if (r.length < 2 || r.some((c) => c && isDateCell(c))) continue;
    const hits = r.filter((c) => c && c.length < 60 && !/\d[.,]\d\d/.test(c) && (H.date.test(c) || H.desc.test(c) || H.amount.test(c) || H.debit.test(c) || H.credit.test(c) || H.balance.test(c))).length;
    if (hits > bestHits) {
      bestHits = hits;
      best = i;
    }
  }
  return best;
}

/** Where the dates are, best first: the transaction date, a plain date, a booking date, then a value date. */
function dateRank(h: string): number {
  const t = h.trim();
  if (/value|valuta|wert|rente|valor|valeur|interest/i.test(t)) return 3;
  if (/^(transaction|trans\.?|txn|tran|started)\s*\.?\s*(date|dt)\b|^(date|datum|fecha|data)$/i.test(t)) return 0;
  if (/^(date|datum|fecha|data)\b/i.test(t)) return 1;
  return 2;
}

export function inferMapping(rows: string[][], delimiter = ','): { mapping: ColumnMapping; headers: string[]; notes: string[]; currency?: string } {
  const notes: string[] = [];
  const headerRow = findHeaderRow(rows);
  const width = Math.max(...rows.slice(Math.max(0, headerRow), headerRow + 50).map((r) => r.length));
  const headers = headerRow >= 0 ? rows[headerRow].map((h, i) => h || `Column ${i + 1}`) : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const named = (i: number) => headerRow >= 0 && !!rows[headerRow][i]?.trim();
  const body = rows.slice(headerRow + 1).filter((r) => r.length >= Math.min(width, 2));
  const sample = body.slice(0, 400);
  const col = (i: number) => sample.map((r) => r[i] ?? '');
  const filled = (i: number) => col(i).filter((x) => x.trim()).length / Math.max(sample.length, 1);
  const all = (re: RegExp, exclude: Set<number> = new Set()) => headers.map((_, i) => i).filter((i) => named(i) && !exclude.has(i) && re.test(headers[i].trim()));
  const first = (re: RegExp, exclude: Set<number> = new Set()) => all(re, exclude)[0] ?? -1;

  // European-looking files (decimal commas, semicolons) prefer day-first when the dates alone cannot tell.
  const decimal = inferDecimal(sample.flatMap((r) => r));
  const preferDate = decimal === ',' || delimiter === ';' ? 'DMY' : 'MDY';

  // date: every column that holds dates, then the best-named one
  const dateRate = (i: number) => inferDateFormat(col(i)).rate;
  const dateCols = new Set<number>();
  for (let i = 0; i < width; i++) if (dateRate(i) >= 0.8) dateCols.add(i);
  for (const i of all(H.date)) if (dateRate(i) >= 0.5) dateCols.add(i);
  let date = -1;
  const ranked = [...dateCols].filter((i) => dateRate(i) >= 0.8).sort((a, b) => (named(a) ? dateRank(headers[a]) : 2) - (named(b) ? dateRank(headers[b]) : 2) || dateRate(b) - dateRate(a) || a - b);
  if (ranked.length) date = ranked[0];
  else {
    let br = 0;
    for (let i = 0; i < width; i++) {
      const r = dateRate(i);
      if (r > br) {
        br = r;
        date = i;
      }
    }
  }
  const df = inferDateFormat(col(date), preferDate);
  if (df.ambiguous)
    notes.push(
      `Every date in this file could be read either day-first or month-first, so they were read ${df.format === 'DMY' ? 'day-first (31/12)' : 'month-first (12/31)'}. Check that the months in the preview are right, and change the date format if they are not.`,
    );

  // numeric columns
  const nums = (i: number) => col(i).map((x) => (x.trim() ? parseAmount(x, decimal) : null));
  const numRate = (i: number) => {
    const v = col(i).filter((x) => x.trim());
    return v.length ? v.filter((x) => parseAmount(x, decimal) !== null && !/[a-z]{4,}/i.test(x) && !DATE_CELL.test(x.trim())).length / v.length : 0;
  };
  const balances = new Set(all(H.balance, dateCols));
  const notAmount = new Set([...dateCols, ...balances]);
  let amount = all(H.amount, notAmount).find((i) => numRate(i) >= 0.5) ?? -1;
  let debit = all(H.debit, notAmount).find((i) => numRate(i) >= 0.3) ?? -1;
  let credit = all(H.credit, new Set([...notAmount, debit])).find((i) => numRate(i) >= 0.3) ?? -1;
  const type = first(H.type);
  if (amount < 0 && !(debit >= 0 && credit >= 0)) {
    // No amount header: look at the numbers themselves.
    const cands: number[] = [];
    for (let i = 0; i < width; i++) {
      if (notAmount.has(i) || i === type) continue;
      const v = col(i).filter((x) => x.trim());
      if (!v.length || numRate(i) < 0.6 || (new Set(v).size < 2 && filled(i) > 0.5)) continue;
      if (v.every((x) => /^\d{5,}$/.test(x.trim()))) continue; // account or reference numbers
      cands.push(i);
    }
    // A column that moves by another column's amount each row is a running balance.
    const tracks = (b: number, a: number) => {
      const A = nums(a);
      const B = nums(b);
      let hit = 0;
      let n = 0;
      for (let k = 1; k < B.length; k++) {
        if (B[k] === null || B[k - 1] === null) continue;
        n++;
        const d = B[k]! - B[k - 1]!;
        const near = (x: number | null) => x !== null && Math.abs(d - x) < 0.006;
        if (near(A[k]) || near(A[k - 1]) || near(A[k - 1] === null ? null : -A[k - 1]!)) hit++;
      }
      return n >= 3 && hit / n >= 0.7;
    };
    const running = new Set(cands.filter((b) => cands.some((a) => a !== b && tracks(b, a))));
    const left = cands.filter((i) => !running.has(i));
    // Two sparse columns that never both hold a number are money out and money in.
    let pair: [number, number] | null = null;
    for (const a of left)
      for (const b of left) {
        if (a >= b || pair) continue;
        const A = nums(a);
        const B = nums(b);
        let either = 0;
        let both = 0;
        let neg = 0;
        for (let k = 0; k < A.length; k++) {
          if (A[k] !== null || B[k] !== null) either++;
          if (A[k] !== null && B[k] !== null && A[k] !== 0 && B[k] !== 0) both++;
          if ((A[k] ?? 0) < 0 || (B[k] ?? 0) < 0) neg++;
        }
        if (either >= sample.length * 0.9 && both <= either * 0.05 && neg === 0 && filled(a) < 0.95 && filled(b) < 0.95) pair = filled(a) >= filled(b) ? [a, b] : [b, a];
      }
    if (pair) {
      [debit, credit] = pair;
      amount = -1;
    } else {
      const mixed = (i: number) => {
        const v = nums(i).filter((x): x is number => x !== null);
        return v.some((x) => x < 0) && v.some((x) => x > 0);
      };
      const score = (i: number) => numRate(i) * filled(i) + (mixed(i) ? 1 : 0) + (/[.,]\d\d\b/.test(col(i).join(' ')) ? 0.5 : 0);
      amount = left.sort((a, b) => score(b) - score(a) || a - b)[0] ?? -1;
      debit = -1;
      credit = -1;
    }
    for (const r of running) balances.add(r);
  }
  if (amount >= 0) {
    debit = -1;
    credit = -1;
  } else if (debit >= 0 && credit >= 0) notes.push('Detected separate money-out and money-in columns.');

  // status: rows marked reverted, declined or failed never happened
  const status = first(H.status);

  // currency: a column of ISO codes, else a code or symbol in the amount headers, the amounts, or the lines above the header
  const used = new Set([date, amount, debit, credit, type, status, ...balances, ...dateCols]);
  // A column named Currency is believed when nearly all its values look like codes: one trip in a
  // currency outside any list (ISK, or BTC in a Revolut export) must not cost the whole column,
  // or every row would be stamped with one currency. An unnamed column needs real ISO codes, with
  // a common one the most frequent, since columns of three-letter type codes (POS, DEB) exist.
  const codesIn = (i: number) => col(i).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const topCode = (codes: string[]) => {
    const counts = new Map<string, number>();
    for (const c of codes) if (isCurrencyCode(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  let currencyCol =
    all(H.currency, used).find((i) => {
      const v = codesIn(i);
      return v.length > 0 && v.filter(isCurrencyLike).length >= v.length * 0.9 && v.some(isCurrencyCode);
    }) ?? -1;
  if (currencyCol < 0)
    for (let i = 0; i < width; i++) {
      if (used.has(i)) continue;
      const v = codesIn(i);
      const top = topCode(v);
      if (v.length >= sample.length * 0.9 && v.filter(isCurrencyCode).length >= v.length * 0.9 && top && isCommonCurrency(top)) {
        currencyCol = i;
        break;
      }
    }
  let currency: string | undefined;
  if (currencyCol >= 0) currency = topCode(codesIn(currencyCol));
  const moneyCols = [amount, debit, credit].filter((i) => i >= 0);
  if (!currency && headerRow >= 0) currency = moneyCols.map((i) => currencyIn(headers[i])).find(Boolean) ?? [...balances].map((i) => (named(i) ? currencyIn(headers[i]) : undefined)).find(Boolean);
  if (!currency) {
    const counts = new Map<string, number>();
    let n = 0;
    for (const i of moneyCols)
      for (const x of col(i)) {
        if (!x.trim()) continue;
        n++;
        const c = /[^\d\s.,()+\-−]/.test(x) ? currencyIn(x) : undefined;
        if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= n * 0.5) currency = top[0];
  }
  if (!currency && headerRow > 0) {
    const pre = rows.slice(0, headerRow).flat().join(' ');
    const m = /\(\s*([A-Z]{3})\s*\)|currency\s*[:=]?\s*([A-Z]{3})\b|[\d.,]\s*([A-Z]{3})\s*$/i.exec(pre);
    const code = m && (m[1] ?? m[2] ?? m[3]).toUpperCase();
    currency = code && isCurrencyCode(code) ? code : /[€£₹₨]/.test(pre) ? currencyIn(pre) : undefined;
  }
  if (currencyCol >= 0) used.add(currencyCol);

  // description: the payee when the file names one, else the most varied, text-heavy column
  const textScore = (i: number) => {
    const v = col(i);
    const nonEmpty = v.filter((x) => x.trim());
    if (nonEmpty.length < v.length * 0.3) return 0;
    const avg = nonEmpty.reduce((s, x) => s + (/[a-z]/i.test(x) ? Math.min(x.length, 60) : 0), 0) / Math.max(nonEmpty.length, 1);
    const distinct = new Set(nonEmpty).size / Math.max(nonEmpty.length, 1);
    const words = nonEmpty.filter((x) => /[a-z]{2,}/i.test(x) && /\s/.test(x.trim())).length / Math.max(nonEmpty.length, 1);
    const codes = nonEmpty.filter((x) => !/\s/.test(x.trim()) && /\d/.test(x)).length / Math.max(nonEmpty.length, 1);
    let s = avg * Math.min(1, distinct * 4) * (0.5 + words) * (1 - 0.8 * codes);
    if (named(i) && H.idLike.test(headers[i])) s *= 0.1;
    return s;
  };
  const candidates = headers.map((_, i) => i).filter((i) => !used.has(i));
  const best = (xs: number[]) => {
    let pick = -1;
    let top = 0;
    for (const i of xs) {
      const sc = textScore(i) + (named(i) && /^(desc|narrat|particular)/i.test(headers[i].trim()) ? 1 : 0);
      if (sc > top) {
        top = sc;
        pick = i;
      }
    }
    return pick;
  };
  const payees = candidates.filter((i) => named(i) && H.payee.test(headers[i]) && !H.notPayee.test(headers[i]) && textScore(i) > 0);
  const memos = candidates.filter((i) => named(i) && H.desc.test(headers[i].trim()) && !payees.includes(i));
  let description = best(payees);
  let memo = -1;
  let payee2 = -1;
  if (description >= 0) {
    memo = best(memos);
    // DKB-style files name the payer and the payee in two columns, one of them always the account holder.
    const other = payees.filter((i) => i !== description && /zahlungspflichtig|auftraggeber|payer|ordenante|zahlungsempf|empf[äa]e?nger|beg[üu]e?nstigt|payee|beneficiar/i.test(headers[i]))[0];
    if (other !== undefined && textScore(other) > 0) payee2 = other;
  } else description = best(memos.length ? memos : candidates);

  const mapping: ColumnMapping = { headerRow, date, description, amount, debit, credit, type, dateFormat: df.format, decimal, flipSign: false, memo, payee2, status, currency: currencyCol };
  // sign convention: mostly-positive single amount column without a type column ⇒ card statement
  if (amount >= 0 && type < 0) {
    const vals = col(amount)
      .map((v) => parseAmount(v, decimal))
      .filter((v): v is number => v !== null);
    const pos = vals.filter((v) => v > 0).length / Math.max(vals.length, 1);
    if (pos > 0.75 && vals.length >= 5) {
      mapping.flipSign = true;
      notes.push('Most amounts are positive, which looks like a credit-card statement, so purchases are treated as money out. Untick "Purchases are positive" if that is wrong.');
    }
  }
  if (decimal === ',') notes.push('Detected European number format (1.234,56).');
  if (currency) notes.push(currencyCol >= 0 ? `Each row names its currency; most are in ${currency}.` : `Amounts are in ${currency}.`);
  return { mapping, headers, notes, currency };
}

export function analyzeFile(text: string): ParsedFile {
  const clean = text.replace(/^﻿/, '');
  const structured = parseStructured(clean);
  if (structured) return structured;
  const delimiter = detectDelimiter(clean);
  const rows = parseCsv(clean, delimiter);
  if (!rows.length) throw new Error('This file is empty.');
  if (rows.length < 2) throw new Error('This file has only one row, so there are no transactions to read.');
  const { mapping, headers, notes, currency } = inferMapping(rows, delimiter);
  if (mapping.date < 0) throw new Error('Could not find a date column.');
  if (mapping.amount < 0 && (mapping.debit < 0 || mapping.credit < 0)) throw new Error('Could not find an amount column.');
  return { delimiter, rows, headers, mapping, notes, currency };
}

const clip = (s: string) => s.slice(0, MAX_DESCRIPTION * 4).replace(/\s+/g, ' ').trim();

/**
 * @param currency The file's currency (from analyzeFile, or chosen by the person). A currency
 *   column, when the mapping has one, wins row by row.
 */
export function extractTransactions(rows: string[][], m: ColumnMapping, currency?: string): { txns: RawTxn[]; skipped: number } {
  const txns: RawTxn[] = [];
  let skipped = 0;
  const memo = m.memo ?? -1;
  const payee2 = m.payee2 ?? -1;
  const status = m.status ?? -1;
  const ccyCol = m.currency ?? -1;
  const body = rows.slice(m.headerRow + 1);
  // The account holder appears in one of two payer/payee columns on nearly every row; it is not the counterparty.
  let holder = '';
  if (payee2 >= 0) {
    const counts = new Map<string, number>();
    for (const r of body)
      for (const c of new Set([clip(r[m.description] ?? ''), clip(r[payee2] ?? '')])) if (c) counts.set(c.toLowerCase(), (counts.get(c.toLowerCase()) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= body.length * 0.6) holder = top[0];
  }
  for (const r of body) {
    const date = parseDate(r[m.date] ?? '', m.dateFormat);
    let amount: number | null = null;
    if (m.amount >= 0) amount = parseAmount(r[m.amount] ?? '', m.decimal);
    else {
      const d = parseAmount(r[m.debit] ?? '', m.decimal);
      const c = parseAmount(r[m.credit] ?? '', m.decimal);
      if (d !== null || c !== null) amount = (c !== null ? Math.abs(c) : 0) - (d !== null ? Math.abs(d) : 0);
    }
    if (amount !== null && m.type >= 0) {
      const t = (r[m.type] ?? '').toLowerCase();
      if (/(?<![a-z])(dr|debit|d|withdrawal|out|af|soll)(?![a-z])/.test(t)) amount = -Math.abs(amount);
      else if (/(?<![a-z])(cr|credit|c|deposit|in|bij|haben)(?![a-z])/.test(t)) amount = Math.abs(amount);
    }
    let description = clip(r[m.description] ?? '');
    if (payee2 >= 0) {
      const other = clip(r[payee2] ?? '');
      if (!description || (holder && description.toLowerCase() === holder)) description = other && other.toLowerCase() !== holder ? other : description;
    }
    if (!description && memo >= 0) description = clip(r[memo] ?? '');
    if (date === null || amount === null || amount === 0 || isBalanceLine(description) || (status >= 0 && VOID_STATUS.test(r[status] ?? ''))) {
      skipped++;
      continue;
    }
    // A row's own code wins, even one outside ISO 4217: it then waits for a rate instead of
    // being counted as the file's currency.
    const rowCcy = ccyCol >= 0 ? (r[ccyCol] ?? '').trim().toUpperCase() : '';
    const ccy = isCurrencyLike(rowCcy) ? rowCcy : currency;
    const txn: RawTxn = { date, description: description.slice(0, MAX_DESCRIPTION) || '(no description)', amount: Math.round((m.flipSign ? -amount : amount) * 100) / 100 };
    if (ccy) txn.currency = ccy;
    txns.push(txn);
  }
  txns.sort((a, b) => a.date - b.date);
  return { txns, skipped };
}
