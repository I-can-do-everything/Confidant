import { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, FileKey2, KeyRound, LoaderCircle } from 'lucide-react';
import { BACKUP_EXTENSION, BACKUP_LIMITS, MIN_PASSPHRASE, decryptBackup, encryptBackup, passphraseStrength } from '../core/backup';
import { dayISO } from '../core/types';
import { fromBackup, type LedgerState } from '../lib/store';
import { Button, Choice, Dialog, Field, Notice, inputCls } from './ui';

export type BackupMode = 'save' | 'restore';

const STRENGTH = [
  { label: 'Too short', bar: 'bg-bad' },
  { label: 'Fair', bar: 'bg-warn' },
  { label: 'Good', bar: 'bg-good' },
  { label: 'Strong', bar: 'bg-good' },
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
  const [confirmReplace, setConfirmReplace] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const reasonId = useId();
  // Closing the dialog during a restore abandons it: a result that arrives later is ignored.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // After an error, put focus back in the passphrase field so it can be corrected straight away.
  useEffect(() => {
    if (!error || !passRef.current) return;
    passRef.current.focus();
    passRef.current.select();
  }, [error]);

  const strength = passphraseStrength(pass);
  const mismatch = confirm.length > 0 && confirm !== pass;
  const canSave = pass.length >= MIN_PASSPHRASE && pass === confirm && !busy;
  const canRestore = !!file && pass.length > 0 && (!hasData || confirmReplace);
  const saveReason =
    pass.length < MIN_PASSPHRASE ? `Use a passphrase of at least ${MIN_PASSPHRASE} characters.` : pass !== confirm ? 'Type the same passphrase in both boxes.' : '';
  const restoreReason = !file ? 'Choose a backup file.' : !pass ? 'Enter the passphrase used to create it.' : hasData && !confirmReplace ? 'Confirm that the data in this browser may be replaced.' : '';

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
    setBusy(true);
    setError(null);
    try {
      if (file.size > BACKUP_LIMITS.maxFileBytes) throw new Error(`This file is ${(file.size / 1024 / 1024).toFixed(0)} MB, far larger than a Confidant backup can be, so it was not opened.`);
      const { payload, created } = await decryptBackup(await file.text(), pass);
      const next = fromBackup(payload);
      if (!next) throw new Error('The backup opened, but its contents are not valid Confidant data.');
      if (!alive.current) return;
      onRestore(next, created);
      onClose();
    } catch (e) {
      if (!alive.current) return;
      // Messages written for people pass through; raw engine errors do not.
      const msg = (e as Error).message;
      setError(/^(This|The|Wrong|Use)\b/.test(msg) ? msg : 'This backup could not be read. It may be damaged, or it was not made by Confidant.');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const switchTo = (m: BackupMode) => {
    setMode(m);
    setPass('');
    setConfirm('');
    setError(null);
  };

  const passInput = (value: string, set: (v: string) => void, label: string, auto: string, invalid = false, ref?: React.Ref<HTMLInputElement>) => (
    <Field label={label}>
      <span className="relative block">
        <input
          ref={ref}
          type={show ? 'text' : 'password'}
          autoComplete={auto}
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-invalid={invalid || undefined}
          className={`${inputCls} pr-11 ${invalid ? 'border-bad' : ''}`}
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-sm text-ink-3 hover:text-ink"
          aria-label={show ? 'Hide passphrase' : 'Show passphrase'}
          aria-pressed={show}
        >
          {show ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
        </button>
      </span>
    </Field>
  );

  return (
    <Dialog title="A sealed backup" description="Move your data to another device, or keep a safe copy, without any server involved." onClose={onClose} locked={busy && mode === 'save'}>
      <Choice
        label="Backup action"
        value={mode}
        onChange={switchTo}
        className="-ml-3"
        options={[
          { value: 'save', label: 'Create a backup', disabled: !hasData, title: hasData ? undefined : 'There is no imported data to back up yet' },
          { value: 'restore', label: 'Restore' },
        ]}
      />

      {mode === 'save' ? (
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) void save();
          }}
        >
          <p className="text-sm text-ink-2">
            All {state.txns.length.toLocaleString()} transactions, your corrections and your budgets go into one file, encrypted with AES-256 under a key derived from your passphrase. You can keep that file anywhere, such as a cloud drive, a USB stick or an email to yourself.
          </p>
          {passInput(pass, setPass, 'Passphrase', 'new-password', false, passRef)}
          <div className="flex items-center gap-3">
            <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className={`h-1 rounded-[2px] ${pass && i <= strength ? STRENGTH[strength].bar : 'bg-rule'}`} />
              ))}
            </div>
            <span className="w-32 text-right text-xs text-ink-3" aria-live="polite">
              {pass ? `Strength: ${STRENGTH[strength].label.toLowerCase()}` : `${MIN_PASSPHRASE} characters or more`}
            </span>
          </div>
          {passInput(confirm, setConfirm, 'Repeat the passphrase', 'new-password', mismatch)}
          {mismatch && (
            <p className="text-sm text-bad" role="alert">
              The two passphrases do not match yet.
            </p>
          )}
          <Notice tone="warn">There is no reset. If you forget the passphrase, nobody can open the backup, including the people who wrote this app.</Notice>
          <Button type="submit" variant="primary" disabled={!canSave} className="w-full" aria-describedby={saveReason ? reasonId : undefined}>
            {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <FileKey2 size={15} aria-hidden />}
            {busy ? 'Encrypting…' : 'Download encrypted backup'}
          </Button>
          {saveReason && !busy && (
            <p id={reasonId} className="text-center text-xs text-ink-3">
              {saveReason}
            </p>
          )}
        </form>
      ) : (
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canRestore && !busy) void restore();
          }}
        >
          <div>
            <span className="mb-1.5 block text-xs font-medium text-ink-2">Backup file</span>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="flex min-h-11 w-full items-center gap-3 rounded-sm border border-dashed border-control bg-bg-2 px-3 text-left text-sm text-ink transition-colors duration-150 hover:border-ink-3"
            >
              <FileKey2 size={16} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />
              <span className="truncate">{file ? file.name : `Choose a ${BACKUP_EXTENSION} file`}</span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={`${BACKUP_EXTENSION},application/json,application/octet-stream`}
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(null);
                e.target.value = '';
              }}
            />
          </div>
          {passInput(pass, setPass, 'Passphrase', 'current-password', false, passRef)}
          {hasData && (
            <label className="flex items-start gap-3 text-sm text-ink">
              <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-1 h-4 w-4" />
              Replace the {state.txns.length.toLocaleString()} transactions, corrections and budgets currently in this browser.
            </label>
          )}
          {/* aria-disabled while busy keeps focus on the button instead of dropping it to the page. */}
          <Button type="submit" variant="primary" disabled={!canRestore} aria-disabled={busy || undefined} className={`w-full ${busy ? 'cursor-progress opacity-70' : ''}`} aria-describedby={restoreReason ? reasonId : undefined}>
            {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <KeyRound size={15} aria-hidden />}
            {busy ? 'Decrypting…' : 'Decrypt and restore'}
          </Button>
          {busy && <p className="text-center text-xs text-ink-3">Closing this dialog cancels the restore.</p>}
          {restoreReason && !busy && (
            <p id={reasonId} className="text-center text-xs text-ink-3">
              {restoreReason}
            </p>
          )}
        </form>
      )}
      <div role="alert" className="empty:hidden">
        {error && (
          <Notice tone="bad" className="mt-3">
            {error}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
