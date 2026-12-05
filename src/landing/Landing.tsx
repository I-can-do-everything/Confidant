import { useEffect, useState } from 'react';
import { ArrowRight, CodeXml, FlaskConical, Lock } from 'lucide-react';
import { Categorizer } from '../core/classifier';
import evaluation from '../core/evaluation.json';
import { CATEGORY_MAP } from '../core/categories';
import { analyzeFile, extractTransactions } from '../core/csv';
import { generateDemoCsv } from '../core/demo';
import { categoryTotals } from '../core/insights';
import { buildTxns } from '../core/pipeline';
import { analyze } from '../lib/analysis';
import { compactMoney, money } from '../lib/format';
import { useChartColors } from '../lib/theme';
import { BuiltBy, REPO_URL, Wordmark } from '../components/Brand';
import { CategoryIcon } from '../components/CategoryPicker';
import { Skeleton, ThemeSwitch, buttonCls } from '../components/ui';

const APP = '/app/';
const DEMO = '/app/#demo';

/** Run after the first paint so the page shows instantly and the analysis never blocks scrolling. */
function whenIdle(fn: () => void) {
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 800 });
  else setTimeout(fn, 60);
}

interface Sample {
  months: number;
  txns: number;
  spending: number;
  cats: { category: string; total: number }[];
  subs: { merchant: string; amount: number; cadence: string; up?: number }[];
  subsMonthly: number;
  alerts: { title: string; kind: string }[];
  alertCount: number;
}

