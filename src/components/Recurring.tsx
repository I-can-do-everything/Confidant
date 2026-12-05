import { useState } from 'react';
import { CircleCheck, CircleSlash, Clock, TrendingUp } from 'lucide-react';
import type { Recurring as Rec } from '../core/recurring';
import { money, shortDate, dateLabel } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { Card, Stat } from './ui';

const STATUS = {
  active: { icon: CircleCheck, label: 'Active', cls: 'text-good' },
  overdue: { icon: Clock, label: 'Late', cls: 'text-warn' },
  stopped: { icon: CircleSlash, label: 'Stopped', cls: 'text-ink-3' },
} as const;

function Tag({ children }: { children: string }) {
  return <span className="ml-2 rounded-sm border border-line px-1.5 py-px align-middle text-xs font-normal text-ink-2">{children}</span>;
}

export function RecurringView({ items }: { items: Rec[] }) {
  const [showIncome, setShowIncome] = useState(false);
  const out = items.filter((r) => r.direction === 'out');
  const subs = out.filter((r) => r.subscription && r.status !== 'stopped');
  const bills = out.filter((r) => !r.subscription && r.status !== 'stopped' && r.category !== 'transfer');
  const stopped = out.filter((r) => r.status === 'stopped');
  const increases = out.filter((r) => r.priceChange && r.status !== 'stopped');
  const subsYear = subs.reduce((s, r) => s + r.annualCost, 0);
  const billsYear = bills.reduce((s, r) => s + r.annualCost, 0);
  const increaseYear = increases.reduce((s, r) => s + (r.priceChange!.to - r.priceChange!.from) * (365.25 / r.periodDays), 0);
  const rows = showIncome ? items : out;

  const amount = (r: Rec) => (
    <>
      {r.variable && <span className="sr-only">about </span>}
      {r.variable && <span aria-hidden>~</span>}
      {money(r.amount, true)}
    </>
  );
  const status = (r: Rec) => {
    const S = STATUS[r.status];
    return (
      <span className={`inline-flex items-center gap-1 text-sm ${S.cls}`}>
        <S.icon size={14} aria-hidden /> {S.label}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Subscriptions" value={`${money(subsYear / 12)}/mo`} detail={`${subs.length} active, ${money(subsYear)} a year`} />
        <Stat label="Bills and fixed costs" value={`${money(billsYear / 12)}/mo`} detail={`${bills.length} regular payments`} hint="Leaves out transfers to your own accounts and credit card payments." />
        <Stat label="Price increases" value={String(increases.length)} detail={increases.length ? `${money(increaseYear)} more a year` : 'None found'} tone={increases.length ? 'bad' : undefined} />
        <Stat label="Stopped" value={String(stopped.length)} detail="No charge for over two cycles" hint="These may have been cancelled, paused or moved to another card. It is worth confirming that a cancelled subscription really has stopped." />
      </div>

      <Card
        id="recurring-list"
        title="Everything that repeats"
        description="Found by looking for merchants that charge on a regular schedule with consistent amounts, so there is nothing to set up. An amount marked with ~ varies from charge to charge, such as a utility bill, and shows the typical recent amount."
        actions={
          <label className="flex min-h-8 items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={showIncome} onChange={(e) => setShowIncome(e.target.checked)} className="h-4 w-4" />
            Include income
          </label>
        }
      >
        {!rows.length ? (
          <div className="py-10 text-center">
            <p className="font-medium text-ink">No recurring payments found yet.</p>
            <p className="mt-1 text-sm text-ink-2">Detection needs at least two or three charges from the same merchant, so importing a few months of history usually fixes this.</p>
          </div>
        ) : (
          <>
            <table className="hidden w-full text-sm lg:table">
              <caption className="sr-only">Recurring payments with cadence, amount, yearly cost, last and next charge, and status</caption>
              <thead>
                <tr className="border-b border-line text-left text-ink-2">
                  <th scope="col" className="px-2 py-2 font-medium">Merchant</th>
                  <th scope="col" className="px-2 py-2 font-medium">Every</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Amount</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Per year</th>
                  <th scope="col" className="py-2 pl-8 pr-2 font-medium">Last charge</th>
                  <th scope="col" className="px-2 py-2 font-medium">Next expected</th>
                  <th scope="col" className="px-2 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.merchant + r.direction} className="border-b border-line last:border-0">
                    <td className="px-2 py-2.5">
                      <div className="font-medium text-ink">
                        {r.merchant}
                        {r.subscription && <Tag>subscription</Tag>}
                        {r.direction === 'in' && <Tag>income</Tag>}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-ink-2">
                        <CategoryLabel id={r.category} /> <span aria-hidden>·</span> {r.count} charges
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-ink-2">{r.cadenceLabel}</td>
                    <td className="num whitespace-nowrap px-2 py-2.5 text-right">
                      {amount(r)}
                      {r.priceChange && (
                        <div className="flex items-center justify-end gap-1 font-sans text-xs text-bad">
                          <TrendingUp size={12} aria-hidden /> up from {money(r.priceChange.from, true)}
                        </div>
                      )}
                    </td>
                    <td className="num px-2 py-2.5 text-right">{money(r.annualCost)}</td>
                    <td className="tabular whitespace-nowrap py-2.5 pl-8 pr-2 text-ink-2">{dateLabel(r.lastDate)}</td>
                    <td className="tabular whitespace-nowrap px-2 py-2.5 text-ink-2">{r.status === 'stopped' ? <><span aria-hidden>–</span><span className="sr-only">None</span></> : shortDate(r.nextDate)}</td>
                    <td className="px-2 py-2.5">{status(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-line lg:hidden">
              {rows.map((r) => (
                <li key={r.merchant + r.direction} className="py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 font-medium text-ink">
                      {r.merchant}
                      {r.subscription && <Tag>subscription</Tag>}
                      {r.direction === 'in' && <Tag>income</Tag>}
                    </span>
                    <span className="num shrink-0 text-sm text-ink">{amount(r)}</span>
                  </div>
                  <p className="mt-1 text-sm text-ink-2">
                    {r.cadenceLabel}, <span className="num">{money(r.annualCost)}</span> a year.{' '}
                    {r.status === 'stopped' ? `Last charged ${dateLabel(r.lastDate)}.` : `Next expected ${shortDate(r.nextDate)}.`}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
                    {status(r)}
                    <CategoryLabel id={r.category} />
                    {r.priceChange && (
                      <span className="inline-flex items-center gap-1 text-bad">
                        <TrendingUp size={12} aria-hidden /> up from {money(r.priceChange.from, true)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
