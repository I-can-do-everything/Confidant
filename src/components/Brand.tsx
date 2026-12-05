/** The Confidant mark: a speech bubble with a keyhole, flat two-tone. Inline so it needs no extra request. */
export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false" className={`shrink-0 ${className}`}>
      <rect width="64" height="64" rx="14" fill="#1f6b4f" />
      <path d="M22 14h20a9 9 0 0 1 9 9v12a9 9 0 0 1-9 9H27.5l-8.6 6.9a1 1 0 0 1-1.6-.8v-6.5A9 9 0 0 1 13 35V23a9 9 0 0 1 9-9z" fill="#faf8f3" />
      <circle cx="32" cy="26" r="4.6" fill="#1f6b4f" />
      <path d="M29.9 28.6h4.2l1.3 7.6a.9.9 0 0 1-.9 1.05h-5a.9.9 0 0 1-.9-1.05z" fill="#1f6b4f" />
    </svg>
  );
}

export function Wordmark({ size = 32, sub, compact = false }: { size?: number; sub?: string; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Logo size={size} />
      <span className={`leading-tight ${compact ? 'max-[379px]:sr-only' : ''}`}>
        <span className="block text-lg font-semibold tracking-[-0.015em] text-ink">Confidant</span>
        {sub && <span className="hidden text-xs text-ink-3 sm:block">{sub}</span>}
      </span>
    </span>
  );
}

export const REPO_URL = 'https://github.com/I-can-do-everything/confidant';

export const AUTHOR = {
  name: 'Murtaza Qureshi',
  bio: 'Software Solutions Developer. Full-stack developer, AI/ML engineer, creative designer',
  github: 'https://github.com/I-can-do-everything',
  linkedin: 'https://www.linkedin.com/in/murtaza-qureshi/',
  site: 'https://murtaza-qureshi.vercel.app/',
};

const linkCls = 'font-medium text-ink underline decoration-line-strong hover:decoration-accent';

/** A single "Built by" sentence with the author's links. */
export function BuiltBy({ className = '' }: { className?: string }) {
  return (
    <p className={className}>
      Built by {AUTHOR.name}, a software solutions developer who works across full-stack development, AI and machine learning engineering, and creative design. Other projects are on{' '}
      <a className={linkCls} href={AUTHOR.github} target="_blank" rel="noreferrer">
        GitHub<span className="sr-only"> (opens in a new tab)</span>
      </a>
      , and you can get in touch through{' '}
      <a className={linkCls} href={AUTHOR.linkedin} target="_blank" rel="noreferrer">
        LinkedIn<span className="sr-only"> (opens in a new tab)</span>
      </a>{' '}
      or the{' '}
      <a className={linkCls} href={AUTHOR.site} target="_blank" rel="noreferrer">
        personal site<span className="sr-only"> (opens in a new tab)</span>
      </a>
      .
    </p>
  );
}
