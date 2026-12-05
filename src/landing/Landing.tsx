import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Lock, TriangleAlert } from 'lucide-react';
import { Categorizer } from '../core/classifier';
import evaluation from '../core/evaluation.json';
import { analyzeFile, extractTransactions } from '../core/csv';
import { generateDemoCsv } from '../core/demo';
import type { MonthSummary } from '../core/insights';
import { categoryTotals } from '../core/insights';
import { buildTxns } from '../core/pipeline';
import { SLOTS, analyze, slotColor } from '../lib/analysis';
import { displayName, money, withDisplayName } from '../lib/format';
import { fullMonth } from '../lib/period';
import { AUTHOR, AuthorLinks, REPO_URL, WaxSeal, Wordmark } from '../components/Brand';
import { categoryLabel } from '../components/CategoryPicker';
import { MiniChart } from '../components/charts';
import { Skeleton, Swatch, ThemeToggle, buttonCls } from '../components/ui';

const APP = '/app/';
const DEMO = '/app/#demo';

/** Run after the first paint so the page shows instantly and the analysis never blocks scrolling. */
function whenIdle(fn: () => void) {
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 800 });
  else setTimeout(fn, 60);
}

interface Sample {
  months: MonthSummary[];
  txns: number;
  review: number;
  spent: number;
  kept: number;
  ledger: { category: string; color: string; total: number; share: number }[];
  subs: { merchant: string; amount: number; from?: number; pct?: number }[];
  subsMonthly: number;
  alerts: { title: string; reason: string }[];
  alertCount: number;
  example: { raw: string; merchant: string; category: string; color: string } | null;
}

const KIND_ORDER = ['duplicate', 'fee', 'outlier', 'price-increase', 'merchant-spike', 'new-merchant'];

/** The real importer, categorizer and detectors, run on the synthetic sample year in this browser. */
function useSample() {
  const [s, setS] = useState<Sample | null>(null);
  useEffect(() => {
    let live = true;
    whenIdle(() => {
      const f = analyzeFile(generateDemoCsv());
      const { txns: raw } = extractTransactions(f.rows, f.mapping);
      const txns = buildTxns(raw, new Categorizer(), 'Sample checking');
      const a = analyze(txns);
      const subs = a.recurring.filter((r) => r.subscription && r.status !== 'stopped' && r.direction === 'out').sort((x, y) => y.amount - x.amount);
      const open = a.anomalies.filter((x) => x.severity !== 'low');
      const cats = categoryTotals(txns);
      const total = cats.reduce((t, c) => t + c.total, 0) || 1;
      const top = cats.slice(0, SLOTS);
      const rest = total - top.reduce((t, c) => t + c.total, 0);
      const bb = txns.find((t) => /BLUE BOTTLE/.test(t.description)) ?? txns.find((t) => /^SQ \*/.test(t.description)) ?? null;
      if (!live) return;
      setS({
        months: a.months,
        txns: txns.length,
        review: a.review,
        spent: a.months.reduce((t, m) => t + m.spending, 0),
        kept: a.months.reduce((t, m) => t + m.net, 0),
        ledger: [
          ...top.map((c) => ({ category: categoryLabel(c.category), color: slotColor(c.category, a.slots), total: c.total, share: c.total / total })),
          ...(rest > 0 ? [{ category: 'Everything else', color: 'var(--color-c0)', total: rest, share: rest / total }] : []),
        ],
        subs: subs.map((r) => ({ merchant: displayName(r.merchant), amount: r.amount, from: r.priceChange?.from, pct: r.priceChange?.pct })),
        subsMonthly: subs.reduce((t, r) => t + r.annualCost, 0) / 12,
        alerts: [...open]
          .sort((x, y) => (x.severity === y.severity ? 0 : x.severity === 'high' ? -1 : 1) || KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind))
          .slice(0, 2)
          .map((x) => ({ title: withDisplayName(x.title, x.merchant), reason: x.detail.split(/(?<=\.)\s/)[0] })),
        alertCount: open.length,
        example: bb && { raw: bb.description, merchant: displayName(bb.merchant), category: categoryLabel(bb.category), color: slotColor(bb.category, a.slots) },
      });
    });
    return () => {
      live = false;
    };
  }, []);
  return s;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const count = (n: number) => WORDS[n] ?? n.toLocaleString();