function useSample() {
  const [s, setS] = useState<Sample | null>(null);
  useEffect(() => {
    let live = true;
    whenIdle(() => {
      const f = analyzeFile(generateDemoCsv());
      const { txns: raw } = extractTransactions(f.rows, f.mapping);
      const txns = buildTxns(raw, new Categorizer(), 'Sample checking');
      const a = analyze(txns);
      const subs = a.recurring.filter((r) => r.subscription && r.status !== 'stopped' && r.direction === 'out');
      const alerts = a.anomalies.filter((x) => x.severity !== 'low');
      if (!live) return;
      setS({
        months: a.months.length,
        txns: txns.length,
        spending: a.months.reduce((t, m) => t + m.spending, 0),
        cats: categoryTotals(txns).slice(0, 6),
        subs: [...subs].sort((x, y) => Number(!!y.priceChange) - Number(!!x.priceChange) || y.annualCost - x.annualCost).slice(0, 3).map((r) => ({ merchant: r.merchant, amount: r.amount, cadence: r.cadenceLabel, up: r.priceChange?.from })),
        subsMonthly: subs.reduce((t, r) => t + r.annualCost, 0) / 12,
        alerts: alerts.slice(0, 2).map((x) => ({ title: x.title, kind: x.kind })),
        alertCount: alerts.length,
      });
    });
    return () => {
      live = false;
    };
  }, []);
  return s;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export default function Landing() {
  const sample = useSample();
  const ev = evaluation;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="/" className="rounded-md" aria-label="Confidant home">
            <Wordmark size={30} compact />
          </a>
          <nav aria-label="Page" className="hidden items-center gap-6 text-sm text-ink-2 md:flex">
            <a href="#how-it-works" className="hover:text-ink">
              How it works
            </a>
            <a href="#method" className="hover:text-ink">
              Method and limits
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-ink">
              <CodeXml size={15} aria-hidden /> Source<span className="sr-only"> code on GitHub (opens in a new tab)</span>
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeSwitch />
            <a href={APP} className={`${buttonCls('primary', 'sm')} hidden min-[400px]:inline-flex`}>
              Open the app
            </a>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {/* Hero */}
        <section aria-labelledby="hero-title" className="mx-auto grid max-w-[1180px] items-start gap-10 px-4 pb-16 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-14 lg:pt-20">
          <div className="max-w-xl">
            <p className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-ink-2">
              <Lock size={15} className="text-brass" aria-hidden /> Runs in your browser. Nothing is uploaded.
            </p>
            <h1 id="hero-title" className="text-3xl sm:text-4xl">
              Understand your bank statements without handing them to anyone.
            </h1>
            <p className="mt-5 text-lg text-ink-2">
              Confidant reads the statement file your bank already lets you download. It sorts every transaction into a category, finds the subscriptions and bills that repeat, and points out charges worth a second look, all on your own device. There is no account to create, no bank login to share and no server that ever sees your data.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a href={APP} className={buttonCls('primary', 'md')}>
                Open the app <ArrowRight size={16} aria-hidden />
              </a>
              <a href={DEMO} className={buttonCls('secondary', 'md')}>
                <FlaskConical size={16} aria-hidden /> Explore a sample year
              </a>
            </div>
            <p className="mt-4 text-sm text-ink-3">Free and open source under the MIT license. The sample belongs to a fictional person and is labelled as such.</p>
          </div>

          <LivePreview sample={sample} />
        </section>

        {/* How it works */}
        <section id="how-it-works" aria-labelledby="how-title" className="border-t border-line bg-surface">
          <div className="mx-auto grid max-w-[1180px] gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-14">
            <div>
              <h2 id="how-title" className="text-2xl">
                How it works
              </h2>
              <p className="mt-3 text-ink-2">
                Confidant is for anyone who wants to see where their money goes but would rather not give a budgeting app their bank password, and for people who have had enough of categorizing a spreadsheet by hand. A first look takes about five minutes.
              </p>
            </div>
            <ol className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {[
                {
                  t: 'Download a statement export',
                  b: 'In your online banking, look for Download, Export or Statements and choose CSV, OFX, QFX or QIF, or CAMT.053 or MT940 at many European banks. A year of history works best, and you can add checking, savings and card accounts one after another.',
                },
                {
                  t: 'Drop it in and check the preview',
                  b: 'Confidant detects the columns, date format, decimal style and signs on its own and shows you the first rows. If something looks wrong you change it there, before anything is saved.',
                },
                {
                  t: 'Correct the few it is unsure about',
                  b: 'Low-confidence categories are collected in one short list. Each correction teaches the model that merchant, so the rest of its transactions, past and future, follow your choice.',
                },
                {
                  t: 'Act on what it finds',
                  b: 'Cancel the subscription you forgot about, question a duplicate charge with your bank, or set budgets based on what you really spend. An encrypted backup moves everything to another device.',
                },
              ].map((s, i) => (
                <li key={s.t} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                  <span className="num pt-0.5 text-lg font-medium text-brass" aria-hidden>
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <h3 className="text-base">{s.t}</h3>
                    <p className="mt-1.5 text-ink-2">{s.b}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Method and limits */}
        <section id="method" aria-labelledby="method-title" className="border-t border-line">
          <div className="mx-auto max-w-[1180px] px-4 py-16 sm:px-6">
            <h2 id="method-title" className="text-2xl">
              Method and limits
            </h2>
            <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-14">
              <div className="space-y-4 text-ink-2">
                <h3 className="text-base">How the numbers are made</h3>
                <p>
                  Categories come from a multinomial Naive Bayes classifier trained in your browser on a built-in list of merchant names and about 1,900 labelled bank lines and merchant keywords from public datasets in several countries and languages. It looks at the words in each description, the cleaned-up merchant name and its character fragments, the size of the amount and whether money went in or out. We tested it on{' '}
                  <span className="num">{ev.testRows}</span> bank lines and short narrations from <span className="num">{ev.testMerchants}</span> merchants that were kept out of its training. When the merchant was new to it, it picked the right one of 20 categories{' '}
                  <span className="num font-medium text-ink">{pct(ev.unseen.accuracy)}</span> of the time (95% interval {pct(ev.unseen.ci[0])} to {pct(ev.unseen.ci[1])}; the previous version managed {pct(ev.unseen.baseline)}), and{' '}
                  <span className="num font-medium text-ink">{pct(ev.withLists.accuracy)}</span> when well-known merchants were on its built-in lists. Always answering Income, the most common category, would get {pct(ev.majority)}. The lines printed the way bank statements print them were harder: for merchants new to it, it got {pct(ev.bankFormat.accuracy)} of those right. The confidence it shows is calibrated on held-out data, so the lines it is unsure of go to a list for you to check; in the test the rest were right {pct(ev.acceptedAccuracy)} of the time. The data, the method and every number are in the{' '}
                  <a href={`${REPO_URL}/blob/main/docs/EVALUATION.md`} target="_blank" rel="noreferrer" className="font-medium text-ink underline decoration-line-strong hover:decoration-accent">
                    evaluation notes
                  </a>
                  .
                </p>
                <p>
                  Recurring payments are found by measuring the gaps between charges from the same merchant, splitting a merchant that bills several plans into price tiers, allowing for a missed or late charge, and keeping schedules from weekly to yearly, including every four weeks and twice a month. Alerts come from simple, explainable rules: identical charges close together that are not your usual purchase, fee wording, amounts far above what you usually pay a merchant given how much its charges vary, and large first payments to someone new. On 200 generated households with known answers, kept apart from the ones used to tune it, it found 99% of recurring payments with 99.7% of its finds right, and raised about one false alarm for every two years of history. Those households come from our own generator, so real statements will be harder: on the app's separately written sample statements, an earlier version mistook a few random shop and cinema purchases for subscriptions, which is why three charges of varying size now count as recurring only when they are bills.
                </p>
              </div>
              <div className="space-y-4 text-ink-2">
                <h3 className="text-base">What it cannot do</h3>
                <p>
                  The model will get some categories wrong, especially for small local merchants, which is why uncertain ones are queued for you to check rather than hidden. Subscriptions need at least two or three charges before they can be detected, so a short export finds fewer of them. Confidant reads CSV, OFX, QFX, CAMT.053, MT940 and QIF exports, not PDF statements. Each transaction keeps the currency it was imported in, and totals are shown in one display currency using exchange rates you type in or load from a file, because Confidant never fetches anything; transactions in a currency without a rate are left out of totals until you add one.
                </p>
                <p id="privacy">
                  Your data lives in this browser's local storage, so clearing your browsing data removes it; download an encrypted backup if you want to keep it. The deployed page's Content-Security-Policy blocks connections to any other server, which means the page could not send your statements anywhere even if a dependency tried. It is an analysis tool, not financial advice, so check anything important against your bank.
                </p>
              </div>
            </div>
            <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-line pt-8">
              <a href={APP} className={buttonCls('primary', 'md')}>
                Open the app <ArrowRight size={16} aria-hidden />
              </a>
              <a href={REPO_URL} target="_blank" rel="noreferrer" className={buttonCls('ghost', 'md')}>
                <CodeXml size={16} aria-hidden /> Read the source on GitHub<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer id="author" className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-[1180px] gap-4 px-4 py-8 text-sm text-ink-2 sm:px-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <BuiltBy />
          <p className="text-ink-3">MIT license</p>
        </div>
      </footer>
    </div>
  );
}

/** The real analysis code, run on the synthetic sample year, rendered with the app's own building blocks. */
function LivePreview({ sample }: { sample: Sample | null }) {
  const c = useChartColors();
  return (
    <figure className="rounded-lg border border-line bg-surface" aria-labelledby="preview-caption" aria-busy={!sample}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <span className="text-sm font-medium text-ink">Sample year, analyzed just now</span>
        <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden /> on this device
        </span>
      </div>
      <div className="min-h-[27rem] p-4">
        {!sample ? (
          <div className="space-y-4">
            <Skeleton className="h-16" label="Analyzing the sample year" />
            <div className="space-y-2.5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-6" />
              ))}
            </div>
            <Skeleton className="h-28" />
          </div>
        ) : (
          <div className="space-y-5">
            <dl className="grid grid-cols-3 gap-3 border-b border-line pb-4">
              <div>
                <dt className="text-xs text-ink-2">Spent in a year</dt>
                <dd className="num mt-0.5 text-lg font-medium text-ink">{compactMoney(sample.spending)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Subscriptions</dt>
                <dd className="mt-0.5 text-lg font-medium text-ink">
                  <span className="num">{money(sample.subsMonthly)}</span> <span className="text-sm font-normal text-ink-2">a month</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Worth a look</dt>
                <dd className="mt-0.5 text-lg font-medium text-ink">
                  <span className="num">{sample.alertCount}</span> <span className="text-sm font-normal text-ink-2">alerts</span>
                </dd>
              </div>
            </dl>

            <div>
              <p className="mb-2 text-xs font-medium text-ink-2">Largest spending categories</p>
              <ul className="space-y-1.5">
                {sample.cats.map((cat) => (
                  <li key={cat.category} className="grid grid-cols-[8.5rem_minmax(0,1fr)_3.75rem] items-center gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-ink">
                      <CategoryIcon id={cat.category} />
                      <span className="truncate">{CATEGORY_MAP[cat.category]?.label}</span>
                    </span>
                    <span className="block h-2" aria-hidden>
                      <span className="block h-2 rounded-r-[4px]" style={{ width: `${(cat.total / sample.cats[0].total) * 100}%`, background: c.series[1] }} />
                    </span>
                    <span className="num text-right text-ink">{compactMoney(cat.total)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-2">Subscriptions found</p>
                <ul className="divide-y divide-line text-sm">
                  {sample.subs.map((s) => (
                    <li key={s.merchant} className="flex items-baseline justify-between gap-2 py-1.5">
                      <span className="min-w-0 truncate text-ink">{s.merchant}</span>
                      <span className="num shrink-0 text-ink">{money(s.amount, true)}</span>
                    </li>
                  ))}
                </ul>
                {sample.subs.some((s) => s.up) && <p className="mt-1 text-xs text-ink-3">Includes a detected price increase.</p>}
              </div>
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-2">Flagged for review</p>
                <ul className="space-y-2 text-sm">
                  {sample.alerts.map((a) => (
                    <li key={a.title} className="border-l-2 border-warn pl-2.5 text-ink">
                      {a.title}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
      <figcaption id="preview-caption" className="border-t border-line px-4 py-3 text-xs text-ink-2">
        This panel is Confidant's real importer, classifier and detectors running on{' '}
        {sample ? (
          <>
            <span className="num">{sample.txns}</span> synthetic transactions
          </>
        ) : (
          'synthetic transactions'
        )}{' '}
        for a fictional person, computed in your browser when the page opened.{' '}
        <a href={DEMO} className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-accent">
          Open the full sample
        </a>
        .
      </figcaption>
    </figure>
  );
}


