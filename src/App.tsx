import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, FileUp, Gauge, KeyRound, LayoutGrid, List, LoaderCircle, Lock, Repeat, SlidersHorizontal, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
import { Categorizer } from './core/classifier';
import { CATEGORY_MAP } from './core/categories';
import { analyzeFile, extractTransactions, type RawTxn } from './core/csv';
import { convertTxns, mergeRates, parseRatesFile, rate, setRate, type FxTable } from './core/currency';
import { generateDemoCsv } from './core/demo';
import { suggestBudgets, fullMonths, monthlySummary } from './core/insights';
import { buildTxns, mergeTxns, recategorize, toCsv } from './core/pipeline';
import type { Txn } from './core/types';
import { analyze } from './lib/analysis';
import { CURRENCIES, money, setCurrency } from './lib/format';
import { EMPTY, STORAGE_CHARS, charsPerTxn, useLedger } from './lib/store';
import { Alerts } from './components/Alerts';
import { BackupDialog, type BackupMode } from './components/BackupDialog';
import { AUTHOR, AuthorLinks, Mark, REPO_URL, Wordmark } from './components/Brand';
import { Budgets } from './components/Budgets';
import { SlotsContext } from './components/CategoryPicker';
import { DashboardSkeleton } from './components/DashboardSkeleton';
import { DropZone, ImportReview, clearSavedPending, loadSavedPending, useFileReader, type Pending } from './components/Importer';
import { RecurringView } from './components/Recurring';
import { Transactions, type TxnFilter, type TxnView } from './components/Transactions';
import { PERIODS, periodMonths, rangeLabel, type Period } from './lib/period';
import { Button, Choice, ConfirmDialog, Dialog, Field, Notice, TextButton, ThemeChoice, ThemeToggle, buttonCls, fieldCls, inputCls, selectCls } from './components/ui';

const Dashboard = lazy(() => import('./components/Dashboard'));

export { REPO_URL };

const TABS = ['dashboard', 'transactions', 'recurring', 'alerts', 'budgets', 'import'] as const;
type Tab = (typeof TABS)[number];

const SECTION: Record<Tab, { title: string; icon: typeof LayoutGrid; nav: string }> = {
  dashboard: { nav: 'Overview', title: 'Overview', icon: LayoutGrid },
  transactions: { nav: 'Transactions', title: 'Transactions', icon: List },
  recurring: { nav: 'Recurring', title: 'Recurring payments', icon: Repeat },
  alerts: { nav: 'Alerts', title: 'Alerts', icon: TriangleAlert },
  budgets: { nav: 'Budgets', title: 'Budgets', icon: Gauge },
  import: { nav: 'Import', title: 'Import statements', icon: Upload },
};

const EMPTY_VIEW: TxnView = { query: '', category: '', filter: 'all' };
const FILTERS: TxnFilter[] = ['all', 'review', 'in', 'out'];

/**
 * The URL hash holds the section and, for Transactions, the search and filters
 * (#transactions?q=coffee&cat=dining&show=review), so reloads, Back and shared links keep them.
 */
const readHash = (): { tab: Tab; demo: boolean; view: TxnView } => {
  const [h, q = ''] = window.location.hash.slice(1).split('?');
  const demo = h === 'demo' || new URLSearchParams(window.location.search).has('demo');
  const p = new URLSearchParams(q);
  const show = p.get('show') as TxnFilter | null;
  const view: TxnView = { query: p.get('q') ?? '', category: CATEGORY_MAP[p.get('cat') ?? ''] ? p.get('cat')! : '', filter: show && FILTERS.includes(show) ? show : 'all' };
  return { tab: (TABS as readonly string[]).includes(h) ? (h as Tab) : 'dashboard', demo, view };
};

