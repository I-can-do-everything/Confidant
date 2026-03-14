import { useMemo, useRef, useState } from 'react';
import { FileUp, Lock, Sparkles, X } from 'lucide-react';
import { analyzeFile, extractTransactions, type ColumnMapping, type DateFormat, type ParsedFile, type RawTxn } from '../core/csv';
import { dayISO } from '../core/types';
import { signedMoney } from '../lib/format';
import { Button, Card, Field, inputCls } from './ui';

interface Pending {
  name: string;
  file: ParsedFile;
  mapping: ColumnMapping;
  account: string;
}

export function DropZone({ onFiles, compact = false }: { onFiles: (files: File[]) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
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
        onFiles([...e.dataTransfer.files]);
      }}
      onClick={() => input.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-center transition ${
        over ? 'border-s1 bg-s1/10' : 'border-line hover:border-ink-3'
      } ${compact ? 'px-4 py-6' : 'px-6 py-12'}`}
    >
      <FileUp size={compact ? 22 : 30} className="text-s1" />
      <div className="text-sm font-medium text-ink">Drop bank or card exports (CSV, OFX or QFX) here, or click to choose</div>
      <div className="text-xs text-ink-2">Any bank, any layout: signed amounts, debit/credit columns, EU formats. Files are read in your browser.</div>
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,.ofx,.qfx,text/csv"
        multiple
        className="hidden"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function useFileReader(onReady: (p: Pending[], errors: string[]) => void) {
  return async (files: File[]) => {
    const pending: Pending[] = [];
    const errors: string[] = [];
    for (const f of files) {
      try {
        const text = await f.text();
        const file = analyzeFile(text);
        pending.push({ name: f.name, file, mapping: file.mapping, account: f.name.replace(/\.(csv|tsv|txt|ofx|qfx)$/i, '') });
      } catch (e) {
        errors.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    onReady(pending, errors);
  };
}

export type { Pending };

export function ImportReview({ pending, onCancel, onImport }: { pending: Pending[]; onCancel: () => void; onImport: (batches: { raw: RawTxn[]; account: string }[]) => void }) {
  const [items, setItems] = useState(pending);
  const results = useMemo(() => items.map((p) => extractTransactions(p.file.rows, p.mapping)), [items]);
  const total = results.reduce((s, r) => s + r.txns.length, 0);
  const update = (i: number, patch: Partial<ColumnMapping>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, mapping: { ...x.mapping, ...patch } } : x)));

  return (
    <div className="space-y-4">
      {items.map((p, i) => {
        const r = results[i];
        const m = p.mapping;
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
        const inflow = r.txns.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
        const outflow = r.txns.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
        return (
          <Card
            key={p.name + i}
            title={p.name}
            subtitle={`${r.txns.length} transactions${r.skipped ? `, ${r.skipped} rows skipped (no date or amount)` : ''}${r.txns.length ? ` · ${dayISO(r.txns[0].date)} to ${dayISO(r.txns[r.txns.length - 1].date)}` : ''}`}
            right={
              <button aria-label="Remove file" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="text-ink-3 hover:text-ink">
                <X size={16} />
              </button>
            }
          >
            {p.file.notes.length > 0 && (
              <ul className="mb-3 space-y-1 rounded-lg border border-s1/30 bg-s1/5 p-2.5 text-xs text-ink-2">
                {p.file.notes.map((n) => (
                  <li key={n} className="flex gap-1.5">
                    <Sparkles size={12} className="mt-0.5 shrink-0 text-s1" />
                    {n}
                  </li>
                ))}
              </ul>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
              <Field label="Account name">
                <input className={inputCls} value={p.account} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, account: e.target.value } : x)))} />
              </Field>
              {colSelect('Date', 'date')}
              {colSelect('Description', 'description')}
              <Field label="Amount style">
                <select
                  className={inputCls}
                  value={m.amount >= 0 ? 'single' : 'split'}
                  onChange={(e) => {
                    if (e.target.value === 'single') update(i, { amount: m.debit >= 0 ? m.debit : 0, debit: -1, credit: -1 });
                    else update(i, { amount: -1, debit: m.amount >= 0 ? m.amount : 0, credit: m.amount >= 0 ? m.amount : 0 });
                  }}
                >
                  <option value="single">One amount column</option>
                  <option value="split">Debit + credit columns</option>
                </select>
              </Field>
              {m.amount >= 0 ? (
                colSelect('Amount', 'amount')
              ) : (
                <>
                  {colSelect('Debit (out)', 'debit')}
                  {colSelect('Credit (in)', 'credit')}
                </>
              )}
              <Field label="Date format">
                <select className={inputCls} value={m.dateFormat} onChange={(e) => update(i, { dateFormat: e.target.value as DateFormat })}>
                  <option value="YMD">YYYY-MM-DD</option>
                  <option value="MDY">MM/DD/YYYY</option>
                  <option value="DMY">DD/MM/YYYY</option>
                  <option value="TEXT">12 Mar 2025</option>
                </select>
              </Field>
              <Field label="Decimal">
                <select className={inputCls} value={m.decimal} onChange={(e) => update(i, { decimal: e.target.value as '.' | ',' })}>
                  <option value=".">1,234.56</option>
                  <option value=",">1.234,56</option>
                </select>
              </Field>
              <Field label="Signs" hint="Turn on when purchases appear as positive numbers (common on credit card exports).">
                <label className="flex h-[34px] items-center gap-2 text-sm text-ink-2">
                  <input type="checkbox" checked={m.flipSign} onChange={(e) => update(i, { flipSign: e.target.checked })} className="accent-[#338ced]" />
                  Flip signs
                </label>
              </Field>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
                    <th className="py-1.5 pr-3 font-medium">Date</th>
                    <th className="py-1.5 pr-3 font-medium">Description</th>
                    <th className="py-1.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {r.txns.slice(0, 6).map((t, k) => (
                    <tr key={k} className="border-b border-line/40 last:border-0">
                      <td className="py-1.5 pr-3 font-mono text-ink-2">{dayISO(t.date)}</td>
                      <td className="max-w-[420px] truncate py-1.5 pr-3">{t.description}</td>
                      <td className="py-1.5 text-right font-mono">{signedMoney(t.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.txns.length > 0 && (
                <p className="mt-2 text-xs text-ink-2">
                  Money in {signedMoney(inflow, false)} · money out {signedMoney(outflow, false)}. If these look backwards, tick <b>Flip signs</b>.
                </p>
              )}
            </div>
          </Card>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs text-ink-2">
          <Lock size={12} /> Parsed locally. Nothing is uploaded.
        </p>
        <div className="flex gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" disabled={!total} onClick={() => onImport(items.map((p, i) => ({ raw: results[i].txns, account: p.account })))}>
            Import {total} transactions
          </Button>
        </div>
      </div>
    </div>
  );
}
