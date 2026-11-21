/**
 * Transaction search with a small filter language.
 *
 *   coffee            text in the description, merchant or account (all words must match)
 *   "whole foods"     exact phrase
 *   -amazon           exclude
 *   >100  <=20  =9.99 amount (absolute value, so it works for money in and out)
 *   50..200           amount range
 *   cat:dining        category, by id or name ("cat:coffee" works too)
 *   acct:visa         account name
 *   2026  2026-03  2026-03-14   year, month or day
 *   after:2026-01-01  before:2026-06-30
 *
 * Unknown `key:value` tokens are searched as text, so nothing a user types is
 * silently dropped.
 */
import { CATEGORIES } from './categories';
import { isoToDay, type Txn } from './types';

type Pred = (t: Txn) => boolean;

export interface ParsedQuery {
  match: Pred;
  /** Human-readable description of each filter, for display. */
  labels: string[];
  /** True when the query uses anything beyond plain words. */
  advanced: boolean;
}

export function tokenize(q: string): string[] {
  const out: string[] = [];
  for (const m of q.matchAll(/(-?)(?:(\w+):)?"([^"]*)"?|(\S+)/g)) {
    if (m[4] !== undefined) out.push(m[4]);
    else out.push(`${m[1]}${m[2] ? m[2] + ':' : ''}"${m[3]}"`);
  }
  return out;
}

const unquote = (s: string) => s.replace(/^"|"$/g, '');
const money = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;

function dateRange(s: string): [number, number] | null {
  let m = /^(\d{4})$/.exec(s);
  if (m) return [isoToDay(`${m[1]}-01-01`), isoToDay(`${m[1]}-12-31`)];
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m && +m[2] >= 1 && +m[2] <= 12) {
    const start = isoToDay(`${m[1]}-${m[2]}-01`);
    const next = +m[2] === 12 ? isoToDay(`${+m[1] + 1}-01-01`) : isoToDay(`${m[1]}-${String(+m[2] + 1).padStart(2, '0')}-01`);
    return [start, next - 1];
  }
  m = /^(\d{4}-\d{2}-\d{2})$/.exec(s);
  if (m && Number.isFinite(isoToDay(m[1]))) return [isoToDay(m[1]), isoToDay(m[1])];
  return null;
}

function categoryIds(v: string): string[] {
  const q = v.toLowerCase();
  const exact = CATEGORIES.filter((c) => c.id === q);
  if (exact.length) return exact.map((c) => c.id);
  return CATEGORIES.filter((c) => c.id.startsWith(q) || c.label.toLowerCase().split(/[^a-z]+/).some((w) => w && w.startsWith(q))).map((c) => c.id);
}

export function parseQuery(q: string): ParsedQuery {
  const preds: Pred[] = [];
  const labels: string[] = [];
  let advanced = false;
  const text = (t: Txn) => `${t.description} ${t.merchant} ${t.account ?? ''}`.toLowerCase();

  for (const raw of tokenize(q.trim())) {
    const neg = raw.startsWith('-') && raw.length > 1 && !/^-\d/.test(raw);
    const tok = neg ? raw.slice(1) : raw;
    let pred: Pred | null = null;
    let label = '';

    const cmp = /^(>=|<=|>|<|=)\$?(\d+(?:\.\d+)?)$/.exec(tok);
    const range = /^\$?(\d+(?:\.\d+)?)\.\.\$?(\d+(?:\.\d+)?)$/.exec(tok);
    const kv = /^(\w+):(.+)$/.exec(tok);
    const dr = dateRange(tok);

    if (cmp) {
      const n = Number(cmp[2]);
      const op = cmp[1];
      pred = (t) => {
        const a = Math.abs(t.amount);
        return op === '>' ? a > n : op === '<' ? a < n : op === '>=' ? a >= n : op === '<=' ? a <= n : Math.abs(a - n) < 0.005;
      };
      label = `amount ${op === '=' ? '=' : op.replace('>=', '≥').replace('<=', '≤')} ${money(n)}`;
    } else if (range) {
      const [lo, hi] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b);
      pred = (t) => Math.abs(t.amount) >= lo && Math.abs(t.amount) <= hi;
      label = `amount ${money(lo)} to ${money(hi)}`;
    } else if (dr) {
      pred = (t) => t.date >= dr[0] && t.date <= dr[1];
      label = tok;
    } else if (kv) {
      const key = kv[1].toLowerCase();
      const v = unquote(kv[2]);
      if (key === 'cat' || key === 'category') {
        const ids = categoryIds(v);
        pred = (t) => ids.includes(t.category);
        label = ids.length ? ids.map((id) => CATEGORIES.find((c) => c.id === id)!.label).join(' or ') : `category “${v}” (none)`;
      } else if (key === 'acct' || key === 'account') {
        const s = v.toLowerCase();
        pred = (t) => (t.account ?? '').toLowerCase().includes(s);
        label = `account “${v}”`;
      } else if (key === 'merchant') {
        const s = v.toLowerCase();
        pred = (t) => t.merchant.toLowerCase().includes(s);
        label = `merchant “${v}”`;
      } else if ((key === 'after' || key === 'before') && dateRange(v)) {
        const [lo, hi] = dateRange(v)!;
        pred = key === 'after' ? (t) => t.date > hi : (t) => t.date < lo;
        label = `${key} ${v}`;
      }
    }

    if (pred) advanced = true;
    else {
      const s = unquote(tok).toLowerCase();
      if (!s) continue;
      pred = (t) => text(t).includes(s);
      label = `“${unquote(tok)}”`;
    }
    if (neg) {
      const p = pred;
      pred = (t) => !p(t);
      label = `not ${label}`;
      advanced = true;
    }
    preds.push(pred);
    labels.push(label);
  }
  return { match: (t) => preds.every((p) => p(t)), labels, advanced };
}