const hashFor = (tab: Tab, view: TxnView) => {
  if (tab !== 'transactions') return `#${tab}`;
  const p = new URLSearchParams();
  if (view.query) p.set('q', view.query);
  if (view.category) p.set('cat', view.category);
  if (view.filter !== 'all') p.set('show', view.filter);
  const q = p.toString();
  return `#transactions${q ? `?${q}` : ''}`;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** "a, b and c" */
const listJoin = (xs: string[], word = 'and') => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`);

export default function App() {
  const { state, setState, saveError, staleNotice, dismissStale } = useLedger();
  setCurrency(state.currency);
  const [tab, setTabState] = useState<Tab>(() => readHash().tab);
  const [view, setViewState] = useState<TxnView>(() => (readHash().tab === 'transactions' ? readHash().view : EMPTY_VIEW));
  const [period, setPeriod] = useState<Period>('12');
  const [pending, setPending] = useState<Pending[] | null>(() => (readHash().tab === 'import' ? loadSavedPending() : null));
  const [importError, setImportError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [navTick, setNavTick] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [reading, setReading] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupMode | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const userNav = useRef(false);

  const model = useMemo(() => new Categorizer(state.corrections), [state.corrections]);
  // Everything is analyzed and shown in the display currency. Amounts in other currencies are converted
  // with the person's own rates; those without a rate are left out and named in a notice.
  const converted = useMemo(() => convertTxns(state.txns, state.fx, state.currency), [state.txns, state.fx, state.currency]);
  const missingRates = Object.entries(converted.missing);
  // Transactions whose file named no currency were recorded in the display currency of the time.
  // When the display currency changes and no rate links the two, they are probably in the new one.
  const assumedMissing = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of state.txns) if (t.ccyAssumed && t.currency && converted.missing[t.currency]) counts.set(t.currency, (counts.get(t.currency) ?? 0) + 1);
    return [...counts];
  }, [state.txns, converted.missing]);
  const relabelAssumed = () => {
    const from = new Set(assumedMissing.map(([c]) => c));
    const n = assumedMissing.reduce((s, [, k]) => s + k, 0);
    setState((s) => ({ ...s, txns: s.txns.map((t) => (t.ccyAssumed && t.currency && from.has(t.currency) ? { ...t, currency: s.currency } : t)) }));
    flash(`${plural(n, 'transaction')} ${n === 1 ? 'is' : 'are'} now recorded in ${state.currency}.`);
  };
  const dataCurrencies = useMemo(() => [...new Set(state.txns.map((t) => t.currency ?? state.currency))].sort(), [state.txns, state.currency]);
  /** Data and settings dialog; "rates" opens it with the exchange rates expanded and focused. */
  const [settings, setSettings] = useState<null | 'all' | 'rates'>(null);
  // money() writes amounts in the display currency set above, so the alert text depends on it too.
  const analysis = useMemo(() => analyze(converted.txns, (x) => money(x, true)), [converted.txns, state.currency]);
  // One definition of "open alerts", shared by the nav badge, the Overview card and the Alerts page.
  const dismissedSet = useMemo(() => new Set(state.dismissed), [state.dismissed]);
  const openAlerts = analysis.anomalies.filter((a) => !dismissedSet.has(a.id) && a.severity !== 'low').length;
  const hasData = state.txns.length > 0;

  const flash = useCallback((msg: string) => {
    setToast(msg);
    // Start the timer after the next paint, so a message raised before heavy work is not gone before anyone sees it.
    requestAnimationFrame(() => window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 8000));
  }, []);

  // Sections live in the URL hash so the back button, reloads and shared links work.
  const viewRef = useRef(view);
  viewRef.current = view;
  const go = useCallback((t: Tab, nextView?: TxnView) => {
    userNav.current = true;
    if (nextView) setViewState(nextView);
    const target = hashFor(t, nextView ?? viewRef.current);
    if (window.location.hash !== target) window.location.hash = target.slice(1);
    else setTabState(t);
    setNavTick((n) => n + 1);
  }, []);

  // Search and filters update the URL in place (no history entry per keystroke).
  const setView = useCallback((v: TxnView) => {
    setViewState(v);
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hashFor('transactions', v)}`);
  }, []);

  /** Run heavy work after the browser has painted a "working" message, so the page never looks frozen without a reason. */
  const later = useCallback((label: string, work: () => void) => {
    setWorking(label);
    requestAnimationFrame(() =>
      window.setTimeout(() => {
        try {
          work();
        } finally {
          setWorking(null);
        }
      }, 0),
    );
  }, []);


  // After a section change, move focus to its heading so keyboard and screen reader users land in the right place.
  useEffect(() => {
    if (tab === 'import' && !pending) {
      const saved = loadSavedPending();
      if (saved) setPending(saved);
    }
    if (tab !== 'import') setPending(null);
    if (!userNav.current) return;
    userNav.current = false;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
    // pending is read but not a dependency: this runs on navigation only.
  }, [tab, navTick]);

  const readFiles = useFileReader(
    (n) => {
      setReading(n);
      setErrors([]);
    },
    (p, errs) => {
      setReading(0);
      setErrors(errs);
      if (p.length) {
        setImportError(null);
        setPending(p);
        if (tab !== 'import') go('import');
      }
    },
  );

  const loadDemo = useCallback(() => {
    const f = analyzeFile(generateDemoCsv());
    const { txns: raw } = extractTransactions(f.rows, f.mapping);
    const txns = buildTxns(raw, new Categorizer(), 'Sample checking');
    const full = fullMonths(monthlySummary(txns), txns);
    // The sample is written in whatever the display currency is, so it never needs a rate.
    setState((s) => ({ ...EMPTY, currency: s.currency, fx: s.fx, txns: txns.map((t) => ({ ...t, currency: s.currency, ccyAssumed: true })), demo: true, budgets: suggestBudgets(full) }));
  }, [setState]);

  // The sample year always opens on the Overview, with focus on its heading, whatever section the URL named.
  const openDemo = () => {
    loadDemo();
    go('dashboard', EMPTY_VIEW);
  };

  // "/app/#demo" (the landing page's secondary action) opens the sample year, but never over real data.
  const stateRef = useRef(state);
  stateRef.current = state;
  const openDemoFromUrl = useCallback(() => {
    const s = stateRef.current;
    if (s.txns.length && !s.demo) flash('Sample data was not loaded because this browser already holds your own transactions.');
    else if (!s.demo) loadDemo();
    history.replaceState(null, '', `${window.location.pathname}#dashboard`);
    setTabState('dashboard');
  }, [flash, loadDemo]);

  useEffect(() => {
    if (readHash().demo) openDemoFromUrl();
    const on = () => {
      userNav.current = true;
      const h = readHash();
      if (h.demo) openDemoFromUrl();
      else {
        setTabState(h.tab);
        if (h.tab === 'transactions') setViewState(h.view);
        setNavTick((n) => n + 1);
      }
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [openDemoFromUrl]);

  const doImport = (batches: { raw: RawTxn[]; account: string; currency: string; assumed: boolean }[]) => {
    const rows = batches.reduce((n, b) => n + b.raw.length, 0);
    setImportError(null);
    later(`Categorizing ${plural(rows, 'transaction')}…`, () => {
      try {
        let txns = state.demo ? [] : state.txns;
        let added = 0;
        let dupes = 0;
        for (const b of batches) {
          const r = mergeTxns(txns, buildTxns(b.raw, model, b.account || undefined, b.currency, b.assumed));
          txns = r.txns;
          added += r.added;
          dupes += r.duplicates;
        }
        const shown = convertTxns(txns, state.fx, state.currency).txns;
        const budgets = state.demo || !Object.keys(state.budgets).length ? suggestBudgets(fullMonths(monthlySummary(shown), shown)) : state.budgets;
        setState({ ...state, txns, demo: false, budgets, dismissed: state.demo ? [] : state.dismissed, corrections: state.demo ? [] : state.corrections });
        setPending(null);
        clearSavedPending();
        go('dashboard');
        flash(`Imported ${plural(added, 'transaction')}${dupes ? ` and skipped ${dupes.toLocaleString()} you had already imported` : ''}.${state.demo ? ' The sample data has been removed.' : ''}`);
      } catch (e) {
        console.error(e);
        setImportError(`The import stopped before anything was saved: ${(e as Error).message || 'an unexpected error'}. Your existing data is unchanged. If the file is very large, try importing it in smaller parts.`);
      }
    });
  };

  const categorize = (t: Txn, category: string) => {
    if (t.category === category && t.source !== 'model') return;
    const confirmOnly = t.category === category;
    later(confirmOnly ? 'Saving your confirmation…' : 'Updating categories…', () => {
      const corrections = [...state.corrections.filter((c) => c.merchant !== t.merchant), { merchant: t.merchant, category }];
      const next = new Categorizer(corrections);
      const txns = recategorize(
        state.txns.map((x) => (x.id === t.id ? { ...x, category, confidence: 1, source: 'user' as const } : x)),
        next,
      );
      const same = txns.filter((x) => x.merchant === t.merchant && x.id !== t.id && x.source === 'rule').length;
      setState({ ...state, corrections, txns });
      const label = CATEGORY_MAP[category]?.label ?? category;
      flash(
        `${t.merchant} ${confirmOnly ? 'is confirmed as' : 'is now filed under'} ${label}.${same ? ` ${plural(same, 'other transaction')} from this merchant ${same === 1 ? 'follows' : 'follow'} it.` : ''}`,
      );
    });
  };

  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(state.txns, (c) => CATEGORY_MAP[c]?.label ?? c)], { type: 'text/csv' }));
    a.download = 'confidant-transactions.csv';
    a.click();
    flash(`Downloaded ${plural(state.txns.length, 'transaction')} as confidant-transactions.csv. Text that starts like a spreadsheet formula is saved with a leading apostrophe so it cannot run.`);
  };

  const clearAll = () => {
    setState({ ...EMPTY, currency: state.currency, fx: state.fx });
    go('dashboard');
    flash('Everything stored by Confidant in this browser has been deleted.');
  };

  const S = SECTION[tab];
  const showOnboarding = !hasData && tab !== 'import';
  const shownMonths = periodMonths(analysis.months, period);
  const keys = new Set(shownMonths.map((m) => m.month));
  const periodCount = tab === 'dashboard' ? converted.txns.filter((t) => keys.has(new Date(t.date * 86_400_000).toISOString().slice(0, 7))).length : 0;
  const subsCount = analysis.recurring.filter((r) => r.direction === 'out' && r.status !== 'stopped').length;
  const lowOpen = analysis.anomalies.filter((a) => !dismissedSet.has(a.id) && a.severity === 'low').length;
  const detail: Record<Tab, string> = {
    dashboard: plural(periodCount, 'transaction'),
    transactions: `${state.txns.length.toLocaleString()} in total`,
    recurring: `${plural(subsCount, 'payment')} that repeat`,
    alerts: `${openAlerts.toLocaleString()} open${lowOpen ? `, ${plural(lowOpen, 'quiet note')}` : ''}`,
    budgets: plural(Object.keys(state.budgets).length, 'monthly limit'),
    import: 'CSV, OFX, QFX, CAMT.053, MT940 and QIF',
  };
  const counts: Partial<Record<Tab, { n: number; said: string }>> = {
    transactions: analysis.review ? { n: analysis.review, said: `${analysis.review.toLocaleString()} to check` } : undefined,
    alerts: openAlerts ? { n: openAlerts, said: plural(openAlerts, 'open alert') } : undefined,
  };

  const nav = (
    <ul className="grid gap-1 max-lg:flex max-lg:gap-1">
      {TABS.map((t) => {
        const Icon = SECTION[t].icon;
        const c = counts[t];
        const on = t === tab;
        return (
          <li key={t} className="shrink-0">
            <a
              href={hashFor(t, view)}
              aria-current={on ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                go(t);
              }}
              className={`flex min-h-10 items-center gap-3 whitespace-nowrap rounded-sm px-3 text-sm transition-colors duration-150 max-lg:min-h-9 max-lg:gap-2 ${
                on ? 'bg-champagne/10 font-medium text-champagne' : 'text-on-plum-2 hover:bg-champagne/[0.06] hover:text-on-plum'
              }`}
            >
              <Icon size={16} strokeWidth={1.5} aria-hidden className={`max-lg:hidden ${on ? 'text-champagne' : 'text-champagne/55'}`} />
              {SECTION[t].nav}
              {c && (
                <>
                  <span aria-hidden className="num ml-auto pl-2 text-xs font-normal text-on-plum-2/80">
                    {c.n.toLocaleString()}
                  </span>
                  <span className="sr-only">, {c.said}</span>
                </>
              )}
            </a>
          </li>
        );
      })}
    </ul>
  );

  const sampleNote = (
    <p className="text-xs text-on-plum-2">
      <span className="block text-sm font-medium text-champagne max-lg:inline max-lg:text-xs">Sample year</span>
      <span className="max-lg:hidden">Synthetic data for a fictional person. Importing your own statements replaces it.</span>
      <span className="lg:hidden">: synthetic data for a fictional person. Importing your own replaces it.</span>
    </p>
  );

  const utilButton = 'text-on-plum-2 hover:bg-champagne/[0.08] hover:text-on-plum';

  return (
    <SlotsContext.Provider value={analysis.slots}>
      <div className="min-h-screen bg-bg lg:grid lg:grid-cols-[var(--side-w)_minmax(0,1fr)] lg:shadow-[inset_var(--side-w)_0_0_var(--color-side)]">
        <a
          href="#main"
          className="skip-link"
          onClick={(e) => {
            // The hash holds the current section, so move focus without touching it.
            e.preventDefault();
            document.getElementById('main')?.focus();
          }}
        >
          Skip to content
        </a>

        {/* Wide screens: the aubergine spine of a leather folder. Phones: the same spine laid across the top. */}
        <header className="on-plum bg-side text-on-plum lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:px-6 lg:pb-6 lg:pt-8">
          <div className="flex items-center justify-between px-4 pt-3 lg:px-2 lg:pt-0">
            <a href="/" className="rounded-sm" aria-label="Confidant, about this tool">
              <Wordmark size={28} textClassName="text-[1.375rem] text-on-plum" markClassName="text-champagne" />
            </a>
            <div className="flex items-center gap-1 lg:hidden">
              <ThemeToggle className={utilButton} />
              <button type="button" onClick={() => setSettings('all')} aria-label="Data and settings" title="Data and settings" className={`inline-flex h-10 w-10 items-center justify-center rounded-sm ${utilButton}`}>
                <SlidersHorizontal size={16} strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          </div>
          {hasData && (
            <nav aria-label="Sections" className="no-scrollbar overflow-x-auto px-3 pb-2 pt-3 lg:mt-12 lg:overflow-visible lg:p-0">
              {nav}
            </nav>
          )}
          {state.demo && <div className="border-t border-plum-rule px-4 py-2.5 lg:mt-auto lg:px-2 lg:pb-0 lg:pt-6">{sampleNote}</div>}
          <div className={`hidden items-center gap-2 border-t border-plum-rule px-2 pt-4 text-xs text-on-plum-2 lg:flex ${state.demo ? 'mt-6' : 'mt-auto'}`}>
            <Lock size={16} strokeWidth={1.5} className="text-champagne/70" aria-hidden />
            Stored locally
            <span className="ml-auto flex items-center">
              <ThemeToggle className={`h-8 w-8 ${utilButton}`} />
              <button type="button" onClick={() => setSettings('all')} aria-label="Data and settings" title="Data and settings" className={`inline-flex h-8 w-8 items-center justify-center rounded-sm ${utilButton}`}>
                <SlidersHorizontal size={16} strokeWidth={1.5} aria-hidden />
              </button>
            </span>
          </div>
        </header>

        <div className="flex min-h-screen min-w-0 flex-col">
          <main id="main" tabIndex={-1} className="w-full flex-1 px-4 pb-16 pt-6 outline-none sm:px-8 lg:px-14 lg:pt-8">
            {showOnboarding ? (
              <Onboarding onFiles={readFiles} reading={reading} onDemo={openDemo} onRestore={() => setBackup('restore')} errors={errors} headingRef={headingRef} />
            ) : (
              <>
                <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-8 gap-y-3">
                  <div className="min-w-0 text-sm text-ink-2">
                    <h1 ref={headingRef} tabIndex={-1} className={`inline outline-none ${tab === 'dashboard' ? '' : 'font-semibold text-ink'}`}>
                      {tab === 'dashboard' ? (
                        <>
                          <span className="sr-only">Overview, </span>
                          {rangeLabel(shownMonths)}
                        </>
                      ) : (
                        S.title
                      )}
                    </h1>
                    <span aria-hidden className="mx-3 text-ink-3 max-sm:hidden">
                      ·
                    </span>
                    <span className="text-ink-3 max-sm:mt-0.5 max-sm:block">{detail[tab]}</span>
                  </div>
                  <div className="flex max-w-full flex-wrap items-center gap-x-8 gap-y-3">
                    {tab === 'dashboard' && (
                      <>
                        <Choice
                          label="Period"
                          value={period}
                          onChange={setPeriod}
                          className="max-sm:hidden"
                          options={PERIODS.map((o) => ({ value: o.value, title: o.title, label: o.label }))}
                        />
                        {/* Five options do not fit a phone's width, so there the period is a native menu. */}
                        <label className="flex items-center gap-3 text-sm text-ink-2 sm:hidden">
                          Period
                          <select className={`select ${fieldCls} pr-8`} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                            {PERIODS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label === 'All' ? 'All months' : o.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </>
                    )}
                    {tab !== 'import' && (
                      <button type="button" onClick={() => go('import')} className={`${buttonCls('primary', 'md')} ${tab === 'dashboard' ? '' : 'max-sm:hidden'}`}>
                        <Upload size={16} strokeWidth={1.5} aria-hidden /> Import statements
                      </button>
                    )}
                  </div>
                </div>

                <Notices>
                  {saveError && (
                    <Notice tone="bad" role="alert">
                      {saveError}
                    </Notice>
                  )}
                  {staleNotice && !saveError && (
                    <Notice tone="warn" role="status">
                      The last changes made in this browser could not be saved because its storage was full, so what you see is the copy from before them. If you kept an encrypted backup, restore it from Data and settings.{' '}
                      <TextButton onClick={dismissStale} className="min-h-6 align-baseline">
                        Understood
                      </TextButton>
                    </Notice>
                  )}
                  {hasData && missingRates.length > 0 && (
                    <Notice tone="warn" role="status">
                      {listJoin(missingRates.map(([c, n]) => `${plural(n, 'transaction')} in ${c}`))} {missingRates.length === 1 && missingRates[0][1] === 1 ? 'is' : 'are'} not in the totals, charts or alerts yet, because there is no exchange rate from {listJoin(missingRates.map(([c]) => c), 'or')} to {state.currency}.
                      {assumedMissing.length > 0 &&
                        ` ${assumedMissing.reduce((s, [, k]) => s + k, 0) === missingRates.reduce((s, [, k]) => s + k, 0) ? 'All of them' : `${plural(assumedMissing.reduce((s, [, k]) => s + k, 0), 'transaction')} of these`} came from files that did not name a currency, so ${listJoin(assumedMissing.map(([c]) => c))} was assumed when they were imported.`}
                      <span className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                        <TextButton onClick={() => setSettings('rates')} className="min-h-6">
                          Add exchange rates
                        </TextButton>
                        {assumedMissing.length > 0 && (
                          <TextButton onClick={relabelAssumed} className="min-h-6">
                            Record {assumedMissing.reduce((s, [, k]) => s + k, 0) === 1 ? 'it' : 'them'} in {state.currency}
                          </TextButton>
                        )}
                      </span>
                    </Notice>
                  )}
                </Notices>

                <div className="mt-12">
                  {tab === 'dashboard' && (
                    <Suspense fallback={<DashboardSkeleton />}>
                      <Dashboard
                        txns={converted.txns}
                        analysis={analysis}
                        openAlerts={openAlerts}
                        dismissed={dismissedSet}
                        period={period}
                        onOpenCategory={(category) => go('transactions', { query: '', category, filter: 'all' })}
                        onGo={(t) => (t === 'transactions-review' ? go('transactions', { query: '', category: '', filter: 'review' }) : t === 'transactions' ? go('transactions', EMPTY_VIEW) : go(t))}
                      />
                    </Suspense>
                  )}
                  {tab === 'transactions' && <Transactions txns={converted.txns} view={view} setView={setView} onCategorize={categorize} busy={!!working} />}
                  {tab === 'recurring' && <RecurringView items={analysis.recurring} />}
                  {tab === 'alerts' && (
                    <Alerts
                      anomalies={analysis.anomalies}
                      dismissed={state.dismissed}
                      openCount={openAlerts}
                      onDismiss={(id) => setState({ ...state, dismissed: [...state.dismissed, id] })}
                      onRestore={(id) => setState({ ...state, dismissed: state.dismissed.filter((x) => x !== id) })}
                    />
                  )}
                  {tab === 'budgets' && <Budgets txns={converted.txns} analysis={analysis} budgets={state.budgets} setBudgets={(budgets) => setState({ ...state, budgets })} />}
                  {tab === 'import' &&
                    (pending ? (
                      <ImportReview
                        pending={pending}
                        displayCurrency={state.currency}
                        fx={state.fx}
                        replacesDemo={state.demo}
                        existing={state.demo ? 0 : state.txns.length}
                        capacity={Math.floor(STORAGE_CHARS / charsPerTxn(state))}
                        busy={working}
                        error={importError}
                        onCancel={() => {
                          setPending(null);
                          clearSavedPending();
                          setImportError(null);
                        }}
                        onImport={doImport}
                      />
                    ) : (
                      <div className="max-w-3xl">
                        <DropZone onFiles={readFiles} reading={reading} />
                        <FileErrors errors={errors} />
                        <p className="mt-4 text-sm text-ink-2">
                          {state.demo
                            ? 'Importing your own statements removes the sample data first, so the two never mix.'
                            : hasData
                              ? 'New files are merged with what you already have. Rows you imported before are recognised and skipped, so overlapping exports are safe.'
                              : 'Nothing is saved until you confirm the preview.'}
                        </p>
                        {!hasData && (
                          <TextButton onClick={openDemo} className="mt-4">
                            Explore a sample year instead
                          </TextButton>
                        )}
                        <ExportHelp className="mt-12" />
                      </div>
                    ))}
                </div>
              </>
            )}
          </main>
          <AppFooter />
        </div>
      </div>

      {settings && (
        <SettingsDialog
          focusRates={settings === 'rates'}
          onClose={() => setSettings(null)}
          currency={state.currency}
          onCurrency={(currency) =>
            // The sample has no real currency: it follows the display currency.
            setState({ ...state, currency, txns: state.demo ? state.txns.map((t) => ({ ...t, currency, ccyAssumed: true })) : state.txns })
          }
          fx={state.fx}
          onFx={(fx) => setState((s) => ({ ...s, fx }))}
          dataCurrencies={dataCurrencies}
          onRatesFile={async (file) => {
            try {
              if (file.size > 2_000_000) throw new Error('The file is larger than any exchange-rate list should be.');
              const { fx, count, ignored } = parseRatesFile(await file.text(), state.currency);
              setState((s) => ({ ...s, fx: mergeRates(s.fx, { ...fx, source: file.name.slice(0, 80) }) }));
              const skipped = ignored.length
                ? ` ${plural(ignored.length, 'entry', 'entries')} could not be used because the currency is unknown or could not be linked to the others: ${listJoin(ignored.slice(0, 5).map((x) => x.slice(0, 20)))}${ignored.length > 5 ? ' and more' : ''}.`
                : '';
              flash(`Loaded ${plural(count, 'exchange rate')} against ${fx.base} from ${file.name}${fx.asOf ? `, dated ${fx.asOf}` : ''}.${skipped}`);
            } catch (e) {
              flash(`${file.name} could not be read as exchange rates. ${(e as Error).message}`);
            }
          }}
          hasData={hasData}
          isDemo={state.demo}
          onBackup={() => setBackup('save')}
          onRestore={() => setBackup('restore')}
          onExport={exportCsv}
          onClear={() => setConfirmClear(true)}
        />
      )}
      {backup && (
        <BackupDialog
          mode={backup}
          state={state}
          onClose={() => setBackup(null)}
          onRestore={(next, created) => {
            setState(next);
            go('dashboard');
            const made = created && !Number.isNaN(Date.parse(created)) ? ` from a backup made on ${new Date(created).toLocaleDateString()}` : ' from the backup';
            flash(`Restored ${plural(next.txns.length, 'transaction')}${made}.`);
          }}
        />
      )}
      {confirmClear && (
        <ConfirmDialog
          title="Delete everything in this browser?"
          body={
            <p>
              This removes {plural(state.txns.length, 'transaction')}, your category corrections, budgets and dismissed alerts from this browser. It cannot be undone, so if you might want them later, download an encrypted backup or a CSV first.
            </p>
          }
          confirmLabel="Delete everything"
          onConfirm={clearAll}
          onClose={() => setConfirmClear(false)}
        />
      )}

      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2 px-4 lg:left-[var(--side-w)]">
        {working && (
          <div className="animate-rise flex max-w-xl items-center gap-3 rounded-sm border border-rule bg-raised px-4 py-3 text-sm text-ink shadow-[var(--shadow-pop)]">
            <LoaderCircle size={16} strokeWidth={1.5} className="shrink-0 animate-spin text-ink-3" aria-hidden />
            {working}
          </div>
        )}
        {toast && !working && (
          <div className="animate-rise pointer-events-auto flex max-w-xl items-start gap-3 rounded-sm border border-rule bg-raised py-3 pl-4 pr-2 text-sm text-ink shadow-[var(--shadow-pop)]">
            <Mark size={16} className="mt-0.5 text-rose-ink" />
            <span className="flex-1 py-px">{toast}</span>
            <button aria-label="Dismiss message" onClick={() => setToast(null)} className="-my-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-ink-3 hover:bg-bg-2 hover:text-ink">
              <X size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </SlotsContext.Provider>
  );
}

function Notices({ children }: { children: ReactNode }) {
  const items = (Array.isArray(children) ? children : [children]).filter(Boolean);
  if (!items.length) return null;
  return <div className="mt-6 space-y-3">{items}</div>;
}

function FileErrors({ errors }: { errors: string[] }) {
  return (
    <div role="alert" className="mt-4 space-y-3 empty:hidden">
      {errors.map((e) => (
        <Notice key={e} tone="bad">
          {e}
        </Notice>
      ))}
    </div>
  );
}

function AppFooter() {
  return (
    <footer className="mx-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-rule py-6 text-xs text-ink-3 sm:mx-8 lg:mx-14">
      <p>Everything here stays in this browser. An analysis tool, not financial advice.</p>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>Designed and built by {AUTHOR.name}</span>
        <AuthorLinks className="flex flex-wrap gap-x-4 [&_a]:hover:text-ink" />
        <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center hover:text-ink">
          Source<span className="sr-only"> code on GitHub (opens in a new tab)</span>
        </a>
      </p>
    </footer>
  );
}

/** Where people find the export, kept short and out of the way below the drop zone. */
function ExportHelp({ className = '' }: { className?: string }) {
  return (
    <section aria-labelledby="export-help" className={className}>
      <h2 id="export-help" className="text-sm font-semibold text-ink">
        Where to find your export
      </h2>
      <div className="mt-3 grid gap-x-12 gap-y-3 border-t border-rule pt-4 text-sm text-ink-2 md:grid-cols-2">
        <p>
          In your bank&apos;s website or app, look for Download, Export or Statements and choose CSV, which is sometimes labelled Excel or spreadsheet. OFX, QFX and QIF may be called Quicken or Money, and many European banks also offer CAMT.053 or MT940.
        </p>
        <p>Twelve months of history works best, because subscriptions and unusual charges are found by comparing each month with the ones before it. You can add checking, savings and card accounts one after another.</p>
      </div>
    </section>
  );
}

/** Display currency, exchange rates, theme and everything that touches the stored data. */
function SettingsDialog({
  focusRates,
  onClose,
  currency,
  onCurrency,
  fx,
  onFx,
  dataCurrencies,
  onRatesFile,
  hasData,
  isDemo,
  onBackup,
  onRestore,
  onExport,
  onClear,
}: {
  /** Opened to add rates: the rates are expanded and the first one takes focus. */
  focusRates: boolean;
  onClose: () => void;
  currency: string;
  onCurrency: (c: string) => void;
  fx: FxTable;
  onFx: (fx: FxTable) => void;
  /** Currencies the stored transactions are in. */
  dataCurrencies: string[];
  onRatesFile: (f: File) => void;
  hasData: boolean;
  isDemo: boolean;
  onBackup: () => void;
  onRestore: () => void;
  onExport: () => void;
  onClear: () => void;
}) {
  const ratesInput = useRef<HTMLInputElement>(null);
  const others = dataCurrencies.filter((c) => c !== currency);
  const rated = others.filter((c) => rate(fx, c, currency) !== null).length;
  const backupReason = !hasData ? 'Import statements first.' : isDemo ? 'The sample year is not backed up.' : '';
  // Close this dialog first, so the next one returns focus to a visible control.
  const run = (f: () => void) => () => {
    onClose();
    f();
  };
  const row = 'flex min-h-11 w-full items-center gap-3 border-t border-rule text-left text-sm text-ink transition-colors duration-150 hover:bg-bg-2 disabled:cursor-not-allowed disabled:text-ink-3 disabled:hover:bg-transparent';

  return (
    <Dialog title="Data and settings" description="Everything here applies to this browser only." onClose={onClose} width="max-w-lg">
      <section aria-labelledby="set-look">
        <h3 id="set-look" className="text-sm font-semibold text-ink">
          Appearance
        </h3>
        <div className="-ml-3 mt-2">
          <ThemeChoice />
        </div>
      </section>

      <section aria-labelledby="set-money" className="mt-8">
        <h3 id="set-money" className="sr-only">
          Currency
        </h3>
        <Field label="Display currency" description="Totals, charts and alerts are shown in it. Each transaction keeps the currency it was imported in.">
          <select value={currency} onChange={(e) => onCurrency(e.target.value)} className={selectCls}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>

        <details className="group mt-4 border-y border-rule" open={focusRates || undefined}>
          <summary className="flex min-h-11 items-center justify-between gap-3 text-sm text-ink">
            <span>
              Exchange rates
              <span className="ml-2 text-xs text-ink-3">{others.length ? `${rated} of ${others.length} set` : 'none needed'}</span>
            </span>
            <span aria-hidden className="text-ink-3 transition-transform duration-150 group-open:rotate-90">
              ›
            </span>
          </summary>
          <div className="space-y-3 pb-4">
            {others.length ? (
              others.map((c, i) => <RateInput key={`${c}-${currency}`} code={c} display={currency} autoFocus={focusRates && i === 0} value={rate(fx, c, currency)} onChange={(x) => onFx(setRate(fx, c, currency, x))} />)
            ) : (
              <p className="text-xs text-ink-3">{hasData ? `Every transaction is in ${currency}, so no rate is needed.` : 'Rates are needed only for transactions in another currency.'}</p>
            )}
            <Button size="sm" onClick={() => ratesInput.current?.click()} data-autofocus={focusRates && !others.length ? true : undefined}>
              <Upload size={14} strokeWidth={1.5} aria-hidden /> Load rates from a file
            </Button>
            <input
              ref={ratesInput}
              type="file"
              accept=".csv,.txt,.xml,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onRatesFile(f);
                e.target.value = '';
              }}
            />
            <p className="text-xs text-ink-3">
              {Object.keys(fx.rates).length ? `${fx.source && fx.source !== 'typed' ? `Last loaded from ${fx.source}` : 'Last typed'}${fx.asOf ? `, dated ${fx.asOf}` : ''}. ` : ''}
              Confidant never fetches rates. The European Central Bank&apos;s daily reference rates (XML or CSV), a JSON list with a base and rates, or lines such as GBP,1.27 all work.
            </p>
          </div>
        </details>
      </section>

      <section aria-labelledby="set-data" className="mt-8">
        <h3 id="set-data" className="text-sm font-semibold text-ink">
          Your data
        </h3>
        <div className="mt-2 border-b border-rule">
          <button className={row} onClick={run(onBackup)} disabled={!!backupReason} aria-describedby={backupReason ? 'backup-reason' : undefined}>
            <KeyRound size={16} strokeWidth={1.5} aria-hidden className="text-ink-3" />
            <span>
              Download an encrypted backup
              {backupReason && (
                <span id="backup-reason" className="ml-2 text-xs text-ink-3">
                  {backupReason}
                </span>
              )}
            </span>
          </button>
          <button className={row} onClick={run(onRestore)}>
            <FileUp size={16} strokeWidth={1.5} aria-hidden className="text-ink-3" /> Restore from a backup file
          </button>
          <button className={row} onClick={run(onExport)} disabled={!hasData}>
            <Download size={16} strokeWidth={1.5} aria-hidden className="text-ink-3" /> Export every transaction as CSV
          </button>
          <button className={`${row} text-bad`} onClick={run(onClear)} disabled={!hasData}>
            <Trash2 size={16} strokeWidth={1.5} aria-hidden /> Delete everything in this browser
          </button>
        </div>
        {!hasData && <p className="mt-2 text-xs text-ink-3">Export and delete become available once there is data here.</p>}
      </section>
    </Dialog>
  );
}

