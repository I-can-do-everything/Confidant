import { useMemo, useState } from 'react';
import { ArrowUpRight, ChevronRight, Tag, TriangleAlert } from 'lucide-react';
import type { Anomaly } from '../core/anomalies';
import { CATEGORY_MAP } from '../core/categories';
import { categoryTotals, topMerchants } from '../core/insights';
import type { Recurring } from '../core/recurring';
import type { Txn } from '../core/types';
import { monthKey } from '../core/types';
import type { Analysis } from '../lib/analysis';
import { allAlertsLabel, displayName, money, monthLabel, pct, plural, shortDate, withDisplayName } from '../lib/format';
import { CategoryLabel, CategorySwatch, categoryLabel } from './CategoryPicker';
import { SpendingChart, type Series } from './charts';
import { fullMonth, periodMonths, type Period } from '../lib/period';
import { Choice, Figures, Legend, QuietAction, SectionHead } from './ui';


/** The rail's one-line version of an alert: a short title and a plain reason under it. */
function alertRow(a: Anomaly, recurring: Recurring[]): { title: string; reason: string } {
  const name = displayName(a.merchant);
  const amount = money(a.amount, true);
  switch (a.kind) {
    case 'outlier': {
      const usual = a.title.split(' is far above your usual ')[1];
      return { title: `${amount} at ${name}`, reason: usual ? `Far above your usual ${usual}` : 'Far above your usual spending' };
    }
    case 'merchant-spike':
      return { title: `${amount} at ${name}`, reason: 'Higher than you usually pay here' };
    case 'new-merchant':
      return { title: `${amount} at ${name}`, reason: 'A large first charge from somewhere new' };
    case 'duplicate':
      return { title: withDisplayName(a.title, a.merchant), reason: 'Possible duplicate' };
    case 'fee':
      return { title: withDisplayName(a.title, a.merchant).replace('Overdraft or returned-payment fee', 'Overdraft fee'), reason: 'A bank fee, often refunded if you ask' };
    case 'price-increase': {
      const r = recurring.find((x) => x.merchant === a.merchant && x.priceChange);
      const extra = r?.priceChange ? (r.priceChange.to - r.priceChange.from) * (365.25 / r.periodDays) : 0;
      return { title: withDisplayName(a.title, a.merchant), reason: extra > 0 ? `Price increase, adds ${money(extra, true)} a year` : 'Price increase' };
    }
  }
}

/** One sentence that says what the chart shows, worked out from the months in view. */
function chartCaption(shown: Analysis['months'], all: Analysis['full']): string {
  if (!shown.length) return '';
  const short = shown.filter((m) => m.net < 0);
  const hi = shown.reduce((a, b) => (b.spending > a.spending ? b : a));
  if (shown.length === 1) return `In ${fullMonth(shown[0].month)} you spent ${money(shown[0].spending)} and ${money(shown[0].income)} came in.`;
  if (!short.length) return `More came in than you spent in every month shown. Spending peaked in ${fullMonth(hi.month).split(' ')[0]} at ${money(hi.spending)}.`;
  if (short.length > 1) return `You spent more than came in during ${short.length} of these ${shown.length} months, most of all in ${fullMonth(short.reduce((a, b) => (b.net < a.net ? b : a)).month)}.`;
  // One short month: name the category that ran furthest above its usual level.
  const m = short[0];
  const base = all.filter((x) => x.month !== m.month);
  let worst = '';
  let excess = 0;
  for (const [c, v] of Object.entries(m.byCategory)) {
    const avg = base.length ? base.reduce((s, x) => s + (x.byCategory[c] ?? 0), 0) / base.length : 0;
    if (v - avg > excess) {
      excess = v - avg;
      worst = c;
    }
  }
  const month = fullMonth(m.month).split(' ')[0];
  return `${month} was the one month you spent more than came in${worst ? `, mostly because ${categoryLabel(worst).toLowerCase()} came to ${money(m.byCategory[worst])} against a usual ${money(m.byCategory[worst] - excess)}` : ''}.`;
}

