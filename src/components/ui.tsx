import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { CircleCheck, Info, Monitor, Moon, OctagonAlert, Sun, TriangleAlert, X } from 'lucide-react';
import { useTheme, type ThemePref } from '../lib/theme';

/* ---------- Layout ---------- */

export function Card({
  title,
  description,
  actions,
  children,
  className = '',
  id,
  headingLevel = 2,
  inlineActions = false,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  headingLevel?: 2 | 3;
  /** Keep small actions (a close button) beside the title instead of letting them wrap below it. */
  inlineActions?: boolean;
}) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section id={id} className={`rounded-lg border border-line bg-surface p-4 sm:p-5 ${className}`} aria-labelledby={title && id ? `${id}-title` : undefined}>
      {(title || actions) && (
        <header className={`mb-4 flex items-start justify-between gap-x-4 gap-y-2 ${inlineActions ? '' : 'flex-wrap'}`}>
          <div className="min-w-0">
            {title && (
              <H id={id ? `${id}-title` : undefined} className="text-base">
                {title}
              </H>
            )}
            {description && <p className="mt-0.5 max-w-prose text-sm text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, detail, tone, hint }: { label: string; value: ReactNode; detail?: ReactNode; tone?: 'good' | 'bad'; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface px-4 py-3">
      <div className="flex items-center gap-1 text-sm text-ink-2">
        {label}
        {hint && <Hint label={label} text={hint} />}
      </div>
      <div className="num mt-1 truncate text-xl font-medium text-ink sm:text-2xl">{value}</div>
      {detail && (
        <div className={`mt-0.5 text-sm ${tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-ink-2'}`}>
          {tone === 'good' && <span className="sr-only">Positive: </span>}
          {tone === 'bad' && <span className="sr-only">Negative: </span>}
          {detail}
        </div>
      )}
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

  // Keep the open tip inside the viewport (icons near the screen edge on a phone), and let Escape close it
  // even when it was opened by hovering rather than focus (WCAG 1.4.13).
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
        className="-m-1 inline-flex h-6 w-6 items-center justify-center rounded-sm text-ink-3 hover:text-ink"
      >
        <Info size={14} aria-hidden />
      </button>
      <span
        ref={tip}
        id={id}
        role="tooltip"
        style={{ transform: `translateX(calc(-50% + ${shift}px))` }}
        className={`absolute left-1/2 top-7 z-50 w-64 max-w-[calc(100vw-1rem)] rounded-md border border-line bg-surface p-2.5 text-xs font-normal normal-case leading-5 tracking-normal text-ink shadow-[var(--shadow-pop)] ${open ? '' : 'hidden'}`}
      >
        {text}
      </span>
    </span>
  );
}

/* ---------- Controls ---------- */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' };

const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:shrink-0';
const BTN_VARIANT = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover disabled:hover:bg-accent',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'border border-bad/60 bg-surface text-bad hover:bg-bad-soft',
};
const BTN_SIZE = { sm: 'min-h-8 px-2.5 text-sm', md: 'min-h-10 px-4 text-sm' };

export const buttonCls = (variant: keyof typeof BTN_VARIANT = 'secondary', size: keyof typeof BTN_SIZE = 'md') => `${BTN_BASE} ${BTN_VARIANT[variant]} ${BTN_SIZE[size]}`;

export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={`${buttonCls(variant, size)} ${className}`} {...rest} />;
}

export function IconButton({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-ink disabled:opacity-40 ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Field({ label, children, hint, description, className = '' }: { label: string; children: ReactNode; hint?: string; description?: ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1 flex items-center gap-1 text-sm font-medium text-ink-2">
        {label}
        {hint && <Hint label={label} text={hint} />}
      </span>
      {children}
      {description && <span className="mt-1 block text-xs text-ink-3">{description}</span>}
    </label>
  );
}

export const fieldCls =
  'min-h-9 rounded-md border border-line-strong bg-surface px-2.5 text-sm text-ink placeholder:text-ink-3 transition-colors duration-150 hover:border-ink-3 focus-visible:border-accent';
export const inputCls = `w-full ${fieldCls}`;

/** A single-choice segmented control, built as a radio group with roving focus. */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  size = 'sm',
  className = '',
  fill = false,
}: {
  label: string;
  fill?: boolean;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[];
  size?: 'sm' | 'md';
  className?: string;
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
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className={`${fill ? 'flex w-full' : 'inline-flex max-w-full'} rounded-md border border-line-strong bg-surface p-0.5 ${className}`}>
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
            className={`relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] ${fill ? 'flex-1' : ''} font-medium transition-colors duration-150 disabled:opacity-40 ${
              size === 'sm' ? 'min-h-7 px-2.5 text-sm' : 'min-h-9 px-3 text-sm'
            } ${on ? 'bg-accent-soft text-ink shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function ThemeSwitch({ className = '' }: { className?: string }) {
  const { pref, setPref } = useTheme();
  const opts: { value: ThemePref; icon: typeof Sun; text: string }[] = [
    { value: 'system', icon: Monitor, text: 'System' },
    { value: 'light', icon: Sun, text: 'Light' },
    { value: 'dark', icon: Moon, text: 'Dark' },
  ];
  return (
    <Segmented
      label="Colour theme"
      value={pref}
      onChange={setPref}
      className={className}
      options={opts.map((o) => ({
        value: o.value,
        title: `${o.text} theme`,
        label: (
          <>
            <o.icon size={14} aria-hidden />
            <span className="sr-only">{o.text}</span>
          </>
        ),
      }))}
    />
  );
}

/* ---------- Feedback ---------- */

const NOTICE = {
  info: { icon: Info, cls: 'border-line bg-surface-2 text-ink', ic: 'text-accent' },
  good: { icon: CircleCheck, cls: 'border-good/30 bg-good-soft text-ink', ic: 'text-good' },
  warn: { icon: TriangleAlert, cls: 'border-warn/30 bg-warn-soft text-ink', ic: 'text-warn' },
  bad: { icon: OctagonAlert, cls: 'border-bad/30 bg-bad-soft text-ink', ic: 'text-bad' },
};

export function Notice({ tone = 'info', children, className = '', role }: { tone?: keyof typeof NOTICE; children: ReactNode; className?: string; role?: 'alert' | 'status' }) {
  const N = NOTICE[tone];
  return (
    <div role={role} className={`flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm ${N.cls} ${className}`}>
      <N.icon size={16} className={`mt-0.5 shrink-0 ${N.ic}`} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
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
      className={`m-auto w-[calc(100%-2rem)] ${width} rounded-xl border border-line bg-surface p-0 text-ink shadow-[var(--shadow-pop)]`}
    >
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-sm text-ink-2">
                {description}
              </p>
            )}
          </div>
          <IconButton label="Close" onClick={onClose} disabled={locked} className="-mr-1.5 -mt-1">
            <X size={18} aria-hidden />
          </IconButton>
        </div>
        <div className="mt-4">{children}</div>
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
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button onClick={onClose} data-autofocus>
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

/** Shared tooltip shell for Recharts `content`. Values lead, labels follow; rows keyed with a short line. */
export function TooltipBox({ title, rows }: { title: ReactNode; rows: { color?: string; label: string; value: string }[] }) {
  return (
    <div className="min-w-44 rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      <div className="mb-1.5 font-medium text-ink">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-ink-2">
            {r.color ? <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: r.color }} /> : <span className="inline-block w-3" />}
            {r.label}
          </span>
          <span className="num font-medium text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2" aria-label="Legend">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: it.color }} aria-hidden />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