/** "1 GBP = [1.27] USD". Typing an empty value clears the rate; the field shows what is stored once it loses focus. */
function RateInput({ code, display, value, onChange, autoFocus }: { code: string; display: string; value: number | null; onChange: (x: number | null) => void; autoFocus?: boolean }) {
  const shown = value === null ? '' : String(Number(value.toPrecision(6)));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (v: string) => {
    const t = v.trim().replace(',', '.');
    const x = t === '' ? null : Number(t);
    if (x === null || (Number.isFinite(x) && x > 0)) onChange(x);
    setDraft(null);
  };
  const bad = draft !== null && draft.trim() !== '' && !(Number(draft.trim().replace(',', '.')) > 0);
  const id = `rate-${code}`;
  return (
    <div>
      <div className="flex items-center gap-3 text-sm text-ink">
        <label htmlFor={id} className="num w-20 shrink-0 text-xs">
          1 {code} =
        </label>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          data-autofocus={autoFocus || undefined}
          aria-invalid={bad || undefined}
          aria-describedby={bad ? `${id}-err` : undefined}
          className={`${inputCls} num`}
          value={draft ?? shown}
          placeholder="rate"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        />
        <span className="num shrink-0 text-xs text-ink-2">{display}</span>
      </div>
      {bad && (
        <p id={`${id}-err`} className="mt-1 text-xs text-bad">
          Enter a number above zero, such as 1.27.
        </p>
      )}
    </div>
  );
}

function Onboarding({
  onFiles,
  reading,
  onDemo,
  onRestore,
  errors,
  headingRef,
}: {
  onFiles: (f: File[]) => void;
  reading: number;
  onDemo: () => void;
  onRestore: () => void;
  errors: string[];
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div className="max-w-5xl py-4 lg:py-10">
      <h1 ref={headingRef} tabIndex={-1} className="serif text-fig font-normal tracking-[-0.02em] text-ink outline-none max-sm:text-[2.5rem] max-sm:leading-[3rem]">
        Start with a statement export.
      </h1>
      <p className="mt-4 max-w-2xl text-sm text-ink-2">
        Download a file from your online banking and drop it below. Confidant reads it in this browser, shows you a preview of the columns it found and saves nothing until you confirm. You can add more accounts afterwards.
      </p>
      <div className="mt-10 max-w-3xl">
        <DropZone onFiles={onFiles} reading={reading} />
        <FileErrors errors={errors} />
        <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3">
          <TextButton onClick={onDemo}>Explore a sample year first</TextButton>
          <TextButton onClick={onRestore} className="text-ink-2">
            Restore an encrypted backup from another device
          </TextButton>
        </div>
        <ExportHelp className="mt-16" />
      </div>
    </div>
  );
}