export default function Dashboard({
  txns,
  analysis,
  openAlerts,
  dismissed,
  period,
  onOpenCategory,
  onGo,
}: {
  txns: Txn[];
  analysis: Analysis;
  /** Open, non-dismissed alerts of medium or high severity, counted once in App. */
  openAlerts: number;
  dismissed: Set<string>;
  /** Chosen in the top bar; lives in App so it survives a visit to another section. */
  period: Period;
  onOpenCategory: (cat: string) => void;
  onGo: (tab: 'transactions-review' | 'alerts' | 'recurring' | 'transactions') => void;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const slots = analysis.slots;

  const shown = useMemo(() => periodMonths(analysis.months, period), [analysis.months, period]);
  const keys = useMemo(() => new Set(shown.map((m) => m.month)), [shown]);
  const inPeriod = useMemo(() => txns.filter((t) => keys.has(monthKey(t.date))), [txns, keys]);

  const income = shown.reduce((s, m) => s + m.income, 0);
  const spending = shown.reduce((s, m) => s + m.spending, 0);
  const net = income - spending;
  const fullShown = analysis.full.filter((m) => keys.has(m.month));
  const avgSpend = fullShown.length ? fullShown.reduce((s, m) => s + m.spending, 0) / fullShown.length : spending / Math.max(shown.length, 1);
  const subs = analysis.recurring.filter((r) => r.subscription && r.status !== 'stopped' && r.direction === 'out');
  const subsYear = subs.reduce((s, r) => s + r.annualCost, 0);

  const series: Series[] = useMemo(() => {
    const own = slots.map((c, i) => ({ id: c, label: categoryLabel(c), color: `var(--color-c${i + 1})`, values: shown.map((m) => Math.max(0, m.byCategory[c] ?? 0)) }));
    const rest = shown.map((m, i) => Math.max(0, m.spending - own.reduce((s, x) => s + x.values[i], 0)));
    return [...own, { id: 'else', label: 'Everything else', color: 'var(--color-c0)', values: rest }];
  }, [shown, slots]);

  const cats = useMemo(() => categoryTotals(inPeriod), [inPeriod]);
  const merchants = useMemo(() => topMerchants(inPeriod, 8), [inPeriod]);
  const upcoming = analysis.recurring
    .filter((r) => r.direction === 'out' && r.status === 'active' && r.nextDate >= analysis.end - 3 && r.nextDate <= analysis.end + 31)
    .sort((a, b) => a.nextDate - b.nextDate)
    .slice(0, 5);

  // Up to three open alerts for the rail: the most serious first, one of each kind where possible.
  const look = useMemo(() => {
    const open = analysis.anomalies.filter((a) => !dismissed.has(a.id) && a.severity !== 'low');
    const rank = { high: 0, medium: 1, low: 2 };
    const sorted = [...open].sort((a, b) => rank[a.severity] - rank[b.severity] || b.date - a.date);
    const picked: Anomaly[] = [];
    for (const a of sorted) if (picked.length < 3 && !picked.some((p) => p.kind === a.kind)) picked.push(a);
    for (const a of sorted) if (picked.length < 3 && !picked.includes(a)) picked.push(a);
    return picked;
  }, [analysis.anomalies, dismissed]);

  const caption = useMemo(() => chartCaption(shown, analysis.full), [shown, analysis.full]);
  const maxCat = cats[0]?.total ?? 1;
  const half = Math.ceil(cats.length / 2);

  return (
    <div>
      <div className="grid gap-x-[4.5rem] gap-y-16 min-[90rem]:grid-cols-[minmax(0,1fr)_21rem]">
        <section aria-label="Summary and spending by month" className="min-w-0">
          <Figures
            items={[
              {
                label: 'Spent',
                hint: 'Leaves out transfers between your own accounts, credit card payments and money moved to savings or investments, because that money has not left you.',
                value: money(spending),
                detail: `${money(avgSpend)} a month on average`,
              },
              net >= 0
                ? { label: 'Kept', value: money(net), detail: income > 0 ? `${pct(net / income)} of what came in` : 'Nothing came in' }
                : { label: 'Short by', value: `−${money(net)}`, detail: income > 0 ? 'You spent more than came in' : 'Nothing came in during this period', tone: 'bad' },
              { label: 'Subscriptions', value: money(subsYear / 12), unit: 'a month', detail: `${subs.length} active, ${money(subsYear)} a year` },
            ]}
          />

          <SectionHead id="by-month" title="Spending by month" className="mt-14">
            <Choice
              quiet
              label="Show spending by month as"
              value={view}
              onChange={setView}
              className="-mr-2"
              options={[
                { value: 'chart', label: 'Chart' },
                { value: 'table', label: 'Table' },
              ]}
            />
          </SectionHead>
          {view === 'chart' ? (
            <>
              <Legend className="mt-3" items={[...series.map((s) => ({ color: s.color, label: s.label })), { color: 'var(--color-inc)', label: 'Came in', line: true }]} />
              <div className="mt-4">
                <SpendingChart months={shown} series={series} label={`Spending by month, stacked by category, with what came in each month drawn as a line. ${caption}`} />
              </div>
            </>
          ) : (
            <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-labelledby="by-month">
              <table className="w-full min-w-[36rem] text-sm">
                <caption className="sr-only">Spending by month and category, what came in and what was kept</caption>
                <thead>
                  <tr className="border-b border-rule text-left text-xs text-ink-3">
                    <th scope="col" className="py-2 pr-4 font-normal">Month</th>
                    {series.map((s) => (
                      <th key={s.id} scope="col" className="py-2 pr-4 text-right font-normal">
                        {s.label}
                      </th>
                    ))}
                    <th scope="col" className="py-2 pr-4 text-right font-normal">Spent</th>
                    <th scope="col" className="py-2 pr-4 text-right font-normal">Came in</th>
                    <th scope="col" className="py-2 text-right font-normal">Kept</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((m, i) => (
                    <tr key={m.month} className="border-b border-rule">
                      <th scope="row" className="whitespace-nowrap py-2 pr-4 text-left font-normal text-ink-2">
                        {monthLabel(m.month)}
                      </th>
                      {series.map((s) => (
                        <td key={s.id} className="num py-2 pr-4 text-right text-xs text-ink-2">
                          {money(s.values[i])}
                        </td>
                      ))}
                      <td className="num py-2 pr-4 text-right text-xs">{money(m.spending)}</td>
                      <td className="num py-2 pr-4 text-right text-xs">{money(m.income)}</td>
                      <td className={`num py-2 text-right text-xs ${m.net < 0 ? 'text-bad' : ''}`}>{`${m.net < 0 ? '−' : ''}${money(m.net)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 max-w-[40rem] text-sm text-ink-2">{caption}</p>
        </section>

        <aside aria-label="Needs your attention" className="grid min-w-0 content-start gap-x-[4.5rem] gap-y-12 md:grid-cols-2 min-[90rem]:grid-cols-1">
          <div className="min-w-0">
          <SectionHead title="Worth a look">{openAlerts > 0 && <QuietAction onClick={() => onGo('alerts')}>{allAlertsLabel(openAlerts)}</QuietAction>}</SectionHead>
          {analysis.review > 0 || look.length ? (
            <ul className="mt-3 border-b border-rule">
              {analysis.review > 0 && (
                <RailRow icon={<Tag size={16} strokeWidth={1.5} className="text-ink-2" aria-hidden />} title={`${plural(analysis.review, 'transaction')} to check`} reason="The model was unsure of their category" onClick={() => onGo('transactions-review')} />
              )}
              {look.map((a) => {
                const r = alertRow(a, analysis.recurring);
                const up = a.kind === 'price-increase';
                return (
                  <RailRow
                    key={a.id}
                    icon={up ? <ArrowUpRight size={16} strokeWidth={1.5} className="text-rose-ink" aria-hidden /> : <TriangleAlert size={16} strokeWidth={1.5} className="text-warn" aria-hidden />}
                    title={r.title}
                    reason={r.reason}
                    onClick={() => onGo('alerts')}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 border-y border-rule py-4 text-sm text-ink-2">Nothing needs your attention. Every category is settled and no charge looks out of the ordinary.</p>
          )}

          </div>
          <div className="min-w-0">
          <SectionHead title="Coming up">
            <QuietAction onClick={() => onGo('recurring')}>All recurring</QuietAction>
          </SectionHead>
          {upcoming.length ? (
            <ul className="mt-3 border-b border-rule">
              {upcoming.map((r) => (
                <li key={r.merchant} className="grid min-h-10 grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-2 border-t border-rule py-2 text-sm">
                  <span className="num text-xs text-ink-3">{shortDate(r.nextDate)}</span>
                  <span className="truncate text-ink">{displayName(r.merchant)}</span>
                  <span className="num text-[0.8125rem] text-ink">
                    {r.variable && <span className="mr-1 font-sans text-xs text-ink-3">about</span>}
                    {money(r.amount, true)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 border-y border-rule py-4 text-sm text-ink-2">Nothing is due in the month after your latest transaction, or there is not enough history to tell yet.</p>
          )}
          </div>
        </aside>
      </div>

      <section aria-labelledby="where-title" className="@container mt-24 border-t border-rule pt-10">
        <SectionHead id="where-title" title="Where it went">
          <QuietAction onClick={() => onGo('transactions')}>See every transaction</QuietAction>
        </SectionHead>
        {cats.length ? (
          <ul className="mt-4 grid gap-x-[4.5rem] @min-[60rem]:grid-flow-col @min-[60rem]:grid-cols-2 @min-[60rem]:[grid-template-rows:repeat(var(--rows),auto)]" style={{ ['--rows' as string]: half }}>
            {cats.map((c) => {
              const share = c.total / Math.max(spending, 1);
              return (
                <li key={c.category} className="border-t border-rule">
                  <button
                    type="button"
                    onClick={() => onOpenCategory(c.category)}
                    className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_5.5rem_2.5rem] items-center gap-x-4 text-left text-sm transition-colors duration-150 hover:bg-bg-2 sm:grid-cols-[10.5rem_minmax(0,1fr)_5.5rem_2.5rem]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-ink">
                      <CategorySwatch id={c.category} />
                      <span className="truncate">{CATEGORY_MAP[c.category]?.label ?? c.category}</span>
                    </span>
                    <span aria-hidden className="relative hidden h-1 sm:block">
                      <span className="absolute inset-y-0 left-0 rounded-[2px] bg-ink-3 opacity-55" style={{ width: `${Math.max(1, (c.total / maxCat) * 100)}%` }} />
                    </span>
                    <span className="num text-right text-[0.8125rem] text-ink">{money(c.total)}</span>
                    <span className="num text-right text-xs text-ink-3">
                      {pct(share)}
                      <span className="sr-only">
                        {' '}
                        of spending, {plural(c.count, 'transaction')}. Show these transactions.
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-4 border-t border-rule pt-4 text-sm text-ink-2">No spending in this period.</p>
        )}
      </section>

      {merchants.length > 0 && (
        <section aria-labelledby="merchants-title" className="@container mt-16">
          <SectionHead id="merchants-title" title="Largest merchants" />
          <ol className="mt-4 grid gap-x-[4.5rem] @min-[60rem]:grid-flow-col @min-[60rem]:grid-cols-2 @min-[60rem]:[grid-template-rows:repeat(var(--rows),auto)]" style={{ ['--rows' as string]: Math.ceil(merchants.length / 2) }}>
            {merchants.map((m) => (
              <li key={m.merchant} className="@container/row border-t border-rule">
                {/* The same right-hand tracks as the ledger above, so both columns of amounts share one edge. */}
                <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_5.5rem_2.5rem] items-center gap-x-4 py-2 text-sm @min-[30rem]/row:grid-cols-[minmax(0,1fr)_auto_5.5rem_2.5rem]">
                  <span className="min-w-0 truncate text-ink">{displayName(m.merchant)}</span>
                  <span className="hidden whitespace-nowrap text-xs text-ink-3 @min-[30rem]/row:inline">
                    <CategoryLabel id={m.category} /> <span aria-hidden>·</span> {plural(m.count, 'payment')}
                  </span>
                  <span className="num text-right text-[0.8125rem] text-ink">{money(m.total)}</span>
                  <span aria-hidden />
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function RailRow({ icon, title, reason, onClick }: { icon: React.ReactNode; title: string; reason: string; onClick: () => void }) {
  return (
    <li className="border-t border-rule">
      <button type="button" onClick={onClick} className="group grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] gap-x-3 py-3 text-left">
        <span className="mt-0.5">{icon}</span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-ink decoration-rule-2 underline-offset-[3px] group-hover:underline">{title}</span>
          <span className="mt-0.5 block text-xs text-ink-3">{reason}</span>
        </span>
        <ChevronRight size={14} strokeWidth={1.5} className="self-center text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
      </button>
    </li>
  );
}

