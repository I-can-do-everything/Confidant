import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, OctagonAlert, Plus, Trash2, History } from 'lucide-react';
import { CATEGORIES, CATEGORY_MAP } from '../core/categories';
import { budgetStatus, suggestBudgets } from '../core/insights';
import type { Txn } from '../core/types';
import type { Analysis } from '../lib/analysis';
import { money, monthLabel } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { Button, EmptyState, Field, Figures, IconButton, SectionHead, TextButton, selectCls } from './ui';

export function Budgets({ txns, analysis, budgets, setBudgets }: { txns: Txn[]; analysis: Analysis; budgets: Record<string, number>; setBudgets: (b: Record<string, number>) => void }) {
  const monthKeys = analysis.months.map((m) => m.month);
  const [month, setMonth] = useState(monthKeys[monthKeys.length - 1] ?? '');
  const m = monthKeys.includes(month) ? month : monthKeys[monthKeys.length - 1];
  const prior = analysis.full.filter((x) => x.month !== m);
  const sorted = useMemo(() => budgetStatus(txns, budgets, m, prior.length ? prior : analysis.full), [txns, budgets, m, prior, analysis.full]);
  // While a limit is being edited the rows keep their order, so the field never moves under the pointer.
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const rows = useMemo(() => {
    if (!frozen) return sorted;
    const at = (c: string) => {
      const i = frozen.indexOf(c);
      return i < 0 ? frozen.length : i;
    };
    return [...sorted].sort((a, b) => at(a.category) - at(b.category));
  }, [sorted, frozen]);
  const isLatest = m === monthKeys[monthKeys.length - 1];
  const totalLimit = rows.reduce((s, r) => s + r.limit, 0);
  const totalSpent = rows.reduce((s, r) => s + r.spent, 0);
  const over = rows.filter((r) => r.spent > r.limit).length;
  const available = CATEGORIES.filter((c) => !c.income && !c.transfer && !(c.id in budgets));
  // The category being added, or empty while the add row is folded away behind its link.
  const [adding, setAdding] = useState('');
  const addRef = useRef<HTMLSelectElement>(null);
  const reopen = useRef(false);
  const closeAdd = () => {
    reopen.current = true;
    setAdding('');
  };
  // Opening the row moves focus to its menu; closing it returns focus to the link that opened it.
  const open = adding !== '';
  useEffect(() => {
    if (open) addRef.current?.focus();
    else if (reopen.current) {
      reopen.current = false;
      (document.getElementById('add-budget') ?? document.getElementById('budget-list'))?.focus();
    }
  }, [open]);
  const listRef = useRef<HTMLUListElement>(null);
  const refocus = useRef<number | null>(null);
  const count = Object.keys(budgets).length;
  // After removing a budget, put focus on the remove button that took its place (or the "Add a budget" picker).
  useEffect(() => {
    const i = refocus.current;
    if (i == null) return;
    refocus.current = null;
    const items = listRef.current?.children;
    const next = items?.length ? items[Math.min(i, items.length - 1)].querySelector<HTMLElement>('button') : null;
    (next ?? document.getElementById('add-budget'))?.focus();
  }, [count]);
  const suggested = useMemo(() => suggestBudgets(analysis.full), [analysis.full]);
  const missing = Object.keys(suggested).filter((k) => !(k in budgets)).length;

  const left = totalLimit - totalSpent;

  return (
    <div>
      <Figures
        items={[
          { label: 'Spent', value: money(totalSpent), detail: `of ${money(totalLimit)} budgeted in ${monthLabel(m ?? '')}` },
          left >= 0 ? { label: 'Left', value: money(left), detail: isLatest ? 'across every budget this month' : 'unspent that month' } : { label: 'Over by', value: money(left), detail: 'across every budget', tone: 'bad' },
          { label: 'Over the limit', value: String(over), detail: over ? `${over === 1 ? 'category' : 'categories'} past ${over === 1 ? 'its' : 'their'} budget` : 'Every category within budget', tone: over ? 'bad' : undefined },
        ]}
      />

      <div className="mt-14 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <Field label="Month" className="w-48">
          <select className={selectCls} value={m} onChange={(e) => setMonth(e.target.value)}>
            {[...monthKeys].reverse().map((k) => (
              <option key={k} value={k}>
                {monthLabel(k)}
              </option>
            ))}
          </select>
        </Field>
        {missing ? (
          <Button
            size="md"
            onClick={() => {
              setBudgets({ ...suggested, ...budgets });
              // The button goes once every category has a limit, so hand focus to the list it just filled.
              requestAnimationFrame(() => document.getElementById('budget-list')?.focus());
            }}
            title="Adds a budget for every category you spend in, based on your monthly average. Existing limits are kept."
          >
            <History size={16} strokeWidth={1.5} aria-hidden /> Suggest {missing} more from history
          </Button>
        ) : (
          <p className="pb-2.5 text-sm text-ink-3">Every category you spend in has a limit.</p>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {money(totalSpent)} spent of {money(totalLimit)} budgeted{over ? `, with ${over} categor${over === 1 ? 'y' : 'ies'} over the limit` : ''}.
      </p>

      <section aria-labelledby="budget-list" className="mt-10">
        <SectionHead id="budget-list" title="Monthly limits">
          {isLatest && rows.length > 0 && <span>The upright mark shows where a category will end the month at its current pace</span>}
        </SectionHead>
        {rows.length === 0 && (
          <div className="mt-3">
            <EmptyState title="No budgets yet.">Suggest them from your history above, or add a single category below.</EmptyState>
          </div>
        )}
        <ul
          ref={listRef}
          className="mt-3 border-b border-rule empty:hidden"
          onFocus={() => {
            if (!frozen) setFrozen(rows.map((r) => r.category));
          }}
          onBlur={(e) => {
            if (!listRef.current?.contains(e.relatedTarget as Node)) setFrozen(null);
          }}
        >
          {rows.map((r, index) => {
            const ratio = r.spent / r.limit;
            const proj = r.projected / r.limit;
            const state = ratio > 1 ? 'over' : isLatest && proj > 1.05 ? 'pace' : ratio > 0.85 ? 'near' : 'ok';
            const S = {
              over: { fill: 'bg-bad', text: 'text-bad', icon: OctagonAlert, label: `Over by ${money(r.spent - r.limit)}` },
              pace: { fill: 'bg-warn', text: 'text-warn', icon: CircleAlert, label: `Heading for ${money(r.projected)}` },
              near: { fill: 'bg-warn', text: 'text-warn', icon: CircleAlert, label: `${money(r.limit - r.spent)} left` },
              ok: { fill: 'bg-good', text: 'text-good', icon: CircleCheck, label: `${money(r.limit - r.spent)} left` },
            }[state];
            const name = CATEGORY_MAP[r.category]?.label ?? r.category;
            return (
              <li key={r.category} className="grid grid-cols-1 items-center gap-x-10 gap-y-3 border-t border-rule py-4 md:grid-cols-[12rem_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <CategoryLabel id={r.category} className="text-sm text-ink" />
                  <div className="mt-0.5 pl-4 text-xs text-ink-3">
                    Usually <span className="num">{money(r.average)}</span> a month
                  </div>
                </div>
                <div>
                  <div
                    className="relative h-1.5 rounded-[2px] bg-rule"
                    role="meter"
                    aria-label={`${name} budget used`}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(r.limit)}
                    aria-valuenow={Math.round(r.spent)}
                    aria-valuetext={`${money(r.spent)} of ${money(r.limit)}. ${S.label}.`}
                  >
                    <div className={`h-1.5 rounded-[2px] ${S.fill}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                    {isLatest && proj > ratio && proj <= 1.5 && (
                      <div className="absolute -top-1 h-3.5 w-0.5 rounded-[1px] bg-ink" style={{ left: `calc(${Math.min(100, proj * 100)}% - 1px)` }} title={`At this pace: ${money(r.projected)} by month end`} />
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs">
                    <span className="text-ink-3">
                      <span className="num text-ink">{money(r.spent)}</span> of <span className="num">{money(r.limit)}</span>
                    </span>
                    <span className={`inline-flex items-center gap-1 ${S.text}`}>
                      <S.icon size={14} strokeWidth={1.5} aria-hidden /> {S.label}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 md:justify-end">
                  <LimitInput name={name} value={r.limit} onCommit={(v) => setBudgets({ ...budgets, [r.category]: v })} />
                  <IconButton
                    label={`Remove the ${name} budget`}
                    onClick={() => {
                      refocus.current = index;
                      const { [r.category]: _, ...rest } = budgets;
                      void _;
                      setBudgets(rest);
                    }}
                  >
                    <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ul>
        {available.length > 0 &&
          (adding ? (
            <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-3">
              <Field label="Add a budget for" className="w-60">
                <select id="add-budget-category" ref={addRef} className={selectCls} value={adding} onChange={(e) => setAdding(e.target.value)}>
                  {available.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Button
                onClick={() => {
                  const avg = analysis.full.length ? analysis.full.reduce((s, x) => s + (x.byCategory[adding] ?? 0), 0) / analysis.full.length : 0;
                  setBudgets({ ...budgets, [adding]: Math.max(10, Math.ceil(avg / 10) * 10) });
                  closeAdd();
                }}
              >
                <Plus size={16} strokeWidth={1.5} aria-hidden /> Add budget
              </Button>
              <TextButton onClick={closeAdd} className="mb-1 text-ink-2">
                Cancel
              </TextButton>
            </div>
          ) : (
            <TextButton id="add-budget" onClick={() => setAdding(available[0].id)} className="mt-4 text-ink-2">
              <Plus size={14} strokeWidth={1.5} aria-hidden /> {rows.length ? 'Add a budget for another category' : 'Add a budget for one category'}
            </TextButton>
          ))}
      </section>
    </div>
  );
}

/**
 * Limit field that edits a draft and saves on Enter or when focus leaves. An empty or zero field is
 * never saved (removing a budget is the bin button's job), so select-all-and-type works as expected.
 */
function LimitInput({ name, value, onCommit }: { name: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const errId = useId();
  const parsed = draft === null ? value : Number(draft.replace(/[^\d.]/g, ''));
  const invalid = draft !== null && draft.trim() !== '' && !(parsed > 0);
  const commit = () => {
    if (draft === null) return;
    if (parsed > 0 && Number.isFinite(parsed) && parsed !== value) onCommit(Math.round(parsed * 100) / 100);
    setDraft(null);
  };
  return (
    <label className="flex items-center gap-2 text-xs text-ink-3">
      Limit
      <span className="relative">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Monthly limit for ${name}`}
          aria-invalid={invalid || undefined}
          aria-describedby={draft !== null ? errId : undefined}
          className={`num min-h-8 w-24 rounded-none border-0 border-b bg-transparent px-1 text-right text-[0.8125rem] text-ink transition-colors duration-150 hover:border-ink-3 focus-visible:border-ink ${invalid ? 'border-bad' : 'border-control'}`}
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape' && draft !== null) {
              e.stopPropagation();
              setDraft(null);
            }
          }}
        />
        <span id={errId} className="sr-only">
          {draft !== null && (draft.trim() === '' || invalid ? `Enter an amount above zero. Leaving the field keeps ${money(value)}.` : 'Press Enter or leave the field to save.')}
        </span>
      </span>
    </label>
  );
}