const WRAP = 'mx-auto w-full max-w-[75rem] px-6 md:px-8';
const H2 = 'serif text-[2.5rem] leading-[2.75rem] font-[380] tracking-[-0.02em] md:text-h2 md:leading-16';

export default function Landing() {
  const s = useSample();

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className={`${WRAP} flex h-16 items-center justify-between gap-4 md:h-20`}>
        <a href="/" aria-label="Confidant home" className="rounded-xs">
          <Wordmark size={28} />
        </a>
        <nav aria-label="Page" className="hidden items-center gap-10 text-[0.9375rem] text-ink-2 lg:flex">
          <a href="#notices" className="hover:text-ink">
            What it notices
          </a>
          <a href="#privacy" className="hover:text-ink">
            Privacy
          </a>
          <a href="#method" className="hover:text-ink">
            Method and limits
          </a>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-ink">
            Source<span className="sr-only"> code on GitHub (opens in a new tab)</span>
          </a>
        </nav>
        <div className="flex items-center gap-6">
          <ThemeToggle className="text-ink-2 hover:bg-bg-2 hover:text-ink" />
          <a href={APP} className={`${buttonCls('primary', 'md')} max-md:hidden`}>
            Open Confidant
          </a>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {/* Copy and sheet sit side by side only from 1280px; narrower, the sheet's figures and ledger need the full width under the copy. */}
        <section aria-labelledby="hero-title" className="grid grid-cols-[minmax(0,1fr)] xl:min-h-[46.5rem] xl:grid-cols-[minmax(0,1fr)_37.5rem]">
          <div className="flex flex-col px-6 pb-14 pt-12 md:px-8 lg:pt-20 xl:pb-14 xl:pl-[max(2rem,calc((100vw-75rem)/2+2rem))] xl:pr-24 xl:pt-[6.5rem]">
            <h1 id="hero-title" className="serif max-w-[40rem] text-[3.25rem] font-[360] leading-[3.5rem] tracking-[-0.025em] lg:text-hero lg:leading-[5.25rem]">
              Your bank statements, read in confidence.
            </h1>
            <p className="mt-6 max-w-[30rem] text-[1.0625rem] leading-7 text-ink-2 md:mt-8 md:text-lead md:leading-8">
              Drop in the file your bank already lets you download. Confidant sorts every transaction, finds the subscriptions and bills that repeat and points out the charges worth a second look, without an account, a bank login or a server that ever sees a line of it.
            </p>
            <div className="mt-8 flex flex-col items-start gap-5 md:mt-10 md:flex-row md:items-center md:gap-8">
              <a href={APP} className={buttonCls('primary', 'lg')}>
                Open Confidant <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
              </a>
              <a href={DEMO} className="link text-[0.9375rem] font-medium leading-6 text-ink">
                Explore a sample year
              </a>
            </div>
            <p className="mt-auto flex items-start gap-2 pt-8 text-sm text-ink-3 md:pt-12">
              <Lock size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden />
              Free and open source. Reads CSV, OFX, QFX, QIF, CAMT.053 and MT940.
            </p>
          </div>
          <div className="relative flex items-center justify-center bg-plum px-4 pb-12 pt-14 md:px-8 md:pb-16 md:pt-20 xl:justify-start xl:px-0 xl:py-[4.5rem]">
            <SampleSheet s={s} />
          </div>
        </section>

        <section id="notices" aria-labelledby="notices-title" className="py-24 md:py-36">
          <div className={WRAP}>
            <div className="mb-10 md:mb-[4.5rem] md:grid md:grid-cols-12 md:gap-x-8">
              <h2 id="notices-title" className={`${H2} md:col-span-7`}>
                What a year of statements tells it.
              </h2>
              <p className="mt-5 text-[1.0625rem] leading-7 text-ink-2 md:col-span-4 md:col-start-9 md:mt-0 md:self-end">
                These are the real findings from the sample year, produced by the same code that will read yours, on your own device.
              </p>
            </div>

            <Notice
              figure={s ? money(s.subsMonthly) : null}
              caption={s ? `a month on ${count(s.subs.length)} subscription${s.subs.length === 1 ? '' : 's'}` : 'a month on subscriptions'}
              title="The subscriptions you stopped noticing."
              body="Charges that repeat are found from the gaps between them, weekly to yearly, with nothing to set up. Bills are kept apart from subscriptions, and a price that creeps up is pointed out the month it happens."
            >
              {s ? (
                <ul className="border-t border-rule">
                  {s.subs.map((r) => (
                    <li key={r.merchant} className="flex min-h-10 items-center gap-3 border-b border-rule text-sm text-ink">
                      {r.merchant}
                      {r.pct != null && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-ink">
                          <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden />
                          up {pct(r.pct)}
                        </span>
                      )}
                      <span className="num ml-auto text-[0.8125rem]">
                        {r.from != null && (
                          <>
                            <span className="text-ink-3 line-through decoration-1">{money(r.from, true)}</span>
                            <span className="sr-only">, now</span>{' '}
                          </>
                        )}
                        {money(r.amount, true)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Rows n={5} />
              )}
            </Notice>

            <Notice
              figure={s ? s.alertCount.toLocaleString() : null}
              caption="charges worth a second look"
              title="The charge that does not look like you."
              body="Duplicates, overdraft and foreign fees, a bill far above what you usually pay a merchant and a large first charge from somewhere new. Every alert says in a sentence why it was raised."
            >
              {s ? (
                <ul className="border-t border-rule">
                  {s.alerts.map((a) => (
                    <li key={a.title} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-rule py-4">
                      <TriangleAlert size={16} strokeWidth={1.5} className="mt-0.5 text-warn" aria-hidden />
                      <span className="text-sm font-medium text-ink">{a.title}</span>
                      <span className="col-start-2 text-[0.8125rem] leading-5 text-ink-3">{a.reason}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Rows n={2} tall />
              )}
            </Notice>

            <Notice
              last
              figure={s ? s.review.toLocaleString() : null}
              caption={s ? `of ${s.txns.toLocaleString()} left for you to check` : 'left for you to check'}
              title="Sorted on your device, corrected by you."
              body="A small model trained in your browser cleans up each merchant name and places it in one of 20 categories. Its confidence is calibrated, so only the ones it is unsure of wait in a short list, and a single correction teaches it that merchant for good."
            >
              {s?.example ? (
                <div>
                  <p className="border-y border-rule py-3 text-xs leading-5 text-ink-3">
                    <span className="sr-only">The bank writes: </span>
                    <span className="num">{s.example.raw}</span>
                  </p>
                  <p className="flex items-center gap-3 border-b border-rule py-4 text-sm text-ink">
                    <span className="sr-only">Confidant reads it as </span>
                    {s.example.merchant}
                    <span className="sr-only">, in </span>
                    <span className="ml-auto inline-flex items-center gap-2">
                      <Swatch color={s.example.color} />
                      {s.example.category}
                    </span>
                  </p>
                  <p className="mt-3 text-[0.8125rem] leading-5 text-ink-3">Processor prefixes, store numbers and locations are stripped before the model reads it.</p>
                </div>
              ) : (
                <Rows n={2} />
              )}
            </Notice>
          </div>
        </section>

        <section id="privacy" aria-labelledby="privacy-title" className="on-plum bg-plum text-on-plum">
          <div className={`${WRAP} py-24 md:grid md:grid-cols-12 md:gap-x-8 md:pb-32 md:pt-36`}>
            <h2 id="privacy-title" className="serif text-[3rem] font-[340] leading-[3.25rem] tracking-[-0.025em] text-champagne md:col-span-8 md:text-band md:leading-20">
              A confidant never repeats what you tell it.
            </h2>
            <WaxSeal className="mt-10 -ml-1 block h-[7.5rem] w-[7.5rem] -rotate-[8deg] md:col-span-3 md:col-start-10 md:row-span-2 md:row-start-1 md:-mt-2 md:ml-0 md:h-64 md:w-64 md:justify-self-end" />
            <p className="mt-6 text-lg leading-[1.875rem] text-on-plum-2 md:col-span-6 md:mt-10">
              There is no server behind Confidant. Your statements stay in this browser&rsquo;s storage, and the page&rsquo;s Content-Security-Policy blocks connections to any other address, so it could not send your data anywhere even if a dependency tried.
            </p>
            <div className="mt-14 grid gap-8 md:col-span-12 md:mt-24 md:grid-cols-3">
              {[
                ['No bank login', 'It reads the export you download yourself, so your password stays between you and your bank.'],
                ['No account', 'Nothing to sign up for, and nothing kept anywhere except the browser you are using.'],
                ['A sealed backup', 'One file encrypted with AES-256-GCM under your passphrase moves everything to another device.'],
              ].map(([t, b]) => (
                <div key={t} className="border-t border-plum-rule pt-6">
                  <h3 className="serif text-2xl leading-8 text-on-plum">{t}</h3>
                  <p className="mt-3 text-[0.9375rem] leading-6 text-on-plum-2">{b}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="steps" aria-labelledby="steps-title" className="py-24 md:py-36">
          <div className={`${WRAP} md:grid md:grid-cols-12 md:gap-x-8`}>
            <div className="md:col-span-12 xl:col-span-4">
              <h2 id="steps-title" className={H2}>
                Five minutes, start to finish.
              </h2>
              <p className="mt-6 max-w-80 text-[1.0625rem] leading-7 text-ink-2">A year of history works best, and you can add checking, savings and card accounts one after another.</p>
            </div>
            <ol className="mt-10 md:col-span-12 md:mt-14 xl:col-span-7 xl:col-start-6 xl:mt-0">
              {[
                ['I', 'Download a statement', 'In your online banking, look for Download, Export or Statements and choose CSV, OFX, QFX or QIF. Many European banks also offer CAMT.053 or MT940, which work just as well.'],
                ['II', 'Drop it in and check the preview', 'Columns, date format, decimal style and signs are detected for you, and exports in 48 tested bank layouts need no setup at all. Accounts in another currency keep it, and totals use exchange rates you enter yourself.'],
                ['III', 'Act on what it finds', 'Cancel the subscription you forgot about, question a duplicate charge with your bank, or set budgets from what you really spend.'],
              ].map(([n, t, b]) => (
                <li key={n} className="grid grid-cols-[3.5rem_minmax(0,1fr)] border-t border-rule-2 py-8 last:border-b md:grid-cols-[6rem_minmax(0,1fr)]">
                  <span className="serif text-[2rem] leading-10 text-rose-ink" aria-hidden>
                    {n}
                  </span>
                  <div>
                    <h3 className="serif text-sub tracking-[-0.01em]">{t}</h3>
                    <p className="mt-3 max-w-[35rem] text-base text-ink-2">{b}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="method" aria-labelledby="method-title" className="bg-bg-2">
          <div className={`${WRAP} py-24 md:py-32`}>
            <h2 id="method-title" className={H2}>
              Method and limits
            </h2>
            <div className="mt-10 grid gap-10 md:mt-16 md:grid-cols-2 md:gap-x-24">
              <div>
                <MethodBlock title="How the numbers are made" first>
                  Categories come from a multinomial Naive Bayes classifier trained in your browser on a built-in list of merchant names and about 1,900 labelled bank lines from public datasets. It reads the words in each description, fragments of the cleaned-up merchant name, the size of the amount and its direction. On <Acc>{evaluation.testRows}</Acc> held-out lines from <Acc>{evaluation.testMerchants}</Acc> merchants it had never seen, it picked the right one of 20 categories <Acc>{pct(evaluation.unseen.accuracy)}</Acc> of the time, against {pct(evaluation.majority)} for always answering the most common one, and <Acc>{pct(evaluation.withLists.accuracy)}</Acc> with its merchant lists in place. Its confidence is calibrated on held-out data, so the lines it is unsure of go to your list to check, and the rest were right <Acc>{pct(evaluation.acceptedAccuracy)}</Acc> of the time.
                </MethodBlock>
                <MethodBlock title="How repeats and alerts are found">
                  Recurring payments come from the gaps between charges to the same merchant, weekly to yearly, including every four weeks and twice a month. Alerts come from plain rules you can read: identical charges close together, fee wording, amounts far above what you usually pay a merchant and large first charges from new ones. On 200 generated households with known answers it found <Acc>99%</Acc> of recurring payments with <Acc>99.7%</Acc> of its finds right, caught <Acc>97%</Acc> of planted problems and raised about one false alarm for every two years of history. Every figure and how it was measured is in the{' '}
                  <a href={`${REPO_URL}/blob/main/docs/EVALUATION.md`} target="_blank" rel="noreferrer" className="link font-medium text-ink">
                    evaluation notes<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  .
                </MethodBlock>
              </div>
              <div>
                <MethodBlock title="What it reads" first>
                  All <Acc>48</Acc> test exports, from 44 banks and card issuers in the United States, the United Kingdom, the euro area, India, Pakistan and Australia, were read correctly, as were <Acc>10</Acc> of 10 layouts written only after the importer was finished. Each transaction keeps its own currency, and totals use one display currency with exchange rates you type in or load from a file, because Confidant never fetches anything.
                </MethodBlock>
                <MethodBlock title="What it cannot do">
                  The model will get some categories wrong, especially for small local merchants, which is why uncertain ones are queued rather than hidden. Subscriptions need two or three charges before they can be found, so a short export finds fewer. It does not read PDF statements, and the test households come from our own generator, so real statements will be messier.
                </MethodBlock>
                <MethodBlock title="Where your data lives">
                  In this browser&rsquo;s local storage, so clearing your browsing data removes it. Download an encrypted backup if you want to keep a copy. Confidant is an analysis tool rather than financial advice, so check anything important against your bank.
                </MethodBlock>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer id="author" className="on-plum bg-foot text-on-plum">
        <div className={WRAP}>
          <div className="pb-[4.5rem] pt-24 md:grid md:grid-cols-12 md:items-end md:gap-x-8 md:pb-28 md:pt-32">
            <h2 className="serif text-[3.25rem] font-[340] leading-[3.5rem] tracking-[-0.03em] text-champagne md:col-span-7 md:text-hero md:leading-[5.25rem]">Read your own year, in confidence.</h2>
            <div className="mt-8 flex flex-col items-start gap-6 md:col-span-5 md:col-start-8 md:mt-0">
              <p className="text-base text-on-plum-2">Free, open source and private by construction. Bring an export from any bank, or start with the sample.</p>
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
                <a href={APP} className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap rounded-sm bg-champagne px-6 text-[0.9375rem] font-medium leading-6 text-on-champagne transition-colors duration-150 hover:bg-[#f1e3c7]">
                  Open Confidant <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
                </a>
                <a href={DEMO} className="link text-[0.9375rem] font-medium leading-6 text-on-plum [text-decoration-color:rgb(232_213_176/0.35)] hover:[text-decoration-color:currentColor]">
                  Explore a sample year
                </a>
              </div>
            </div>
          </div>
          <div className="grid gap-12 border-t border-plum-rule py-12 md:grid-cols-12 md:gap-x-8 md:py-16">
            <div className="md:col-span-4">
              <Wordmark size={28} markClassName="text-champagne" />
              <p className="mt-4 max-w-[18.75rem] text-sm leading-[1.375rem] text-on-plum-2">A private bank statement analyzer that runs entirely in your browser. MIT license.</p>
            </div>
            <div className="md:col-span-2 md:col-start-6">
              <h2 className="eyebrow text-champagne/70">Confidant</h2>
              <ul className="mt-5 grid gap-3 text-[0.9375rem] leading-6 text-on-plum-2">
                <li>
                  <a href={APP} className="hover:text-on-plum">
                    Open the app
                  </a>
                </li>
                <li>
                  <a href={DEMO} className="hover:text-on-plum">
                    Sample year
                  </a>
                </li>
                <li>
                  <a href="#method" className="hover:text-on-plum">
                    Method and limits
                  </a>
                </li>
                <li>
                  <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-on-plum">
                    Source code<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              </ul>
            </div>
            <div className="md:col-span-4 md:col-start-9">
              <h2 className="eyebrow text-champagne/70">Designed and built by</h2>
              <p className="serif mt-5 text-[1.75rem] leading-10 text-on-plum md:text-[2rem]">{AUTHOR.name}</p>
              <p className="mt-2 max-w-[23.75rem] text-sm leading-[1.375rem] text-on-plum-2">{AUTHOR.bio}</p>
              <AuthorLinks className="mt-6 flex flex-wrap gap-x-6 gap-y-4 text-sm font-medium text-on-plum [&_a:hover]:text-champagne" iconClassName="text-champagne/70" />
            </div>
          </div>
          <div className="flex flex-col gap-1 border-t border-plum-rule pb-8 pt-6 text-[0.8125rem] leading-5 text-on-plum-2/80 md:flex-row md:justify-between">
            <span>&copy; 2026 {AUTHOR.name}</span>
            <span>An analysis tool, not financial advice.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** The hero's "statement": the sample year as Confidant shows it, worked out in this browser. */
function SampleSheet({ s }: { s: Sample | null }) {
  const peak = s?.months.length ? s.months.reduce((a, b) => (b.spending > a.spending ? b : a)) : null;
  return (
    <figure aria-label="A sample year, as Confidant shows it" aria-busy={!s} className="sheet relative m-0 w-full min-w-0 rounded-xs bg-sheet px-5 pb-5 pt-7 text-ink shadow-sheet md:max-w-[40rem] md:px-12 md:pb-8 md:pt-10 xl:-ml-12 xl:w-[calc(100%-2.5rem)] xl:max-w-none">
      <WaxSeal className="absolute -right-1.5 -top-10 h-20 w-20 -rotate-[8deg] md:-right-11 md:-top-11 md:h-28 md:w-28" />
      <div className="flex items-center justify-between border-b border-rule pb-6">
        <Wordmark size={22} textClassName="text-xl" />
        <span className="eyebrow text-ink-3 max-sm:hidden">Prepared on this device</span>
      </div>
      <p className="serif mt-6 text-[1.625rem] leading-8 tracking-[-0.015em] md:text-[2rem] md:leading-10">Your year in one page</p>
      <p className="mt-1 text-[0.8125rem] leading-5 text-ink-3">
        {s && s.months.length ? (
          <>
            {fullMonth(s.months[0].month)} to {fullMonth(s.months[s.months.length - 1].month)} <span aria-hidden>·</span>
            <span className="sr-only">,</span> {s.txns.toLocaleString()} transactions
          </>
        ) : (
          'A synthetic year, being analyzed now'
        )}
      </p>
      <dl className="mt-6 grid grid-cols-3">
        {[
          ['Spent', s && money(s.spent), ''],
          [s && s.kept < 0 ? 'Short by' : 'Kept', s && money(s.kept), ''],
          ['Subscriptions', s && money(s.subsMonthly), 'a month'],
        ].map(([label, value, unit], i) => (
          <div key={i} className={`min-w-0 pr-2 md:pr-4 ${i ? 'border-l border-rule pl-2 md:pl-4' : ''}`}>
            <dt className="text-xs text-ink-3">{label}</dt>
            <dd className="serif m-0 mt-1 text-[1.3125rem] leading-7 tracking-[-0.01em] tabular-nums md:text-[1.75rem] md:leading-8">
              {value ?? <Skeleton className="mt-1 h-7 w-20 max-w-full" />}
              {value && unit && <small className="block whitespace-nowrap font-sans text-xs tracking-normal text-ink-3 sm:ml-1 sm:inline">{unit}</small>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-6">
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2" aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <Swatch color="var(--color-ink)" />
            Spent each month
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 rounded-[1px] bg-rose-ink" />
            Came in
          </span>
        </div>
        {s ? <MiniChart months={s.months} /> : <Skeleton className="mt-3 h-[7.5rem]" />}
        {peak && (
          <p className="sr-only">
            Spending each month, with money that came in drawn as a line. Spending was highest in {fullMonth(peak.month)}, at {money(peak.spending)}.
          </p>
        )}
      </div>
      <ul className="mt-4 grid grid-cols-1 gap-x-8 sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-3">
        {(s?.ledger ?? Array.from({ length: 6 }, () => null)).map((c, i) => (
          <li key={c?.category ?? i} className="flex h-8 items-center gap-2 border-t border-rule text-[0.8125rem] leading-5">
            {c ? (
              <>
                <Swatch color={c.color} />
                <span className="min-w-0 flex-1 truncate whitespace-nowrap">{c.category}</span>
                <span className="num shrink-0 text-xs text-ink">{money(c.total)}</span>
                <span className="num w-8 shrink-0 text-right text-xs text-ink-3">{pct(c.share)}</span>
              </>
            ) : (
              <Skeleton className="h-3 w-full" />
            )}
          </li>
        ))}
      </ul>
      <figcaption className="mt-4 text-xs text-ink-3">A synthetic year for a fictional person, analyzed in your browser.</figcaption>
    </figure>
  );
}

function Notice({ figure, caption, title, body, children, last }: { figure: string | null; caption: string; title: string; body: string; children: ReactNode; last?: boolean }) {
  return (
    <article className={`border-t border-rule-2 py-10 md:grid md:grid-cols-12 md:gap-x-8 md:py-12 ${last ? 'border-b' : ''}`}>
      <div className="md:col-span-3">
        <div className="serif text-[4.5rem] font-[340] leading-[4.5rem] tracking-[-0.03em]">{figure ?? <Skeleton className="h-[4.5rem] w-28" />}</div>
        <p className="mt-3 text-sm text-ink-3">{caption}</p>
      </div>
      <div className="mt-6 md:col-span-4 md:col-start-4 md:mt-0">
        <h3 className="serif text-sub tracking-[-0.01em]">{title}</h3>
        <p className="mt-4 text-base text-ink-2">{body}</p>
      </div>
      <div className="mt-8 md:col-span-4 md:col-start-9 md:mt-0 md:self-start">{children}</div>
    </article>
  );
}

function Rows({ n, tall }: { n: number; tall?: boolean }) {
  return (
    <div className="border-t border-rule" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={`flex items-center border-b border-rule ${tall ? 'h-[4.75rem]' : 'h-10'}`}>
          <Skeleton className="h-3 w-2/3" />
        </div>
      ))}
    </div>
  );
}

function MethodBlock({ title, first, children }: { title: string; first?: boolean; children: ReactNode }) {
  return (
    <>
      <h3 className={`text-[0.9375rem] font-semibold leading-6 text-ink ${first ? '' : 'mt-10'}`}>{title}</h3>
      <p className="mt-3 text-base leading-[1.6875rem] text-ink-2">{children}</p>
    </>
  );
}

const Acc = ({ children }: { children: ReactNode }) => <span className="num text-[0.9375rem] text-ink">{children}</span>;
