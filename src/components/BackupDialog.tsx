import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, FileKey2, KeyRound, LoaderCircle, X } from 'lucide-react';
import { BACKUP_EXTENSION, MIN_PASSPHRASE, decryptBackup, encryptBackup, passphraseStrength } from '../core/backup';
import { dayISO } from '../core/types';
import { fromBackup, type LedgerState } from '../lib/store';
import { Button, Field, inputCls } from './ui';

export type BackupMode = 'save' | 'restore';

const STRENGTH = [
  { label: 'Too short', color: '#dc3c3d' },
  { label: 'Fair', color: '#d28e05' },
  { label: 'Good', color: '#00a888' },
  { label: 'Strong', color: '#0aac23' },
];

export function BackupDialog({
  mode: initial,
  state,
  onClose,
  onRestore,
}: {
  mode: BackupMode;
  state: LedgerState;
  onClose: () => void;
  onRestore: (s: LedgerState, created: string) => void;
}) {
  const hasData = state.txns.length > 0 && !state.demo;
  const [mode, setMode] = useState<BackupMode>(hasData ? initial : 'restore');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const strength = passphraseStrength(pass);
  const canSave = pass.length >= MIN_PASSPHRASE && pass === confirm && !busy;
  const canRestore = !!file && pass.length > 0 && !busy;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const text = await encryptBackup({ ...state, demo: false }, pass);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      a.download = `confidant-backup-${dayISO(Math.floor(Date.now() / 86_400_000))}${BACKUP_EXTENSION}`;
      a.click();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!file) return;
    if (hasData && !window.confirm('Restoring replaces the transactions, corrections and budgets in this browser. Continue?')) return;
    setBusy(true);
    setError(null);
    try {
      const { payload, created } = await decryptBackup(await file.text(), pass);
      const next = fromBackup(payload);
      if (!next) throw new Error('The backup opened, but its contents are not valid Confidant data.');
      onRestore(next, created);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (m: BackupMode) => {
    setMode(m);
    setPass('');
    setConfirm('');
    setError(null);
  };

  const passInput = (value: string, set: (v: string) => void, label: string, auto: string) => (
    <Field label={label}>
      <div className="relative">
        <input type={show ? 'text' : 'password'} autoComplete={auto} value={value} onChange={(e) => set(e.target.value)} className={`${inputCls} pr-9`} />
        <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink" aria-label={show ? 'Hide passphrase' : 'Show passphrase'}>
          {show ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
    </Field>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="backup-title" className="w-full max-w-md rounded-2xl border border-line bg-panel p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="rounded-lg bg-s3/15 p-2 text-s3">
              <KeyRound size={16} />
            </span>
            <div>
              <h2 id="backup-title" className="font-medium text-ink">
                Encrypted backup
              </h2>
              <p className="text-xs text-ink-2">Move your data to another device, privately.</p>
            </div>
          </div>
          <button onClick={onClose} disabled={busy} className="text-ink-3 hover:text-ink" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 rounded-lg border border-line bg-bg p-0.5 text-sm" role="tablist">
          {(['save', 'restore'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              disabled={m === 'save' && !hasData}
              onClick={() => switchTo(m)}
              className={`rounded-md py-1.5 transition disabled:opacity-40 ${mode === m ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:text-ink'}`}
            >
              {m === 'save' ? 'Create backup' : 'Restore'}
            </button>
          ))}
        </div>

        {mode === 'save' ? (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-ink-2">
              Saves all {state.txns.length.toLocaleString()} transactions, your corrections and budgets in one file, encrypted with AES-256 using a key derived from your passphrase. Keep the file anywhere: cloud drive, USB stick, email to yourself.
            </p>
            {passInput(pass, setPass, 'Passphrase', 'new-password')}
            <div className="flex items-center gap-2">
              <div className="grid flex-1 grid-cols-4 gap-1">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-1 rounded-full" style={{ background: pass && i <= strength ? STRENGTH[strength].color : '#2c2c2c' }} />
                ))}
              </div>
              <span className="w-16 text-right text-[11px] text-ink-2">{pass ? STRENGTH[strength].label : `${MIN_PASSPHRASE}+ chars`}</span>
            </div>
            {passInput(confirm, setConfirm, 'Repeat passphrase', 'new-password')}
            {confirm && confirm !== pass && <p className="text-xs text-[#eb6263]">The passphrases don't match.</p>}
            <p className="rounded-lg border border-s4/30 bg-s4/5 p-2.5 text-xs text-ink-2">
              There is no reset. If you forget the passphrase, nobody can open the backup, including the people who wrote this app.
            </p>
            <Button variant="primary" onClick={save} disabled={!canSave} className="w-full">
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <FileKey2 size={14} />} Download encrypted backup
            </Button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <button onClick={() => fileInput.current?.click()} className="flex w-full items-center gap-2 rounded-lg border border-dashed border-line px-3 py-3 text-left text-sm text-ink-2 hover:border-ink-3 hover:text-ink">
              <FileKey2 size={16} className="shrink-0 text-s3" />
              <span className="truncate">{file ? file.name : `Choose a ${BACKUP_EXTENSION} backup file`}</span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={`${BACKUP_EXTENSION},application/json,application/octet-stream`}
              className="hidden"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(null);
                e.target.value = '';
              }}
            />
            {passInput(pass, setPass, 'Passphrase', 'current-password')}
            {hasData && <p className="text-xs text-ink-2">Restoring replaces what is stored in this browser now.</p>}
            <Button variant="primary" onClick={restore} disabled={!canRestore} className="w-full">
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <KeyRound size={14} />} Decrypt and restore
            </Button>
          </div>
        )}
        {error && <p className="mt-3 text-xs text-[#eb6263]">{error}</p>}
      </div>
    </div>
  );
}
