import { Categorizer } from './classifier';
import type { RawTxn } from './csv';
import { normalizeMerchant } from './merchant';
import type { Txn } from './types';
import { txnId } from './types';

/**
 * Categorize freshly imported rows; ids are stable so re-importing the same file de-duplicates.
 * @param currency Currency for rows that do not carry their own (the one chosen for the file).
 * @param assumed True when that currency was not stated by the file or chosen by the person.
 */
export function buildTxns(raw: RawTxn[], model: Categorizer, account?: string, currency?: string, assumed = false): Txn[] {
  const seen = new Map<string, number>();
  return raw.map((r) => {
    const key = `${r.date}|${r.description}|${r.amount}`;
    const occ = seen.get(key) ?? 0;
    seen.set(key, occ + 1);
    const merchant = normalizeMerchant(r.description);
    const p = model.predict(r.description, r.amount, merchant);
    const t: Txn = { id: txnId(r.date, r.description, r.amount, occ), date: r.date, description: r.description, amount: r.amount, merchant, category: p.category, confidence: p.confidence, source: p.source, account };
    const c = r.currency ?? currency;
    if (c) t.currency = c;
    if (c && !r.currency && assumed) t.ccyAssumed = true;
    return t;
  });
}

/** Re-run the model over transactions, keeping manual edits. */
export function recategorize(txns: Txn[], model: Categorizer): Txn[] {
  return txns.map((t) => {
    if (t.source === 'user') return t;
    const p = model.predict(t.description, t.amount, t.merchant);
    return p.category === t.category && p.confidence === t.confidence && p.source === t.source ? t : { ...t, category: p.category, confidence: p.confidence, source: p.source };
  });
}

/** Merge new transactions into existing ones, skipping ids already present. */
export function mergeTxns(existing: Txn[], incoming: Txn[]): { txns: Txn[]; added: number; duplicates: number } {
  const ids = new Set(existing.map((t) => t.id));
  const fresh = incoming.filter((t) => !ids.has(t.id));
  return { txns: [...existing, ...fresh].sort((a, b) => a.date - b.date), added: fresh.length, duplicates: incoming.length - fresh.length };
}

/**
 * Text cell for CSV export. Descriptions come straight from bank files and are
 * partly written by third parties (merchant descriptors, transfer memos), so a
 * cell that starts with = + - @, a tab or a carriage return is prefixed with a
 * single quote: spreadsheets then show it as text instead of running it as a
 * formula (OWASP "CSV injection"). Every text cell is quoted, with quotes doubled.
 */
export function csvText(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(txns: Txn[], label: (cat: string) => string): string {
  const head = 'date,description,merchant,amount,currency,category,confidence,source';
  // Amounts are exported as imported, each with its own currency, so nothing depends on an exchange rate.
  const body = txns.map((t) =>
    [new Date(t.date * 86_400_000).toISOString().slice(0, 10), csvText(t.description), csvText(t.merchant), (t.orig?.amount ?? t.amount).toFixed(2), t.orig?.currency ?? t.currency ?? '', csvText(label(t.category)), t.confidence.toFixed(3), t.source].join(','),
  );
  return [head, ...body].join('\n') + '\n';
}
