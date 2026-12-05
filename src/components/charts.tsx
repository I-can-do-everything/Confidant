import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { MonthSummary } from '../core/insights';
import { compactMoney, money, monthLabel, monthTick } from '../lib/format';

/** Width of an element, kept current as it resizes. */
export function useWidth<T extends HTMLElement>(initial: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth || initial);
    const ro = new ResizeObserver(() => setW(el.clientWidth || initial));
    ro.observe(el);
    return () => ro.disconnect();
  }, [initial]);
  return [ref, w] as const;
}

/** A clean axis top and step: 1, 2, 2.5 or 5 times a power of ten, with three to five steps. */
export function niceScale(max: number, steps = 4) {
  if (!(max > 0)) return { top: 1, step: 1 };
  const raw = max / steps;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag;
  return { top: step * Math.ceil(max / step - 1e-9), step };
}

/** A column with a 4px rounded data end and a square foot on the baseline. */
const column = (x: number, y: number, w: number, h: number, r = 4) => {
  const rr = Math.min(r, h, w / 2);
  return `M${x} ${y + h}V${y + rr}Q${x} ${y} ${x + rr} ${y}H${x + w - rr}Q${x + w} ${y} ${x + w} ${y + rr}V${y + h}Z`;
};

/** A stepped line across each month's band, for a monthly total such as money in. */
const stepped = (vals: number[], x0: number, band: number, y: (v: number) => number, end: number) => {
  let d = '';
  vals.forEach((v, i) => {
    const a = i === 0 ? x0 + 2 : x0 + band * i;
    const b = i === vals.length - 1 ? end - 2 : x0 + band * (i + 1);
    d += i === 0 ? `M${a.toFixed(1)} ${y(v).toFixed(1)}H${b.toFixed(1)}` : `V${y(v).toFixed(1)}H${b.toFixed(1)}`;
  });
  return d;
};

const tickFor = (months: MonthSummary[], i: number) => {
  const k = months[i].month;
  return i === 0 || k.endsWith('-01') ? monthTick(k) : monthLabel(k, false);
};

export interface Series {
  id: string;
  label: string;
  color: string;
  /** Amount for each month, in the same order as the months. */
  values: number[];
}

/**
 * Spending by month, stacked by category, with the money that came in drawn over it as a stepped line.
 * Hover or focus a month (arrow keys move between months) for a compact summary.
 */
