// Frozen copy of src/core/csv.ts as shipped before the import coverage work. Do not edit: it is the baseline for scripts/eval/import.
/**
 * Universal bank-statement CSV importer.
 *
 * Handles: quoted fields, , ; tab | delimiters, preamble rows before the header,
 * headerless files, US/EU/ISO/text-month dates, EU decimal commas, currency
 * symbols, (parentheses) negatives, trailing minus, DR/CR markers, separate
 * debit/credit columns and a separate debit/credit "type" column.
 * OFX/QFX statements are detected and handed to ./ofx.
 */
import { isOfx, parseOfx } from './ofx';
import { MAX_DESCRIPTION } from '../../../src/core/types';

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
}

export interface ParsedFile {
  delimiter: string;
  rows: string[][];
  headers: string[];
  mapping: ColumnMapping;
  /** Human-readable notes about what was detected. */
  notes: string[];
}

export interface RawTxn {
  date: number; // days since epoch (UTC)
  description: string;
  amount: number; // negative = money out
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

export function inferDecimal(values: string[]): '.' | ',' {
  let comma = 0;
  let dot = 0;
  for (const v of values) {
    if (/\d,\d{1,2}(\D*)$/.test(v.trim())) comma++;
    if (/\d\.\d{1,2}(\D*)$/.test(v.trim())) dot++;
  }
  return comma > dot ? ',' : '.';
}

// ---------------------------------------------------------------------------
// Column inference
// ---------------------------------------------------------------------------
const H = {
  // English first, then the words common in Dutch, German, French, Spanish, Italian and Portuguese exports.
  date: /^(transaction\s*)?(date|posted|posting date|trans(action)? date|booking date|value date|datum|fecha|time|buchungstag|buchungsdatum|wertstellung|valuta|boekdatum|transactiedatum|data\b)/i,
  desc: /(desc|payee|merchant|name|memo|details|narrative|particulars|transaction|reference|beschreibung|concept|omschrijving|verwendungszweck|buchungstext|libell|naam|mededeling|causale|tegenpartij|auftraggeber|empf)/i,
  amount: /^(amount|amt|value|transaction amount|betrag|importe|sum|bedrag|montant|importo|valor)/i,
  debit: /(debit|d[ée]bit|withdraw|paid out|money out|outflow|spent|charge|soll|uitgaven)/i,
  credit: /(credit|cr[ée]dit|deposit|paid in|money in|inflow|received|haben|inkomsten)/i,
  balance: /balance|saldo|solde/i,
  type: /^(type|dr\/cr|cr\/dr|debit\/credit|transaction type|indicator|af\/bij|af bij|soll\/haben)$/i,
};

function findHeaderRow(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const r = rows[i];
    const hits = r.filter((c) => H.date.test(c) || H.desc.test(c) || H.amount.test(c) || H.debit.test(c) || H.credit.test(c) || H.balance.test(c)).length;
    if (hits >= 2 && r.length >= 2) return i;
  }
  return -1;
}

