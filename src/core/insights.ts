import { CATEGORY_MAP, isSpending } from './categories';
import type { Txn } from './types';
import { monthKey } from './types';

export interface MonthSummary {
  month: string; // YYYY-MM
  income: number;
  spending: number; // positive number
  net: number;
  savingsRate: number; // net / income
  byCategory: Record<string, number>;
}

export function monthlySummary(txns: Txn[]): MonthSummary[] {
  const map = new Map<string, MonthSummary>();
  for (const t of txns) {
    const k = monthKey(t.date);
    let m = map.get(k);
    if (!m) map.set(k, (m = { month: k, income: 0, spending: 0, net: 0, savingsRate: 0, byCategory: {} }));
    const def = CATEGORY_MAP[t.category];
    if (def?.transfer) continue;
    if (def?.income) m.income += t.amount;
    else {
      // spending; positive amounts here are refunds and reduce the category
      m.spending -= t.amount;
      m.byCategory[t.category] = (m.byCategory[t.category] ?? 0) - t.amount;
    }
  }
  const out = [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of out) {
    m.net = m.income - m.spending;
    m.savingsRate = m.income > 0 ? m.net / m.income : 0;
  }
  return out;
}

/** Net spending per category (refunds netted), excluding income and transfers. */
export function categoryTotals(txns: Txn[]): { category: string; total: number; count: number }[] {
  const m = new Map<string, { total: number; count: number }>();
  for (const t of txns) {
    if (CATEGORY_MAP[t.category]?.income || CATEGORY_MAP[t.category]?.transfer) continue;
    const e = m.get(t.category) ?? { total: 0, count: 0 };
    e.total -= t.amount;
    e.count++;
    m.set(t.category, e);
  }
  return [...m.entries()]
    .map(([category, v]) => ({ category, ...v }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total);
}

export function topMerchants(txns: Txn[], n = 10): { merchant: string; total: number; count: number; category: string }[] {
  const m = new Map<string, { total: number; count: number; category: string }>();
  for (const t of txns) {
    if (!isSpending(t.category, t.amount)) continue;
    const e = m.get(t.merchant) ?? { total: 0, count: 0, category: t.category };
    e.total -= t.amount;
    e.count++;
    m.set(t.merchant, e);
  }
  return [...m.entries()]
    .map(([merchant, v]) => ({ merchant, ...v }))
    .sort((a, b) => b.total - a.total)
    .slice(0, n);
}

/** Months fully covered by the data (drops a partial first/last month when there are enough). */
export function fullMonths(summary: MonthSummary[], txns: Txn[]): MonthSummary[] {
  if (summary.length <= 2 || !txns.length) return summary;
  const first = Math.min(...txns.map((t) => t.date));
  const last = Math.max(...txns.map((t) => t.date));
  const d0 = new Date(first * 86_400_000);
  const d1 = new Date(last * 86_400_000);
  let s = summary;
  if (d0.getUTCDate() > 5) s = s.slice(1);
  const lastDay = new Date(Date.UTC(d1.getUTCFullYear(), d1.getUTCMonth() + 1, 0)).getUTCDate();
  if (d1.getUTCDate() < lastDay - 4) s = s.slice(0, -1);
  return s.length ? s : summary;
}

export interface BudgetStatus {
  category: string;
  limit: number;
  spent: number;
  /** Average monthly spend over the full months available. */
  average: number;
  /** Projected month-end spend at the current pace. */
  projected: number;
}

export function budgetStatus(txns: Txn[], budgets: Record<string, number>, month: string, monthsForAvg: MonthSummary[]): BudgetStatus[] {
  const inMonth = txns.filter((t) => monthKey(t.date) === month);
  const spentBy: Record<string, number> = {};
  for (const t of inMonth) if (!CATEGORY_MAP[t.category]?.income && !CATEGORY_MAP[t.category]?.transfer) spentBy[t.category] = (spentBy[t.category] ?? 0) - t.amount;
  const [y, mo] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const lastDay = inMonth.length ? Math.max(...inMonth.map((t) => new Date(t.date * 86_400_000).getUTCDate())) : daysInMonth;
  const elapsed = Math.max(1, lastDay) / daysInMonth;
  return Object.entries(budgets)
    .filter(([, limit]) => limit > 0)
    .map(([category, limit]) => {
      const spent = Math.max(0, spentBy[category] ?? 0);
      const avg = monthsForAvg.length ? monthsForAvg.reduce((s, m) => s + (m.byCategory[category] ?? 0), 0) / monthsForAvg.length : 0;
      return { category, limit, spent, average: avg, projected: elapsed >= 0.97 ? spent : spent / elapsed };
    })
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit);
}

/** Suggested budgets: average of full months, rounded up to a friendly number. */
export function suggestBudgets(months: MonthSummary[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!months.length) return out;
  const cats = new Set(months.flatMap((m) => Object.keys(m.byCategory)));
  for (const c of cats) {
    if (c === 'housing' || c === 'taxes' || c === 'other') continue;
    const avg = months.reduce((s, m) => s + (m.byCategory[c] ?? 0), 0) / months.length;
    if (avg < 20) continue;
    const step = avg > 500 ? 50 : avg > 100 ? 25 : 10;
    out[c] = Math.ceil(avg / step) * step;
  }
  return out;
}
