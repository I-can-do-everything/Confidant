import { useEffect, useState } from 'react';
import type { Correction } from '../core/classifier';
import type { Txn } from '../core/types';

export interface LedgerState {
  version: 1;
  txns: Txn[];
  corrections: Correction[];
  budgets: Record<string, number>;
  dismissed: string[];
  currency: string;
  /** True while the synthetic sample data is loaded. */
  demo: boolean;
}

const KEY = 'confidant:v1';
export const EMPTY: LedgerState = { version: 1, txns: [], corrections: [], budgets: {}, dismissed: [], currency: 'USD', demo: false };

function load(): LedgerState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const s = JSON.parse(raw) as LedgerState;
    return s.version === 1 ? { ...EMPTY, ...s } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function useLedger() {
  const [state, setState] = useState<LedgerState>(load);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (!state.txns.length && !state.corrections.length && !Object.keys(state.budgets).length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(state));
      setSaveError(null);
    } catch {
      setSaveError('Your browser storage is full, so changes will not survive a reload. Export a CSV to keep your work.');
    }
  }, [state]);
  return { state, setState, saveError };
}

/** Validate data decrypted from a backup file before it replaces what is stored. */
export function fromBackup(x: unknown): LedgerState | null {
  const s = x as Partial<LedgerState> | null;
  if (!s || typeof s !== 'object' || s.version !== 1 || !Array.isArray(s.txns)) return null;
  const okTxn = (t: Txn) => t && typeof t.id === 'string' && Number.isFinite(t.date) && Number.isFinite(t.amount) && typeof t.category === 'string';
  if (!s.txns.every(okTxn)) return null;
  return {
    ...EMPTY,
    txns: s.txns,
    corrections: Array.isArray(s.corrections) ? s.corrections : [],
    budgets: s.budgets && typeof s.budgets === 'object' ? s.budgets : {},
    dismissed: Array.isArray(s.dismissed) ? s.dismissed : [],
    currency: typeof s.currency === 'string' ? s.currency : EMPTY.currency,
    demo: false,
  };
}
