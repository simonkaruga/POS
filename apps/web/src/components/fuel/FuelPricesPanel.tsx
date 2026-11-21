import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarClock, History, X } from 'lucide-react';
import { api } from '../../lib/api';

interface Grade { id: string; name: string; code: string; pricePerLitreCents: number; isActive: boolean }
interface PriceChange { id: string; gradeId: string; oldPriceCents: number | null; newPriceCents: number; effectiveAt: string; status: 'SCHEDULED' | 'APPLIED' | 'CANCELLED'; note: string | null }

const kes = (c: number) => `KES ${(c / 100).toFixed(2)}`;
/** A Date as the value of a datetime-local input, in the browser's own time zone. */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const when = (iso: string) => new Date(iso).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * EPRA sets Kenya's pump prices for each month from midnight on the 15th. Enter the new prices once, ahead of time;
 * Faida puts them on the pumps at the minute they take effect and keeps the history.
 */
export default function FuelPricesPanel({ grades, storeId }: { grades: Grade[]; storeId: string }) {
  const qc = useQueryClient();
  const active = grades.filter((g) => g.isActive);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [at, setAt] = useState('');

  const { data: epra } = useQuery<{ effectiveAt: string }>({ queryKey: ['fuel-next-epra'], queryFn: () => api.get('/fuel-pump/price-changes/next-epra'), staleTime: 3600_000 });
  useEffect(() => { if (epra && !at) setAt(toLocalInput(new Date(epra.effectiveAt))); }, [epra]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: changes = [] } = useQuery<PriceChange[]>({ queryKey: ['fuel-price-changes', storeId], queryFn: () => api.get(`/fuel-pump/price-changes${storeId ? `?storeId=${storeId}` : ''}`), refetchInterval: 60_000 });
  const gradeName = useMemo(() => Object.fromEntries(grades.map((g) => [g.id, g.name])), [grades]);
  const scheduled = changes.filter((c) => c.status === 'SCHEDULED');
  const history = changes.filter((c) => c.status === 'APPLIED').slice(0, 12);

  const refresh = () => { void qc.invalidateQueries({ queryKey: ['fuel-price-changes'] }); void qc.invalidateQueries({ queryKey: ['fuel-grades'] }); };
  const schedule = useMutation({
    mutationFn: () => api.post('/fuel-pump/price-changes', {
      effectiveAt: at ? new Date(at).toISOString() : undefined,
      changes: Object.entries(prices).filter(([, v]) => v.trim() !== '').map(([gradeId, v]) => ({ gradeId, newPriceCents: Math.round(Number(v) * 100) })),
    }),
    onSuccess: () => { toast.success(new Date(at) <= new Date() ? 'New prices are on the pumps' : `New prices scheduled for ${when(new Date(at).toISOString())}`); setPrices({}); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const cancel = useMutation({ mutationFn: (id: string) => api.delete(`/fuel-pump/price-changes/${id}`), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const ready = Object.values(prices).some((v) => v.trim() !== '' && Number(v) > 0);

  return (
    <section className="bg-white border rounded-lg p-4 space-y-4" aria-labelledby="fuel-prices-title">
      <div className="flex items-start gap-3">
        <CalendarClock className="w-5 h-5 text-blue-600 mt-0.5" />
        <div>
          <h3 id="fuel-prices-title" className="font-semibold text-sm">Pump prices</h3>
          <p className="text-xs text-gray-500">Enter EPRA's new prices when they are published. Faida changes the pumps at the time you set (default: 00:00 on the 15th).</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {active.map((g) => (
          <label key={g.id} className="text-sm">
            <span className="block text-gray-700 font-medium">{g.name} <span className="text-gray-400 font-normal">now {kes(g.pricePerLitreCents)}</span></span>
            <input type="number" min="0" step="0.01" placeholder="New price per litre (KES)" value={prices[g.id] ?? ''}
              onChange={(e) => setPrices((p) => ({ ...p, [g.id]: e.target.value }))} className="mt-1 w-full border rounded px-3 py-1.5" />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="block text-gray-700 font-medium">Takes effect</span>
          <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="mt-1 border rounded px-3 py-1.5" />
        </label>
        <button type="button" disabled={!ready || schedule.isPending} onClick={() => schedule.mutate()} className="px-4 py-2 bg-blue-600 text-white rounded text-sm font-medium disabled:opacity-50">
          {schedule.isPending ? 'Saving…' : 'Schedule new prices'}
        </button>
      </div>

      {scheduled.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Coming up</p>
          <ul className="divide-y border rounded">
            {scheduled.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{gradeName[c.gradeId] ?? 'Grade'}: {c.oldPriceCents != null ? `${kes(c.oldPriceCents)} → ` : ''}<b>{kes(c.newPriceCents)}</b> on {when(c.effectiveAt)}</span>
                <button type="button" onClick={() => cancel.mutate(c.id)} className="p-1 text-gray-400 hover:text-red-600" aria-label="Cancel this change"><X className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {history.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1 flex items-center gap-1"><History className="w-3.5 h-3.5" /> Price history</p>
          <ul className="text-sm text-gray-700 space-y-1">
            {history.map((c) => (
              <li key={c.id}>{when(c.effectiveAt)} · {gradeName[c.gradeId] ?? 'Grade'}: {c.oldPriceCents != null ? `${kes(c.oldPriceCents)} → ` : ''}{kes(c.newPriceCents)}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