export function SpendingChart({ months, series, height = 288, label }: { months: MonthSummary[]; series: Series[]; height?: number; label: string }) {
  const [wrap, width] = useWidth<HTMLDivElement>(672);
  const [active, setActive] = useState<number | null>(null);
  const [keyed, setKeyed] = useState(false);
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipW, setTipW] = useState(184);
  const descId = useId();

  const n = months.length;
  const padL = 48;
  const padT = 8;
  const padB = 28;
  const plotH = height - padT - padB;
  const base = padT + plotH;
  const band = (width - padL) / Math.max(n, 1);
  const barW = Math.max(6, Math.min(24, band * 0.56));
  const max = Math.max(1, ...months.map((m) => Math.max(m.spending, m.income)));
  const { top, step } = niceScale(max);
  const y = (v: number) => base - (Math.max(0, v) / top) * plotH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const cx = (i: number) => padL + band * (i + 0.5);
  // Thin the month labels when they would collide (more than a year shown on a phone).
  const every = Math.max(1, Math.ceil(44 / band));

  useLayoutEffect(() => {
    if (tipRef.current) setTipW(tipRef.current.offsetWidth);
  }, [active]);

  const onKey = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setKeyed(true);
      setActive(e.key === 'Home' ? 0 : n - 1);
      return;
    }
    if (!dir) return;
    e.preventDefault();
    setKeyed(true);
    setActive((a) => (a === null ? n - 1 : Math.min(n - 1, Math.max(0, a + dir))));
  };

  const m = active !== null ? months[active] : null;
  const tipLeft = active === null ? 0 : cx(active) + barW / 2 + 16 + tipW > width ? cx(active) - barW / 2 - 16 - tipW : cx(active) + barW / 2 + 16;
  const said = m ? `${monthLabel(m.month)}: spent ${money(m.spending)}, came in ${money(m.income)}, ${m.net < 0 ? `short by ${money(m.net)}` : `kept ${money(m.net)}`}.` : '';

  return (
    <div
      ref={wrap}
      className="relative outline-offset-4"
      tabIndex={0}
      role="group"
      aria-roledescription="chart"
      aria-label={label}
      aria-describedby={descId}
      onKeyDown={onKey}
      onFocus={() => {
        if (active === null) {
          setKeyed(true);
          setActive(n - 1);
        }
      }}
      onBlur={() => setActive(null)}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.floor((e.clientX - r.left - padL) / band);
        setKeyed(false);
        setActive(i >= 0 && i < n ? i : null);
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.floor((e.clientX - r.left - padL) / band);
        setActive(i >= 0 && i < n ? i : null);
      }}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
    >
      <p id={descId} className="sr-only">
        Use the left and right arrow keys to read each month. The table view lists every figure.
      </p>
      <svg width={width} height={height} aria-hidden className="block overflow-visible">
        <line x1={padL} x2={width} y1={base} y2={base} stroke="var(--color-base)" />
        {ticks.map((t) => (
          <g key={t}>
            {t > 0 && <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke="var(--color-grid)" />}
            <text x={padL - 12} y={y(t) + 4} textAnchor="end" className="fill-ink-3 text-xs">
              {compactMoney(t)}
            </text>
          </g>
        ))}
        {active !== null && <rect x={cx(active) - barW / 2 - 10} y={padT} width={barW + 20} height={plotH} rx={4} fill="var(--color-bg-2)" />}
        {months.map((mo, i) => {
          let acc = 0;
          const segs = series
            .map((s) => ({ s, v: Math.max(0, s.values[i] ?? 0) }))
            .filter((x) => x.v > 0);
          const last = segs.length - 1;
          return (
            <g key={mo.month} className="chart-bar">
              {segs.map(({ s, v }, k) => {
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                const h = y0 - y1;
                // A 2px surface gap under every segment, the baseline included; slivers keep at least 1px.
                const drawn = h > 3 ? h - 2 : Math.max(1, h - 1);
                const x = cx(i) - barW / 2;
                return k === last ? <path key={s.id} d={column(x, y1, barW, drawn)} fill={s.color} /> : <rect key={s.id} x={x} y={y1} width={barW} height={drawn} fill={s.color} />;
              })}
              {i % every === 0 && (
                <text x={cx(i)} y={height - 8} textAnchor="middle" className="fill-ink-3 text-xs">
                  {tickFor(months, i)}
                </text>
              )}
            </g>
          );
        })}
        {(() => {
          const d = stepped(
            months.map((x) => x.income),
            padL,
            band,
            y,
            width,
          );
          return (
            <>
              <path d={d} fill="none" stroke="var(--color-bg)" strokeWidth={6} strokeLinejoin="round" />
              <path d={d} fill="none" stroke="var(--color-inc)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </>
          );
        })()}
      </svg>
      {m && (
        <div ref={tipRef} className="pointer-events-none absolute top-0 z-10 w-48 rounded-sm border border-rule bg-raised px-4 py-3 shadow-[var(--shadow-pop)]" style={{ left: Math.max(0, tipLeft) }} aria-hidden>
          <p className="text-sm font-semibold text-ink">
            {new Date(`${m.month}-15T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
          </p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1 text-xs text-ink-2">
            <dt>Spent</dt>
            <dd className="num m-0 text-right text-ink">{money(m.spending)}</dd>
            <dt>Came in</dt>
            <dd className="num m-0 text-right text-ink">{money(m.income)}</dd>
            <dt className={m.net < 0 ? 'text-bad' : ''}>{m.net < 0 ? 'Short by' : 'Kept'}</dt>
            <dd className={`num m-0 text-right ${m.net < 0 ? 'text-bad' : 'text-ink'}`}>
              {m.net < 0 ? '−' : ''}
              {money(m.net)}
            </dd>
          </dl>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {keyed ? said : ''}
      </p>
    </div>
  );
}

/** The landing sheet's chart: one series (spent each month) in ink, with money in as a rose stepped line. */
export function MiniChart({ months, height = 120 }: { months: MonthSummary[]; height?: number }) {
  const [wrap, width] = useWidth<HTMLDivElement>(464);
  const n = months.length;
  const base = height - 24;
  const plotH = base - 6;
  const band = width / Math.max(n, 1);
  const barW = Math.min(16, band * 0.42);
  const max = Math.max(1, ...months.map((m) => Math.max(m.spending, m.income)));
  const y = (v: number) => base - (Math.max(0, v) / max) * plotH;
  const d = stepped(
    months.map((m) => m.income),
    0,
    band,
    y,
    width,
  );
  return (
    <div ref={wrap} className="mt-3">
      <svg width={width} height={height} aria-hidden className="block">
        <line x1={0} x2={width} y1={base} y2={base} stroke="var(--color-base)" />
        {months.map((m, i) => {
          const h = Math.max(1, base - y(m.spending) - 2);
          return (
            <g key={m.month}>
              <path d={column(band * (i + 0.5) - barW / 2, base - 2 - h, barW, h, 2)} fill="var(--color-ink)" />
              <text x={band * (i + 0.5)} y={height - 8} textAnchor="middle" className="fill-ink-3 text-xs max-sm:hidden">
                {monthLabel(m.month, false)}
              </text>
            </g>
          );
        })}
        <path d={d} fill="none" stroke="var(--color-sheet)" strokeWidth={6} strokeLinejoin="round" />
        <path d={d} fill="none" stroke="var(--color-rose-ink)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </div>
  );
}
