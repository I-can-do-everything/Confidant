// Frozen copy of src/core/ofx.ts as shipped before the import coverage work. Do not edit: it is the baseline for scripts/eval/import.
/**
 * OFX / QFX statement import (Quicken, Money, most US and many EU banks).
 *
 * Handles both flavours: OFX 1.x (SGML, where leaf elements have no closing
 * tag) and OFX 2.x (XML). Bank and credit-card statements are both supported;
 * OFX amounts are already signed from the account holder's side, so card
 * purchases come out negative with no flipping needed.
 *
 * The result has the same shape as a parsed CSV, so the rest of the import
 * pipeline (preview, mapping, de-duplication) works unchanged.
 */
import type { ColumnMapping, ParsedFile } from './csv';
import { MAX_DESCRIPTION } from '../../../src/core/types';

export function isOfx(text: string): boolean {
  const head = text.slice(0, 4000);
  return /OFXHEADER\s*[:=]/i.test(head) || /<OFX>/i.test(head);
}

const decode = (s: string) =>
  s
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Leaf values of one aggregate: `<TAG>value` with or without a closing tag. First occurrence wins. */
function leaves(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/<([A-Z0-9.]+)>([^<]*)/gi)) {
    const tag = m[1].toUpperCase();
    const value = decode(m[2]);
    if (value && !(tag in out)) out[tag] = value;
  }
  return out;
}

/** OFX dates: YYYYMMDD, optionally followed by time, fractional seconds and a [tz] suffix. */
export function parseOfxDate(s: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(s.trim());
  if (!m) return null;
  const [mo, d] = [Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** OFX amounts use `.` but some European banks write `,`. */
export function parseOfxAmount(s: string): number | null {
  const t = s.trim().replace(/\s/g, '');
  const n = Number(/^[-+]?\d+,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function parseOfx(text: string): ParsedFile {
  const blocks = [...text.matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)].map((m) => m[1]);
  if (!blocks.length) throw new Error('This OFX file has no transactions.');

  const headers = ['Date', 'Description', 'Amount', 'Type'];
  const rows: string[][] = [headers];
  let skipped = 0;
  for (const b of blocks) {
    const f = leaves(b);
    const date = parseOfxDate(f.DTPOSTED ?? f.DTUSER ?? '');
    const amount = parseOfxAmount(f.TRNAMT ?? '');
    if (!date || amount === null) {
      skipped++;
      continue;
    }
    const name = f.NAME ?? f.PAYEE ?? '';
    const memo = f.MEMO ?? '';
    // banks often truncate NAME to 32 chars and put the rest (or a duplicate) in MEMO
    const description = !memo || name.toLowerCase().includes(memo.toLowerCase()) ? name : !name || memo.toLowerCase().startsWith(name.toLowerCase()) ? memo : `${name} ${memo}`;
    rows.push([date, (description || f.TRNTYPE || '(no description)').slice(0, MAX_DESCRIPTION), amount.toFixed(2), (f.TRNTYPE ?? '').toUpperCase()]);
  }

  if (rows.length === 1)
    throw new Error(
      `This OFX file lists ${blocks.length} transaction${blocks.length === 1 ? '' : 's'}, but none of them has a readable date and amount. Try downloading it again, or export a CSV from your bank instead.`,
    );

  const all = leaves(text);
  const kind = /<CCSTMTRS>/i.test(text) ? 'Credit card' : 'Bank';
  const notes = [`${kind} statement in OFX format: ${rows.length - 1} transactions${skipped ? `, ${skipped} unreadable` : ''}.`];
  if (all.ACCTID) notes.push(`Account ending ${all.ACCTID.slice(-4)}${all.CURDEF ? `, currency ${all.CURDEF}` : ''}.`);

  const mapping: ColumnMapping = { headerRow: 0, date: 0, description: 1, amount: 2, debit: -1, credit: -1, type: -1, dateFormat: 'YMD', decimal: '.', flipSign: false };
  return { delimiter: 'ofx', rows, headers, mapping, notes };
}
