import { detectAnomalies, type Anomaly, type MoneyFormat } from '../core/anomalies';
import { fullMonths, monthlySummary, type MonthSummary } from '../core/insights';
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
}

export const REVIEW_THRESHOLD = 0.6;

/** @param format How alert text writes amounts (the display currency). */
export function analyze(txns: Txn[], format?: MoneyFormat): Analysis {
  if (!txns.length) return { months: [], full: [], recurring: [], anomalies: [], start: 0, end: 0, review: 0 };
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
  };
}
