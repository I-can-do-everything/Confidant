import { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, LoaderCircle, Lock, X } from 'lucide-react';
import { analyzeFile, extractTransactions, type ColumnMapping, type DateFormat, type ParsedFile, type RawTxn } from '../core/csv';
import { rate, type FxTable } from '../core/currency';
import { isStructured } from '../core/formats';
import { median } from '../core/types';
import { CURRENCIES, dateLabel, moneyIn, plural, signedMoneyIn } from '../lib/format';
import { Button, Field, IconButton, Notice, TextButton, inputCls, selectCls } from './ui';

interface Pending {
  name: string;
  file: ParsedFile;
  mapping: ColumnMapping;
  account: string;
  /** Currency of the file's amounts, for rows that do not name their own. Chosen by the person; defaults to what the file states. */
  currency?: string;
}

export function DropZone({ onFiles, reading = 0 }: { onFiles: (files: File[]) => void; reading?: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const busy = reading > 0;
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!busy) onFiles([...e.dataTransfer.files]);
      }}
      onClick={(e) => {
        // The whole area is a mouse target too; keyboard users get the button.
        if (!busy && !(e.target as HTMLElement).closest('button')) input.current?.click();
      }}
      className={`relative flex cursor-pointer flex-col items-center justify-center gap-3 rounded-sm border border-dashed px-6 py-14 text-center transition-colors duration-150 ${
        over ? 'border-ink bg-bg-2' : 'border-control bg-bg-2/50 hover:border-ink-3 hover:bg-bg-2'
      }`}
    >
      {busy ? <LoaderCircle size={20} strokeWidth={1.5} className="animate-spin text-ink-3" aria-hidden /> : <FileUp size={20} strokeWidth={1.5} className="text-ink-3" aria-hidden />}
      <div aria-live="polite" className="text-sm font-semibold text-ink">
        {busy ? `Reading ${reading} file${reading === 1 ? '' : 's'}…` : 'Drop statement files here'}
      </div>
      <p className="max-w-md text-sm text-ink-2">
        CSV exports in 48 tested bank layouts are read with no column setup, and so are OFX, QFX, CAMT.053, MT940 and QIF files. They are read in this browser and never uploaded.
      </p>
      <Button variant="primary" onClick={() => input.current?.click()} disabled={busy} className="mt-3">
        Choose files
      </Button>
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,.ofx,.qfx,.xml,.sta,.mt940,.940,.qif,text/csv"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Far larger than any bank export; checked before a file is read so a wrong pick cannot stall the page. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;


export function useFileReader(onStart: (count: number) => void, onReady: (p: Pending[], errors: string[]) => void) {
  return async (files: File[]) => {
    if (!files.length) return;
    onStart(files.length);
    // Give the browser a frame to show the reading state before parsing starts.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const pending: Pending[] = [];
    const errors: string[] = [];
    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) {
        errors.push(`${f.name} is ${(f.size / 1024 / 1024).toFixed(0)} MB, which is much larger than a bank statement export (the limit is ${MAX_FILE_BYTES / 1024 / 1024} MB). Check that it is the right file, or export a shorter period.`);
        continue;
      }
      try {
        const text = await f.text();
        const file = analyzeFile(text);
        pending.push({ name: f.name, file, mapping: file.mapping, account: f.name.replace(/\.(csv|tsv|txt|ofx|qfx|xml|sta|mt940|940|qif)$/i, '') });
      } catch (e) {
        errors.push(`${f.name} could not be read. ${(e as Error).message}`);
      }
    }
    onReady(pending, errors);
  };
}

export type { Pending };

/* A review in progress survives Back and Forward, and a reload, for the rest of this browser session. */
const PENDING_KEY = 'confidant:pending-import';

export function loadSavedPending(): Pending[] | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    const x = raw ? (JSON.parse(raw) as Pending[]) : null;
    const ok = Array.isArray(x) && x.length > 0 && x.every((p) => p && typeof p.name === 'string' && Array.isArray(p.file?.rows) && Array.isArray(p.file?.headers) && p.mapping && typeof p.mapping === 'object');
    return ok ? x : null;
  } catch {
    return null;
  }
}

export function clearSavedPending() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage blocked */
  }
}

function savePending(items: Pending[]) {
  try {
    if (items.length) sessionStorage.setItem(PENDING_KEY, JSON.stringify(items));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* too large for session storage: the review simply does not survive a reload */
  }
}

const FORMAT_NAME: Record<string, string> = { ofx: 'OFX', camt: 'CAMT', mt940: 'MT940', qif: 'QIF' };

