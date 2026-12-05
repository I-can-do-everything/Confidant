import {
  ArrowLeftRight,
  Banknote,
  Briefcase,
  Car,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Landmark,
  Lightbulb,
  Package,
  Plane,
  Receipt,
  Repeat,
  Scissors,
  Shield,
  ShoppingBag,
  ShoppingBasket,
  Ticket,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { CATEGORIES, CATEGORY_MAP } from '../core/categories';

/** One consistent line-icon per category (src/core keeps its emoji field unchanged; the UI never shows it). */
const ICONS: Record<string, LucideIcon> = {
  income: Briefcase,
  housing: House,
  utilities: Lightbulb,
  groceries: ShoppingBasket,
  dining: UtensilsCrossed,
  transport: Car,
  subscriptions: Repeat,
  shopping: ShoppingBag,
  health: HeartPulse,
  insurance: Shield,
  entertainment: Ticket,
  travel: Plane,
  education: GraduationCap,
  personal: Scissors,
  gifts: Gift,
  fees: Landmark,
  taxes: Receipt,
  cash: Banknote,
  transfer: ArrowLeftRight,
  other: Package,
};

export function CategoryIcon({ id, size = 14, className = '' }: { id: string; size?: number; className?: string }) {
  const Icon = Object.hasOwn(ICONS, id) ? ICONS[id] : Package;
  return <Icon size={size} aria-hidden className={`shrink-0 text-ink-3 ${className}`} />;
}

export const categoryLabel = (id: string) => CATEGORY_MAP[id]?.label ?? id;

export function CategoryLabel({ id, className = '' }: { id: string; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      <CategoryIcon id={id} />
      <span className="truncate">{categoryLabel(id)}</span>
    </span>
  );
}

export function CategorySelect({ value, onChange, className = '', ariaLabel }: { value: string; onChange: (v: string) => void; className?: string; ariaLabel?: string }) {
  return (
    <span className={`relative inline-flex min-w-0 items-center ${className}`}>
      <CategoryIcon id={value} className="pointer-events-none absolute left-2" />
      <select
        aria-label={ariaLabel ?? 'Category'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-8 w-full min-w-0 truncate rounded-md border border-transparent bg-transparent py-1 pl-7 pr-2 text-sm text-ink transition-colors duration-150 hover:border-line-strong focus-visible:border-accent"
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
