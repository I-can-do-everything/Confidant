import { useMemo, useState } from 'react';
import { AlertTriangle, BrainCircuit, CalendarClock, Code2, Download, FileUp, FlaskConical, KeyRound, LayoutDashboard, ListChecks, Lock, PiggyBank, Repeat, ShieldCheck, Trash2, X } from 'lucide-react';
import { Categorizer, crossValidate } from './core/classifier';
import { CATEGORY_MAP } from './core/categories';
import { analyzeFile, extractTransactions, type RawTxn } from './core/csv';
import { generateDemoCsv } from './core/demo';
import { suggestBudgets, fullMonths, monthlySummary } from './core/insights';
import { buildTxns, mergeTxns, recategorize, toCsv } from './core/pipeline';
import type { Txn } from './core/types';
import { analyze } from './lib/analysis';
import { CURRENCIES, setCurrency } from './lib/format';
import { EMPTY, useLedger } from './lib/store';
import { Alerts } from './components/Alerts';
import { BackupDialog, type BackupMode } from './components/BackupDialog';
import { Budgets } from './components/Budgets';
import { Dashboard } from './components/Dashboard';
import { DropZone, ImportReview, useFileReader, type Pending } from './components/Importer';
import { RecurringView } from './components/Recurring';
import { Transactions, type TxnView } from './components/Transactions';
import { Button, Tabs } from './components/ui';
import logo from './logo.svg';

export const REPO_URL = 'https://github.com/I-can-do-everything/SmartTransit';

type Tab = 'dashboard' | 'transactions' | 'recurring' | 'alerts' | 'budgets' | 'import';

