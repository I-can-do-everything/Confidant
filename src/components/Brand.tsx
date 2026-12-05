import { ArrowUpRight } from 'lucide-react';

/** Scalloped seal outline, shared by the flat mark and the embossed wax seal. */
const SEAL =
  'M112.25 60.00 L111.51 62.70 L109.77 65.23 L108.33 67.65 L108.11 70.23 L108.86 73.09 L109.43 76.06 L108.72 78.70 L106.60 80.75 L103.99 82.41 L102.07 84.29 L101.27 86.80 L101.01 89.80 L100.20 92.55 L98.18 94.38 L95.26 95.26 L92.36 95.94 L90.23 97.33 L88.85 99.71 L87.55 102.42 L85.62 104.38 L82.92 104.98 L79.88 104.65 L77.11 104.57 L74.83 105.64 L72.79 107.73 L70.57 109.75 L68.00 110.52 L65.23 109.80 L62.54 108.51 L60.00 107.93 L57.45 108.66 L54.73 110.11 L51.93 110.97 L49.30 110.33 L47.03 108.42 L44.92 106.41 L42.57 105.41 L39.73 105.53 L36.63 105.87 L33.87 105.25 L31.91 103.26 L30.59 100.48 L29.21 98.03 L27.09 96.55 L24.23 95.77 L21.38 94.78 L19.45 92.84 L18.74 89.98 L18.59 86.89 L17.93 84.29 L16.15 82.34 L13.69 80.62 L11.71 78.54 L11.13 75.88 L11.83 72.91 L12.69 70.06 L12.56 67.51 L11.19 65.13 L9.49 62.65 L8.75 60.00 L9.59 57.36 L11.39 54.89 L12.85 52.53 L13.06 50.02 L12.27 47.21 L11.63 44.28 L12.25 41.67 L14.25 39.63 L16.72 37.95 L18.50 36.04 L19.13 33.46 L19.23 30.38 L19.90 27.52 L21.76 25.57 L24.55 24.55 L27.35 23.73 L29.39 22.20 L30.71 19.68 L31.96 16.83 L33.87 14.75 L36.58 14.04 L39.65 14.29 L42.46 14.32 L44.80 13.22 L46.91 11.14 L49.19 9.16 L51.84 8.46 L54.67 9.27 L57.42 10.70 L60.00 11.43 L62.58 10.85 L65.30 9.58 L68.09 8.91 L70.68 9.74 L72.91 11.83 L74.95 14.00 L77.21 15.16 L79.96 15.16 L82.96 14.93 L85.62 15.62 L87.49 17.66 L88.73 20.46 L90.04 22.90 L92.11 24.34 L94.94 25.06 L97.79 25.97 L99.75 27.81 L100.51 30.57 L100.74 33.55 L101.50 36.04 L103.42 37.88 L106.03 39.51 L108.18 41.51 L108.93 44.10 L108.42 47.03 L107.74 49.85 L108.04 52.39 L109.57 54.79 L111.41 57.31 L112.25 60.00Z';
/** The speech bubble with a keyhole cut out of it. */
const BUBBLE = 'M60 30A27 27 0 1 1 48.59 81.47L36 89L37.88 72.49A27 27 0 0 1 60 30Z M56.5 57.63A7.5 7.5 0 1 1 63.5 57.63L66 71H54Z';

/** The flat mark: a scalloped seal holding a speech bubble with a keyhole. Takes the current text colour. */
export function Mark({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden focusable="false" className={`shrink-0 ${className}`}>
      <path fill="currentColor" fillRule="evenodd" d={`${SEAL} ${BUBBLE}`} />
    </svg>
  );
}

/** The same shape pressed into rose wax: the landing page's signature. Decorative. */
export function WaxSeal({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden focusable="false" className={className}>
      <path d={SEAL} fill="var(--color-wax)" />
      <circle cx="60" cy="60" r="42" fill="none" stroke="var(--color-wax-2)" strokeWidth="2" />
      <circle cx="60.7" cy="60.8" r="42" fill="none" stroke="var(--color-wax-hi)" strokeWidth=".75" opacity=".55" />
      <path d={BUBBLE} fillRule="evenodd" fill="var(--color-wax-lo)" transform="translate(1 1.2)" />
      <path d={BUBBLE} fillRule="evenodd" fill="var(--color-wax-hi)" />
    </svg>
  );
}

/** Mark and serif wordmark. The wordmark is a logo and sits outside a screen's type scale. */
export function Wordmark({ size = 28, className = '', markClassName = '', textClassName = 'text-2xl' }: { size?: number; className?: string; markClassName?: string; textClassName?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <Mark size={size} className={markClassName} />
      <span className={`serif font-normal tracking-[-0.01em] ${textClassName}`} style={{ lineHeight: 1 }}>
        Confidant
      </span>
    </span>
  );
}

export const REPO_URL = 'https://github.com/I-can-do-everything/confidant';

export const AUTHOR = {
  name: 'Murtaza Qureshi',
  bio: 'A software developer working across full-stack development, AI and machine learning engineering, and design.',
  links: [
    { label: 'GitHub', href: 'https://github.com/I-can-do-everything' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/murtaza-qureshi/' },
    { label: 'Personal site', href: 'https://murtaza-qureshi.vercel.app/' },
  ],
};

/** The author's three links, each opening in a new tab. */
export function AuthorLinks({ className = '', iconClassName = '' }: { className?: string; iconClassName?: string }) {
  return (
    <span className={className}>
      {AUTHOR.links.map((l) => (
        <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center gap-1 no-underline">
          {l.label}
          <ArrowUpRight size={13} aria-hidden className={iconClassName} />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ))}
    </span>
  );
}
