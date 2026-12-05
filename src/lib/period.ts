import { monthLabel } from './format';

export type Period = 'all' | '12' | '6' | '3' | '1';
export const PERIODS: { value: Period; label: string; title: string }[] = [
  { value: '1', label: '1 month', title: 'The latest month' },
  { value: '3', label: '3 months', title: 'The last 3 months' },
  { value: '6', label: '6 months', title: 'The last 6 months' },
  { value: '12', label: '12 months', title: 'The last 12 months' },
  { value: 'all', label: 'All', title: 'Every month' },
];

/** The months a period covers. */
export const periodMonths = <T,>(months: T[], period: Period) => (period === 'all' ? months : months.slice(-Number(period)));

export const rangeLabel = (months: { month: string }[]) =>
  !months.length ? '' : months.length === 1 ? monthLabel(months[0].month) : `${fullMonth(months[0].month)} to ${fullMonth(months[months.length - 1].month)}`;
export const fullMonth = (k: string) => new Date(`${k}-15T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

