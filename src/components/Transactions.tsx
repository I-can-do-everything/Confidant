import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, ChevronLeft, ChevronRight, Filter, Pencil, Search, Sparkles } from 'lucide-react';
import { CATEGORIES } from '../core/categories';
import { parseQuery } from '../core/search';
import type { Txn } from '../core/types';
import { REVIEW_THRESHOLD } from '../lib/analysis';
import { dateLabel, money, signedMoney } from '../lib/format';
import { CategorySelect } from './CategoryPicker';
import { Card, Hint, fieldCls, inputCls } from './ui';

export type TxnFilter = 'all' | 'review' | 'in' | 'out';

export interface TxnView {
  query: string;
  category: string;
  filter: TxnFilter;
}

const PAGE = 50;
const SEARCH_HELP =
  'Words match the description, merchant or account. Add filters: >100 or 50..200 (amount), cat:dining (category), acct:visa (account), 2026 or 2026-03 (period), after:2026-01-01, "exact phrase", and -word to exclude.';

export function Transactions({ txns, view, setView, onCategorize }: { txns: Txn[]; view: TxnView; setView: (v: TxnView) => void; onCategorize: (t: Txn, category: string) => void }) {
  const [page, setPage] = useState(0);
  const query = useMemo(() => parseQuery(view.query), [view.query]);
  const rows = useMemo(() => {
    return txns
      .filter((t) => {
        if (view.category && t.category !== view.category) return false;
        if (view.filter === 'review' && !(t.source === 'model' && t.confidence < REVIEW_THRESHOLD)) return false;
        if (view.filter === 'in' && t.amount <= 0) return false;
        if (view.filter === 'out' && t.amount >= 0) return false;
        if (!query.match(t)) return false;
        return true;
      })
      .sort((a, b) => (view.filter === 'review' ? a.confidence - b.confidence : 0) || b.date - a.date);
  }, [txns, view, query]);
  useEffect(() => setPage(0), [view]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const p = Math.min(page, pages - 1);
  const total = rows.reduce((s, t) => s + t.amount, 0);
  const reviewCount = useMemo(() => txns.filter((t) => t.source === 'model' && t.confidence < REVIEW_THRESHOLD).length, [txns]);

  const chip = (k: TxnFilter, label: string) => (
    <button
      key={k}
      onClick={() => setView({ ...view, filter: k })}
      className={`rounded-md px-2.5 py-1 text-xs ${view.filter === k ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:text-ink'}`}
    >
      {label}
    </button>
  );

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            aria-label="Search transactions"
            className={`${inputCls} pl-8 pr-8`}
            placeholder="Search, or filter: >100  cat:dining  2026-03  -amazon"
            value={view.query}
            onChange={(e) => setView({ ...view, query: e.target.value })}
          />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2">
            <Hint text={SEARCH_HELP} />
          </span>
        </div>
        <select aria-label="Filter by category" className={`${fieldCls} w-auto`} value={view.category} onChange={(e) => setView({ ...view, category: e.target.value })}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji} {c.label}
            </option>
          ))}
        </select>
        <div className="inline-flex rounded-lg border border-line bg-bg p-0.5">
          {chip('all', 'All')}
          {chip('review', `Needs review (${reviewCount})`)}
          {chip('in', 'Money in')}
          {chip('out', 'Money out')}
        </div>
      </div>

      {query.advanced && (
        <p className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
          <Filter size={12} className="text-s1" />
          {query.labels.map((l, i) => (
            <span key={i} className="rounded-md border border-line bg-bg px-1.5 py-0.5 text-ink">
              {l}
            </span>
          ))}
          <span className="ml-1">
            {rows.length.toLocaleString()} match{rows.length === 1 ? '' : 'es'} · net {signedMoney(total)}
          </span>
        </p>
      )}

      {view.filter === 'review' && (
        <p className="mb-3 flex items-start gap-2 rounded-lg border border-s1/30 bg-s1/5 p-2.5 text-xs text-ink-2">
          <Sparkles size={13} className="mt-0.5 shrink-0 text-s1" />
          These are the transactions the model is least sure about, least confident first. Picking a category teaches it that merchant, and every other transaction from the same merchant updates too.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
              <th className="px-2 py-2 font-medium">Date</th>
              <th className="px-2 py-2 font-medium">Merchant</th>
              <th className="px-2 py-2 font-medium">Category</th>
              <th className="px-2 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(p * PAGE, (p + 1) * PAGE).map((t) => (
              <tr key={t.id} className="border-b border-line/40 last:border-0 hover:bg-panel-2/50">
                <td className="whitespace-nowrap px-2 py-1.5 font-mono text-xs text-ink-2">{dateLabel(t.date)}</td>
                <td className="max-w-[380px] px-2 py-1.5">
                  <div className="truncate font-medium">{t.merchant}</div>
                  <div className="truncate text-[11px] text-ink-3" title={t.description}>
                    {t.description}
                    {t.account ? ` · ${t.account}` : ''}
                  </div>
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <CategorySelect value={t.category} onChange={(c) => onCategorize(t, c)} ariaLabel={`Category for ${t.merchant}`} />
                    <Confidence t={t} />
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono">
                  {t.amount > 0 ? <span className="text-good">{signedMoney(t.amount)}</span> : signedMoney(t.amount)}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={4} className="py-10 text-center text-ink-2">
                  {view.filter === 'review' ? 'Nothing to review. Every transaction is confidently categorized.' : 'No transactions match these filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
        <span>
          {rows.length} transactions · net <span className="font-mono text-ink">{signedMoney(total, false)}</span>
          {view.filter === 'out' || view.category ? <> · {money(Math.abs(total))} total</> : null}
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            <button aria-label="Previous page" disabled={p === 0} onClick={() => setPage(p - 1)} className="rounded border border-line p-1 disabled:opacity-30">
              <ChevronLeft size={14} />
            </button>
            Page {p + 1} of {pages}
            <button aria-label="Next page" disabled={p >= pages - 1} onClick={() => setPage(p + 1)} className="rounded border border-line p-1 disabled:opacity-30">
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}

function Confidence({ t }: { t: Txn }) {
  if (t.source === 'user')
    return (
      <span title="Set by you" className="text-ink-3">
        <Pencil size={12} />
      </span>
    );
  if (t.source === 'rule')
    return (
      <span title="Learned from your correction for this merchant" className="text-s3">
        <BadgeCheck size={13} />
      </span>
    );
  const low = t.confidence < REVIEW_THRESHOLD;
  return (
    <span
      title={`Model confidence ${(t.confidence * 100).toFixed(0)}%`}
      className={`rounded px-1 font-mono text-[10px] ${low ? 'bg-[#d28e05]/15 text-[#e8a93a]' : 'text-ink-3'}`}
    >
      {(t.confidence * 100).toFixed(0)}%
    </span>
  );
}
