import { useState } from 'react';
import { CircleCheck, CircleSlash, Clock, TrendingUp } from 'lucide-react';
import type { Recurring as Rec } from '../core/recurring';
import { money, shortDate, dateLabel } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { Card, Kpi } from './ui';

const STATUS = {
  active: { icon: CircleCheck, label: 'Active', cls: 'text-good' },
  overdue: { icon: Clock, label: 'Late', cls: 'text-[#e8a93a]' },
  stopped: { icon: CircleSlash, label: 'Stopped', cls: 'text-ink-3' },
} as const;

export function RecurringView({ items }: { items: Rec[] }) {
  const [showIncome, setShowIncome] = useState(false);
  const out = items.filter((r) => r.direction === 'out');
  const subs = out.filter((r) => r.subscription && r.status !== 'stopped');
  const bills = out.filter((r) => !r.subscription && r.status !== 'stopped' && r.category !== 'transfer');
  const stopped = out.filter((r) => r.status === 'stopped');
  const increases = out.filter((r) => r.priceChange && r.status !== 'stopped');
  const subsYear = subs.reduce((s, r) => s + r.annualCost, 0);
  const billsYear = bills.reduce((s, r) => s + r.annualCost, 0);
  const rows = showIncome ? items : out;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Subscriptions" value={`${money(subsYear / 12)}/mo`} sub={`${subs.length} active · ${money(subsYear)} a year`} />
        <Kpi label="Bills & fixed costs" value={`${money(billsYear / 12)}/mo`} sub={`${bills.length} recurring payments`} hint="Excludes transfers to your own accounts and credit card payments." />
        <Kpi label="Price increases" value={String(increases.length)} sub={increases.length ? `+${money(increases.reduce((s, r) => s + (r.priceChange!.to - r.priceChange!.from) * (365.25 / r.periodDays), 0))} a year` : 'None detected'} tone={increases.length ? 'bad' : undefined} />
        <Kpi label="Stopped" value={String(stopped.length)} sub="No charge for over two cycles" hint="Cancelled, paused or moved to another card. Worth confirming it really is cancelled." />
      </div>

      <Card
        title="Recurring payments"
        subtitle="Found by looking for merchants that charge on a regular cadence with consistent amounts. Nothing to set up."
        right={
          <label className="flex items-center gap-2 text-xs text-ink-2">
            <input type="checkbox" checked={showIncome} onChange={(e) => setShowIncome(e.target.checked)} className="accent-[#338ced]" />
            Include income
          </label>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
                <th className="px-2 py-2 font-medium">Merchant</th>
                <th className="px-2 py-2 font-medium">Cadence</th>
                <th className="px-2 py-2 text-right font-medium">Amount</th>
                <th className="px-2 py-2 text-right font-medium">Per year</th>
                <th className="px-2 py-2 font-medium">Last</th>
                <th className="px-2 py-2 font-medium">Next</th>
                <th className="px-2 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const S = STATUS[r.status];
                return (
                  <tr key={r.merchant + r.direction} className="border-b border-line/40 last:border-0">
                    <td className="px-2 py-2">
                      <div className="font-medium">
                        {r.merchant}
                        {r.subscription && <span className="ml-2 rounded bg-s7/15 px-1.5 py-0.5 text-[10px] font-normal text-[#b9adf5]">subscription</span>}
                        {r.direction === 'in' && <span className="ml-2 rounded bg-s1/15 px-1.5 py-0.5 text-[10px] font-normal text-[#7fb6f2]">income</span>}
                      </div>
                      <div className="text-[11px] text-ink-2">
                        <CategoryLabel id={r.category} /> · {r.count} charges
                      </div>
                    </td>
                    <td className="px-2 py-2 text-ink-2">{r.cadenceLabel}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono">
                      {r.variable ? '~' : ''}
                      {money(r.amount, true)}
                      {r.priceChange && (
                        <div className="flex items-center justify-end gap-1 font-sans text-[11px] text-[#eb6263]">
                          <TrendingUp size={11} /> was {money(r.priceChange.from, true)}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">{money(r.annualCost)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-xs text-ink-2">{dateLabel(r.lastDate)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-xs text-ink-2">{r.status === 'stopped' ? '–' : shortDate(r.nextDate)}</td>
                    <td className="px-2 py-2">
                      <span className={`inline-flex items-center gap-1 text-xs ${S.cls}`}>
                        <S.icon size={13} /> {S.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-ink-2">
                    No recurring payments found yet. Detection needs at least 2 to 3 charges from the same merchant, so import a few months of history.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-ink-3">“~” marks bills whose amount varies (utilities, card payments); the typical recent amount is shown.</p>
      </Card>
    </div>
  );
}