export default function App() {
  const { state, setState, saveError } = useLedger();
  setCurrency(state.currency);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [view, setView] = useState<TxnView>({ query: '', category: '', filter: 'all' });
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupMode | null>(null);

  const model = useMemo(() => new Categorizer(state.corrections), [state.corrections]);
  const analysis = useMemo(() => analyze(state.txns), [state.txns]);
  const openAlerts = analysis.anomalies.filter((a) => !state.dismissed.includes(a.id) && a.severity !== 'low').length;

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4500);
  };

  const readFiles = useFileReader((p, errs) => {
    setErrors(errs);
    if (p.length) {
      setPending(p);
      setTab('import');
    }
  });

  const loadDemo = () => {
    const f = analyzeFile(generateDemoCsv());
    const { txns: raw } = extractTransactions(f.rows, f.mapping);
    const fresh = new Categorizer();
    const txns = buildTxns(raw, fresh, 'Sample checking');
    const full = fullMonths(monthlySummary(txns), txns);
    setState({ ...EMPTY, currency: state.currency, txns, demo: true, budgets: suggestBudgets(full) });
    setTab('dashboard');
  };

  const doImport = (batches: { raw: RawTxn[]; account: string }[]) => {
    let txns = state.demo ? [] : state.txns;
    let added = 0;
    let dupes = 0;
    for (const b of batches) {
      const r = mergeTxns(txns, buildTxns(b.raw, model, b.account || undefined));
      txns = r.txns;
      added += r.added;
      dupes += r.duplicates;
    }
    const budgets = state.demo || !Object.keys(state.budgets).length ? suggestBudgets(fullMonths(monthlySummary(txns), txns)) : state.budgets;
    setState({ ...state, txns, demo: false, budgets, dismissed: state.demo ? [] : state.dismissed, corrections: state.demo ? [] : state.corrections });
    setPending(null);
    setTab('dashboard');
    flash(`Imported ${added} transactions${dupes ? `, skipped ${dupes} already imported` : ''}${state.demo ? '. Sample data removed.' : '.'}`);
  };

  const categorize = (t: Txn, category: string) => {
    if (t.category === category && t.source !== 'model') return;
    const corrections = [...state.corrections.filter((c) => c.merchant !== t.merchant), { merchant: t.merchant, category }];
    const next = new Categorizer(corrections);
    const txns = recategorize(
      state.txns.map((x) => (x.id === t.id ? { ...x, category, confidence: 1, source: 'user' as const } : x)),
      next,
    );
    const same = txns.filter((x) => x.merchant === t.merchant && x.id !== t.id && x.source === 'rule').length;
    setState({ ...state, corrections, txns });
    flash(`Learned: ${t.merchant} → ${CATEGORY_MAP[category]?.label}.${same ? ` Updated ${same} other transaction${same > 1 ? 's' : ''} from this merchant.` : ''}`);
  };

  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(state.txns, (c) => CATEGORY_MAP[c]?.label ?? c)], { type: 'text/csv' }));
    a.download = 'confidant-transactions.csv';
    a.click();
  };

  const clearAll = () => {
    if (window.confirm('Delete all transactions, corrections and budgets stored in this browser?')) {
      setState({ ...EMPTY, currency: state.currency });
      setTab('dashboard');
    }
  };

  const hasData = state.txns.length > 0;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3">
          <button onClick={() => setTab('dashboard')} className="flex items-center gap-3 text-left">
            <img src={logo} alt="" className="h-9 w-9 drop-shadow-[0_4px_14px_rgba(0,168,136,0.35)]" />
            <span className="hidden min-[380px]:block">
              <span className="brand-wordmark block text-[26px]">Confidant</span>
              <span className="mt-0.5 hidden text-[10px] uppercase tracking-[0.18em] text-ink-3 md:block">Your money, in confidence</span>
            </span>
            <span className="hidden items-center gap-1 rounded-full border border-good/30 bg-good/10 px-2 py-0.5 text-[11px] text-good lg:inline-flex">
              <Lock size={11} /> On-device
            </span>
          </button>
          <div className="flex items-center gap-2">
            <select aria-label="Currency" value={state.currency} onChange={(e) => setState({ ...state, currency: e.target.value })} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink-2">
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            {hasData && (
              <>
                {!state.demo && (
                  <Button onClick={() => setBackup('save')} title="Create or restore an encrypted backup">
                    <KeyRound size={14} /> <span className="hidden md:inline">Backup</span>
                  </Button>
                )}
                <Button onClick={exportCsv} title="Download all transactions with categories as CSV">
                  <Download size={14} /> <span className="hidden md:inline">Export</span>
                </Button>
                <Button onClick={clearAll} title="Delete everything stored in this browser">
                  <Trash2 size={14} /> <span className="hidden md:inline">Clear data</span>
                </Button>
              </>
            )}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-lg border border-line p-2 text-ink-2 hover:text-ink" aria-label="Source code">
              <Code2 size={15} />
            </a>
          </div>
        </div>
      </header>

      {state.demo && (
        <div className="border-b border-[#d28e05]/30 bg-[#d28e05]/10">
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-[#e8c27a]">
            <span className="flex items-center gap-1.5">
              <FlaskConical size={13} /> You are viewing <b>synthetic sample data</b> for a fictional person. Import your own CSV to replace it.
            </span>
            <button onClick={() => setTab('import')} className="underline hover:text-ink">
              Import my statements
            </button>
          </div>
        </div>
      )}
      {saveError && <div className="bg-[#dc3c3d]/15 px-4 py-2 text-center text-xs text-[#eb6263]">{saveError}</div>}

      <main className="mx-auto max-w-[1400px] px-4 py-5">
        {!hasData && tab !== 'import' ? (
          <Landing onFiles={readFiles} onDemo={loadDemo} onRestore={() => setBackup('restore')} errors={errors} />
        ) : (
          <div className="space-y-4">
            <Tabs<Tab>
              value={tab}
              onChange={(t) => {
                setTab(t);
                if (t !== 'import') setPending(null);
              }}
              items={[
                { key: 'dashboard', label: <TabLabel icon={LayoutDashboard} text="Dashboard" /> },
                { key: 'transactions', label: <TabLabel icon={ListChecks} text="Transactions" badge={analysis.review || undefined} /> },
                { key: 'recurring', label: <TabLabel icon={Repeat} text="Recurring" /> },
                { key: 'alerts', label: <TabLabel icon={AlertTriangle} text="Alerts" badge={openAlerts || undefined} /> },
                { key: 'budgets', label: <TabLabel icon={PiggyBank} text="Budgets" /> },
                { key: 'import', label: <TabLabel icon={FileUp} text="Import" /> },
              ]}
            />
            {tab === 'dashboard' && (
              <Dashboard
                txns={state.txns}
                analysis={analysis}
                onOpenCategory={(category) => {
                  setView({ query: '', category, filter: 'all' });
                  setTab('transactions');
                }}
                onGo={(t) => {
                  if (t === 'transactions-review') {
                    setView({ query: '', category: '', filter: 'review' });
                    setTab('transactions');
                  } else setTab(t);
                }}
              />
            )}
            {tab === 'transactions' && <Transactions txns={state.txns} view={view} setView={setView} onCategorize={categorize} />}
            {tab === 'recurring' && <RecurringView items={analysis.recurring} />}
            {tab === 'alerts' && (
              <Alerts
                anomalies={analysis.anomalies}
                dismissed={state.dismissed}
                onDismiss={(id) => setState({ ...state, dismissed: [...state.dismissed, id] })}
                onRestore={(id) => setState({ ...state, dismissed: state.dismissed.filter((x) => x !== id) })}
              />
            )}
            {tab === 'budgets' && <Budgets txns={state.txns} analysis={analysis} budgets={state.budgets} setBudgets={(budgets) => setState({ ...state, budgets })} />}
            {tab === 'import' &&
              (pending ? (
                <ImportReview pending={pending} onCancel={() => setPending(null)} onImport={doImport} />
              ) : (
                <div className="space-y-3">
                  <DropZone onFiles={readFiles} />
                  {errors.map((e) => (
                    <p key={e} className="text-sm text-[#eb6263]">
                      {e}
                    </p>
                  ))}
                  <p className="text-xs text-ink-2">
                    {state.demo
                      ? 'Importing replaces the sample data.'
                      : 'New files merge with what you already have. Rows imported before are skipped automatically, so overlapping exports are safe.'}
                  </p>
                  {!hasData && (
                    <Button onClick={loadDemo}>
                      <FlaskConical size={14} /> Or explore with sample data
                    </Button>
                  )}
                </div>
              ))}
          </div>
        )}
      </main>

      <footer className="mx-auto max-w-[1400px] px-4 pb-8 pt-4 text-xs text-ink-3">
        Confidant runs entirely in your browser. Your statements are never uploaded; data is kept in this browser's local storage until you clear it. Open source under the MIT license.
      </footer>

      {backup && (
        <BackupDialog
          mode={backup}
          state={state}
          onClose={() => setBackup(null)}
          onRestore={(next, created) => {
            setState(next);
            setTab('dashboard');
            flash(`Restored ${next.txns.length.toLocaleString()} transactions from a backup made ${new Date(created).toLocaleDateString()}.`);
          }}
        />
      )}

      {toast && (
        <div role="status" className="fixed bottom-4 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl border border-line bg-panel-2 px-4 py-2.5 text-sm shadow-2xl">
          <BrainCircuit size={16} className="shrink-0 text-s1" />
          {toast}
          <button aria-label="Dismiss" onClick={() => setToast(null)} className="text-ink-3 hover:text-ink">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function TabLabel({ icon: Icon, text, badge }: { icon: typeof LayoutDashboard; text: string; badge?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon size={14} />
      {text}
      {badge ? <span className="rounded-full bg-panel-2 px-1.5 font-mono text-[10px] text-ink-2 ring-1 ring-line">{badge}</span> : null}
    </span>
  );
}


function Landing({ onFiles, onDemo, onRestore, errors }: { onFiles: (f: File[]) => void; onDemo: () => void; onRestore: () => void; errors: string[] }) {
  const cv = useMemo(() => crossValidate(5), []);
  const features = [
    { icon: BrainCircuit, title: 'Learns your merchants', body: `A Naive Bayes model trained in your browser sorts transactions into 20 categories (${Math.round(cv.accuracy * 100)}% accuracy on merchants it has never seen). Every correction you make teaches it.` },
    { icon: Repeat, title: 'Finds every subscription', body: 'Detects weekly to yearly charges on its own, projects the next one, totals the yearly cost, and spots price increases and subscriptions that stopped.' },
    { icon: AlertTriangle, title: 'Catches odd charges', body: 'Duplicate charges, overdraft and foreign-transaction fees, spending far outside your usual pattern, and large charges from new merchants.' },
    { icon: CalendarClock, title: 'Budgets that fill themselves', body: 'Suggested from your real averages, tracked month by month, with a pace projection that warns before you go over.' },
    { icon: FileUp, title: 'Any bank, any export', body: 'Reads CSV, OFX and QFX. Auto-detects delimiters, header rows, date formats, EU decimals, debit/credit columns and card-statement signs. Merge several accounts; overlaps are de-duplicated.' },
    { icon: ShieldCheck, title: 'Private by design', body: 'No accounts, no bank logins, no servers. Everything runs and stays on your device. Move it to another device with an encrypted backup, or export a CSV any time.' },
  ];
  return (
    <div className="mx-auto max-w-5xl py-6">
      <div className="text-center">
        <img src={logo} alt="" className="mx-auto mb-5 h-16 w-16 drop-shadow-[0_8px_30px_rgba(0,168,136,0.35)]" />
        <h1 className="font-[family-name:var(--font-display)] text-4xl font-semibold tracking-tight text-ink sm:text-6xl">
          Tell it everything.
          <br /> <span className="brand-accent italic">It tells no one.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-ink-2">
          A private analyst for your bank statements. Drop in the CSV your bank already gives you and Confidant categorizes every transaction with on-device machine learning, finds your subscriptions and flags charges you should look at. Nothing leaves your browser.
        </p>
      </div>
      <div className="mx-auto mt-8 max-w-2xl space-y-3">
        <DropZone onFiles={onFiles} />
        {errors.map((e) => (
          <p key={e} className="text-sm text-[#eb6263]">
            {e}
          </p>
        ))}
        <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-ink-2">
          <Button variant="primary" onClick={onDemo}>
            <FlaskConical size={14} /> Try it with sample data
          </Button>
          <span className="text-xs">12 months for a fictional person, clearly labelled as synthetic</span>
        </div>
        <p className="text-center text-xs text-ink-3">
          Moving from another device?{' '}
          <button onClick={onRestore} className="inline-flex items-center gap-1 text-ink-2 underline decoration-ink-3 underline-offset-2 hover:text-ink">
            <KeyRound size={11} /> Restore an encrypted backup
          </button>
        </p>
      </div>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="rounded-xl border border-line bg-panel p-4">
            <f.icon size={18} className="text-s1" />
            <h3 className="mt-2 font-medium text-ink">{f.title}</h3>
            <p className="mt-1 text-sm text-ink-2">{f.body}</p>
          </div>
        ))}
      </div>
      <p className="mt-8 text-center text-xs text-ink-3">
        Where to find your export: in online banking look for “Download”, “Export” or “Statements”, then choose CSV (sometimes called “Excel” or “spreadsheet”) or OFX/QFX (“Quicken” or “Money”).
      </p>
    </div>
  );
}
