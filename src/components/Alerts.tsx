import { useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, Info, Landmark, OctagonAlert, Store, TrendingUp, TriangleAlert, Zap } from 'lucide-react';
import { ANOMALY_LABELS, type Anomaly, type AnomalyKind } from '../core/anomalies';
import { dateLabel } from '../lib/format';
import { Button } from './ui';

const KIND_ICON: Record<AnomalyKind, typeof Info> = {
  outlier: Zap,
  'merchant-spike': TrendingUp,
  duplicate: Copy,
  'new-merchant': Store,
  fee: Landmark,
  'price-increase': TrendingUp,
};

const SEVERITY = {
  high: { label: 'High', icon: OctagonAlert, cls: 'text-bad', edge: 'bg-bad' },
  medium: { label: 'Medium', icon: TriangleAlert, cls: 'text-warn', edge: 'bg-warn' },
  low: { label: 'Low', icon: Info, cls: 'text-ink-2', edge: 'bg-line-strong' },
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
  /** Open medium and high alerts, the same number as the nav badge and the Overview card. */
  openCount: number;
  onDismiss: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  const [showDismissed, setShowDismissed] = useState(false);
  const gone = new Set(dismissed);
  const open = anomalies.filter((a) => !gone.has(a.id));
  const list = showDismissed ? anomalies : open;
  const counts = (['high', 'medium', 'low'] as const).map((s) => [s, open.filter((a) => a.severity === s).length] as const);
  const listRef = useRef<HTMLUListElement>(null);
  const refocus = useRef<number | null>(null);
  const [said, setSaid] = useState('');

  // A dismissed card disappears, so move focus to the card that takes its place instead of losing it to the page.
  useEffect(() => {
    const i = refocus.current;
    if (i == null) return;
    refocus.current = null;
    const items = listRef.current?.children;
    const target = items?.length ? items[Math.min(i, items.length - 1)].querySelector<HTMLElement>('button') : document.querySelector<HTMLElement>('main h1');
    target?.focus();
  }, [list.length, dismissed.length]);

  const act = (a: Anomaly, index: number, restore: boolean) => {
    refocus.current = index;
    if (restore) onRestore(a.id);
    else onDismiss(a.id);
    // Spoken counts match the badge: low-severity notes are counted separately.
    const step = restore ? 1 : -1;
    const lowOpen = open.filter((x) => x.severity === 'low').length;
    const left = openCount + (a.severity === 'low' ? 0 : step);
    const lowLeft = lowOpen + (a.severity === 'low' ? step : 0);
    setSaid(`${restore ? 'Alert brought back' : 'Alert dismissed'}. ${plural(left, 'open alert')} left${lowLeft ? `, plus ${plural(lowLeft, 'low-priority note')}` : ''}.`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
          <span className="sr-only">Open alerts by severity:</span>
          {counts.map(([s, n]) => {
            const S = SEVERITY[s];
            return (
              <span key={s} className="inline-flex items-center gap-1.5">
                <S.icon size={15} className={S.cls} aria-hidden />
                <span className="num font-medium text-ink">{n}</span> {S.label.toLowerCase()}
              </span>
            );
          })}
        </p>
        {dismissed.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setShowDismissed(!showDismissed)} aria-pressed={showDismissed}>
            {showDismissed ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
            {showDismissed ? 'Hide' : 'Show'} {dismissed.length} dismissed
          </Button>
        )}
      </div>

      {list.length === 0 && (
        <div className="rounded-lg border border-line bg-surface px-5 py-12 text-center">
          <p className="font-medium text-ink">Nothing unusual right now.</p>
          <p className="mt-1 text-sm text-ink-2">No possible duplicate charges, fees, price increases or out-of-pattern spending were found{dismissed.length ? ' apart from the ones you dismissed' : ''}.</p>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>

      <ul ref={listRef} className="grid gap-3 lg:grid-cols-2">
        {list.map((a, index) => {
          const S = SEVERITY[a.severity];
          const K = KIND_ICON[a.kind];
          const isGone = gone.has(a.id);
          return (
            <li key={a.id} className={`relative overflow-hidden rounded-lg border border-line bg-surface p-4 pl-5 ${isGone ? 'opacity-60' : ''}`}>
              <span className={`absolute inset-y-0 left-0 w-1 ${S.edge}`} aria-hidden />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                <span className="inline-flex items-center gap-2 text-ink-2">
                  <K size={14} aria-hidden />
                  {ANOMALY_LABELS[a.kind]}
                  <span aria-hidden>·</span>
                  <span className={`inline-flex items-center gap-1 font-medium ${S.cls}`}>
                    <S.icon size={13} aria-hidden /> {S.label}
                    <span className="sr-only"> severity</span>
                  </span>
                </span>
                <span className="tabular text-ink-2">{dateLabel(a.date)}</span>
              </div>
              <h2 id={`alert-title-${index}`} className="mt-2 text-base">
                {a.title}
              </h2>
              <p className="mt-1 text-sm text-ink-2">{a.detail}</p>
              <div className="mt-3 flex justify-end">
                {isGone ? (
                  <Button size="sm" variant="ghost" onClick={() => act(a, index, true)} aria-describedby={`alert-title-${index}`}>
                    Bring back
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => act(a, index, false)} aria-describedby={`alert-title-${index}`}>
                    This is fine, dismiss
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
