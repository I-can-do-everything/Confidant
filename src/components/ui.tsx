import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { CircleCheck, Info, Moon, OctagonAlert, Sun, TriangleAlert, X } from 'lucide-react';
import { useTheme, type ThemePref } from '../lib/theme';

/* ---------- Type and structure ---------- */

/**
 * A section label over a hairline list: 14px semibold, with an optional quiet link or control on the right.
 * Sections are separated by space and hairlines, never by boxes.
 */
export function SectionHead({ id, title, children, className = '', as: H = 'h2' }: { id?: string; title: ReactNode; children?: ReactNode; className?: string; as?: 'h2' | 'h3' }) {
  return (
    <div className={`flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-1 ${className}`}>
      <H id={id} tabIndex={id ? -1 : undefined} className="text-sm font-semibold text-ink outline-none">
        {title}
      </H>
      {children && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">{children}</div>}
    </div>
  );
}

/** A quiet text link or button that sits beside a section label ("All 8 alerts"). */
export function QuietAction({ children, onClick, href, className = '' }: { children: ReactNode; onClick?: () => void; href?: string; className?: string }) {
  const cls = `inline-flex min-h-6 items-center rounded-xs text-xs text-ink-3 transition-colors duration-150 hover:text-ink ${className}`;
  return href ? (
    <a href={href} onClick={onClick} className={cls}>
      {children}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {children}
    </button>
  );
}

export interface Figure {
  label: string;
  hint?: string;
  value: ReactNode;
  unit?: string;
  detail?: ReactNode;
  tone?: 'good' | 'bad';
}

/**
 * The view's headline numbers: serif figures with one plain line beneath, divided by vertical hairlines.
 * On phones they stack, divided by horizontal hairlines. A figure is never cut short: when the column is
 * too narrow for the widest amount, every figure in the row steps down to one shared smaller size.
 */
export function Figures({ items, className = '' }: { items: Figure[]; className?: string }) {
  const ref = useRef<HTMLDListElement>(null);
  const fitKey = items.map((f) => `${f.value}|${f.unit ?? ''}`).join('/');
  useLayoutEffect(() => {
    const dl = ref.current;
    if (!dl) return;
    const fit = () => fitFigures(dl);
    fit();
    let width = dl.clientWidth;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => dl.clientWidth !== width && ((width = dl.clientWidth), fit()));
    ro?.observe(dl);
    // The serif arrives after first paint, and its digits are wider than the fallback's.
    document.fonts?.ready.then(fit).catch(() => {});
    return () => ro?.disconnect();
  }, [fitKey]);
  return (
    <dl ref={ref} className={`grid grid-cols-1 sm:grid-cols-[repeat(var(--n),minmax(0,1fr))] ${className}`} style={{ ['--n' as string]: items.length }}>
      {items.map((f, i) => (
        <div key={f.label} className={`min-w-0 py-4 first:pt-0 sm:py-0 sm:pr-6 ${i ? 'border-t border-rule sm:border-l sm:border-t-0 sm:pl-6' : ''}`}>
          <dt className="flex items-center gap-1.5 text-sm text-ink-2">
            {f.label}
            {f.hint && <Hint label={f.label} text={f.hint} />}
          </dt>
          <dd className="m-0 min-w-0" data-fig-cell>
            <span className="mt-2 block whitespace-nowrap">
              <span data-fig className="fig text-ink max-sm:text-[2.5rem] max-sm:leading-[3rem]">
                {f.value}
              </span>
              {f.unit && (
                <span data-fig-unit className="ml-1 text-sm text-ink-2">
                  {f.unit}
                </span>
              )}
            </span>
            {f.detail && (
              <span className={`mt-1 block text-sm ${f.tone === 'good' ? 'text-good' : f.tone === 'bad' ? 'text-bad' : 'text-ink-3'}`}>
                {f.tone === 'good' && <span className="sr-only">Good: </span>}
                {f.tone === 'bad' && <span className="sr-only">Needs attention: </span>}
                {f.detail}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Smallest size a headline figure may step down to before it is allowed to run wider than its column. */
const FIG_MIN_PX = 22;

/**
 * Sizes every figure in a row to the largest size at which the widest one fits its column. Widths scale
 * with font size, so one measurement at the full size gives the answer without a search.
 */
export function fitFigures(dl: HTMLElement) {
  const figs = [...dl.querySelectorAll<HTMLElement>('[data-fig]')];
  for (const el of figs) el.style.removeProperty('font-size'), el.style.removeProperty('line-height');
  let scale = 1;
  let base = 0;
  for (const el of figs) {
    const cell = el.closest<HTMLElement>('[data-fig-cell]');
    if (!cell) continue;
    const unit = cell.querySelector<HTMLElement>('[data-fig-unit]');
    const unitW = unit ? unit.getBoundingClientRect().width + 4 : 0;
    const w = el.getBoundingClientRect().width;
    if (!w) continue;
    base = parseFloat(getComputedStyle(el).fontSize) || base;
    scale = Math.min(scale, (cell.clientWidth - unitW) / w);
  }
  if (scale >= 1 || !base) return;
  const size = Math.max(FIG_MIN_PX, Math.floor(base * scale * 0.98));
  for (const el of figs) {
    el.style.fontSize = `${size}px`;
    el.style.lineHeight = `${Math.round(size * 1.17)}px`;
  }
}

/** A colour swatch: carries a category's identity beside its name, never instead of it. */
export function Swatch({ color, className = '' }: { color: string; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-[2px] ${className}`} style={{ background: color }} />;
}

/** An empty or finished state: one sentence of what is going on and, at most, one way forward. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="border-y border-rule py-12 text-center">
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------- Toggletip: opens on hover, focus or click; a tap toggles it on touch screens; Escape or an outside tap closes. ---------- */

export function Hint({ text, label = 'this' }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const tip = useRef<HTMLSpanElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  // A tap fires emulated mouseenter and focus before click; on touch only the click may open or close the tip.
  const touch = useRef(false);
  const id = useId();

  // Keep the open tip inside the viewport, and let Escape close it even when it was opened by hovering (WCAG 1.4.13).
  useLayoutEffect(() => {
    if (!open) return setShift(0);
    const el = tip.current;
    if (el) {
      const r = el.getBoundingClientRect();
      const gap = 8;
      const vw = document.documentElement.clientWidth;
      setShift((s) => {
        const left = r.left - s;
        const right = r.right - s;
        return left < gap ? gap - left : right > vw - gap ? vw - gap - right : 0;
      });
    }
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onOutside = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside);
    };
  }, [open]);

  return (
    <span
      ref={wrap}
      className="relative inline-flex"
      onPointerEnter={(e) => {
        touch.current = e.pointerType !== 'mouse';
      }}
      onMouseEnter={() => !touch.current && setOpen(true)}
      onMouseLeave={() => !touch.current && setOpen(false)}
    >
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-describedby={id}
        aria-expanded={open}
        onPointerDown={(e) => {
          touch.current = e.pointerType !== 'mouse';
        }}
        onClick={() => setOpen((o) => !o)}
        onFocus={() => !touch.current && setOpen(true)}
        onBlur={() => setOpen(false)}
        className="-m-1 inline-flex h-6 w-6 items-center justify-center rounded-xs text-ink-3 transition-colors duration-150 hover:text-ink"
      >
        <Info size={14} aria-hidden strokeWidth={1.75} />
      </button>
      <span
        ref={tip}
        id={id}
        role="tooltip"
        style={{ transform: `translateX(calc(-50% + ${shift}px))` }}
        className={`absolute left-1/2 top-7 z-50 w-72 max-w-[calc(100vw-1rem)] rounded-sm border border-rule bg-raised px-4 py-3 text-left text-xs font-normal normal-case tracking-normal text-ink-2 shadow-[var(--shadow-pop)] ${open ? '' : 'hidden'}`}
      >
        {text}
      </span>
    </span>
  );
}

/* ---------- Controls ---------- */

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
type Size = 'sm' | 'md' | 'lg';
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size };

const BTN_BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:shrink-0';
const BTN_VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover disabled:hover:bg-accent',
  secondary: 'border border-rule-2 text-ink hover:border-control hover:bg-bg-2',
  quiet: 'text-ink-2 hover:bg-bg-2 hover:text-ink',
  danger: 'border border-bad/50 text-bad hover:border-bad hover:bg-bg-2',
};
const BTN_SIZE: Record<Size, string> = { sm: 'min-h-8 px-3 text-sm', md: 'min-h-10 px-4 text-sm', lg: 'min-h-12 px-6 text-[0.9375rem] leading-6' };

export const buttonCls = (variant: Variant = 'secondary', size: Size = 'md') => `${BTN_BASE} ${BTN_VARIANT[variant]} ${BTN_SIZE[size]}`;

export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={`${buttonCls(variant, size)} ${className}`} {...rest} />;
}

/** An underlined text action: the secondary action everywhere in Confidant. */
export function TextButton({ className = '', type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={`link inline-flex min-h-8 items-center gap-1.5 rounded-xs text-sm font-medium text-ink disabled:cursor-not-allowed disabled:opacity-45 ${className}`} {...rest} />;
}

export function IconButton({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-bg-2 hover:text-ink disabled:opacity-40 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Field({ label, children, hint, description, className = '' }: { label: string; children: ReactNode; hint?: string; description?: ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 flex items-center gap-1 text-xs font-medium text-ink-2">
        {label}
        {hint && <Hint label={label} text={hint} />}
      </span>
      {children}
      {description && <span className="mt-1.5 block text-xs text-ink-3">{description}</span>}
    </label>
  );
}

/** Text fields and selects: a 3:1 control border on paper, a raised fill, 40px tall. */
export const fieldCls =
  'min-h-10 rounded-sm border border-control bg-raised px-3 text-sm text-ink placeholder:text-ink-3 transition-colors duration-150 hover:border-ink-3 focus-visible:border-ink';
export const inputCls = `w-full ${fieldCls}`;
export const selectCls = `select w-full ${fieldCls} pr-8`;

/**
 * A single choice among a few options, drawn as text buttons with a tonal fill on the chosen one.
 * Built as a radio group with roving focus, so arrow keys move between options.
 */
export function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
  className = '',
  fill = false,
  quiet = false,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[];
  className?: string;
  fill?: boolean;
  /** A view switch inside a section: the chosen option is set in ink, without a surface. */
  quiet?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.filter((o) => !o.disabled);
  const onKey = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const i = enabled.findIndex((o) => o.value === value);
    const next = enabled[(i + dir + enabled.length) % enabled.length];
    onChange(next.value);
    refs.current[options.indexOf(next)]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className={`${fill ? 'flex w-full' : 'inline-flex max-w-full'} gap-1 ${className}`}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            title={o.title}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={`inline-flex min-h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm text-sm transition-colors duration-150 disabled:opacity-40 ${quiet ? 'px-2' : 'px-3'} ${fill ? 'flex-1' : ''} ${
              on ? (quiet ? 'font-semibold text-ink' : 'bg-bg-2 font-medium text-ink') : 'text-ink-3 hover:text-ink'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** One button that flips between light and dark. The settings dialog also offers "follow the system". */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const { mode, setPref } = useTheme();
  const next = mode === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      onClick={() => setPref(next)}
      aria-label={`Switch to the ${next} theme`}
      title={`Switch to the ${next} theme`}
      className={`inline-flex h-10 w-10 items-center justify-center rounded-sm transition-colors duration-150 ${className}`}
    >
      {mode === 'dark' ? <Sun size={16} strokeWidth={1.5} aria-hidden /> : <Moon size={16} strokeWidth={1.5} aria-hidden />}
    </button>
  );
}

export function ThemeChoice() {
  const { pref, setPref } = useTheme();
  const opts: { value: ThemePref; label: string }[] = [
    { value: 'system', label: 'Follow the system' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
  return <Choice label="Colour theme" value={pref} onChange={setPref} options={opts} />;
}

/* ---------- Feedback ---------- */

const NOTICE = {
  info: { icon: Info, ic: 'text-ink-3', word: '' },
  good: { icon: CircleCheck, ic: 'text-good', word: 'Done: ' },
  warn: { icon: TriangleAlert, ic: 'text-warn', word: 'Note: ' },
  bad: { icon: OctagonAlert, ic: 'text-bad', word: 'Problem: ' },
};

/** A tonal strip with a status icon. The icon carries a spoken word, so tone never rests on colour alone. */
export function Notice({ tone = 'info', children, className = '', role }: { tone?: keyof typeof NOTICE; children: ReactNode; className?: string; role?: 'alert' | 'status' }) {
  const N = NOTICE[tone];
  return (
    <div role={role} className={`flex items-start gap-3 rounded-sm bg-bg-2 px-4 py-3 text-sm text-ink-2 ${className}`}>
      <N.icon size={16} strokeWidth={1.75} className={`mt-0.5 shrink-0 ${N.ic}`} aria-hidden />
      <div className="min-w-0 flex-1">
        {N.word && <span className="sr-only">{N.word}</span>}
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ className = '', label }: { className?: string; label?: string }) {
  return (
    <div className={`skeleton ${className}`} role={label ? 'status' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {label && <span className="sr-only">{label}</span>}
    </div>
  );
}

/* ---------- Dialog: native <dialog> (focus is trapped by the browser), focus restored on close. ---------- */

export function Dialog({
  title,
  description,
  onClose,
  children,
  locked = false,
  width = 'max-w-md',
}: {
  title: ReactNode;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** While true, Escape and the backdrop do not close the dialog (for example during encryption). */
  locked?: boolean;
  width?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const d = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onCancel = (e: Event) => {
      e.preventDefault();
      if (!lockedRef.current) closeRef.current();
    };
    d.addEventListener('cancel', onCancel);
    return () => {
      d.removeEventListener('cancel', onCancel);
      if (d.open) d.close();
      // Return focus to whatever opened the dialog, as long as it is still visible.
      if (opener && opener.isConnected && opener.getClientRects().length) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onMouseDown={(e) => e.target === e.currentTarget && !locked && onClose()}
      className={`animate-rise m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${width} overflow-y-auto rounded-sm border border-rule bg-raised p-0 text-ink shadow-[var(--shadow-pop)]`}
    >
      <div className="px-6 pb-6 pt-5 sm:px-8 sm:pb-8 sm:pt-7">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={titleId} className="serif text-sub font-normal tracking-[-0.01em] text-ink">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-2 text-sm text-ink-2">
                {description}
              </p>
            )}
          </div>
          <IconButton label="Close" onClick={onClose} disabled={locked} className="-mr-2 -mt-1 h-10 w-10">
            <X size={18} strokeWidth={1.5} aria-hidden />
          </IconButton>
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="text-sm text-ink-2">{body}</div>
      <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
        <Button variant="quiet" onClick={onClose} data-autofocus>
          Keep my data
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

/* ---------- Chart helpers ---------- */

/** Legend row: a swatch or a short line key beside each name, in text ink. */
export function Legend({ items, className = '' }: { items: { color: string; label: string; line?: boolean }[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-2 ${className}`} aria-label="Legend">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          {it.line ? <span aria-hidden className="inline-block h-0.5 w-3.5 rounded-[1px]" style={{ background: it.color }} /> : <Swatch color={it.color} />}
          {it.label}
        </li>
      ))}
    </ul>
  );
}
