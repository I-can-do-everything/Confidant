export interface CategoryDef {
  id: string;
  label: string;
  emoji: string;
  /** Counts as income rather than spending. */
  income?: boolean;
  /** Excluded from spending totals (moving money between your own accounts). */
  transfer?: boolean;
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'income', label: 'Income', emoji: '💼', income: true },
  { id: 'housing', label: 'Housing', emoji: '🏠' },
  { id: 'utilities', label: 'Utilities & phone', emoji: '💡' },
  { id: 'groceries', label: 'Groceries', emoji: '🛒' },
  { id: 'dining', label: 'Dining & coffee', emoji: '🍽️' },
  { id: 'transport', label: 'Transport & fuel', emoji: '🚗' },
  { id: 'subscriptions', label: 'Subscriptions', emoji: '🔁' },
  { id: 'shopping', label: 'Shopping', emoji: '🛍️' },
  { id: 'health', label: 'Health & fitness', emoji: '🩺' },
  { id: 'insurance', label: 'Insurance', emoji: '🛡️' },
  { id: 'entertainment', label: 'Entertainment', emoji: '🎟️' },
  { id: 'travel', label: 'Travel', emoji: '✈️' },
  { id: 'education', label: 'Education', emoji: '🎓' },
  { id: 'personal', label: 'Personal care', emoji: '💇' },
  { id: 'gifts', label: 'Gifts & donations', emoji: '🎁' },
  { id: 'fees', label: 'Fees & interest', emoji: '🏦' },
  { id: 'taxes', label: 'Taxes', emoji: '🧾' },
  { id: 'cash', label: 'Cash & ATM', emoji: '💵' },
  { id: 'transfer', label: 'Transfers', emoji: '🔄', transfer: true },
  { id: 'other', label: 'Other', emoji: '📦' },
];

/**
 * Lookup by id. It has no prototype, so ids that come from a file or a backup,
 * such as "constructor" or "toString", find nothing instead of an Object method.
 */
export const CATEGORY_MAP: Record<string, CategoryDef> = Object.assign(Object.create(null) as Record<string, CategoryDef>, Object.fromEntries(CATEGORIES.map((c) => [c.id, c])));

export const CATEGORY_IDS: ReadonlySet<string> = new Set(CATEGORIES.map((c) => c.id));
export const isCategory = (id: unknown): id is string => typeof id === 'string' && CATEGORY_IDS.has(id);

export const isSpending = (cat: string, amount: number) => amount < 0 && !CATEGORY_MAP[cat]?.transfer && !CATEGORY_MAP[cat]?.income;
export const isIncome = (cat: string, amount: number) => amount > 0 && !CATEGORY_MAP[cat]?.transfer;
