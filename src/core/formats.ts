/**
 * Statement formats that carry their own structure, so no column guessing is needed:
 *
 *  - OFX / QFX (see ./ofx)
 *  - ISO 20022 CAMT.053 bank statements, and the CAMT.052 and CAMT.054 reports that share
 *    their entry layout (European banks, SEPA)
 *  - SWIFT MT940 customer statements (German, Dutch, Swiss, Polish, Nordic and many other banks)
 *  - QIF, the Quicken Interchange Format (older Quicken and Microsoft Money exports, GnuCash)
 *
 * Every parser returns the same shape as a parsed CSV with a fixed mapping
 * (Date, Description, Amount, Currency), so preview, de-duplication and the rest
 * of the pipeline work unchanged. Amounts are signed from the account holder's side.
 */
import { inferDateFormat, inferDecimal, parseAmount, parseDate, type ColumnMapping, type ParsedFile } from './csv';
import { isCurrencyCode } from './currency';
import { isOfx, parseOfx } from './ofx';
import { MAX_DESCRIPTION, dayISO } from './types';

/** The delimiter values that mark a structured format: the mapping is fixed and needs no editing. */
export const STRUCTURED = ['ofx', 'camt', 'mt940', 'qif'] as const;
export const isStructured = (delimiter: string) => (STRUCTURED as readonly string[]).includes(delimiter);

const LABEL: Record<string, string> = { camt: 'ISO 20022 CAMT', mt940: 'MT940', qif: 'QIF' };

interface Entry {
  date: number;
  description: string;
  amount: number;
  currency?: string;
}

function result(kind: 'camt' | 'mt940' | 'qif', entries: Entry[], skipped: number, extra: string[] = []): ParsedFile {
  if (!entries.length) throw new Error(`This ${LABEL[kind]} file has no transactions that could be read.`);
  const withCcy = entries.some((e) => e.currency);
  const headers = withCcy ? ['Date', 'Description', 'Amount', 'Currency'] : ['Date', 'Description', 'Amount'];
  const rows = [headers, ...entries.map((e) => [dayISO(e.date), e.description.slice(0, MAX_DESCRIPTION) || '(no description)', e.amount.toFixed(2), ...(withCcy ? [e.currency ?? ''] : [])])];
  const counts = new Map<string, number>();
  for (const e of entries) if (e.currency) counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1);
  const currency = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const mapping: ColumnMapping = { headerRow: 0, date: 0, description: 1, amount: 2, debit: -1, credit: -1, type: -1, dateFormat: 'YMD', decimal: '.', flipSign: false, currency: withCcy ? 3 : -1 };
  const notes = [`Statement in ${LABEL[kind]} format: ${entries.length} transactions${skipped ? `, ${skipped} left out` : ''}.`, ...extra];
  if (currency) notes.push(counts.size > 1 ? `It lists amounts in ${[...counts.keys()].join(', ')}.` : `Amounts are in ${currency}.`);
  return { delimiter: kind, rows, headers, mapping, notes, currency };
}

/** Parse any structured statement, or return null when the text is not one (it is then read as CSV). */
export function parseStructured(text: string): ParsedFile | null {
  if (isOfx(text)) return parseOfx(text);
  if (isCamt(text)) return parseCamt(text);
  if (isMt940(text)) return parseMt940(text);
  if (isQif(text)) return parseQif(text);
  return null;
}

// ---------------------------------------------------------------------------
// XML helpers. A few patterns read these regular files without a DOM. Elements are found
// with indexOf in one left-to-right pass, never with a lazy pattern such as <Ntry>([\s\S]*?)</Ntry>:
// in a hostile file with many opening tags and no closing one, such a pattern scans to the end
// from every opening tag, and a 600 KB file froze the tab for half a minute.

