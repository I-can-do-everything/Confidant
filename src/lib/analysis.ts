import { detectAnomalies, type Anomaly, type MoneyFormat } from '../core/anomalies';
import { categoryTotals, fullMonths, monthlySummary, type MonthSummary } from '../core/insights';
import { detectRecurring, type Recurring } from '../core/recurring';
import { minMax, type Txn } from '../core/types';

export interface Analysis {
  months: MonthSummary[];
  full: MonthSummary[];
  recurring: Recurring[];
  anomalies: Anomaly[];
  start: number;
  end: number;
  review: number;
  /**
   * The five largest spending categories over all the data, in order. They hold chart colour slots one to five
   * whatever period is shown, so a category keeps its colour when the period changes.
   */
  slots: string[];
}

export const REVIEW_THRESHOLD = 0.6;
/** Categories that get their own chart colour; the rest fold into "Everything else". */
export const SLOTS = 5;

/** Chart colour for a category: its slot, or the neutral for everything else. */
export const slotColor = (category: string, slots: string[]) => {
  const i = slots.indexOf(category);
  return i >= 0 ? `var(--color-c${i + 1})` : 'var(--color-c0)';
};

/** @param format How alert text writes amounts (the display currency). */
export function analyze(txns: Txn[], format?: MoneyFormat): Analysis {
  if (!txns.length) return { months: [], full: [], recurring: [], anomalies: [], start: 0, end: 0, review: 0, slots: [] };
  const months = monthlySummary(txns);
  const { min: start, max: end } = minMax(txns.map((t) => t.date));
  const recurring = detectRecurring(txns, end);
  return {
    months,
    full: fullMonths(months, txns),
    recurring,
    anomalies: detectAnomalies(txns, recurring, format),
    start,
    end,
    review: txns.filter((t) => t.source === 'model' && t.confidence < REVIEW_THRESHOLD).length,
    slots: categoryTotals(txns).slice(0, SLOTS).map((c) => c.category),
  };
}
