import { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Info, LoaderCircle, Lock, X } from 'lucide-react';
import { analyzeFile, extractTransactions, type ColumnMapping, type DateFormat, type ParsedFile, type RawTxn } from '../core/csv';
import { rate, type FxTable } from '../core/currency';
import { isStructured } from '../core/formats';
import { median } from '../core/types';
import { CURRENCIES, dateLabel, moneyIn, signedMoneyIn } from '../lib/format';
import { Button, Card, Field, IconButton, Notice, inputCls } from './ui';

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
      className={`relative flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed cursor-pointer px-5 py-10 text-center transition-colors duration-150 ${
        over ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface hover:border-accent'
      }`}
    >
      {busy ? (
        <LoaderCircle size={28} className="animate-spin text-accent" aria-hidden />
      ) : (
        <FileUp size={28} className="text-accent" aria-hidden />
      )}
      <div aria-live="polite" className="text-base font-medium text-ink">
        {busy ? `Reading ${reading} file${reading === 1 ? '' : 's'}…` : 'Drop statement files here'}
      </div>
      <p className="max-w-md text-sm text-ink-2">
        CSV exports from any bank or card provider work, including files with separate debit and credit columns or European number formats, and so do OFX, QFX, CAMT.053 XML, MT940 and QIF files. Files are read in this browser and never uploaded.
      </p>
      <Button variant="primary" onClick={() => input.current?.click()} disabled={busy}>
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

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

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
    <div className="space-y-5">
      <Notice>
        Check that the preview rows look right for each file. If dates or amounts are wrong, change the matching column or format and the preview updates straight away. Nothing is saved until you choose Import.
      </Notice>
      {items.map((p, i) => {
        const r = results[i];
        const m = p.mapping;
        const ofx = isStructured(p.file.delimiter);
        const format = FORMAT_NAME[p.file.delimiter] ?? 'This';
        const cols = p.file.headers.map((h, j) => ({ j, h }));
        const colSelect = (label: string, k: 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'type', optional = false) => (
          <Field label={label}>
            <select className={inputCls} value={m[k]} onChange={(e) => update(i, { [k]: Number(e.target.value) })}>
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
            <select className={inputCls} value={cur} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, currency: e.target.value } : x)))}>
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
          <Card
            key={p.name + i}
            inlineActions
            title={<span className="break-all">{p.name}</span>}
            description={
              r.txns.length
                ? `${plural(r.txns.length, 'transaction')} ${r.txns[0].date === r.txns[r.txns.length - 1].date ? `on ${dateLabel(r.txns[0].date)}` : `from ${dateLabel(r.txns[0].date)} to ${dateLabel(r.txns[r.txns.length - 1].date)}`}.${r.skipped ? ` ${plural(r.skipped, 'row was', 'rows were')} skipped because ${r.skipped === 1 ? 'it had' : 'they had'} no readable date or amount.` : ''}`
                : ofx
                  ? `This ${format} file has no readable transactions. Try downloading it again, or export a CSV from your bank instead.`
                  : 'No transactions found with the current settings. Check the date and amount columns below.'
            }
            actions={
              <IconButton label={`Remove ${p.name} from this import`} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}>
                <X size={16} aria-hidden />
              </IconButton>
            }
          >
            {p.file.notes.length > 0 && (
              <div className="mb-4 rounded-md border border-line bg-surface-2 p-3 text-sm text-ink-2">
                <p className="mb-1 flex items-center gap-1.5 font-medium text-ink">
                  <Info size={14} className="text-accent" aria-hidden /> What Confidant detected
                </p>
                <div className="space-y-1">
                  {p.file.notes.map((n) => (
                    <p key={n}>{n}</p>
                  ))}
                </div>
              </div>
            )}
            {odd.length > 0 && (
              <Notice tone="warn" className="mb-4">
                {odd.length === 1 ? 'One amount looks' : `${odd.length.toLocaleString()} amounts look`} far too large for a bank statement (the largest is {moneyIn(odd.reduce((mx, t) => Math.max(mx, Math.abs(t.amount)), 0), cur)}). If the amount column holds an account or reference number, choose the right column below.
              </Notice>
            )}
            {ofx ? (
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-4">
                <Field label="Account name">
                  <input className={inputCls} value={p.account} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, account: e.target.value } : x)))} />
                </Field>
                {currencyField}
                <p className="self-end pb-2 text-sm text-ink-2 min-[420px]:col-span-2 md:col-span-2">{format} files say exactly which field is which, so there are no columns to set.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-4">
                <Field label="Account name">
                  <input className={inputCls} value={p.account} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, account: e.target.value } : x)))} />
                </Field>
                {currencyField}
                {colSelect('Date column', 'date')}
                {colSelect('Description column', 'description')}
                <Field label="Amounts are in">
                  <select
                    className={inputCls}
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
                  <select className={inputCls} value={m.dateFormat} onChange={(e) => update(i, { dateFormat: e.target.value as DateFormat })}>
                    <option value="YMD">2025-03-12</option>
                    <option value="MDY">03/12/2025 (month first)</option>
                    <option value="DMY">12/03/2025 (day first)</option>
                    <option value="TEXT">12 Mar 2025</option>
                  </select>
                </Field>
                <Field label="Number format">
                  <select className={inputCls} value={m.decimal} onChange={(e) => update(i, { decimal: e.target.value as '.' | ',' })}>
                    <option value=".">1,234.56</option>
                    <option value=",">1.234,56</option>
                  </select>
                </Field>
                <div>
                  <span className="mb-1 flex items-center gap-1 text-sm font-medium text-ink-2">Signs</span>
                  <label className="flex min-h-9 items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={m.flipSign} onChange={(e) => update(i, { flipSign: e.target.checked })} className="h-4 w-4" />
                    Purchases are positive
                  </label>
                </div>
              </div>
            )}
            {preview.length > 0 && (
              <>
                {/* Wide screens: a table. Dates are spelled out so a swapped day and month is easy to spot. */}
                <div className="mt-4 hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label={`Preview of ${p.name}`}>
                  <table className="w-full text-sm">
                    <caption className="sr-only">First rows of {p.name} as they will be imported</caption>
                    <thead>
                      <tr className="border-b border-line text-left text-ink-2">
                        <th scope="col" className="py-2 pr-3 font-medium">Date</th>
                        <th scope="col" className="py-2 pr-3 font-medium">Description</th>
                        <th scope="col" className="py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((t, k) => (
                        <tr key={k} className="border-b border-line last:border-0">
                          <td className="tabular whitespace-nowrap py-2 pr-3 text-ink-2">{dateLabel(t.date)}</td>
                          <td className="max-w-[26rem] truncate py-2 pr-3">{t.description}</td>
                          <td className="num whitespace-nowrap py-2 text-right">{fmt(t)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Phones: one stacked row each, so the amount is always on screen. */}
                <ul className="mt-4 divide-y divide-line border-t border-line md:hidden" aria-label={`Preview of ${p.name}`}>
                  {preview.map((t, k) => (
                    <li key={k} className="py-2 text-sm">
                      <span className="block truncate text-ink">{t.description}</span>
                      <span className="mt-0.5 flex justify-between gap-3">
                        <span className="tabular text-ink-2">{dateLabel(t.date)}</span>
                        <span className="num text-ink">{fmt(t)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {r.txns.length > 0 && (
              <p className="mt-3 text-sm text-ink-2">
                {oneCurrency ? (
                  <>
                    This file has <span className="num text-ink">{moneyIn(inflow, oneCurrency)}</span> coming in and <span className="num text-ink">{moneyIn(outflow, oneCurrency)}</span> going out.
                  </>
                ) : (
                  `This file has amounts in ${inFile.join(', ')}, each kept in its own currency.`
                )}
                {!ofx && ' If purchases show up as money coming in, tick Purchases are positive.'}
              </p>
            )}
            {r.txns.length > 0 && unrated.length > 0 && (
              <Notice tone="info" className="mt-3">
                Amounts in {unrated.join(' and ')} are kept as they are. Your display currency is {displayCurrency}, so until you add {unrated.length === 1 ? 'a rate' : 'rates'} in Data and settings, these transactions are stored but left out of totals, charts and alerts.
              </Notice>
            )}
          </Card>
        );
      })}
      {tooBig && (
        <Notice tone="warn">
          After this import there would be up to {after.toLocaleString()} transactions, while this browser&apos;s storage holds about {Math.floor(capacity).toLocaleString()}. You can still import and look around, but the result may not survive a reload. Importing a shorter period, or fewer accounts, keeps everything saved.
        </Notice>
      )}
      <div role="alert" className="empty:hidden">
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-bg px-4 py-3 sm:-mx-6 sm:px-6">
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          <Lock size={14} className="shrink-0" aria-hidden />
          {total
            ? `${plural(total, 'transaction')} ready. Rows you imported before will be skipped.${replacesDemo ? ' The sample data will be removed.' : ''}`
            : items.length
              ? 'Nothing to import yet: fix the column settings above so the preview shows transactions, or remove the file.'
              : 'All files were removed from this import.'}
        </p>
        <div className="flex gap-2">
          <Button onClick={onCancel} disabled={!!busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!total || !!busy} onClick={() => onImport(items.map((p, i) => ({ raw: results[i].txns, account: p.account, currency: currencyOf(p), assumed: !p.currency && !p.file.currency })))}>
            {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : null}
            {busy ? 'Importing…' : `Import ${plural(total, 'transaction')}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
