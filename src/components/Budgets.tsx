import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, OctagonAlert, Plus, Trash2, History } from 'lucide-react';
import { CATEGORIES, CATEGORY_MAP } from '../core/categories';
import { budgetStatus, suggestBudgets } from '../core/insights';
import type { Txn } from '../core/types';
import type { Analysis } from '../lib/analysis';
import { money, monthLabel } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { Button, Card, IconButton, fieldCls } from './ui';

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
  const [adding, setAdding] = useState('');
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-2">Month</span>
            <select className={`${fieldCls} w-auto`} value={m} onChange={(e) => setMonth(e.target.value)}>
              {[...monthKeys].reverse().map((k) => (
                <option key={k} value={k}>
                  {monthLabel(k)}
                </option>
              ))}
            </select>
          </label>
          <p className="pb-2 text-sm text-ink-2" aria-live="polite">
            <span className="num text-ink">{money(totalSpent)}</span> spent of <span className="num text-ink">{money(totalLimit)}</span> budgeted
            {over ? `, with ${over} categor${over === 1 ? 'y' : 'ies'} over the limit` : ''}.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => setBudgets({ ...suggested, ...budgets })}
          disabled={!missing}
          title={missing ? 'Adds a budget for every category you spend in, based on your monthly average. Existing limits are kept.' : 'Every category you spend in already has a budget.'}
        >
          <History size={15} aria-hidden /> {missing ? `Suggest ${missing} more from history` : 'All categories budgeted'}
        </Button>
      </div>

      <Card>
        {rows.length === 0 && (
          <div className="py-8 text-center">
            <p className="font-medium text-ink">No budgets yet.</p>
            <p className="mt-1 text-sm text-ink-2">Suggest them from your history above, or add a single category below.</p>
          </div>
        )}
        <ul
          ref={listRef}
          className="divide-y divide-line"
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
              <li key={r.category} className="grid grid-cols-1 items-center gap-x-6 gap-y-2 py-3.5 md:grid-cols-[13rem_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <CategoryLabel id={r.category} className="font-medium text-ink" />
                  <div className="text-xs text-ink-2">
                    Usually <span className="num">{money(r.average)}</span> a month
                  </div>
                </div>
                <div>
                  <div
                    className="relative h-2.5 rounded-full bg-surface-2 ring-1 ring-line ring-inset"
                    role="meter"
                    aria-label={`${name} budget used`}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(r.limit)}
                    aria-valuenow={Math.round(r.spent)}
                    aria-valuetext={`${money(r.spent)} of ${money(r.limit)}. ${S.label}.`}
                  >
                    <div className={`h-2.5 rounded-full ${S.fill}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                    {isLatest && proj > ratio && proj <= 1.5 && (
                      <div className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-ink" style={{ left: `calc(${Math.min(100, proj * 100)}% - 1px)` }} title={`At this pace: ${money(r.projected)} by month end`} />
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-sm">
                    <span className="text-ink-2">
                      <span className="num text-ink">{money(r.spent)}</span> of <span className="num">{money(r.limit)}</span>
                    </span>
                    <span className={`inline-flex items-center gap-1 ${S.text}`}>
                      <S.icon size={14} aria-hidden /> {S.label}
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
                    <Trash2 size={16} aria-hidden />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ul>
        {available.length > 0 && (
          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-4">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink-2">Add a budget for</span>
              <select id="add-budget" className={`${fieldCls} w-auto`} value={adding} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Choose a category</option>
                {available.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              size="sm"
              className="min-h-9"
              disabled={!adding}
              title={adding ? undefined : 'Choose a category first'}
              onClick={() => {
                const avg = analysis.full.length ? analysis.full.reduce((s, x) => s + (x.byCategory[adding] ?? 0), 0) / analysis.full.length : 0;
                setBudgets({ ...budgets, [adding]: Math.max(10, Math.ceil(avg / 10) * 10) });
                setAdding('');
              }}
            >
              <Plus size={15} aria-hidden /> Add budget
            </Button>
            {!adding && <span className="pb-2 text-xs text-ink-3">Choose a category to enable this.</span>}
          </div>
        )}
      </Card>
      {isLatest && rows.length > 0 && <p className="text-sm text-ink-2">The thin upright marker on a bar shows where that category will end the month if you keep spending at the current pace.</p>}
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
    <label className="flex items-center gap-2 text-sm text-ink-2">
      Limit
      <span className="relative">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Monthly limit for ${name}`}
          aria-invalid={invalid || undefined}
          aria-describedby={draft !== null ? errId : undefined}
          className={`${fieldCls} num w-28 ${invalid ? 'border-bad' : ''}`}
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
