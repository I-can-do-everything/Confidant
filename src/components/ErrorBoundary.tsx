import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { OctagonAlert } from 'lucide-react';
import { BACKUP_EXTENSION, MIN_PASSPHRASE, encryptBackup } from '../core/backup';
import { Button, Field, buttonCls, inputCls } from './ui';

const KEY = 'confidant:v1';

/**
 * Last line of defence: if any view throws while rendering, show what happened and the ways out
 * (keep a copy of the data, delete it, reload) instead of an empty page.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Confidant stopped while drawing the page', error, info.componentStack);
  }

  render() {
    return this.state.error ? <Recovery error={this.state.error} /> : this.props.children;
  }
}

function Recovery({ error }: { error: Error }) {
  const [pass, setPass] = useState('');
  const [status, setStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    /* storage blocked */
  }

  const backup = async () => {
    try {
      const text = await encryptBackup(JSON.parse(stored ?? 'null'), pass);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      a.download = `confidant-backup-recovered${BACKUP_EXTENSION}`;
      a.click();
      setStatus('The encrypted backup has been downloaded. You can restore it after deleting the data here.');
    } catch (e) {
      setStatus(`The backup could not be made: ${(e as Error).message}`);
    }
  };

  return (
    <main id="main" className="mx-auto max-w-2xl px-6 py-16">
      <OctagonAlert size={20} strokeWidth={1.5} className="text-bad" aria-hidden />
      <h1 className="serif mt-4 text-sub font-normal tracking-[-0.01em] text-ink">Confidant stopped while drawing this page</h1>
      <p className="mt-3 text-sm text-ink-2">
        Something in the data stored in this browser, or a bug in Confidant, stopped the page from rendering. Nothing has been sent anywhere. Reloading often helps; if the same view fails again, keep a copy of your data, delete it here and restore the copy.
      </p>
      <p className="num mt-4 rounded-sm bg-bg-2 px-4 py-3 text-xs text-ink-2">{error.message || String(error)}</p>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload the page
        </Button>
        <a className={buttonCls('quiet')} href="/app/#dashboard" onClick={() => window.setTimeout(() => window.location.reload(), 0)}>
          Go back to the overview
        </a>
      </div>

      {stored && (
        <section className="mt-12 space-y-6 border-t border-rule pt-8" aria-labelledby="recover-title">
          <h2 id="recover-title" className="text-sm font-semibold text-ink">
            Keep a copy, then start clean
          </h2>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void backup();
            }}
          >
            <Field label="Passphrase for an encrypted backup" description={`At least ${MIN_PASSPHRASE} characters. There is no way to recover it if you forget it.`}>
              <input type="password" autoComplete="new-password" className={inputCls} value={pass} onChange={(e) => setPass(e.target.value)} />
            </Field>
            <Button type="submit" disabled={pass.length < MIN_PASSPHRASE}>
              Download an encrypted backup
            </Button>
          </form>
          <div>
            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink">Delete all Confidant data in this browser?</span>
                <Button
                  variant="danger"
                  onClick={() => {
                    try {
                      localStorage.removeItem(KEY);
                    } catch {
                      /* nothing to delete */
                    }
                    window.location.reload();
                  }}
                >
                  Yes, delete it
                </Button>
                <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </Button>
              </div>
            ) : (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete the data stored in this browser
              </Button>
            )}
          </div>
        </section>
      )}
      <p role="status" aria-live="polite" className="mt-4 text-sm text-ink-2">
        {status}
      </p>
    </main>
  );
}
