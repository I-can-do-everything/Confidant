import { useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, Plus, Trash2, Wand2, OctagonAlert } from 'lucide-react';
import { CATEGORIES, CATEGORY_MAP } from '../core/categories';
import { budgetStatus, suggestBudgets } from '../core/insights';
import type { Txn } from '../core/types';
import type { Analysis } from '../lib/analysis';
import { money, monthLabel } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { Button, Card, fieldCls } from './ui';

export function Budgets({ txns, analysis, budgets, setBudgets }: { txns: Txn[]; analysis: Analysis; budgets: Record<string, number>; setBudgets: (b: Record<string, number>) => void }) {
  const monthKeys = analysis.months.map((m) => m.month);
  const [month, setMonth] = useState(monthKeys[monthKeys.length - 1] ?? '');
  const m = monthKeys.includes(month) ? month : monthKeys[monthKeys.length - 1];
  const prior = analysis.full.filter((x) => x.month !== m);
  const rows = useMemo(() => budgetStatus(txns, budgets, m, prior.length ? prior : analysis.full), [txns, budgets, m, prior, analysis.full]);
  const isLatest = m === monthKeys[monthKeys.length - 1];
  const totalLimit = rows.reduce((s, r) => s + r.limit, 0);
  const totalSpent = rows.reduce((s, r) => s + r.spent, 0);
  const available = CATEGORIES.filter((c) => !c.income && !c.transfer && !(c.id in budgets));
  const [adding, setAdding] = useState('');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <select aria-label="Month" className={`${fieldCls} w-auto`} value={m} onChange={(e) => setMonth(e.target.value)}>
            {[...monthKeys].reverse().map((k) => (
              <option key={k} value={k}>
                {monthLabel(k)}
              </option>
            ))}
          </select>
          <span className="text-sm text-ink-2">
            {money(totalSpent)} of {money(totalLimit)} budgeted
          </span>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setBudgets({ ...suggestBudgets(analysis.full), ...budgets })} title="Fill in budgets from your average monthly spending">
            <Wand2 size={14} /> Suggest from history
          </Button>
        </div>
      </div>

      <Card>
        {rows.length === 0 && <p className="py-6 text-center text-sm text-ink-2">No budgets yet. Use “Suggest from history” or add a category below.</p>}
        <ul className="divide-y divide-line/50">
          {rows.map((r) => {
            const ratio = r.spent / r.limit;
            const proj = r.projected / r.limit;
            const state = ratio > 1 ? 'over' : isLatest && proj > 1.05 ? 'pace' : ratio > 0.85 ? 'near' : 'ok';
            const S = {
              over: { cls: 'bg-[#dc3c3d]', text: 'text-[#eb6263]', icon: OctagonAlert, label: `Over by ${money(r.spent - r.limit)}` },
              pace: { cls: 'bg-[#d28e05]', text: 'text-[#e8a93a]', icon: CircleAlert, label: `On pace for ${money(r.projected)}` },
              near: { cls: 'bg-[#d28e05]', text: 'text-[#e8a93a]', icon: CircleAlert, label: `${money(r.limit - r.spent)} left` },
              ok: { cls: 'bg-good', text: 'text-good', icon: CircleCheck, label: `${money(r.limit - r.spent)} left` },
            }[state];
            return (
              <li key={r.category} className="grid grid-cols-1 items-center gap-3 py-3 md:grid-cols-[200px_1fr_220px]">
                <div>
                  <CategoryLabel id={r.category} className="font-medium" />
                  <div className="text-[11px] text-ink-2">avg {money(r.average)}/mo</div>
                </div>
                <div>
                  <div className="relative h-2.5 rounded-full bg-panel-2" title={`${money(r.spent)} of ${money(r.limit)}`}>
                    <div className={`h-2.5 rounded-full ${S.cls}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                    {isLatest && proj > ratio && proj <= 1.5 && (
                      <div className="absolute top-[-3px] h-4 w-0.5 rounded bg-ink-2" style={{ left: `${Math.min(100, (proj / 1.0) * 100)}%` }} title={`Projected ${money(r.projected)}`} />
                    )}
                  </div>
                  <div className="mt-1 flex justify-between text-xs">
                    <span className="font-mono text-ink">
                      {money(r.spent)} <span className="text-ink-2">/ {money(r.limit)}</span>
                    </span>
                    <span className={`inline-flex items-center gap-1 ${S.text}`}>
                      <S.icon size={12} /> {S.label}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 md:justify-end">
                  <span className="text-xs text-ink-2">Limit</span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    aria-label={`Budget for ${CATEGORY_MAP[r.category]?.label}`}
                    className={`${fieldCls} w-28 font-mono`}
                    value={r.limit}
                    onChange={(e) => setBudgets({ ...budgets, [r.category]: Math.max(0, Number(e.target.value) || 0) })}
                  />
                  <button
                    aria-label={`Remove ${CATEGORY_MAP[r.category]?.label} budget`}
                    onClick={() => {
                      const { [r.category]: _, ...rest } = budgets;
                      void _;
                      setBudgets(rest);
                    }}
                    className="p-1 text-ink-3 hover:text-ink"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        {available.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <select aria-label="Category to budget" className={`${fieldCls} w-auto`} value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">Add a category…</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.emoji} {c.label}
                </option>
              ))}
            </select>
            <Button
              disabled={!adding}
              onClick={() => {
                const avg = analysis.full.length ? analysis.full.reduce((s, x) => s + (x.byCategory[adding] ?? 0), 0) / analysis.full.length : 0;
                setBudgets({ ...budgets, [adding]: Math.max(10, Math.ceil(avg / 10) * 10) });
                setAdding('');
              }}
            >
              <Plus size={14} /> Add
            </Button>
          </div>
        )}
      </Card>
      {isLatest && <p className="text-xs text-ink-3">The tick on each bar marks projected month-end spending at the current pace.</p>}
    </div>
  );
}
