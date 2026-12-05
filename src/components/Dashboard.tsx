import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, ChartColumn, Table2, Tags, TriangleAlert } from 'lucide-react';
import { CATEGORY_MAP } from '../core/categories';
import evaluation from '../core/evaluation.json';
import { categoryTotals, topMerchants } from '../core/insights';
import type { Txn } from '../core/types';
import { monthKey } from '../core/types';
import type { Analysis } from '../lib/analysis';
import { compactMoney, money, monthLabel, monthTick, pct, shortDate } from '../lib/format';
import { useChartColors } from '../lib/theme';
import { CategoryIcon, CategoryLabel } from './CategoryPicker';
import { Card, Legend, Segmented, Stat, TooltipBox } from './ui';

export type Period = 'all' | '12' | '6' | '3' | '1';
const PERIODS: { value: Period; label: string; title: string }[] = [
  { value: '1', label: '1 mo', title: 'Latest month' },
  { value: '3', label: '3 mo', title: 'Last 3 months' },
  { value: '6', label: '6 mo', title: 'Last 6 months' },
  { value: '12', label: '12 mo', title: 'Last 12 months' },
  { value: 'all', label: 'All', title: 'All months' },
];

const signed = (x: number) => `${x < 0 ? '−' : ''}${compactMoney(Math.abs(x))}`;

const savedDetail = (net: number, income: number) => {
  if (income <= 0) return net < 0 ? 'Nothing came in during this period' : 'No money came in';
  const r = net / income;
  if (r < -10) return 'Spending was more than ten times what came in';
  return `${pct(r)} of what came in`;
};

/** Rounded down, so "100%" only appears when there really is nothing left to check. */
const sureShare = (review: number, total: number) => {
  if (!total) return '–';
  const share = Math.floor(((total - review) / total) * 100);
  return review > 0 && share === 100 ? 'over 99%' : `${share}%`;
};

