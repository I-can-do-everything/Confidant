import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Check, ChevronLeft, ChevronRight, CircleHelp, ListFilter, Pencil, Search, X } from 'lucide-react';
import { CATEGORIES } from '../core/categories';
import { parseQuery } from '../core/search';
import type { Txn } from '../core/types';
import { REVIEW_THRESHOLD } from '../lib/analysis';
import evaluation from '../core/evaluation.json';
import { dateLabel, displayName, money, shortDate, signedMoney, signedMoneyIn } from '../lib/format';
import { CategorySelect, categoryLabel } from './CategoryPicker';
import { Choice, EmptyState, Hint, IconButton, TextButton, inputCls, selectCls } from './ui';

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
    <div>
      <div className="z-30 -mx-4 bg-bg px-4 pb-4 sm:-mx-8 sm:px-8 md:sticky md:top-0 md:pt-4 lg:-mx-10 xl:-mx-14 lg:px-10 xl:px-14">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="relative min-w-[14rem] flex-[2_1_18rem]">
            <label htmlFor="txn-search" className="sr-only">
              Search transactions
            </label>
            <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              id="txn-search"
              type="search"
              className={`${inputCls} pl-9 pr-10`}
              placeholder="Search, or try  cat:dining >20  or  2026-03"
              value={view.query}
              onChange={(e) => setView({ ...view, query: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2">
              <Hint label="search filters" text={SEARCH_HELP} />
            </span>
          </div>
          <label className="block flex-[1_1_11rem]">
            <span className="sr-only">Category</span>
            <select className={selectCls} value={view.category} onChange={(e) => setView({ ...view, category: e.target.value })}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <Choice
            label="Show"
            value={view.filter}
            onChange={(filter: TxnFilter) => setView({ ...view, filter })}
            className="no-scrollbar -mx-3 overflow-x-auto"
            options={[
              { value: 'all', label: 'All' },
              {
                value: 'review',
                label: (
                  <>
                    To check <span className="num text-xs text-ink-3">{reviewCount.toLocaleString()}</span>
                  </>
                ),
              },
              { value: 'in', label: 'Money in' },
              { value: 'out', label: 'Money out' },
            ]}
          />
          {filtered && (
            <TextButton onClick={() => setView({ query: '', category: '', filter: 'all' })} className="text-ink-2">
              <X size={14} strokeWidth={1.5} aria-hidden /> Clear filters
            </TextButton>
          )}
        </div>

        {query.advanced && (
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
            <ListFilter size={14} strokeWidth={1.5} className="text-ink-3" aria-hidden />
            <span className="sr-only">Active filters:</span>
            {query.labels.map((l, i) => (
              <code key={i} className="num rounded-xs bg-bg-2 px-1.5 py-0.5 text-xs text-ink">
                {l}
              </code>
            ))}
          </p>
        )}
      </div>

      {view.filter === 'review' && reviewCount > 0 && (
        <p className="mb-6 mt-2 max-w-3xl text-sm text-ink-2">
          These are the lines the model was least sure of, least certain first. Confirm a category with the check mark or pick the right one, and every other transaction from that merchant follows. In a test on {evaluation.testMerchants} merchants it had never seen, it was right{' '}
          <span className="num text-ink">{Math.round(evaluation.unseen.accuracy * 100)}%</span> of the time overall and <span className="num text-ink">{Math.round(evaluation.acceptedAccuracy * 100)}%</span> on the lines it was sure of, which is why only these are left for you.
        </p>
      )}

      <p ref={summaryRef} tabIndex={-1} className="mt-2 text-xs text-ink-3 outline-none" aria-live="polite">
        {summary}
        {pages > 1 && `. Showing ${(p * PAGE + 1).toLocaleString()} to ${Math.min(rows.length, (p + 1) * PAGE).toLocaleString()}.`}
      </p>

      <div ref={listRef} className={`@container mt-3 transition-opacity duration-150 ${stale ? 'opacity-60' : ''}`}>
        {/* A table once the content column can give the merchant real room; the sidebar takes 224px at 1024, so this follows the column, not the screen. */}
        <table className="hidden w-full table-fixed text-sm @min-[44rem]:table">
          <caption className="sr-only">Transactions. Each row has a category picker; changing it teaches Confidant that merchant.</caption>
          <thead>
            <tr className="border-b border-rule text-left text-xs text-ink-3">
              <th scope="col" className="w-28 whitespace-nowrap py-2 pr-4 font-normal">Date</th>
              <th scope="col" className="whitespace-nowrap py-2 pr-4 font-normal">Merchant and description</th>
              <th scope="col" className="w-[17rem] py-2 pr-4 font-normal @min-[60rem]:w-[21rem]">Category</th>
              <th scope="col" className="w-28 py-2 text-right font-normal">Amount</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((t, i) => (
              <tr key={t.id} data-row={i} className="border-b border-rule transition-colors duration-150 hover:bg-bg-2/60">
                <td className="num whitespace-nowrap py-3 pr-4 align-top text-xs leading-5 text-ink-3">{dateLabel(t.date)}</td>
                <td className="py-3 pr-4 align-top">
                  <div className="truncate text-ink">{displayName(t.merchant)}</div>
                  <div className="truncate text-xs text-ink-3" title={t.description}>
                    {t.description}
                    {t.account ? ` · ${t.account}` : ''}
                  </div>
                </td>
                <td className="py-2 pr-4 align-top">
                  <div className="flex items-center gap-2">
                    <CategorySelect value={t.category} onChange={(c) => categorize(t, i, c)} ariaLabel={`Category for ${displayName(t.merchant)} on ${dateLabel(t.date)}`} className="-ml-2 flex-1" />
                    <Confidence t={t} />
                    <ConfirmButton t={t} onConfirm={() => categorize(t, i, t.category)} />
                  </div>
                </td>
                <td className={`num whitespace-nowrap py-3 text-right align-top text-[0.8125rem] leading-5 ${t.amount > 0 ? 'text-good' : 'text-ink'}`}>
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

        {/* Narrow columns: one compact row per transaction */}
        <ul className="border-t border-rule @min-[44rem]:hidden">
          {pageRows.map((t, i) => (
            <li key={t.id} data-row={i} className="border-b border-rule py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-sm text-ink">{displayName(t.merchant)}</span>
                <span className={`num shrink-0 text-right text-[0.8125rem] ${t.amount > 0 ? 'text-good' : 'text-ink'}`}>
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
                <span className="num shrink-0">{shortDate(t.date)}</span>
                <span className="truncate">{t.account || t.description}</span>
              </div>
              <div className="-ml-2 mt-1 flex items-center gap-2">
                <CategorySelect value={t.category} onChange={(c) => categorize(t, i, c)} ariaLabel={`Category for ${displayName(t.merchant)} on ${dateLabel(t.date)}`} className="min-w-0 flex-1" />
                <Confidence t={t} />
                <ConfirmButton t={t} onConfirm={() => categorize(t, i, t.category)} />
              </div>
            </li>
          ))}
        </ul>

        {!rows.length && (
          <EmptyState title={deferred.filter === 'review' ? 'Nothing left to check.' : 'No transactions match these filters.'}>
            {deferred.filter === 'review' ? 'Every transaction is either confidently categorized or follows one of your corrections.' : 'Try removing a filter or a search word.'}
          </EmptyState>
        )}
      </div>

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-6 flex items-center justify-end gap-3 text-xs text-ink-3">
          <IconButton label="Previous page" disabled={p === 0} onClick={() => turn(p - 1)}>
            <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
          </IconButton>
          <span className="tabular">
            Page {p + 1} of {pages}
          </span>
          <IconButton label="Next page" disabled={p >= pages - 1} onClick={() => turn(p + 1)}>
            <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
          </IconButton>
        </nav>
      )}
    </div>
  );
}

/** Accepts a guess that is already right; picking the same option in a select fires no change, so this is the only way. */
function ConfirmButton({ t, onConfirm }: { t: Txn; onConfirm: () => void }) {
  if (!toCheck(t)) return <span className="w-8 shrink-0" aria-hidden />;
  const label = `Confirm ${categoryLabel(t.category)} for ${displayName(t.merchant)}`;
  return (
    <button
      type="button"
      data-confirm
      onClick={onConfirm}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-rule-2 text-ink transition-colors duration-150 hover:border-control hover:bg-bg-2"
    >
      <Check size={16} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

function Confidence({ t }: { t: Txn }) {
  const base = 'inline-flex h-6 w-12 shrink-0 items-center justify-end gap-1 text-xs';
  if (t.source === 'user')
    return (
      <span title="You set this category" className={`${base} text-ink-3`}>
        <Pencil size={12} strokeWidth={1.5} aria-hidden />
        <span className="sr-only">Set by you</span>
      </span>
    );
  if (t.source === 'rule')
    return (
      <span title="Follows your correction for this merchant" className={`${base} text-ink-2`}>
        <BadgeCheck size={14} strokeWidth={1.5} aria-hidden />
        <span className="sr-only">Learned from your correction</span>
      </span>
    );
  const low = t.confidence < REVIEW_THRESHOLD;
  const v = `${(t.confidence * 100).toFixed(0)}%`;
  // Near-certain lines say nothing, so the percentages that remain are the ones worth reading.
  if (t.confidence >= 0.9) return <span aria-hidden className={base} title={`The model is ${v} confident`} />;
  return (
    <span title={`The model is ${v} confident${low ? ', so this is worth checking' : ''}`} className={`${base} num ${low ? 'text-warn' : 'text-ink-3'}`}>
      {low && <CircleHelp size={12} strokeWidth={1.75} aria-hidden />}
      {v}
      <span className="sr-only">{low ? ' confidence, worth checking' : ' confidence'}</span>
    </span>
  );
}