const xmlDecode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Text of the first `<tag>` inside `xml`, or ''. The attribute part stops at `<`, so it cannot run on. */
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}(?:\\s[^<>]*)?>([^<]*)</${name}>`).exec(xml);
  return m ? xmlDecode(m[1]) : '';
};

/**
 * Inner XML of each `<name>` element, in order, found in a single pass. Elements of the
 * same name must not nest (true of every element read here). An element that is never
 * closed ends the search, since no later one can be closed either.
 */
export function* elements(xml: string, name: string): Generator<string> {
  const open = `<${name}`;
  const close = `</${name}>`;
  let i = 0;
  for (;;) {
    i = xml.indexOf(open, i);
    if (i < 0) return;
    const next = xml.charAt(i + open.length);
    if (next !== '>' && next !== '/' && !/\s/.test(next)) {
      i += open.length; // a longer name, such as <NtryDtls> when looking for <Ntry>
      continue;
    }
    const gt = xml.indexOf('>', i + open.length);
    if (gt < 0) return;
    if (xml.charAt(gt - 1) === '/') {
      i = gt + 1; // <name/>: empty
      continue;
    }
    const end = xml.indexOf(close, gt + 1);
    if (end < 0) return;
    yield xml.slice(gt + 1, end);
    i = end + close.length;
  }
}

/** Inner XML of the first `<name>` element, or ''. */
const block = (xml: string, name: string) => {
  for (const e of elements(xml, name)) return e;
  return '';
};
const isoDay = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
  return m ? parseDate(`${m[1]}-${m[2]}-${m[3]}`, 'YMD') : null;
};

// ---------------------------------------------------------------------------
// CAMT.053 / .052 / .054

export function isCamt(text: string): boolean {
  const head = text.slice(0, 4000);
  return /camt\.05[234]/i.test(head) || /<(?:[\w-]+:)?(BkToCstmrStmt|BkToCstmrAcctRpt|BkToCstmrDbtCdtNtfctn)\b/.test(head);
}

export function parseCamt(text: string): ParsedFile {
  // Drop namespace prefixes (<ns2:Ntry> -> <Ntry>) so one set of patterns fits every bank.
  const xml = text.slice(0, 20_000_000).replace(/<(\/?)[\w-]+:/g, '<$1');
  const acctCcy = tag(block(xml, 'Acct'), 'Ccy').toUpperCase();
  const entries: Entry[] = [];
  let skipped = 0;
  let pending = 0;
  for (const e of elements(xml, 'Ntry')) {
    const amt = /<Amt(?:\s+Ccy="([A-Za-z]{3})")?[^<>]*>\s*([\d.]+)\s*<\/Amt>/.exec(e);
    const dir = tag(e, 'CdtDbtInd');
    const status = (tag(e, 'Sts') || tag(block(e, 'Sts'), 'Cd')).toUpperCase();
    const date = isoDay(tag(block(e, 'BookgDt'), 'Dt') || tag(block(e, 'BookgDt'), 'DtTm') || tag(block(e, 'ValDt'), 'Dt') || tag(block(e, 'ValDt'), 'DtTm'));
    if (status === 'PDNG' || status === 'INFO') {
      pending++;
      continue;
    }
    if (!amt || !(dir === 'CRDT' || dir === 'DBIT') || date === null) {
      skipped++;
      continue;
    }
    const value = Number(amt[2]);
    const amount = dir === 'DBIT' ? -value : value;
    // The counterparty: the creditor for money out, the debtor for money in.
    const parties = block(e, 'RltdPties');
    const side = dir === 'DBIT' ? 'Cdtr' : 'Dbtr';
    const party = tag(block(parties, side), 'Nm') || tag(block(parties, `Ultmt${side}`), 'Nm');
    const remittance = [...e.matchAll(/<Ustrd>([^<]*)<\/Ustrd>/g)].map((x) => xmlDecode(x[1])).join(' ');
    const info = tag(e, 'AddtlNtryInf') || tag(e, 'AddtlTxInf');
    const ccy = (amt[1] ?? acctCcy).toUpperCase();
    entries.push({ date, amount, description: party || remittance || info, currency: isCurrencyCode(ccy) ? ccy : undefined });
  }
  const extra = pending ? [`${pending} pending ${pending === 1 ? 'entry was' : 'entries were'} left out until the bank books them.`] : [];
  return result('camt', entries, skipped, extra);
}

// ---------------------------------------------------------------------------
// MT940

export function isMt940(text: string): boolean {
  const head = text.slice(0, 8000);
  return /(^|\n)\s*:20:/.test(head) && /(^|\n):6[01][FM]?:/.test(head) && /(^|\n):25:/.test(head);
}

/** Subfields of a structured :86: line (German "?20" style), keyed by number. */
function subfields(s: string): Record<string, string> | null {
  const m = /^(\d{3})(\D)/.exec(s);
  if (!m || !new RegExp(`\\${m[2]}\\d{2}`).test(s)) return null;
  const sep = m[2];
  const out: Record<string, string> = {};
  for (const part of s.slice(3).split(sep)) {
    if (part.length < 2) continue;
    const k = part.slice(0, 2);
    if (/^\d\d$/.test(k)) out[k] = (out[k] ?? '') + part.slice(2);
  }
  return out;
}

/** The person-readable part of an MT940 :86: information field. */
export function mt940Description(info: string): string {
  const sub = subfields(info);
  if (sub) {
    const name = [sub['32'], sub['33']].filter(Boolean).join('').trim();
    let purpose = ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '60', '61', '62', '63']
      .map((k) => sub[k] ?? '')
      .join('')
      .trim();
    const svwz = /SVWZ\+(.*?)(?=\b(?:EREF|KREF|MREF|CRED|DEBT|ABWA|ABWE|IBAN|BIC)\+|$)/.exec(purpose);
    if (svwz) purpose = svwz[1].trim();
    else purpose = purpose.replace(/\b(?:EREF|KREF|MREF|CRED|DEBT|ABWA|ABWE)\+\S*/g, '').trim();
    return (name || purpose || sub['00'] || '').replace(/\s+/g, ' ').trim();
  }
  // Slash-keyed fields (Dutch and many other banks): /NAME/.../REMI/.../
  if (/\/(NAME|REMI|TRTP)\//.test(info)) {
    const field = (k: string) => new RegExp(`/${k}/(.*?)(?=/(?:[A-Z]{2,5})/|$)`).exec(info)?.[1]?.trim() ?? '';
    const remi = field('REMI').replace(/^USTD\/\/?/, '');
    return (field('NAME') || remi || field('TRTP') || info).replace(/\s+/g, ' ').trim();
  }
  return info.replace(/\s+/g, ' ').trim();
}

/**
 * Remove the SWIFT envelope: the {1:...}, {2:...} and {3:{...}} header blocks and the "{4:"
 * that opens the text block. One pass with a brace counter; an unclosed header block leaves
 * the rest of the text as it is rather than being searched again from every later brace.
 */
export function stripSwiftEnvelope(s: string): string {
  let out = '';
  let i = 0;
  for (;;) {
    const j = s.indexOf('{', i);
    if (j < 0) break;
    const k = s.charAt(j + 1);
    if (s.charAt(j + 2) !== ':' || k < '1' || k > '4') {
      out += s.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += s.slice(i, j);
    if (k === '4') {
      i = j + 3;
      continue;
    }
    let depth = 0;
    let p = j;
    for (; p < s.length; p++) {
      const c = s.charCodeAt(p);
      if (c === 123) depth++;
      else if (c === 125 && --depth === 0) break;
    }
    if (p >= s.length) return out + s.slice(j);
    i = p + 1;
  }
  return out + s.slice(i);
}

export function parseMt940(text: string): ParsedFile {
  const lines = stripSwiftEnvelope(text.slice(0, 20_000_000))
    .split(/\r?\n/)
    .filter((l) => !/^\s*-\}?\s*$/.test(l) && !/^\s*\}\s*$/.test(l));
  // Fields start with :NN: or :NNa: and run until the next one.
  const fields: { tag: string; value: string }[] = [];
  let prevLen = 0;
  for (const raw of lines) {
    const l = raw.trimEnd();
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(l);
    if (m) fields.push({ tag: m[1], value: m[2] });
    else if (fields.length) {
      // Banks wrap these fields at 65 characters, sometimes inside a word.
      const f = fields[fields.length - 1];
      f.value += (prevLen >= 65 ? '' : '\n') + l;
    }
    prevLen = raw.length;
  }
  const entries: Entry[] = [];
  let skipped = 0;
  let ccy: string | undefined;
  let last: Entry | null = null;
  for (const f of fields) {
    if (f.tag === '60F' || f.tag === '60M' || f.tag === '60') {
      const c = /^[CD]\d{6}([A-Z]{3})/.exec(f.value)?.[1];
      if (c && isCurrencyCode(c)) ccy = c;
    } else if (f.tag === '61') {
      last = null;
      const [first, ...rest] = f.value.split('\n');
      const m = /^(\d{2})(\d{2})(\d{2})(\d{2})?(\d{2})?(RC|RD|C|D)([A-Z])?([\d,]+)([NFS][A-Z0-9]{3})?(.*)$/.exec(first.trim());
      if (!m) {
        skipped++;
        continue;
      }
      const [, yy, vm, vd, bm, bd, mark] = m;
      let year = 2000 + Number(yy);
      let month = Number(vm);
      let day = Number(vd);
      if (bm && bd) {
        // The booking date has no year: take the value date's, across a new year if needed.
        const b = Number(bm);
        if (b - month > 6) year--;
        else if (month - b > 6) year++;
        month = b;
        day = Number(bd);
      }
      const date = parseDate(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, 'YMD');
      const value = Number(m[8].replace(',', '.'));
      if (date === null || !Number.isFinite(value)) {
        skipped++;
        continue;
      }
      // C credit, D debit; RC (reversal of a credit) takes money out, RD puts it back.
      const amount = mark === 'D' || mark === 'RC' ? -value : value;
      const ref = (m[10] ?? '').split('//')[0];
      last = { date, amount, description: [ref, ...rest].join(' ').replace(/^NONREF\b/, '').trim(), currency: ccy };
      entries.push(last);
    } else if (f.tag === '86' && last) {
      const d = mt940Description(f.value.replace(/\n/g, ''));
      if (d) last.description = d;
      last = null;
    }
  }
  return result('mt940', entries, skipped);
}

// ---------------------------------------------------------------------------
// QIF

export function isQif(text: string): boolean {
  return /^\s*!(Type|Account|Option)/im.test(text.slice(0, 2000));
}

const QIF_ACCOUNTS = /^!Type:(Bank|CCard|Cash|Oth\s*A|Oth\s*L)\s*$/i;

export function parseQif(text: string): ParsedFile {
  const records: Record<string, string>[] = [];
  let inAccount = false;
  let cur: Record<string, string> = {};
  for (const raw of text.slice(0, 20_000_000).split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith('!')) {
      if (/^!Type:/i.test(l)) inAccount = QIF_ACCOUNTS.test(l);
      else if (/^!Account/i.test(l)) inAccount = false;
      cur = {};
      continue;
    }
    if (l === '^') {
      if (inAccount && Object.keys(cur).length) records.push(cur);
      cur = {};
      continue;
    }
    const k = l[0];
    // Split lines (S, E, $) repeat; only the first of each other code matters here.
    if (!(k in cur)) cur[k] = l.slice(1).trim();
  }
  if (inAccount && Object.keys(cur).length) records.push(cur);
  if (!records.length) throw new Error('This QIF file has no bank, cash or card transactions. Investment and category lists are not read.');

  // Quicken writes 1/ 5'25 for 2025-01-05; other programs write 05/01/2025 or 2025-01-05.
  const dates = records.map((r) => (r.D ?? '').replace(/\s/g, '').replace(/'/g, '/'));
  const df = inferDateFormat(dates, 'MDY');
  const amounts = records.map((r) => r.T ?? r.U ?? '');
  const decimal = inferDecimal(amounts);
  const entries: Entry[] = [];
  let skipped = 0;
  records.forEach((r, i) => {
    const date = parseDate(dates[i], df.format);
    const amount = parseAmount(amounts[i], decimal);
    if (date === null || amount === null || amount === 0) {
      skipped++;
      return;
    }
    entries.push({ date, amount, description: (r.P || r.M || r.L || '').replace(/\s+/g, ' ').trim() });
  });
  const extra = df.ambiguous ? [`Every date could be read day-first or month-first, so they were read ${df.format === 'DMY' ? 'day-first' : 'month-first'}. Check the months in the preview.`] : [];
  return result('qif', entries, skipped, extra);
}