export default function Dashboard({
  txns,
  analysis,
  openAlerts,
  period,
  setPeriod,
  onOpenCategory,
  onGo,
}: {
  txns: Txn[];
  analysis: Analysis;
  /** Open, non-dismissed alerts of medium or high severity, counted once in App. */
  openAlerts: number;
  /** Lives in App so it survives a visit to another section. */
  period: Period;
  setPeriod: Dispatch<SetStateAction<Period>>;
  onOpenCategory: (cat: string) => void;
  onGo: (tab: 'transactions-review' | 'alerts' | 'recurring') => void;
}) {
  const [monthlyAs, setMonthlyAs] = useState<'chart' | 'table'>('chart');
  const c = useChartColors();
  const INCOME = c.series[0];
  const SPEND = c.series[1];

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

  const chartData = shown.map((m) => ({ key: m.month, label: monthLabel(m.month), income: m.income, spending: m.spending, net: m.net, rate: m.savingsRate }));
  const range = shown.length ? (shown.length === 1 ? monthLabel(shown[0].month) : `${monthLabel(shown[0].month)} to ${monthLabel(shown[shown.length - 1].month)}`) : '';

  const monthlySummaryText = useMemo(() => {
    if (!shown.length) return '';
    const hi = shown.reduce((a, b) => (b.spending > a.spending ? b : a));
    const lo = shown.reduce((a, b) => (b.spending < a.spending ? b : a));
    const deficit = shown.filter((m) => m.net < 0).length;
    const base = `From ${range} you received ${money(income)} and spent ${money(spending)}.`;
    if (shown.length === 1) return base;
    return `${base} Spending peaked in ${monthLabel(hi.month)} at ${money(hi.spending)} and was lowest in ${monthLabel(lo.month)} at ${money(lo.spending)}. ${
      deficit ? `You spent more than you received in ${deficit} of ${shown.length} months.` : 'You received more than you spent in every month.'
    }`;
  }, [shown, range, income, spending]);

  const maxCat = cats[0]?.total ?? 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Period" value={period} onChange={setPeriod} options={PERIODS.map((o) => ({ ...o, label: <><span aria-hidden>{o.label}</span><span className="sr-only">{o.title}</span></> }))} className="overflow-x-auto" />
        <p className="text-sm text-ink-2">
          {range} <span aria-hidden>·</span> <span className="num">{inPeriod.length.toLocaleString()}</span> transactions
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Money in" value={compactMoney(income)} detail={`${money(income / Math.max(shown.length, 1))} a month on average`} />
        <Stat label="Spending" value={compactMoney(spending)} detail={`${money(avgSpend)} a month on average`} hint="Spending leaves out transfers between your own accounts, credit card payments and investments, because that money has not left you." />
        <Stat label="Saved" value={signed(net)} detail={savedDetail(net, income)} tone={net >= 0 ? 'good' : 'bad'} />
        <Stat label="Subscriptions" value={`${money(subsYear / 12)}/mo`} detail={`${subs.length} active, ${money(subsYear)} a year`} />
        <div className="col-span-2 lg:col-span-1">
          <Stat
            label="Sure of the category"
            value={sureShare(analysis.review, txns.length)}
            detail={analysis.review ? `${analysis.review.toLocaleString()} to check` : 'Nothing left to check'}
            hint={`The share of transactions whose category the on-device model picked with at least 60% calibrated confidence, plus every one that follows your own corrections. This is not the same as accuracy: in a held-out test on merchants it had never seen, the model was right ${Math.round(evaluation.unseen.accuracy * 100)}% of the time overall and ${Math.round(evaluation.acceptedAccuracy * 100)}% of the time on the lines it was sure of, which is why the rest are listed to check.`}
          />
        </div>
      </div>

      {(analysis.review > 0 || openAlerts > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {analysis.review > 0 && (
            <button onClick={() => onGo('transactions-review')} className="group flex items-center gap-3 rounded-lg border border-line bg-surface p-4 text-left text-sm transition-colors duration-150 hover:border-accent">
              <Tags size={18} className="shrink-0 text-accent" aria-hidden />
              <span className="flex-1 text-ink-2">
                <strong className="font-semibold text-ink">
                  {analysis.review.toLocaleString()} {analysis.review === 1 ? 'transaction' : 'transactions'} to check.
                </strong>{' '}
                Confirming or fixing their categories takes a minute and teaches the model your merchants.
              </span>
              <ArrowRight size={16} className="shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
            </button>
          )}
          {openAlerts > 0 && (
            <button onClick={() => onGo('alerts')} className="group flex items-center gap-3 rounded-lg border border-line bg-surface p-4 text-left text-sm transition-colors duration-150 hover:border-warn">
              <TriangleAlert size={18} className="shrink-0 text-warn" aria-hidden />
              <span className="flex-1 text-ink-2">
                <strong className="font-semibold text-ink">
                  {openAlerts.toLocaleString()} open {openAlerts === 1 ? 'alert' : 'alerts'} to review.
                </strong>{' '}
                They cover possible duplicate charges, fees, price increases and spending well outside your usual pattern.
              </span>
              <ArrowRight size={16} className="shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
            </button>
          )}
        </div>
      )}

      <Card
        id="monthly"
        title="Money in and spending by month"
        description={monthlySummaryText}
        actions={
          <Segmented
            label="Show monthly figures as"
            value={monthlyAs}
            onChange={setMonthlyAs}
            options={[
              { value: 'chart', label: (<><ChartColumn size={14} aria-hidden /> Chart</>) },
              { value: 'table', label: (<><Table2 size={14} aria-hidden /> Table</>) },
            ]}
          />
        }
      >
        {monthlyAs === 'chart' ? (
          <>
            <Legend items={[{ color: INCOME, label: 'Money in' }, { color: SPEND, label: 'Spending' }]} />
            <div className="mt-3 h-72" role="img" aria-label={`Column chart. ${monthlySummaryText} Switch to the table view for every month's figures.`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 12, left: 0, bottom: 0 }} accessibilityLayer={false}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="key" tickFormatter={(k: string, i: number) => (i === 0 || k.endsWith('-01') ? monthTick(k) : monthLabel(k, false))} tickLine={false} axisLine={{ stroke: c.axis }} minTickGap={14} />
                  <YAxis tickFormatter={(v) => compactMoney(v)} width={52} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: c.cursor }}
                    isAnimationActive={false}
                    content={({ active, payload, label }) =>
                      active && payload?.length ? (
                        <TooltipBox
                          title={payload[0].payload.label ?? label}
                          rows={[
                            { color: INCOME, label: 'Money in', value: money(payload[0].payload.income) },
                            { color: SPEND, label: 'Spending', value: money(payload[0].payload.spending) },
                            { label: 'Saved', value: `${payload[0].payload.net < 0 ? '−' : '+'}${money(payload[0].payload.net)}` },
                            { label: 'Savings rate', value: pct(payload[0].payload.rate) },
                          ]}
                        />
                      ) : null
                    }
                  />
                  <Bar dataKey="income" name="Money in" fill={INCOME} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                  <Bar dataKey="spending" name="Spending" fill={SPEND} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="max-h-[19rem] overflow-auto" tabIndex={0} role="region" aria-label="Monthly figures table">
            <table className="w-full text-sm">
              <caption className="sr-only">Money in, spending, amount saved and savings rate for each month</caption>
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-line text-left text-ink-2">
                  <th scope="col" className="py-2 pr-3 font-medium">Month</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Money in</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Spending</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Saved</th>
                  <th scope="col" className="py-2 text-right font-medium">Rate</th>
                </tr>
              </thead>
              <tbody>
                {chartData.map((m) => (
                  <tr key={m.key} className="border-b border-line last:border-0">
                    <th scope="row" className="py-2 pr-3 text-left font-normal text-ink-2">{m.label}</th>
                    <td className="num py-2 pr-3 text-right">{money(m.income)}</td>
                    <td className="num py-2 pr-3 text-right">{money(m.spending)}</td>
                    <td className={`num py-2 pr-3 text-right ${m.net < 0 ? 'text-bad' : ''}`}>{`${m.net < 0 ? '−' : '+'}${money(m.net)}`}</td>
                    <td className="num py-2 text-right text-ink-2">{pct(m.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-5">
        <Card
          id="categories"
          className="xl:col-span-3"
          title="Where the money went"
          description={
            cats.length
              ? `${CATEGORY_MAP[cats[0].category]?.label ?? cats[0].category} was your largest category at ${pct(cats[0].total / Math.max(spending, 1))} of spending. Totals are net of refunds; choose a category to see its transactions.`
              : 'No spending in this period.'
          }
        >
          <ul className="space-y-0.5">
            {cats.map((cat) => {
              const label = CATEGORY_MAP[cat.category]?.label ?? cat.category;
              const share = cat.total / Math.max(spending, 1);
              return (
                <li key={cat.category}>
                  <button
                    onClick={() => onOpenCategory(cat.category)}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md px-2 py-2 text-left text-sm transition-colors duration-150 hover:bg-surface-2 sm:grid-cols-[11rem_minmax(0,1fr)_5.5rem]"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-ink">
                      <CategoryIcon id={cat.category} size={15} />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="col-span-2 row-start-2 block h-2.5 sm:col-span-1 sm:row-start-auto" aria-hidden>
                      <span className="block h-2.5 rounded-r-[4px]" style={{ width: `${Math.max(1, (cat.total / maxCat) * 100)}%`, background: SPEND }} />
                    </span>
                    <span className="num col-start-2 row-start-1 text-right text-ink sm:col-start-auto sm:row-start-auto">
                      {compactMoney(cat.total)}
                      <span className="sr-only">
                        , {pct(share, 1)} of spending, {cat.count} transactions. Show these transactions.
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card className="xl:col-span-2" title="Top merchants" description="Ranked by what you spent with each one in this period.">
          <ol className="divide-y divide-line">
            {merchants.map((m, i) => (
              <li key={m.merchant} className="flex items-center gap-3 py-2 text-sm">
                <span className="num w-5 shrink-0 text-ink-3">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{m.merchant}</span>
                  <span className="flex items-center gap-1 text-xs text-ink-2">
                    <CategoryLabel id={m.category} /> <span aria-hidden>·</span> {m.count} payment{m.count === 1 ? '' : 's'}
                  </span>
                </span>
                <span className="num shrink-0 text-ink">{money(m.total)}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <Card title="Coming up" description="Recurring charges expected in the 30 days after your latest transaction.">
        {upcoming.length ? (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-x-10 md:grid-cols-2">
            {upcoming.map((r) => (
              <li key={r.merchant} className="flex items-center justify-between gap-3 border-t border-line py-2 text-sm">
                <span className="tabular w-14 shrink-0 text-ink-2">{shortDate(r.nextDate)}</span>
                <span className="min-w-0 flex-1 truncate text-ink">{r.merchant}</span>
                <span className="num text-ink">
                  {r.variable && <span title="The amount varies; this is the typical recent charge">about </span>}
                  {money(r.amount, true)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No recurring charges are due in the next month, or there is not enough history to predict them yet.</p>
        )}
        <button onClick={() => onGo('recurring')} className="mt-3 inline-flex min-h-8 items-center gap-1 text-sm font-medium text-accent hover:underline">
          See all recurring payments <ArrowRight size={14} aria-hidden />
        </button>
      </Card>
    </div>
  );
}
