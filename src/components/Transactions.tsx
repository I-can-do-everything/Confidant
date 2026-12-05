import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Check, ChevronLeft, ChevronRight, CircleHelp, ListFilter, Pencil, Search, X } from 'lucide-react';
import { CATEGORIES } from '../core/categories';
import { parseQuery } from '../core/search';
import type { Txn } from '../core/types';
import { REVIEW_THRESHOLD } from '../lib/analysis';
import { dateLabel, money, shortDate, signedMoney, signedMoneyIn } from '../lib/format';
import { CategorySelect, categoryLabel } from './CategoryPicker';
import { Hint, IconButton, Notice, Segmented, fieldCls, inputCls } from './ui';

export type TxnFilter = 'all' | 'review' | 'in' | 'out';

export interface TxnView {
  query: string;
  category: string;
  filter: TxnFilter;
}

const PAGE = 50;
const SEARCH_HELP =
  'Plain words match the description, merchant or account. You can also filter by amount with >100 or 50..200, by category with cat:dining, by account with acct:visa, by period with 2026 or 2026-03, by date with after:2026-01-01, and you can use "an exact phrase" or -word to exclude something.';

const toCheck = (t: Txn) => t.source === 'model' && t.confidence < REVIEW_THRESHOLD;

export function Transactions({
  txns,
  view,
  setView,
  onCategorize,
  busy = false,
}: {
  txns: Txn[];
  view: TxnView;
  setView: (v: TxnView) => void;
  onCategorize: (t: Txn, category: string) => void;
  /** True while a correction is being applied. */
  busy?: boolean;
}) {
  const [page, setPage] = useState(0);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** Row position of the last correction, so focus can move to the row that takes its place. */
  const refocus = useRef<{ index: number; id: string } | null>(null);
  const pageMoved = useRef(false);
  // Filtering runs on a deferred copy of the view, so typing in the search box never waits for the list.
  const deferred = useDeferredValue(view);
  const stale = deferred !== view;
  const query = useMemo(() => parseQuery(deferred.query), [deferred.query]);
  const rows = useMemo(() => {
    return txns
      .filter((t) => {
        if (deferred.category && t.category !== deferred.category) return false;
        if (deferred.filter === 'review' && !toCheck(t)) return false;
        if (deferred.filter === 'in' && t.amount <= 0) return false;
        if (deferred.filter === 'out' && t.amount >= 0) return false;
        if (!query.match(t)) return false;
        return true;
      })
      .sort((a, b) => (deferred.filter === 'review' ? a.confidence - b.confidence : 0) || b.date - a.date);
  }, [txns, deferred, query]);
  useEffect(() => setPage(0), [deferred.query, deferred.category, deferred.filter]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const p = Math.min(page, pages - 1);
  const total = rows.reduce((s, t) => s + t.amount, 0);
  const reviewCount = useMemo(() => txns.filter(toCheck).length, [txns]);
  const pageRows = rows.slice(p * PAGE, (p + 1) * PAGE);
  const filtered = !!(view.query || view.category || view.filter !== 'all');

  const categorize = (t: Txn, index: number, category: string) => {
    refocus.current = { index, id: t.id };
    onCategorize(t, category);
  };

  // A corrected row can leave the list (in "To check" it always does). When it does, move focus to the
  // row that took its place instead of losing it to the page, so working through the queue stays on the keyboard.
  useLayoutEffect(() => {
    const r = refocus.current;
    if (!r || busy) return;
    refocus.current = null;
    const root = listRef.current;
    if (!root || root.contains(document.activeElement)) return;
    const visible = (el: Element) => el.getClientRects().length > 0;
    const items = [...root.querySelectorAll<HTMLElement>('[data-row]')].filter(visible);
    const target = items[Math.min(r.index, items.length - 1)];
    (target?.querySelector<HTMLElement>('[data-confirm]') ?? target?.querySelector<HTMLElement>('select') ?? summaryRef.current)?.focus();
  }, [pageRows, busy]);

  // After a page change, bring the start of the new page into view and put focus there.
  useEffect(() => {
    if (!pageMoved.current) return;
    pageMoved.current = false;
    summaryRef.current?.scrollIntoView({ block: 'start' });
    summaryRef.current?.focus({ preventScroll: true });
  }, [p]);
  const turn = (n: number) => {
    pageMoved.current = true;
    setPage(n);
  };

  const summary = `${rows.length.toLocaleString()} transaction${rows.length === 1 ? '' : 's'}, net ${signedMoney(total, false)}${deferred.filter === 'out' || deferred.category ? `, ${money(Math.abs(total))} in total` : ''}`;

  return (
    <div className="rounded-lg border border-line bg-surface">
      <div className="z-30 rounded-t-lg border-b border-line bg-surface p-3 sm:p-4 md:sticky md:top-[var(--header-h)]">
        <div className="flex flex-wrap items-end gap-2">
          <div className="relative min-w-[14rem] flex-[2_1_18rem]">
            <label htmlFor="txn-search" className="mb-1 flex items-center gap-1 text-sm font-medium text-ink-2">
              Search
              <Hint label="search filters" text={SEARCH_HELP} />
            </label>
            <Search size={15} className="pointer-events-none absolute bottom-2.5 left-2.5 text-ink-3" aria-hidden />
            <input
              id="txn-search"
              type="search"
              className={`${inputCls} pl-8`}
              placeholder="Try  cat:dining >20  or  2026-03"
              value={view.query}
              onChange={(e) => setView({ ...view, query: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <label className="block flex-[1_1_11rem]">
            <span className="mb-1 block text-sm font-medium text-ink-2">Category</span>
            <select className={`${fieldCls} w-full`} value={view.category} onChange={(e) => setView({ ...view, category: e.target.value })}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <Segmented
            label="Show"
            size="md"
            value={view.filter}
            onChange={(filter) => setView({ ...view, filter })}
            className="overflow-x-auto"
            options={[
              { value: 'all', label: 'All' },
              { value: 'review', label: `To check (${reviewCount})` },
              { value: 'in', label: 'Money in' },
              { value: 'out', label: 'Money out' },
            ]}
          />
          {filtered && (
            <button onClick={() => setView({ query: '', category: '', filter: 'all' })} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
              <X size={14} aria-hidden /> Clear filters
            </button>
          )}
        </div>

        {query.advanced && (
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-ink-2">
            <ListFilter size={14} className="text-accent" aria-hidden />
            <span className="sr-only">Active filters:</span>
            {query.labels.map((l, i) => (
              <code key={i} className="rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-ink">
                {l}
              </code>
            ))}
          </p>
        )}
      </div>

      <div className="p-3 sm:p-4">
        {view.filter === 'review' && reviewCount > 0 && (
          <Notice className="mb-4">
            These are the transactions the model is least sure about, with the least certain first. If the category shown is right, confirm it with the check mark; if not, pick the right one. Either way Confidant learns that merchant, and every other transaction from it follows.
          </Notice>
        )}

        <p ref={summaryRef} tabIndex={-1} className="mb-2 text-sm text-ink-2 outline-none" aria-live="polite">
          {summary}
          {pages > 1 && `. Showing ${(p * PAGE + 1).toLocaleString()} to ${Math.min(rows.length, (p + 1) * PAGE).toLocaleString()}.`}
        </p>

        <div ref={listRef} className={`transition-opacity duration-150 ${stale ? 'opacity-60' : ''}`}>
          {/* Wide screens: a table */}
          <table className="hidden w-full text-sm md:table">
            <caption className="sr-only">Transactions. Each row has a category picker; changing it teaches Confidant that merchant.</caption>
            <thead>
              <tr className="border-b border-line text-left text-ink-2">
                <th scope="col" className="w-32 px-2 py-2 font-medium">Date</th>
                <th scope="col" className="px-2 py-2 font-medium">Merchant and description</th>
                <th scope="col" className="w-80 px-2 py-2 font-medium">Category</th>
                <th scope="col" className="w-32 px-2 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((t, i) => (
                <tr key={t.id} data-row={i} className="border-b border-line transition-colors duration-150 last:border-0 hover:bg-surface-2/60">
                  <td className="tabular whitespace-nowrap px-2 py-2 text-ink-2">{dateLabel(t.date)}</td>
                  <td className="max-w-0 px-2 py-2">
                    <div className="truncate font-medium text-ink">{t.merchant}</div>
                    <div className="truncate text-xs text-ink-3" title={t.description}>
                      {t.description}
                      {t.account ? ` · ${t.account}` : ''}
                    </div>
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <CategorySelect value={t.category} onChange={(c) => categorize(t, i, c)} ariaLabel={`Category for ${t.merchant} on ${dateLabel(t.date)}`} className="flex-1" />
                      <Confidence t={t} />
                      <ConfirmButton t={t} onConfirm={() => categorize(t, i, t.category)} />
                    </div>
                  </td>
                  <td className={`num whitespace-nowrap px-2 py-2 text-right ${t.amount > 0 ? 'text-good' : 'text-ink'}`}>
                    {signedMoney(t.amount)}
                    {t.orig && (
                      <span className="block text-xs text-ink-3">
                        <span className="sr-only">converted from </span>
                        {signedMoneyIn(t.orig.amount, t.orig.currency)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Phones: one compact row per transaction */}
          <ul className="divide-y divide-line md:hidden">
            {pageRows.map((t, i) => (
              <li key={t.id} data-row={i} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium text-ink">{t.merchant}</span>
                  <span className={`num shrink-0 text-right text-sm ${t.amount > 0 ? 'text-good' : 'text-ink'}`}>
                    {signedMoney(t.amount)}
                    {t.orig && (
                      <span className="block text-xs text-ink-3">
                        <span className="sr-only">converted from </span>
                        {signedMoneyIn(t.orig.amount, t.orig.currency)}
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-3">
                  <span className="tabular shrink-0">{shortDate(t.date)}</span>
                  <span className="truncate">{t.account || t.description}</span>
                </div>
                <div className="-ml-1 mt-1 flex items-center gap-1.5">
                  <CategorySelect value={t.category} onChange={(c) => categorize(t, i, c)} ariaLabel={`Category for ${t.merchant} on ${dateLabel(t.date)}`} className="min-w-0 flex-1" />
                  <Confidence t={t} />
                  <ConfirmButton t={t} onConfirm={() => categorize(t, i, t.category)} />
                </div>
              </li>
            ))}
          </ul>

          {!rows.length && (
            <div className="py-12 text-center">
              <p className="font-medium text-ink">{deferred.filter === 'review' ? 'Nothing left to check.' : 'No transactions match these filters.'}</p>
              <p className="mt-1 text-sm text-ink-2">
                {deferred.filter === 'review' ? 'Every transaction is either confidently categorized or follows one of your corrections.' : 'Try removing a filter or a search word.'}
              </p>
            </div>
          )}
        </div>

        {pages > 1 && (
          <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-2 text-sm text-ink-2">
            <IconButton label="Previous page" disabled={p === 0} onClick={() => turn(p - 1)} className="border border-line-strong">
              <ChevronLeft size={16} aria-hidden />
            </IconButton>
            <span className="tabular">
              Page {p + 1} of {pages}
            </span>
            <IconButton label="Next page" disabled={p >= pages - 1} onClick={() => turn(p + 1)} className="border border-line-strong">
              <ChevronRight size={16} aria-hidden />
            </IconButton>
          </nav>
        )}
      </div>
    </div>
  );
}

/** Accepts a guess that is already right; picking the same option in a select fires no change, so this is the only way. */
function ConfirmButton({ t, onConfirm }: { t: Txn; onConfirm: () => void }) {
  if (!toCheck(t)) return null;
  const label = `Confirm ${categoryLabel(t.category)} for ${t.merchant}`;
  return (
    <button
      type="button"
      data-confirm
      onClick={onConfirm}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line-strong text-accent transition-colors duration-150 hover:border-accent hover:bg-accent-soft"
    >
      <Check size={16} aria-hidden />
    </button>
  );
}

function Confidence({ t }: { t: Txn }) {
  const base = 'inline-flex h-6 w-[3.75rem] shrink-0 items-center justify-end gap-1 rounded-sm px-1.5 text-xs';
  if (t.source === 'user')
    return (
      <span title="You set this category" className={`${base} text-ink-3`}>
        <Pencil size={12} aria-hidden />
        <span className="sr-only">Set by you</span>
      </span>
    );
  if (t.source === 'rule')
    return (
      <span title="Follows your correction for this merchant" className={`${base} text-accent`}>
        <BadgeCheck size={14} aria-hidden />
        <span className="sr-only">Learned from your correction</span>
      </span>
    );
  const low = t.confidence < REVIEW_THRESHOLD;
  const v = `${(t.confidence * 100).toFixed(0)}%`;
  return (
    <span title={`The model is ${v} confident${low ? ', so this is worth checking' : ''}`} className={`${base} num ${low ? 'bg-warn-soft text-warn' : 'text-ink-3'}`}>
      {low && <CircleHelp size={12} aria-hidden />}
      {v}
      <span className="sr-only">{low ? ' confidence, worth checking' : ' confidence'}</span>
    </span>
  );
}
