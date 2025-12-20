import { useState } from 'react';
import { AlertOctagon, AlertTriangle, Copy, Eye, EyeOff, Info, Landmark, Store, TrendingUp, Zap } from 'lucide-react';
import { ANOMALY_LABELS, type Anomaly, type AnomalyKind } from '../core/anomalies';
import { dateLabel } from '../lib/format';
import { Card } from './ui';

const KIND_ICON: Record<AnomalyKind, typeof Info> = {
  outlier: Zap,
  'merchant-spike': TrendingUp,
  duplicate: Copy,
  'new-merchant': Store,
  fee: Landmark,
  'price-increase': TrendingUp,
};

const SEVERITY = {
  high: { label: 'High', icon: AlertOctagon, cls: 'text-[#eb6263]', border: 'border-l-[#dc3c3d]' },
  medium: { label: 'Medium', icon: AlertTriangle, cls: 'text-[#e8a93a]', border: 'border-l-[#d28e05]' },
  low: { label: 'Low', icon: Info, cls: 'text-ink-2', border: 'border-l-line' },
} as const;

export function Alerts({ anomalies, dismissed, onDismiss, onRestore }: { anomalies: Anomaly[]; dismissed: string[]; onDismiss: (id: string) => void; onRestore: (id: string) => void }) {
  const [showDismissed, setShowDismissed] = useState(false);
  const gone = new Set(dismissed);
  const open = anomalies.filter((a) => !gone.has(a.id));
  const list = showDismissed ? anomalies : open;
  const counts = (['high', 'medium', 'low'] as const).map((s) => [s, open.filter((a) => a.severity === s).length] as const);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-4 text-sm">
          {counts.map(([s, n]) => {
            const S = SEVERITY[s];
            return (
              <span key={s} className="inline-flex items-center gap-1.5 text-ink-2">
                <S.icon size={15} className={S.cls} />
                <b className="font-mono text-ink">{n}</b> {S.label.toLowerCase()}
              </span>
            );
          })}
        </div>
        {dismissed.length > 0 && (
          <button onClick={() => setShowDismissed(!showDismissed)} className="inline-flex items-center gap-1.5 text-xs text-ink-2 hover:text-ink">
            {showDismissed ? <EyeOff size={13} /> : <Eye size={13} />}
            {showDismissed ? 'Hide' : 'Show'} {dismissed.length} dismissed
          </button>
        )}
      </div>

      {list.length === 0 && (
        <Card>
          <p className="py-8 text-center text-sm text-ink-2">Nothing unusual. No duplicate charges, fees, price increases or out-of-pattern spending found.</p>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((a) => {
          const S = SEVERITY[a.severity];
          const K = KIND_ICON[a.kind];
          const isGone = gone.has(a.id);
          return (
            <div key={a.id} className={`rounded-xl border border-l-4 border-line bg-panel p-4 ${S.border} ${isGone ? 'opacity-50' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-ink-2">
                  <K size={13} className={S.cls} />
                  {ANOMALY_LABELS[a.kind]}
                  <span className={`inline-flex items-center gap-1 normal-case tracking-normal ${S.cls}`}>
                    · <S.icon size={11} /> {S.label}
                  </span>
                </div>
                <span className="whitespace-nowrap font-mono text-xs text-ink-2">{dateLabel(a.date)}</span>
              </div>
              <h4 className="mt-2 font-medium text-ink">{a.title}</h4>
              <p className="mt-1 text-sm text-ink-2">{a.detail}</p>
              <div className="mt-3 flex justify-end">
                {isGone ? (
                  <button onClick={() => onRestore(a.id)} className="text-xs text-s1 hover:underline">
                    Restore
                  </button>
                ) : (
                  <button onClick={() => onDismiss(a.id)} className="rounded-md border border-line px-2 py-1 text-xs text-ink-2 hover:text-ink">
                    Looks fine, dismiss
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
