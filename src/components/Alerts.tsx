import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Info, OctagonAlert, TriangleAlert } from 'lucide-react';
import { ANOMALY_LABELS, type Anomaly } from '../core/anomalies';
import { dateLabel, withDisplayName } from '../lib/format';
import { EmptyState, SectionHead, TextButton } from './ui';

const SEVERITY = {
  high: { label: 'High', icon: OctagonAlert, cls: 'text-bad' },
  medium: { label: 'Medium', icon: TriangleAlert, cls: 'text-warn' },
  low: { label: 'Low', icon: Info, cls: 'text-ink-3' },
} as const;

const plural = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

export function Alerts({
  anomalies,
  dismissed,
  openCount,
  onDismiss,
  onRestore,
}: {
  anomalies: Anomaly[];
  dismissed: string[];
  /** Open medium and high alerts, the same number as the nav count and the Overview rail. */
  openCount: number;
  onDismiss: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  const [showDismissed, setShowDismissed] = useState(false);
  const gone = new Set(dismissed);
  const open = anomalies.filter((a) => !gone.has(a.id));
  const list = showDismissed ? anomalies : open;
  const main = list.filter((a) => a.severity !== 'low');
  const quiet = list.filter((a) => a.severity === 'low');
  const listRef = useRef<HTMLDivElement>(null);
  const refocus = useRef<number | null>(null);
  const [said, setSaid] = useState('');

  // A dismissed alert disappears, so move focus to the action that takes its place instead of losing it to the page.
  useEffect(() => {
    const i = refocus.current;
    if (i == null) return;
    refocus.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>('[data-alert-action]');
    const target = buttons?.length ? buttons[Math.min(i, buttons.length - 1)] : document.querySelector<HTMLElement>('main h1');
    target?.focus();
  }, [list.length, dismissed.length]);

  const act = (a: Anomaly, index: number, restore: boolean) => {
    refocus.current = index;
    if (restore) onRestore(a.id);
    else onDismiss(a.id);
    // Spoken counts match the nav: low-severity notes are counted separately.
    const step = restore ? 1 : -1;
    const lowOpen = open.filter((x) => x.severity === 'low').length;
    const left = openCount + (a.severity === 'low' ? 0 : step);
    const lowLeft = lowOpen + (a.severity === 'low' ? step : 0);
    setSaid(`${restore ? 'Alert brought back' : 'Alert dismissed'}. ${plural(left, 'open alert')} left${lowLeft ? `, plus ${plural(lowLeft, 'quiet note')}` : ''}.`);
  };

  let index = 0;
  const row = (a: Anomaly) => {
    const i = index++;
    const S = SEVERITY[a.severity];
    const Icon = a.kind === 'price-increase' ? ArrowUpRight : S.icon;
    const isGone = gone.has(a.id);
    return (
      <li key={a.id} className={`grid grid-cols-[1rem_minmax(0,1fr)] gap-x-4 border-t border-rule py-5 sm:grid-cols-[1rem_minmax(0,1fr)_auto] ${isGone ? 'opacity-60' : ''}`}>
        <Icon size={16} strokeWidth={1.5} className={`mt-0.5 ${a.kind === 'price-increase' ? 'text-rose-ink' : S.cls}`} aria-hidden />
        <div className="min-w-0">
          <h3 id={`alert-title-${a.id}`} className="text-sm font-medium text-ink">
            {withDisplayName(a.title, a.merchant)}
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">{withDisplayName(a.detail, a.merchant)}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
            {ANOMALY_LABELS[a.kind]}
            <span aria-hidden>·</span>
            <span className={a.severity === 'low' ? '' : S.cls}>
              {S.label}
              <span className="sr-only"> severity</span>
            </span>
            <span aria-hidden>·</span>
            <span className="num">{dateLabel(a.date)}</span>
            {isGone && (
              <>
                <span aria-hidden>·</span> Dismissed
              </>
            )}
          </p>
        </div>
        <div className="col-start-2 mt-3 sm:col-start-3 sm:mt-0">
          <TextButton data-alert-action onClick={() => act(a, i, isGone)} aria-describedby={`alert-title-${a.id}`} className="text-ink-2">
            {isGone ? 'Bring back' : 'This is fine'}
          </TextButton>
        </div>
      </li>
    );
  };

  return (
    <div ref={listRef}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <p className="max-w-2xl text-sm text-ink-2">Charges that fall outside your usual pattern. Each one says why it was raised, so you can check it against your bank and set it aside if it is fine.</p>
        {dismissed.length > 0 && (
          <TextButton onClick={() => setShowDismissed(!showDismissed)} aria-pressed={showDismissed} className="text-ink-2">
            {showDismissed ? 'Hide' : 'Show'} {plural(dismissed.length, 'dismissed alert')}
          </TextButton>
        )}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>

      {list.length === 0 ? (
        <div className="mt-10">
          <EmptyState title="Nothing unusual right now.">No possible duplicates, fees, price increases or out-of-pattern charges were found{dismissed.length ? ' apart from the ones you set aside' : ''}.</EmptyState>
        </div>
      ) : (
        <>
          {main.length > 0 && (
            <section aria-labelledby="alerts-main" className="mt-10">
              <SectionHead id="alerts-main" title="Worth a look">
                <span>{plural(main.length, 'alert')}</span>
              </SectionHead>
              <ul className="mt-3 border-b border-rule">{main.map(row)}</ul>
            </section>
          )}
          {quiet.length > 0 && (
            <section aria-labelledby="alerts-quiet" className="mt-12">
              <SectionHead id="alerts-quiet" title="Quiet notes">
                <span>Small fees and first charges that are probably fine</span>
              </SectionHead>
              <ul className="mt-3 border-b border-rule">{quiet.map(row)}</ul>
            </section>
          )}
        </>
      )}
      <p className="mt-8 max-w-2xl text-xs text-ink-3">
        Measured on 200 generated households with known answers, these rules caught 97% of planted problems and raised about one false alarm for every two years of history. Real statements are messier, so treat each alert as a question rather than a verdict.
      </p>
    </div>
  );
}
