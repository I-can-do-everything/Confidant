import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight, CalendarClock, Tags } from 'lucide-react';
import { CATEGORY_MAP } from '../core/categories';
import { categoryTotals, topMerchants } from '../core/insights';
import type { Txn } from '../core/types';
import { monthKey } from '../core/types';
import type { Analysis } from '../lib/analysis';
import { compactMoney, money, monthLabel, pct, shortDate } from '../lib/format';
import { CategoryLabel } from './CategoryPicker';
import { Card, Kpi, Legend, TooltipBox } from './ui';

export type Period = 'all' | '12' | '6' | '3' | '1';
const PERIODS: { k: Period; label: string }[] = [
  { k: 'all', label: 'All' },
  { k: '12', label: '12 mo' },
  { k: '6', label: '6 mo' },
  { k: '3', label: '3 mo' },
  { k: '1', label: 'Latest month' },
];

export function Dashboard({
  txns,
  analysis,
  onOpenCategory,
  onGo,
}: {
  txns: Txn[];
  analysis: Analysis;
  onOpenCategory: (cat: string) => void;
  onGo: (tab: 'transactions-review' | 'alerts' | 'recurring') => void;
}) {
  const [period, setPeriod] = useState<Period>('12');
  const months = analysis.months;
  const shown = useMemo(() => (period === 'all' ? months : months.slice(-Number(period))), [months, period]);
  const keys = useMemo(() => new Set(shown.map((m) => m.month)), [shown]);
  const inPeriod = useMemo(() => txns.filter((t) => keys.has(monthKey(t.date))), [txns, keys]);

  const income = shown.reduce((s, m) => s + m.income, 0);
  const spending = shown.reduce((s, m) => s + m.spending, 0);
  const net = income - spending;
  const fullShown = analysis.full.filter((m) => keys.has(m.month));
  const avgSpend = fullShown.length ? fullShown.reduce((s, m) => s + m.spending, 0) / fullShown.length : spending / Math.max(shown.length, 1);
  const subs = analysis.recurring.filter((r) => r.subscription && r.status !== 'stopped');
  const subsYear = subs.reduce((s, r) => s + r.annualCost, 0);

  const cats = useMemo(() => categoryTotals(inPeriod).slice(0, 12), [inPeriod]);
  const merchants = useMemo(() => topMerchants(inPeriod, 8), [inPeriod]);
  const upcoming = analysis.recurring
    .filter((r) => r.direction === 'out' && r.status === 'active' && r.nextDate >= analysis.end - 3 && r.nextDate <= analysis.end + 31)
    .sort((a, b) => a.nextDate - b.nextDate)
    .slice(0, 6);
  const openAlerts = analysis.anomalies.filter((a) => a.severity !== 'low').length;

  const chartData = shown.map((m) => ({ month: monthLabel(m.month), income: m.income, spending: m.spending, net: m.net, rate: m.savingsRate }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-line bg-panel p-0.5" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.k}
              onClick={() => setPeriod(p.k)}
              className={`rounded-md px-2.5 py-1 text-xs ${period === p.k ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:text-ink'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-2">
          {shown.length ? `${monthLabel(shown[0].month)} to ${monthLabel(shown[shown.length - 1].month)}` : ''} · {inPeriod.length} transactions
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Income" value={compactMoney(income)} sub={`${money(income / Math.max(shown.length, 1))} / month`} />
        <Kpi label="Spending" value={compactMoney(spending)} sub={`${money(avgSpend)} / month`} hint="Excludes transfers between your own accounts, card payments and investments." />
        <Kpi label="Net saved" value={`${net < 0 ? '−' : ''}${compactMoney(Math.abs(net))}`} sub={`${pct(income > 0 ? net / income : 0)} savings rate`} tone={net >= 0 ? 'good' : 'bad'} />
        <Kpi label="Subscriptions" value={`${money(subsYear / 12)}/mo`} sub={`${subs.length} active · ${money(subsYear)}/yr`} />
        <Kpi label="Categorized" value={pct(1 - analysis.review / Math.max(txns.length, 1))} sub={analysis.review ? `${analysis.review} need a quick review` : 'All confident'} hint="Share of transactions the on-device model categorized with at least 60% confidence, or that follow one of your corrections." />
      </div>

      {(analysis.review > 0 || openAlerts > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {analysis.review > 0 && (
            <button onClick={() => onGo('transactions-review')} className="flex items-center gap-3 rounded-xl border border-s1/40 bg-s1/5 p-3 text-left text-sm hover:bg-s1/10">
              <Tags size={18} className="shrink-0 text-s1" />
              <span className="flex-1 text-ink-2">
                <b className="text-ink">{analysis.review} transactions</b> have low confidence. Confirm or fix them and the model learns your merchants.
              </span>
              <ArrowRight size={16} className="text-ink-3" />
            </button>
          )}
          {openAlerts > 0 && (
            <button onClick={() => onGo('alerts')} className="flex items-center gap-3 rounded-xl border border-[#d28e05]/40 bg-[#d28e05]/5 p-3 text-left text-sm hover:bg-[#d28e05]/10">
              <AlertTriangle size={18} className="shrink-0 text-[#d28e05]" />
              <span className="flex-1 text-ink-2">
                <b className="text-ink">{openAlerts} alerts</b> worth a look: duplicate charges, fees, price increases and unusual spending.
              </span>
              <ArrowRight size={16} className="text-ink-3" />
            </button>
          )}
        </div>
      )}

      <Card title="Income vs. spending by month" subtitle="Transfers between your own accounts are excluded" right={<Legend items={[{ color: '#338ced', label: 'Income' }, { color: '#e76624', label: 'Spending' }]} />}>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} barGap={2} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="month" tickLine={false} />
              <YAxis tickFormatter={(v) => compactMoney(v)} width={56} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox
                      title={label}
                      rows={[
                        { color: '#338ced', label: 'Income', value: money(payload[0].payload.income) },
                        { color: '#e76624', label: 'Spending', value: money(payload[0].payload.spending) },
                        { label: 'Net', value: `${payload[0].payload.net < 0 ? '−' : '+'}${money(payload[0].payload.net)}` },
                        { label: 'Savings rate', value: pct(payload[0].payload.rate) },
                      ]}
                    />
                  ) : null
                }
              />
              <Bar dataKey="income" fill="#338ced" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              <Bar dataKey="spending" fill="#e76624" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Where the money went" subtitle="Net of refunds · click a bar to see the transactions">
          <div style={{ height: Math.max(220, cats.length * 30 + 20) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cats.map((c) => ({ ...c, label: `${CATEGORY_MAP[c.category]?.emoji ?? ''} ${CATEGORY_MAP[c.category]?.label ?? c.category}` }))} layout="vertical" margin={{ top: 0, right: 56, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" width={150} tickLine={false} axisLine={false} interval={0} />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload }) =>
                    active && payload?.length ? (
                      <TooltipBox
                        title={payload[0].payload.label}
                        rows={[
                          { label: 'Total', value: money(payload[0].payload.total) },
                          { label: 'Per month', value: money(payload[0].payload.total / Math.max(shown.length, 1)) },
                          { label: 'Share of spending', value: pct(payload[0].payload.total / Math.max(spending, 1), 1) },
                          { label: 'Transactions', value: String(payload[0].payload.count) },
                        ]}
                      />
                    ) : null
                  }
                />
                <Bar
                  dataKey="total"
                  radius={[0, 4, 4, 0]}
                  barSize={18}
                  isAnimationActive={false}
                  className="cursor-pointer"
                  onClick={(d) => onOpenCategory((d as unknown as { category: string }).category)}
                >
                  <LabelList dataKey="total" position="right" formatter={(v: unknown) => compactMoney(Number(v))} fill="#9c9c9c" fontSize={11} />
                  {cats.map((c) => (
                    <Cell key={c.category} fill="#338ced" />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <div className="space-y-4 xl:col-span-2">
          <Card title="Top merchants">
            <ul className="space-y-2">
              {merchants.map((m) => (
                <li key={m.merchant} className="text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="truncate">{m.merchant}</span>
                    <span className="font-mono">{money(m.total)}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-panel-2">
                      <div className="h-1.5 rounded-full bg-s1" style={{ width: `${(m.total / merchants[0].total) * 100}%` }} />
                    </div>
                    <span className="w-28 truncate text-right text-[11px] text-ink-2">
                      {m.count}× · <CategoryLabel id={m.category} />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Coming up" subtitle="Expected recurring charges in the next 30 days" right={<CalendarClock size={16} className="text-ink-3" />}>
            {upcoming.length ? (
              <ul className="divide-y divide-line/50">
                {upcoming.map((r) => (
                  <li key={r.merchant} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <span className="w-16 shrink-0 font-mono text-xs text-ink-2">{shortDate(r.nextDate)}</span>
                    <span className="flex-1 truncate">{r.merchant}</span>
                    <span className="font-mono">{r.variable ? '~' : ''}{money(r.amount, true)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">No recurring charges detected yet.</p>
            )}
            <button onClick={() => onGo('recurring')} className="mt-2 inline-flex items-center gap-1 text-xs text-s1 hover:underline">
              All recurring payments <ArrowRight size={12} />
            </button>
          </Card>
        </div>
      </div>
    </div>
  );
}
