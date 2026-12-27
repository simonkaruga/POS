import { X } from 'lucide-react';
import type { ApiItem, ItemVariant, PriceLevel } from '../../stores/pos';

interface Props {
  item: ApiItem;
  priceLevel: PriceLevel;
  onPick: (variant: ItemVariant) => void;
  onClose: () => void;
}

/** The variant's price for the till's price level, as the server works it out: that level's price, else retail. */
export function variantPrice(v: ItemVariant, level: PriceLevel): number {
  if (level === 'WHOLESALE' && v.wholesalePriceCents) return v.wholesalePriceCents;
  if (level === 'VIP' && v.vipPriceCents) return v.vipPriceCents;
  return v.retailPriceCents;
}

/**
 * Which size or colour is being sold. Each one shows its price and, when it keeps its own count, how many are on the
 * shelf, so the cashier sees "size 42: 0 left" before ringing it up. One that is out can still be picked; the server
 * decides, by the shop's oversell setting, whether the sale goes through.
 */
export default function VariantPicker({ item, priceLevel, onPick, onClose }: Props) {
  const variants = item.variants ?? [];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="variant-picker-title">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl p-6 max-w-md w-full">
        <div className="flex justify-between items-center mb-1">
          <h3 id="variant-picker-title" className="font-bold text-gray-900 dark:text-white text-base">Which one?</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">{item.name}</p>
        <div className="grid grid-cols-2 gap-2 max-h-[60vh] overflow-y-auto">
          {variants.map((v) => {
            const out = v.trackStock && (v.currentStock ?? 0) <= 0;
            return (
              <button
                key={v.id}
                onClick={() => onPick(v)}
                className={`text-left px-3 py-3 rounded-xl border-2 transition-all ${out ? 'border-gray-200 opacity-70' : 'border-gray-200 hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20'}`}
              >
                <p className="font-semibold text-gray-900 dark:text-white truncate">{v.name}</p>
                <p className="text-sm font-bold text-blue-600 dark:text-blue-400">KES {(variantPrice(v, priceLevel) / 100).toLocaleString('en-KE')}</p>
                {v.trackStock && (
                  <p className={`text-xs font-medium ${out ? 'text-red-500' : 'text-green-600'}`}>
                    {out ? 'None left' : `${v.currentStock} in stock`}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
