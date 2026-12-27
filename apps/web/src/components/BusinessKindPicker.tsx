import { BUSINESS_KINDS } from '@pos/shared';
import {
  BedDouble, Fuel, Hammer, Monitor, Pill, Scissors, ShoppingCart, Sparkles, Sprout, Store, Truck, UtensilsCrossed, Wine, Zap,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  DUKA: Store, SUPERMARKET: ShoppingCart, HARDWARE: Hammer, RESTAURANT: UtensilsCrossed, BAR: Wine, FAST_FOOD: Zap,
  HOTEL: BedDouble, PHARMACY: Pill, AGROVET: Sprout, FUEL: Fuel, CYBER: Monitor, SALON: Scissors, DISTRIBUTOR: Truck, OTHER: Sparkles,
};

/**
 * "What kind of business is it?" as one tap at sign-up. The choice sets up the right till, menu and modules, so a
 * pharmacy opens on prescriptions and a petrol station on its pumps. It can be changed later in Settings.
 */
export default function BusinessKindPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const chosen = BUSINESS_KINDS.find((k) => k.id === value);
  return (
    <fieldset>
      <legend className="block text-sm font-medium text-gray-700 mb-1">What kind of business is it?</legend>
      <div role="radiogroup" aria-label="Kind of business" className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {BUSINESS_KINDS.map((k) => {
          const Icon = ICONS[k.id] ?? Store;
          const on = k.id === value;
          return (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(k.id)}
              title={k.hint}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-2.5 text-center transition-colors ${
                on ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden />
              <span className="text-[11px] font-semibold leading-tight">{k.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-gray-500 mt-1.5 min-h-[1rem]">{chosen ? `Set up for: ${chosen.hint}. You can change this later.` : 'Pick the closest one: it sets up the right screens for you.'}</p>
    </fieldset>
  );
}
