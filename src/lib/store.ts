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
