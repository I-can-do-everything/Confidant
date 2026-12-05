import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, CodeXml, Download, FileUp, FlaskConical, KeyRound, LayoutDashboard, ListChecks, LoaderCircle, PiggyBank, Repeat, Settings2, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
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
import { BuiltBy, REPO_URL, Wordmark } from './components/Brand';
import { Budgets } from './components/Budgets';
import { DashboardSkeleton } from './components/DashboardSkeleton';
import { DropZone, ImportReview, clearSavedPending, loadSavedPending, useFileReader, type Pending } from './components/Importer';
import { RecurringView } from './components/Recurring';
import { Transactions, type TxnFilter, type TxnView } from './components/Transactions';
import type { Period } from './components/Dashboard';
import { Button, ConfirmDialog, Field, Notice, ThemeSwitch, buttonCls, inputCls } from './components/ui';

const Dashboard = lazy(() => import('./components/Dashboard'));

export { REPO_URL };

const TABS = ['dashboard', 'transactions', 'recurring', 'alerts', 'budgets', 'import'] as const;
type Tab = (typeof TABS)[number];

const SECTION: Record<Tab, { title: string; lead: string; icon: typeof LayoutDashboard; nav: string }> = {
  dashboard: { nav: 'Overview', title: 'Overview', icon: LayoutDashboard, lead: 'Where your money came from and where it went, month by month. Transfers between your own accounts and card payments are left out so nothing is counted twice.' },
  transactions: { nav: 'Transactions', title: 'Transactions', icon: ListChecks, lead: 'Search, filter and correct categories here. When you fix one transaction, Confidant learns that merchant and updates every other transaction from it.' },
  recurring: { nav: 'Recurring', title: 'Recurring payments', icon: Repeat, lead: 'Subscriptions and bills found by looking for merchants that charge on a regular schedule, with what each one costs you in a year.' },
  alerts: { nav: 'Alerts', title: 'Alerts', icon: TriangleAlert, lead: 'Charges that fall outside your usual pattern. Each alert explains why it was raised, so you can check it against your bank and dismiss it if it is fine.' },
  budgets: { nav: 'Budgets', title: 'Budgets', icon: PiggyBank, lead: 'Monthly limits per category, suggested from what you actually spend. For the current month, a marker shows where you are heading at your current pace.' },
  import: { nav: 'Import', title: 'Import statements', icon: FileUp, lead: 'Add CSV, OFX, QFX, CAMT.053, MT940 or QIF exports from your bank or card provider. You will see a preview with the detected columns before anything is saved.' },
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
  const headerRef = useRef<HTMLElement>(null);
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
  const [menuOpen, setMenuOpen] = useState(false);
  /** Bumped when something outside the menu opens it to add rates, so focus moves to the first rate. */
  const [ratesFocus, setRatesFocus] = useState(0);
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

  // Keep --header-h in sync with the sticky header so sticky toolbars sit right under it.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  return (
    <div className="flex min-h-screen flex-col">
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
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-line bg-bg">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <a href="/" className="rounded-md" title="About Confidant">
            <Wordmark size={30} sub="Statements analyzed on this device" compact />
            <span className="sr-only"> (about this tool)</span>
          </a>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeSwitch />
            <DataMenu
              open={menuOpen}
              setOpen={setMenuOpen}
              focusRates={ratesFocus}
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
            <span className="hidden sm:block">
              <a href={REPO_URL} target="_blank" rel="noreferrer" className={`${buttonCls('ghost', 'sm')} w-8 px-0`} title="Source code on GitHub">
                <CodeXml size={16} aria-hidden />
                <span className="sr-only">Source code on GitHub (opens in a new tab)</span>
              </a>
            </span>
          </div>
        </div>
        {hasData && (
          <nav aria-label="Sections" className="mx-auto max-w-[1280px] px-1 sm:px-4">
            {/* Phones: all six sections fit across, icon over label, so none hides off-screen. */}
            <ul className="-mb-px flex justify-between gap-0.5 sm:justify-start sm:gap-1">
              {TABS.map((t) => {
                const Icon = SECTION[t].icon;
                const badge = t === 'transactions' ? analysis.review : t === 'alerts' ? openAlerts : 0;
                const on = t === tab;
                return (
                  <li key={t} className="min-w-0">
                    <a
                      href={hashFor(t, view)}
                      aria-current={on ? 'page' : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        go(t);
                      }}
                      className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 whitespace-nowrap border-b-2 px-1 text-[11px] font-medium leading-tight transition-colors duration-150 min-[360px]:px-1.5 sm:min-h-11 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ${
                        on ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      <span className="relative">
                        <Icon size={16} aria-hidden className={on ? 'text-accent' : ''} />
                        {badge > 0 && <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-brass ring-2 ring-bg sm:hidden" aria-hidden />}
                      </span>
                      {SECTION[t].nav}
                      {badge > 0 && (
                        <span aria-hidden className="num hidden rounded-sm bg-surface-2 px-1.5 text-xs text-ink-2 sm:inline">
                          {badge.toLocaleString()}
                        </span>
                      )}
                      {badge > 0 && <span className="sr-only">{t === 'alerts' ? `, ${plural(badge, 'open alert')}` : `, ${badge.toLocaleString()} to check`}</span>}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </header>

      {state.demo && (
        <section aria-label="Sample data notice" className="border-b border-brass/30 bg-brass-soft">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm text-ink sm:px-6">
            <p className="flex items-center gap-2">
              <FlaskConical size={15} className="shrink-0 text-brass" aria-hidden />
              <span>
                You are looking at <strong className="font-semibold">synthetic sample data</strong> for a fictional person.<span className="hidden sm:inline"> Importing your own statements replaces it.</span>
              </span>
            </p>
            <button onClick={() => go('import')} className="min-h-8 font-medium text-ink underline decoration-brass underline-offset-4 hover:decoration-2">
              Import my statements
            </button>
          </div>
        </section>
      )}
      {saveError && (
        <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 sm:px-6">
          <Notice tone="bad" role="alert">
            {saveError}
          </Notice>
        </div>
      )}
      {staleNotice && !saveError && (
        <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 sm:px-6">
          <Notice tone="warn" role="status">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="flex-1">
                The last changes made in this browser could not be saved because its storage was full, so what you see is the copy from before them. If you kept an encrypted backup, restore it from Data and settings.
              </span>
              <button onClick={dismissStale} className="min-h-6 font-medium text-ink underline underline-offset-4">
                Understood
              </button>
            </div>
          </Notice>
        </div>
      )}

      {hasData && missingRates.length > 0 && (
        <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 sm:px-6">
          <Notice tone="warn" role="status">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="flex-1">
                {listJoin(missingRates.map(([c, n]) => `${plural(n, 'transaction')} in ${c}`))} {missingRates.length === 1 && missingRates[0][1] === 1 ? 'is' : 'are'} not in the totals, charts or alerts yet, because there is no exchange rate from {listJoin(missingRates.map(([c]) => c), 'or')} to {state.currency}. Type a rate or load a rates file in Data and settings to include {missingRates.length === 1 && missingRates[0][1] === 1 ? 'it' : 'them'}.
                {assumedMissing.length > 0 &&
                  ` ${assumedMissing.reduce((s, [, k]) => s + k, 0) === missingRates.reduce((s, [, k]) => s + k, 0) ? 'All of them' : `${plural(assumedMissing.reduce((s, [, k]) => s + k, 0), 'transaction')} of these`} came from files that did not name a currency, so ${listJoin(assumedMissing.map(([c]) => c))} was assumed when they were imported. If they are really in ${state.currency}, record them that way instead.`}
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {assumedMissing.length > 0 && (
                  <button onClick={relabelAssumed} className="min-h-6 font-medium text-ink underline underline-offset-4">
                    Record {assumedMissing.reduce((s, [, k]) => s + k, 0) === 1 ? 'it' : 'them'} in {state.currency}
                  </button>
                )}
                <button
                  onClick={() => {
                    setMenuOpen(true);
                    setRatesFocus((n) => n + 1);
                  }}
                  className="min-h-6 font-medium text-ink underline underline-offset-4"
                >
                  Add exchange rates
                </button>
              </span>
            </div>
          </Notice>
        </div>
      )}

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 outline-none sm:px-6">
        {showOnboarding ? (
          <Onboarding onFiles={readFiles} reading={reading} onDemo={openDemo} onRestore={() => setBackup('restore')} errors={errors} headingRef={headingRef} />
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div className="max-w-3xl">
                <h1 ref={headingRef} tabIndex={-1} className="text-2xl outline-none">
                  {S.title}
                </h1>
                <p className="mt-1 text-sm text-ink-2 sm:text-base">{S.lead}</p>
              </div>
              {tab !== 'import' && (
                <Button size="sm" onClick={() => go('import')}>
                  <Upload size={15} aria-hidden /> Import more
                </Button>
              )}
            </div>

            {tab === 'dashboard' && (
              <Suspense fallback={<DashboardSkeleton />}>
                <Dashboard
                  txns={converted.txns}
                  analysis={analysis}
                  openAlerts={openAlerts}
                  period={period}
                  setPeriod={setPeriod}
                  onOpenCategory={(category) => go('transactions', { query: '', category, filter: 'all' })}
                  onGo={(t) => (t === 'transactions-review' ? go('transactions', { query: '', category: '', filter: 'review' }) : go(t))}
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
                <div className="max-w-3xl space-y-4">
                  <DropZone onFiles={readFiles} reading={reading} />
                  <FileErrors errors={errors} />
                  <p className="text-sm text-ink-2">
                    {state.demo
                      ? 'Importing your own statements removes the sample data first, so the two never mix.'
                      : hasData
                        ? 'New files are merged with what you already have. Rows you imported before are recognised and skipped, so overlapping exports are safe.'
                        : 'Nothing is saved until you confirm the preview.'}
                  </p>
                  {!hasData && (
                    <Button onClick={openDemo}>
                      <FlaskConical size={15} aria-hidden /> Explore with sample data instead
                    </Button>
                  )}
                </div>
              ))}
          </>
        )}
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-[1280px] gap-3 px-4 py-6 text-sm text-ink-2 sm:px-6 md:grid-cols-2 md:gap-8">
          <p>
            Confidant runs entirely in your browser. Your statements are never uploaded, and what you import stays in this browser's local storage until you delete it. It is open source under the MIT license, and it is an analysis tool rather than financial advice.{' '}
            <a href="/" className="font-medium text-ink underline decoration-line-strong hover:decoration-accent">
              About Confidant
            </a>
          </p>
          <BuiltBy />
        </div>
      </footer>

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
          title="Delete all data in this browser?"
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

      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
        {working && (
          <div className="flex max-w-xl items-center gap-2.5 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm text-ink shadow-[var(--shadow-pop)]">
            <LoaderCircle size={15} className="shrink-0 animate-spin text-accent" aria-hidden />
            {working}
          </div>
        )}
        {toast && !working && (
          <div className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-ink shadow-[var(--shadow-pop)]">
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
            <span className="flex-1">{toast}</span>
            <button aria-label="Dismiss message" onClick={() => setToast(null)} className="-m-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:text-ink">
              <X size={15} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function FileErrors({ errors }: { errors: string[] }) {
  return (
    <div role="alert" className="space-y-2 empty:hidden">
      {errors.map((e) => (
        <Notice key={e} tone="bad">
          {e}
        </Notice>
      ))}
    </div>
  );
}

/** Header disclosure with display settings and everything that touches the stored data. */
function DataMenu({
  open,
  setOpen,
  focusRates,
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
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Changes when another control opens the panel to add rates: focus then moves to the first rate field. */
  focusRates: number;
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
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const rates = useRef<HTMLFieldSetElement>(null);

  // Opened from the missing-rate notice: move focus into the panel, so the next Tab is not
  // left on a control the panel covers (WCAG 2.4.11).
  useEffect(() => {
    if (focusRates && open) rates.current?.querySelector<HTMLElement>('input:not([type="file"]), button')?.focus();
  }, [focusRates, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    // Close as soon as focus lands outside the panel, even when it never entered it.
    const onFocus = (e: FocusEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    };
  }, [open]);

  // Close the panel and park focus on its toggle first, so a dialog opened from here returns focus to a visible control.
  const run = (f: () => void) => () => {
    setOpen(false);
    btn.current?.focus();
    f();
  };
  const others = dataCurrencies.filter((c) => c !== currency);
  const item = 'flex w-full min-h-10 items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-ink-3 disabled:hover:bg-transparent';
  const backupReason = !hasData ? 'Import statements first.' : isDemo ? 'Sample data is not backed up.' : '';

  return (
    <div
      ref={wrap}
      className="relative"
      onBlur={(e) => {
        // Close when keyboard focus leaves the panel, so it never covers what is focused next (WCAG 2.4.11).
        if (open && e.relatedTarget && !wrap.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button ref={btn} type="button" aria-expanded={open} aria-controls="data-menu" onClick={() => setOpen(!open)} className={buttonCls('secondary', 'sm')}>
        <Settings2 size={15} aria-hidden />
        <span className="hidden sm:inline">Data and settings</span>
        <span className="sr-only sm:hidden">Data and settings</span>
        <ChevronDown size={14} aria-hidden className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id="data-menu" hidden={!open} className="absolute right-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-2 shadow-[var(--shadow-pop)]">
        <div className="max-h-[min(60vh,28rem)] space-y-3 overflow-y-auto px-2.5 pb-3 pt-1.5">
          <Field label="Currency for display" description="Totals, charts and alerts are shown in this currency. Each transaction keeps the currency it was imported in.">
            <select value={currency} onChange={(e) => onCurrency(e.target.value)} className={inputCls}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <fieldset ref={rates}>
            <legend className="mb-1 text-sm font-medium text-ink-2">Exchange rates</legend>
            {others.length ? (
              <div className="space-y-2">
                {others.map((c) => (
                  <RateInput key={`${c}-${currency}`} code={c} display={currency} value={rate(fx, c, currency)} onChange={(x) => onFx(setRate(fx, c, currency, x))} />
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-3">{hasData ? `Every transaction is in ${currency}, so no rate is needed.` : 'Rates are needed only for transactions in another currency.'}</p>
            )}
            <button type="button" className={`${buttonCls('secondary', 'sm')} mt-2 w-full`} onClick={() => ratesInput.current?.click()}>
              <Upload size={14} aria-hidden /> Load rates from a file
            </button>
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
            <p className="mt-1.5 text-xs text-ink-3">
              {Object.keys(fx.rates).length ? `${fx.source && fx.source !== 'typed' ? `Last loaded from ${fx.source}` : 'Last typed'}${fx.asOf ? `, dated ${fx.asOf}` : ''}. ` : ''}
              Confidant never fetches rates. The European Central Bank's daily reference rates (XML or CSV), a JSON list with a base and rates, or lines such as GBP,1.27 all work.
            </p>
          </fieldset>
        </div>
        <div className="border-t border-line pt-2">
          <button className={item} onClick={run(onBackup)} disabled={!!backupReason} aria-describedby={backupReason ? 'backup-reason' : undefined}>
            <KeyRound size={16} aria-hidden className="text-ink-3" />
            <span>
              Download an encrypted backup
              {backupReason && (
                <span id="backup-reason" className="block text-xs text-ink-3">
                  {backupReason}
                </span>
              )}
            </span>
          </button>
          <button className={item} onClick={run(onRestore)}>
            <Upload size={16} aria-hidden className="text-ink-3" /> Restore from a backup file
          </button>
          <button className={item} onClick={run(onExport)} disabled={!hasData}>
            <Download size={16} aria-hidden className="text-ink-3" /> Export all transactions as CSV
          </button>
        </div>
        <div className="mt-2 border-t border-line pt-2">
          <button className={`${item} text-bad`} onClick={run(onClear)} disabled={!hasData}>
            <Trash2 size={16} aria-hidden /> Delete all data in this browser
          </button>
          {!hasData && <p className="px-2.5 pb-1 pt-1 text-xs text-ink-3">Export and delete become available once there is data here.</p>}
        </div>
      </div>
    </div>
  );
}

/** "1 GBP = [1.27] USD". Typing an empty value clears the rate; the field shows what is stored once it loses focus. */
function RateInput({ code, display, value, onChange }: { code: string; display: string; value: number | null; onChange: (x: number | null) => void }) {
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
      <div className="flex items-center gap-2 text-sm text-ink">
        <label htmlFor={id} className="w-14 shrink-0">
          1 {code} =
        </label>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={bad || undefined}
          aria-describedby={bad ? `${id}-err` : undefined}
          className={`${inputCls} num`}
          value={draft ?? shown}
          placeholder="rate"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        />
        <span className="shrink-0">{display}</span>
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
    <div className="mx-auto grid max-w-5xl gap-8 py-4 lg:grid-cols-[1fr_20rem] lg:gap-12 lg:py-10">
      <div>
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl outline-none">
          Start with a statement export
        </h1>
        <p className="mt-3 max-w-2xl text-ink-2">
          Download a CSV file from your online banking, or an OFX, QFX, CAMT.053, MT940 or QIF file if that is what your bank offers, and drop it below. Confidant reads it in this browser, shows you a preview of the columns it detected, and only saves the transactions once you confirm. You can add more accounts afterwards.
        </p>
        <div className="mt-6 space-y-3">
          <DropZone onFiles={onFiles} reading={reading} />
          <FileErrors errors={errors} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button onClick={onDemo}>
            <FlaskConical size={15} aria-hidden /> Explore a sample year first
          </Button>
          <button onClick={onRestore} className="min-h-10 text-sm font-medium text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
            Restore an encrypted backup from another device
          </button>
        </div>
      </div>
      <aside className="space-y-4 border-line text-sm text-ink-2 lg:border-l lg:pl-8" aria-labelledby="where-title">
        <h2 id="where-title" className="text-base">
          Where to find your export
        </h2>
        <p>
          In your bank's website or app, look for an option called Download, Export or Statements. Choose CSV, which is sometimes labelled Excel or spreadsheet, or OFX, QFX and QIF, which may be called Quicken or Money. European banks often also offer CAMT.053 (XML) and MT940. Card providers usually offer the same.
        </p>
        <p>
          Twelve months of history gives the best results, because subscriptions and unusual charges are found by comparing each month with the ones before it.
        </p>
        <p>
          The sample year belongs to a fictional person and is clearly labelled while you explore it. Importing your own file removes it.
        </p>
      </aside>
    </div>
  );
}