export function inferMapping(rows: string[][], delimiter = ','): { mapping: ColumnMapping; headers: string[]; notes: string[] } {
  const notes: string[] = [];
  const headerRow = findHeaderRow(rows);
  const width = Math.max(...rows.slice(Math.max(0, headerRow), headerRow + 50).map((r) => r.length));
  const headers = headerRow >= 0 ? rows[headerRow].map((h, i) => h || `Column ${i + 1}`) : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const body = rows.slice(headerRow + 1).filter((r) => r.length >= Math.min(width, 2));
  const col = (i: number) => body.map((r) => r[i] ?? '');
  const byHeader = (re: RegExp, exclude: number[] = []) => headers.findIndex((h, i) => !exclude.includes(i) && re.test(h.trim()));

  // European-looking files (decimal commas, semicolons) prefer day-first when the dates alone cannot tell.
  const decimal = inferDecimal(body.flatMap((r) => r));
  const preferDate = decimal === ',' || delimiter === ';' ? 'DMY' : 'MDY';

  // date
  let date = byHeader(H.date);
  const dateRate = (i: number) => inferDateFormat(col(i)).rate;
  if (date < 0 || dateRate(date) < 0.8) {
    let best = -1;
    let br = 0;
    for (let i = 0; i < width; i++) {
      const r = dateRate(i);
      if (r > br) {
        br = r;
        best = i;
      }
    }
    date = best;
  }
  const df = inferDateFormat(col(date), preferDate);
  if (df.ambiguous)
    notes.push(
      `Every date in this file could be read either day-first or month-first, so they were read ${df.format === 'DMY' ? 'day-first (31/12)' : 'month-first (12/31)'}. Check that the months in the preview are right, and change the date format if they are not.`,
    );

  // numeric columns
  const numRate = (i: number) => {
    const v = col(i).filter((x) => x.trim());
    return v.length ? v.filter((x) => parseAmount(x, decimal) !== null && !/[a-z]{4,}/i.test(x)).length / v.length : 0;
  };
  const balance = byHeader(H.balance);
  let amount = byHeader(H.amount, [date, balance]);
  let debit = byHeader(H.debit, [date, balance, amount]);
  let credit = byHeader(H.credit, [date, balance, amount, debit]);
  const type = byHeader(H.type);
  if (amount >= 0 && numRate(amount) < 0.5) amount = -1;
  if (debit >= 0 && numRate(debit) < 0.3) debit = -1;
  if (credit >= 0 && numRate(credit) < 0.3) credit = -1;
  if (amount < 0 && !(debit >= 0 && credit >= 0)) {
    // pick the numeric column that isn't date/balance with the highest numeric rate
    let best = -1;
    let br = 0.6;
    for (let i = 0; i < width; i++) {
      if ([date, balance].includes(i)) continue;
      const r = numRate(i);
      if (r > br) {
        br = r;
        best = i;
      }
    }
    amount = best;
    debit = -1;
    credit = -1;
  }
  if (amount >= 0) {
    debit = -1;
    credit = -1;
  } else notes.push('Detected separate debit and credit columns.');

  // description: among header matches (else all columns), the most varied, text-heavy one
  const used = [date, amount, debit, credit, balance, type];
  const textScore = (i: number) => {
    const v = col(i);
    const avg = v.reduce((s, x) => s + (/[a-z]/i.test(x) ? x.length : 0), 0) / Math.max(v.length, 1);
    return avg * (new Set(v).size / Math.max(v.length, 1));
  };
  const candidates = headers.map((_, i) => i).filter((i) => !used.includes(i));
  const named = candidates.filter((i) => H.desc.test(headers[i].trim()));
  let description = -1;
  let bestScore = 0;
  for (const i of named.length ? named : candidates) {
    const sc = textScore(i) + (/^desc/i.test(headers[i].trim()) ? 1 : 0);
    if (sc > bestScore) {
      bestScore = sc;
      description = i;
    }
  }

  const mapping: ColumnMapping = { headerRow, date, description, amount, debit, credit, type, dateFormat: df.format, decimal, flipSign: false };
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
  return { mapping, headers, notes };
}

export function analyzeFile(text: string): ParsedFile {
  const clean = text.replace(/^﻿/, '');
  if (isOfx(clean)) return parseOfx(clean);
  const delimiter = detectDelimiter(clean);
  const rows = parseCsv(clean, delimiter);
  if (!rows.length) throw new Error('This file is empty.');
  if (rows.length < 2) throw new Error('This file has only one row, so there are no transactions to read.');
  const { mapping, headers, notes } = inferMapping(rows, delimiter);
  if (mapping.date < 0) throw new Error('Could not find a date column.');
  if (mapping.amount < 0 && (mapping.debit < 0 || mapping.credit < 0)) throw new Error('Could not find an amount column.');
  return { delimiter, rows, headers, mapping, notes };
}

export function extractTransactions(rows: string[][], m: ColumnMapping): { txns: RawTxn[]; skipped: number } {
  const txns: RawTxn[] = [];
  let skipped = 0;
  for (const r of rows.slice(m.headerRow + 1)) {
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
    if (date === null || amount === null || amount === 0) {
      skipped++;
      continue;
    }
    const description = (r[m.description] ?? '').slice(0, MAX_DESCRIPTION * 4).replace(/\s+/g, ' ').trim().slice(0, MAX_DESCRIPTION) || '(no description)';
    txns.push({ date, description, amount: Math.round((m.flipSign ? -amount : amount) * 100) / 100 });
  }
  txns.sort((a, b) => a.date - b.date);
  return { txns, skipped };
}
