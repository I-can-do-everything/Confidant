import { useState } from 'react';
import { ArrowUpRight, CircleCheck, CircleSlash, Clock } from 'lucide-react';
import type { Recurring as Rec } from '../core/recurring';
import { dateLabel, displayName, money, shortDate } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { EmptyState, Figures, SectionHead } from './ui';

const STATUS = {
  active: { icon: CircleCheck, label: 'Active', cls: 'text-good' },
  overdue: { icon: Clock, label: 'Late', cls: 'text-warn' },
  stopped: { icon: CircleSlash, label: 'Stopped', cls: 'text-ink-3' },
} as const;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function RecurringView({ items }: { items: Rec[] }) {
  const [showIncome, setShowIncome] = useState(false);
  const out = items.filter((r) => r.direction === 'out');
  const subs = out.filter((r) => r.subscription && r.status !== 'stopped');
  const bills = out.filter((r) => !r.subscription && r.status !== 'stopped' && r.category !== 'transfer');
  const moves = out.filter((r) => !r.subscription && r.status !== 'stopped' && r.category === 'transfer');
  const stopped = out.filter((r) => r.status === 'stopped');
  const income = items.filter((r) => r.direction === 'in');
  const increases = out.filter((r) => r.priceChange && r.status !== 'stopped');
  const subsYear = subs.reduce((s, r) => s + r.annualCost, 0);
  const billsYear = bills.reduce((s, r) => s + r.annualCost, 0);
  const increaseYear = increases.reduce((s, r) => s + (r.priceChange!.to - r.priceChange!.from) * (365.25 / r.periodDays), 0);

  const groups: { id: string; title: string; note?: string; rows: Rec[] }[] = [
    { id: 'subs', title: 'Subscriptions', rows: subs },
    { id: 'bills', title: 'Bills and fixed costs', rows: bills },
    { id: 'moves', title: 'Transfers to your own accounts', note: 'Not counted as spending.', rows: moves },
    ...(showIncome ? [{ id: 'income', title: 'Income', rows: income }] : []),
    { id: 'stopped', title: 'Stopped', note: 'No charge for over two cycles. It is worth confirming that a cancelled subscription really has stopped.', rows: stopped },
  ].filter((g) => g.rows.length);

  return (
    <div>
      <Figures
        items={[
          { label: 'Subscriptions', value: money(subsYear / 12), unit: 'a month', detail: `${subs.length} active, ${money(subsYear)} a year` },
          { label: 'Bills and fixed costs', value: money(billsYear / 12), unit: 'a month', detail: plural(bills.length, 'regular payment'), hint: 'Leaves out transfers to your own accounts and credit card payments.' },
          { label: 'Price increases', value: String(increases.length), detail: increases.length ? `${money(increaseYear)} more a year` : 'None found' },
        ]}
      />

      <div className="mt-14 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <p className="max-w-2xl text-sm text-ink-2">Found from the gaps between charges to the same merchant, weekly to yearly, with nothing to set up. An amount marked about varies from charge to charge, such as a utility bill, and shows the typical recent amount.</p>
        <label className="flex min-h-8 items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={showIncome} onChange={(e) => setShowIncome(e.target.checked)} className="h-4 w-4" />
          Include income
        </label>
      </div>

      {!groups.length ? (
        <div className="mt-8">
          <EmptyState title="No recurring payments found yet.">Detection needs two or three charges from the same merchant, so importing a few months of history usually finds them.</EmptyState>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.id} aria-labelledby={`rec-${g.id}`} className="mt-12">
            <SectionHead id={`rec-${g.id}`} title={g.title}>
              <span>{g.note ?? plural(g.rows.length, 'payment')}</span>
            </SectionHead>
            <RecurringTable rows={g.rows} caption={g.title} />
          </section>
        ))
      )}
    </div>
  );
}

function Amount({ r }: { r: Rec }) {
  return (
    <>
      {r.variable && <span className="mr-1 font-sans text-xs text-ink-3">about</span>}
      {money(r.amount, true)}
    </>
  );
}

function Increase({ r }: { r: Rec }) {
  if (!r.priceChange) return null;
  return (
    <span className="inline-flex items-center gap-1 font-sans text-xs font-medium text-rose-ink">
      <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden />
      up {Math.round(r.priceChange.pct * 100)}%<span className="sr-only">, from {money(r.priceChange.from, true)}</span>
    </span>
  );
}

function Status({ r }: { r: Rec }) {
  const S = STATUS[r.status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${S.cls}`}>
      <S.icon size={14} strokeWidth={1.5} aria-hidden /> {S.label}
    </span>
  );
}

function RecurringTable({ rows, caption }: { rows: Rec[]; caption: string }) {
  return (
    <>
      <table className="mt-3 hidden w-full text-sm lg:table">
        <caption className="sr-only">{caption}: cadence, amount, yearly cost, last and next charge, and status</caption>
        <thead>
          <tr className="border-b border-rule text-left text-xs text-ink-3">
            <th scope="col" className="py-2 pr-4 font-normal">Merchant</th>
            <th scope="col" className="py-2 pr-4 font-normal">Every</th>
            <th scope="col" className="py-2 pr-4 text-right font-normal">Amount</th>
            <th scope="col" className="py-2 pr-4 text-right font-normal">A year</th>
            <th scope="col" className="py-2 pl-6 pr-4 font-normal">Last charge</th>
            <th scope="col" className="py-2 pr-4 font-normal">Next</th>
            <th scope="col" className="w-24 py-2 font-normal">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.merchant + r.direction + r.amount} className="border-b border-rule">
              <td className="py-3 pr-4">
                <div className="flex items-center gap-3 text-ink">
                  {displayName(r.merchant)}
                  <Increase r={r} />
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                  <CategoryLabel id={r.category} /> <span aria-hidden>·</span> {plural(r.count, 'charge')}
                </div>
              </td>
              <td className="py-3 pr-4 text-ink-2">{r.cadenceLabel}</td>
              <td className="num whitespace-nowrap py-3 pr-4 text-right text-[0.8125rem]">
                {r.priceChange && <span className="mr-2 text-ink-3 line-through decoration-1">{money(r.priceChange.from, true)}</span>}
                <Amount r={r} />
              </td>
              <td className="num py-3 pr-4 text-right text-[0.8125rem]">{money(r.annualCost)}</td>
              <td className="num whitespace-nowrap py-3 pl-6 pr-4 text-xs text-ink-3">{dateLabel(r.lastDate)}</td>
              <td className="num whitespace-nowrap py-3 pr-4 text-xs text-ink-3">
                {r.status === 'stopped' ? (
                  <>
                    <span aria-hidden>–</span>
                    <span className="sr-only">None</span>
                  </>
                ) : (
                  shortDate(r.nextDate)
                )}
              </td>
              <td className="py-3">
                <Status r={r} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="mt-3 border-t border-rule lg:hidden">
        {rows.map((r) => (
          <li key={r.merchant + r.direction + r.amount} className="border-b border-rule py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-sm text-ink">{displayName(r.merchant)}</span>
              <span className="num shrink-0 text-[0.8125rem] text-ink">
                <Amount r={r} />
              </span>
            </div>
            <p className="mt-1 text-xs text-ink-3">
              {r.cadenceLabel}, <span className="num">{money(r.annualCost)}</span> a year. {r.status === 'stopped' ? `Last charged ${dateLabel(r.lastDate)}.` : `Next expected ${shortDate(r.nextDate)}.`}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
              <Status r={r} />
              <CategoryLabel id={r.category} />
              <Increase r={r} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
