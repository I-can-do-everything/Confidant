/**
 * Builds one labelled table from the cached sources, in Confidant's taxonomy,
 * and splits it by merchant group so that no merchant is in both train and test.
 */
import { readFileSync } from 'node:fs';
import { cachePath } from './fetch';
import { deepamTemplate, mapAditya, mapAthar, mapDeepam, mapExpenseFlow, mapOpencount, mapOpendash, mapSpirit, mapZera } from './mappings';

export interface Row {
  source: string;
  kind: 'txn' | 'dict';
  text: string;
  /** Signed amount when the source has one (negative = money out), otherwise null. */
  amount: number | null;
  label: string;
  group: string;
}

/** Small RFC 4180 reader: quoted fields, doubled quotes, CRLF. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') row.push(field), (field = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field), rows.push(row), (row = []), (field = '');
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const read = (id: string, path: string) => readFileSync(cachePath(id, path), 'utf8');
const csv = (id: string, path: string) => parseCsv(read(id, path));

/** Words that describe the payment rather than the merchant; skipped when picking a group key. */
const GENERIC = new Set(
  'THE A AN OF AND FOR TO FROM ON AT IN BY WITH PAYMENT PAYMENTS PAY PAID PURCHASE PURCHASES AUTHORIZED ORDER ORDERS BILL BILLS ONLINE CARD CHECKCARD DEBIT CREDIT POS SIGNATURE STORE STORES SHOP SHOPPING PAYMT PMT AUTOPAY AUTO RECURRING MONTHLY ANNUAL INC LLC LTD CO CORP COMPANY SERVICES SERVICE SVC TICKET TICKETS BOOKING RIDE TRIP SUBSCRIPTION PREMIUM MY SQ TST SP PP PAYPAL ACH WEB WWW COM US'.split(' '),
);

/**
 * Merchant group: the first distinctive word of the line once bank wrappers,
 * processor prefixes and anything containing a digit are removed. It is kept
 * independent of the app's merchant cleaner so that improving the cleaner can
 * never move a row between train and test. It is deliberately coarse (every
 * "UBER ..." line and every "RESTAURANT ..." line is one group), so a merchant
 * cannot leak into the test set under a slightly different spelling.
 */
export function groupKey(text: string): string {
  const words = text
    .toUpperCase()
    .replace(/[^A-Z0-9&+]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !/\d/.test(w) && !GENERIC.has(w));
  const w = words[0] ?? text.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 12);
  return ALIAS[w] ?? w;
}

/** Abbreviations banks print for the same company. */
const ALIAS: Record<string, string> = { AMZN: 'AMAZON', MSFT: 'MICROSOFT', WM: 'WALMART', WFM: 'WHOLE', PGANDE: 'PG&E', PG: 'PG&E' };

function add(out: Row[], source: string, kind: Row['kind'], text: string, amount: number | null, label: string | null) {
  text = text.replace(/\s+/g, ' ').trim();
  if (!label || !text) return;
  out.push({ source, kind, text, amount, label, group: groupKey(text) });
}

/** At most this many rows per (source, merchant group, label): recurring bills would otherwise dominate the averages. */
export const PER_GROUP_CAP = 8;

export function buildRows(): Row[] {
  const rows: Row[] = [];

  // ZeraBooks
  const labels = new Map(csv('zerabooks', 'data/labels.csv').map((l) => [l.txn_id, l.account]));
  for (const t of csv('zerabooks', 'data/transactions.csv')) add(rows, 'zerabooks', 'txn', t.description, Number(t.amount), mapZera(labels.get(t.txn_id) ?? '', t.description));

  // AlwaysAditya: three overlapping files, de-duplicated on the description
  const seen = new Set<string>();
  for (const f of ['data/labeled_transactions.csv', 'data/train_transactions.csv', 'data/test_transactions.csv'])
    for (const r of csv('alwaysaditya', f)) {
      const k = r.description.toUpperCase();
      if (seen.has(k)) continue;
      seen.add(k);
      add(rows, 'alwaysaditya', 'txn', r.description, null, mapAditya(r.category, r.description));
    }

  // DeepamRor: one line per template
  const tpl = new Set<string>();
  for (const f of ['financial_transactions_train.csv', 'financial_transactions_test.csv'])
    for (const r of csv('deepamror', f)) {
      const t = deepamTemplate(r.transaction_narration);
      if (tpl.has(t)) continue;
      tpl.add(t);
      add(rows, 'deepamror', 'txn', r.transaction_narration, null, mapDeepam(r.transaction_narration));
    }

  // ExpenseFlow: de-duplicated on description + label
  const ef = new Set<string>();
  for (const r of csv('expenseflow', 'data/train.csv')) {
    const k = `${r.Narration}|${r.Category}`;
    if (ef.has(k)) continue;
    ef.add(k);
    add(rows, 'expenseflow', 'txn', r.Narration, Number(r.Amount), mapExpenseFlow(r.Category));
  }

  // keyword dictionaries
  const oc = JSON.parse(read('opencount', 'src/lib/category-keywords.json')) as Record<string, string[]>;
  for (const [g, kws] of Object.entries(oc)) for (const k of kws) add(rows, 'opencount', 'dict', k, null, mapOpencount(g, k));
  const at = JSON.parse(read('athar', 'core/data/src/main/assets/seed_merchant_catalog.json')) as { rules: { pattern: string; category: string }[] };
  for (const r of at.rules) add(rows, 'athar', 'dict', r.pattern.replace(/[%]/g, ''), null, mapAthar(r.category));
  const sp = JSON.parse(read('spiritslo', 'backend/app/category_library/defaults.json')) as { categories: { id: string; keywords?: string[] }[] };
  for (const c of sp.categories) for (const k of c.keywords ?? []) add(rows, 'spiritslo', 'dict', k, null, mapSpirit(c.id, k));
  const od = JSON.parse(read('opendash', 'lib/finance/default-rules.json')) as { rules: { category: string; match: string[] }[] };
  for (const r of od.rules) for (const k of r.match) add(rows, 'opendash', 'dict', k.replace(/\*/g, ' '), null, mapOpendash(r.category, k));

  // cap repeats per merchant group, keeping the first rows in file order
  const count = new Map<string, number>();
  return rows.filter((r) => {
    const k = `${r.source}|${r.group}|${r.label}`;
    const n = (count.get(k) ?? 0) + 1;
    count.set(k, n);
    return n <= PER_GROUP_CAP;
  });
}

/** FNV-1a, so the split is the same on every machine and run. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) (h ^= s.charCodeAt(i)), (h = Math.imul(h, 16777619));
  return h >>> 0;
}

export const SPLIT_SALT = 'confidant-eval-v1';
/** Folds 0-3 are for development (training and tuning by cross-validation); folds 4 and 5, a third of all merchant groups, are the held-out test. */
export const fold = (group: string) => hash(`${SPLIT_SALT}:${group}`) % 6;
export const DEV_FOLDS = [0, 1, 2, 3];
export const isTest = (group: string) => fold(group) >= 4;