/** Amounts that are probably not amounts, such as an account or reference number in the chosen column. */
function implausible(txns: RawTxn[]): RawTxn[] {
  if (!txns.length) return [];
  const typical = median(txns.slice(0, 2000).map((t) => Math.abs(t.amount)));
  return txns.filter((t) => {
    const a = Math.abs(t.amount);
    return a >= 1e8 || (a >= 1e4 && typical > 0 && a > typical * 1000);
  });
}

export function ImportReview({
  pending,
  displayCurrency,
  fx,
  replacesDemo = false,
  existing = 0,
  capacity = Infinity,
  busy = null,
  error = null,
  onCancel,
  onImport,
}: {
  pending: Pending[];
  displayCurrency: string;
  fx: FxTable;
  replacesDemo?: boolean;
  /** Transactions already stored (0 when the sample data will be replaced). */
  existing?: number;
  /** Roughly how many transactions this browser's storage can hold. */
  capacity?: number;
  /** Progress message while the import runs. */
  busy?: string | null;
  error?: string | null;
  onCancel: () => void;
  onImport: (batches: { raw: RawTxn[]; account: string; currency: string; assumed: boolean }[]) => void;
}) {
  const [items, setItems] = useState(pending);
  useEffect(() => savePending(items), [items]);
  const currencyOf = (p: Pending) => p.currency ?? p.file.currency ?? displayCurrency;
  // Rows get a currency here only when the file or the person states one; the rest take
  // currencyOf(p) at import, marked as assumed so the app can offer to relabel them later.
  const results = useMemo(() => items.map((p) => extractTransactions(p.file.rows, p.mapping, p.currency ?? p.file.currency)), [items]);
  const total = results.reduce((s, r) => s + r.txns.length, 0);
  const update = (i: number, patch: Partial<ColumnMapping>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, mapping: { ...x.mapping, ...patch } } : x)));
  const after = existing + total;
  const tooBig = total > 0 && after > capacity * 0.9;

  return (
    <div>
      <p className="max-w-3xl text-sm text-ink-2">
        Check that the first rows of each file look right. If a date or an amount is wrong, change the column or the format under Columns and formats and the preview updates straight away. Nothing is saved until you choose Import.
        {/* On phones the bar at the bottom keeps only the actions, so what importing does is said here instead. */}
        {total > 0 && <span className="sm:hidden"> Rows you imported before will be skipped.{replacesDemo ? ' The sample data will be removed.' : ''}</span>}
      </p>
      {items.map((p, i) => {
        const r = results[i];
        const m = p.mapping;
        const ofx = isStructured(p.file.delimiter);
        const format = FORMAT_NAME[p.file.delimiter] ?? 'This';
        const cols = p.file.headers.map((h, j) => ({ j, h }));
        const colSelect = (label: string, k: 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'type', optional = false) => (
          <Field label={label}>
            <select className={selectCls} value={m[k]} onChange={(e) => update(i, { [k]: Number(e.target.value) })}>
              {optional && <option value={-1}>(none)</option>}
              {cols.map(({ j, h }) => (
                <option key={j} value={j}>
                  {h}
                </option>
              ))}
            </select>
          </Field>
        );
        const cur = currencyOf(p);
        const inFile = [...new Set(r.txns.map((t) => t.currency ?? cur))];
        const oneCurrency = inFile.length <= 1 ? (inFile[0] ?? cur) : null;
        const unrated = inFile.filter((c) => rate(fx, c, displayCurrency) === null);
        const fmt = (t: RawTxn) => signedMoneyIn(t.amount, t.currency ?? cur);
        const currencyField = (
          <Field
            label={p.mapping.currency !== undefined && p.mapping.currency >= 0 ? 'Currency where a row names none' : 'Currency of this file'}
            description={!p.currency && !p.file.currency ? `The file does not say, so ${displayCurrency}, your display currency, is assumed. Choose another if that is wrong.` : undefined}
          >
            <select className={selectCls} value={cur} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, currency: e.target.value } : x)))}>
              {(CURRENCIES.includes(cur) ? CURRENCIES : [cur, ...CURRENCIES]).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        );
        const inflow = r.txns.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
        const outflow = r.txns.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
        const odd = implausible(r.txns);
        const preview = r.txns.slice(0, 6);
        return (
          <section key={p.name + i} aria-labelledby={`file-${i}`} className="mt-10 border-t border-rule-2 pt-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id={`file-${i}`} className="break-all text-sm font-semibold text-ink">
                  {p.name}
                </h2>
                <p className="mt-1 text-sm text-ink-2">
                  {r.txns.length
                    ? `${plural(r.txns.length, 'transaction')} ${r.txns[0].date === r.txns[r.txns.length - 1].date ? `on ${dateLabel(r.txns[0].date)}` : `from ${dateLabel(r.txns[0].date)} to ${dateLabel(r.txns[r.txns.length - 1].date)}`}.${r.skipped ? ` ${plural(r.skipped, 'row was', 'rows were')} skipped because ${r.skipped === 1 ? 'it had' : 'they had'} no readable date or amount.` : ''}`
                    : ofx
                      ? `This ${format} file has no readable transactions. Try downloading it again, or export a CSV from your bank instead.`
                      : 'No transactions found with the current settings. Check the date and amount columns below.'}
                </p>
                {p.file.notes.length > 0 && (
                  <p className="mt-2 max-w-3xl text-xs text-ink-3">
                    <span className="sr-only">What Confidant detected: </span>
                    {p.file.notes.join(' ')}
                  </p>
                )}
              </div>
              <IconButton label={`Remove ${p.name} from this import`} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="-mr-2 h-10 w-10">
                <X size={16} strokeWidth={1.5} aria-hidden />
              </IconButton>
            </div>
            {odd.length > 0 && (
              <Notice tone="warn" className="mt-4">
                {odd.length === 1 ? 'One amount looks' : `${odd.length.toLocaleString()} amounts look`} far too large for a bank statement (the largest is {moneyIn(odd.reduce((mx, t) => Math.max(mx, Math.abs(t.amount)), 0), cur)}). If the amount column holds an account or reference number, choose the right column under Columns and formats.
              </Notice>
            )}
            <div className="mt-6 grid max-w-2xl grid-cols-1 gap-4 min-[420px]:grid-cols-2">
              <Field label="Account name">
                <input className={inputCls} value={p.account} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, account: e.target.value } : x)))} />
              </Field>
              {currencyField}
            </div>
            {ofx ? (
              <p className="mt-3 text-xs text-ink-3">{format} files say exactly which field is which, so there are no columns to set.</p>
            ) : (
              <details className="group mt-6 border-y border-rule" open={!r.txns.length || odd.length > 0 || undefined}>
                <summary className="flex min-h-11 items-center justify-between gap-3 text-sm text-ink">
                  <span>
                    Columns and formats
                    <span className="ml-2 text-xs text-ink-3">{r.txns.length ? 'detected for you' : 'needs a look'}</span>
                  </span>
                  <span aria-hidden className="text-ink-3 transition-transform duration-150 group-open:rotate-90">
                    ›
                  </span>
                </summary>
                <div className="grid grid-cols-1 gap-4 pb-5 pt-1 min-[420px]:grid-cols-2 md:grid-cols-4">
                  {colSelect('Date column', 'date')}
                  {colSelect('Description column', 'description')}
                  <Field label="Amounts are in">
                    <select
                      className={selectCls}
                      value={m.amount >= 0 ? 'single' : 'split'}
                      onChange={(e) => {
                        if (e.target.value === 'single') update(i, { amount: m.debit >= 0 ? m.debit : 0, debit: -1, credit: -1 });
                        else update(i, { amount: -1, debit: m.amount >= 0 ? m.amount : 0, credit: m.amount >= 0 ? m.amount : 0 });
                      }}
                    >
                      <option value="single">One signed column</option>
                      <option value="split">Separate debit and credit</option>
                    </select>
                  </Field>
                  {m.amount >= 0 ? (
                    colSelect('Amount column', 'amount')
                  ) : (
                    <>
                      {colSelect('Money out (debit)', 'debit')}
                      {colSelect('Money in (credit)', 'credit')}
                    </>
                  )}
                  <Field label="Date format">
                    <select className={selectCls} value={m.dateFormat} onChange={(e) => update(i, { dateFormat: e.target.value as DateFormat })}>
                      <option value="YMD">2025-03-12</option>
                      <option value="MDY">03/12/2025 (month first)</option>
                      <option value="DMY">12/03/2025 (day first)</option>
                      <option value="TEXT">12 Mar 2025</option>
                    </select>
                  </Field>
                  <Field label="Number format">
                    <select className={selectCls} value={m.decimal} onChange={(e) => update(i, { decimal: e.target.value as '.' | ',' })}>
                      <option value=".">1,234.56</option>
                      <option value=",">1.234,56</option>
                    </select>
                  </Field>
                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-ink-2">Signs</span>
                    <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
                      <input type="checkbox" checked={m.flipSign} onChange={(e) => update(i, { flipSign: e.target.checked })} className="h-4 w-4" />
                      Purchases are positive
                    </label>
                  </div>
                </div>
              </details>
            )}
            {preview.length > 0 && (
              <>
                {/* Wide screens: a table. Dates are spelled out so a swapped day and month is easy to spot. */}
                <div className="mt-6 hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label={`Preview of ${p.name}`}>
                  <table className="w-full text-sm">
                    <caption className="sr-only">First rows of {p.name} as they will be imported</caption>
                    <thead>
                      <tr className="border-b border-rule text-left text-xs text-ink-3">
                        <th scope="col" className="w-36 py-2 pr-4 font-normal">Date</th>
                        <th scope="col" className="py-2 pr-4 font-normal">Description</th>
                        <th scope="col" className="py-2 text-right font-normal">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((t, k) => (
                        <tr key={k} className="border-b border-rule">
                          <td className="num whitespace-nowrap py-2.5 pr-4 text-xs text-ink-3">{dateLabel(t.date)}</td>
                          <td className="max-w-[26rem] truncate py-2.5 pr-4 text-ink">{t.description}</td>
                          <td className="num whitespace-nowrap py-2.5 text-right text-[0.8125rem]">{fmt(t)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Phones: one stacked row each, so the amount is always on screen. */}
                <ul className="mt-6 border-t border-rule md:hidden" aria-label={`Preview of ${p.name}`}>
                  {preview.map((t, k) => (
                    <li key={k} className="border-b border-rule py-2.5 text-sm">
                      <span className="block truncate text-ink">{t.description}</span>
                      <span className="mt-0.5 flex justify-between gap-3">
                        <span className="num text-xs text-ink-3">{dateLabel(t.date)}</span>
                        <span className="num text-[0.8125rem] text-ink">{fmt(t)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {r.txns.length > 0 && (
              <p className="mt-3 text-xs text-ink-3">
                {oneCurrency ? (
                  <>
                    This file has <span className="num text-ink">{moneyIn(inflow, oneCurrency)}</span> coming in and <span className="num text-ink">{moneyIn(outflow, oneCurrency)}</span> going out.
                  </>
                ) : (
                  `This file has amounts in ${inFile.join(', ')}, each kept in its own currency.`
                )}
                {!ofx && ' If purchases show up as money coming in, tick Purchases are positive under Columns and formats.'}
              </p>
            )}
            {r.txns.length > 0 && unrated.length > 0 && (
              <Notice tone="info" className="mt-4">
                Amounts in {unrated.join(' and ')} are kept as they are. Your display currency is {displayCurrency}, so until you add {unrated.length === 1 ? 'a rate' : 'rates'} in Data and settings, these transactions are stored but left out of totals, charts and alerts.
              </Notice>
            )}
          </section>
        );
      })}
      {tooBig && (
        <Notice tone="warn" className="mt-8">
          After this import there would be up to {after.toLocaleString()} transactions, while this browser&apos;s storage holds about {Math.floor(capacity).toLocaleString()}. You can still import and look around, but the result may not survive a reload. Importing a shorter period, or fewer accounts, keeps everything saved.
        </Notice>
      )}
      <div role="alert" className="mt-4 empty:hidden">
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
      <div className="sticky bottom-0 z-20 -mx-4 mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-rule bg-bg px-4 py-3 sm:-mx-8 sm:py-4 sm:px-8 lg:-mx-10 xl:-mx-14 lg:px-10 xl:px-14">
        <p className={`flex items-center gap-2 text-sm text-ink-2 ${total ? 'max-sm:hidden' : ''}`}>
          <Lock size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />
          {total
            ? `${plural(total, 'transaction')} ready. Rows you imported before will be skipped.${replacesDemo ? ' The sample data will be removed.' : ''}`
            : items.length
              ? 'Nothing to import yet: fix the column settings above so the preview shows transactions, or remove the file.'
              : 'All files were removed from this import.'}
        </p>
        <div className="flex items-center gap-6 max-sm:w-full max-sm:justify-between">
          <TextButton onClick={onCancel} disabled={!!busy} className="text-ink-2">
            Cancel
          </TextButton>
          <Button variant="primary" disabled={!total || !!busy} onClick={() => onImport(items.map((p, i) => ({ raw: results[i].txns, account: p.account, currency: currencyOf(p), assumed: !p.currency && !p.file.currency })))}>
            {busy ? <LoaderCircle size={16} strokeWidth={1.5} className="animate-spin" aria-hidden /> : null}
            {busy ? 'Importing…' : `Import ${plural(total, 'transaction')}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
