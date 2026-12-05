import { useEffect, useState } from 'react';
import { isCategory } from '../core/categories';
import type { Correction } from '../core/classifier';
import { isCurrencyCode, isCurrencyLike, sanitizeFx, type FxTable } from '../core/currency';
import { normalizeMerchant } from '../core/merchant';
import { MAX_DESCRIPTION, type Txn } from '../core/types';

export interface LedgerState {
  version: 1;
  txns: Txn[];
  corrections: Correction[];
  budgets: Record<string, number>;
  dismissed: string[];
  /** Display currency: every total, chart and alert is shown in it. */
  currency: string;
  /** Exchange rates typed in or loaded from a file, used to show other currencies in the display currency. */
  fx: FxTable;
  /** True while the synthetic sample data is loaded. */
  demo: boolean;
}

const KEY = 'confidant:v1';
/** Set when a save failed, so a reload can say that what it shows is older than what was on screen. */
const STALE_KEY = 'confidant:unsaved';
export const EMPTY: LedgerState = { version: 1, txns: [], corrections: [], budgets: {}, dismissed: [], currency: 'USD', fx: { base: 'USD', rates: {} }, demo: false };

/** Days since 1970 for 1 Jan 1970 and 31 Dec 2100, the range the importer accepts. */
const MIN_DAY = 0;
const MAX_DAY = 47_846;
const SOURCES = new Set<Txn['source']>(['rule', 'model', 'user']);

const str = (x: unknown, max: number): string | undefined => (typeof x === 'string' ? x.slice(0, max) : undefined);

/**
 * Rebuild one transaction from untrusted data (a backup file or old localStorage).
 * Returns null when the fields that identify it (id, date, amount) are unusable;
 * softer fields are repaired: an unknown category becomes "other", a missing merchant is re-derived.
 */
export function sanitizeTxn(x: unknown, fallbackCurrency?: string): Txn | null {
  if (!x || typeof x !== 'object') return null;
  const t = x as Record<string, unknown>;
  const id = str(t.id, 64);
  const { date, amount } = t;
  if (!id || typeof date !== 'number' || !Number.isInteger(date) || date < MIN_DAY || date > MAX_DAY) return null;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const description = str(t.description, MAX_DESCRIPTION) ?? '';
  const merchant = str(t.merchant, MAX_DESCRIPTION) || normalizeMerchant(description || '(no description)');
  const confidence = typeof t.confidence === 'number' && Number.isFinite(t.confidence) ? Math.min(1, Math.max(0, t.confidence)) : 0;
  const source = SOURCES.has(t.source as Txn['source']) ? (t.source as Txn['source']) : 'model';
  const out: Txn = { id, date, amount, description, merchant, category: isCategory(t.category) ? t.category : 'other', confidence, source };
  const account = str(t.account, 120);
  if (account) out.account = account;
  // Data saved before currencies were tracked was all in the display currency of the time, which
  // was assumed rather than stated. Any well-formed code is kept (see isCurrencyLike).
  const own = t.currency;
  const stated = isCurrencyLike(own);
  const currency = isCurrencyLike(own) ? own : fallbackCurrency;
  if (currency) out.currency = currency;
  if (currency && (!stated || t.ccyAssumed === true)) out.ccyAssumed = true;
  return out;
}

/**
 * Validate and rebuild a whole ledger from untrusted data. Every object is rebuilt from scratch,
 * so unknown keys, prototype-named keys ("constructor") and wrong types never reach the UI.
 * @param strict When true (backups), a single unusable transaction rejects the whole file.
 *   When false (data already in this browser), unusable transactions are dropped and the rest kept.
 */
export function sanitizeState(x: unknown, strict: boolean): LedgerState | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Record<string, unknown>;
  if (s.version !== 1 || !Array.isArray(s.txns)) return null;
  const currency = isCurrencyCode(s.currency) ? s.currency : EMPTY.currency;
  const txns: Txn[] = [];
  const ids = new Set<string>();
  for (const raw of s.txns) {
    const t = sanitizeTxn(raw, currency);
    if (!t) {
      if (strict) return null;
      continue;
    }
    if (ids.has(t.id)) continue;
    ids.add(t.id);
    txns.push(t);
  }
  txns.sort((a, b) => a.date - b.date);

  const corrections: Correction[] = [];
  if (Array.isArray(s.corrections))
    for (const c of s.corrections) {
      const merchant = c && typeof c === 'object' ? str((c as Record<string, unknown>).merchant, MAX_DESCRIPTION) : undefined;
      const category = c && typeof c === 'object' ? (c as Record<string, unknown>).category : undefined;
      if (merchant && isCategory(category)) corrections.push({ merchant, category });
    }

  const budgets: Record<string, number> = {};
  if (s.budgets && typeof s.budgets === 'object' && !Array.isArray(s.budgets))
    for (const [k, v] of Object.entries(s.budgets as Record<string, unknown>)) if (isCategory(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) budgets[k] = Math.min(v, 1e12);

  const dismissed = Array.isArray(s.dismissed) ? s.dismissed.filter((d): d is string => typeof d === 'string' && d.length <= 200) : [];
  return { version: 1, txns, corrections, budgets, dismissed, currency, fx: sanitizeFx(s.fx, currency), demo: s.demo === true };
}

function load(): LedgerState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    return sanitizeState(JSON.parse(raw), false) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

/**
 * Most browsers let a site keep about 5 million characters in localStorage, which is
 * roughly 25,000 transactions at about 170 characters each.
 */
export const STORAGE_CHARS = 5_000_000;
/** Characters one stored transaction takes, measured on the state when there is one. */
export const charsPerTxn = (s: LedgerState) => (s.txns.length >= 50 ? JSON.stringify(s.txns).length / s.txns.length : 175);

export function useLedger() {
  const [state, setState] = useState<LedgerState>(load);
  const [saveError, setSaveError] = useState<string | null>(null);
  // A save failed in an earlier visit, so what was loaded is older than what the person last saw.
  const [staleNotice, setStaleNotice] = useState(() => {
    try {
      return localStorage.getItem(STALE_KEY) !== null;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      if (!state.txns.length && !state.corrections.length && !Object.keys(state.budgets).length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(state));
      localStorage.removeItem(STALE_KEY);
      setSaveError(null);
    } catch {
      // The previous copy stays in storage. Flag it so a reload says it is out of date instead of showing it silently.
      try {
        localStorage.setItem(STALE_KEY, new Date().toISOString());
      } catch {
        /* storage completely unavailable */
      }
      setSaveError(
        state.demo
          ? 'Your browser storage is full, so the sample data will not survive a reload.'
          : 'Your browser storage is full, so the latest changes are only in this tab and a reload would bring back an older copy. Download an encrypted backup from Data and settings to keep everything, including your corrections and budgets.',
      );
    }
  }, [state]);
  return { state, setState, saveError, staleNotice, dismissStale: () => setStaleNotice(false) };
}

/** Validate data decrypted from a backup file before it replaces what is stored. */
export function fromBackup(x: unknown): LedgerState | null {
  const s = sanitizeState(x, true);
  return s ? { ...s, demo: false } : null;
}
