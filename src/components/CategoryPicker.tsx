import { CATEGORIES, CATEGORY_MAP } from '../core/categories';

export function CategoryLabel({ id, className = '' }: { id: string; className?: string }) {
  const c = CATEGORY_MAP[id];
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span aria-hidden>{c?.emoji ?? '📦'}</span>
      {c?.label ?? id}
    </span>
  );
}

export function CategorySelect({ value, onChange, className = '', ariaLabel }: { value: string; onChange: (v: string) => void; className?: string; ariaLabel?: string }) {
  return (
    <select
      aria-label={ariaLabel ?? 'Category'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`rounded-md border border-transparent bg-transparent py-1 pl-1 pr-6 text-sm text-ink hover:border-line focus:border-s1 focus:outline-none ${className}`}
    >
      {CATEGORIES.map((c) => (
        <option key={c.id} value={c.id} className="bg-panel">
          {c.emoji} {c.label}
        </option>
      ))}
    </select>
  );
}
