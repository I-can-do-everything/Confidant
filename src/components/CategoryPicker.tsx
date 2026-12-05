import { createContext, useContext } from 'react';
import { CATEGORIES, CATEGORY_MAP } from '../core/categories';
import { slotColor } from '../lib/analysis';
import { Swatch } from './ui';

/**
 * The five largest spending categories over all the data, which hold chart colour slots one to five.
 * Every swatch in the app reads it, so a category has the same colour on every page.
 */
export const SlotsContext = createContext<string[]>([]);

export const useCategoryColor = () => {
  const slots = useContext(SlotsContext);
  return (id: string) => slotColor(id, slots);
};

export function CategorySwatch({ id, className = '' }: { id: string; className?: string }) {
  const color = useCategoryColor();
  return <Swatch color={color(id)} className={className} />;
}

export const categoryLabel = (id: string) => CATEGORY_MAP[id]?.label ?? id;

export function CategoryLabel({ id, className = '' }: { id: string; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      <CategorySwatch id={id} />
      <span className="truncate">{categoryLabel(id)}</span>
    </span>
  );
}

/** A borderless select that shows its category's swatch; its border appears on hover and focus. */
export function CategorySelect({ value, onChange, className = '', ariaLabel }: { value: string; onChange: (v: string) => void; className?: string; ariaLabel?: string }) {
  return (
    <span className={`relative inline-flex min-w-0 items-center ${className}`}>
      <CategorySwatch id={value} className="pointer-events-none absolute left-2.5" />
      <select
        aria-label={ariaLabel ?? 'Category'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="select min-h-8 w-full min-w-0 truncate rounded-sm border border-transparent bg-transparent py-1 pl-7 text-sm text-ink transition-colors duration-150 hover:border-control focus-visible:border-ink"
      >
        {CATEGORIES.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </span>
  );
}
