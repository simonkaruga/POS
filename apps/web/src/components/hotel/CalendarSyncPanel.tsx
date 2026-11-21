import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CalendarClock, Check, Copy, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api, getApiUrl } from '../../lib/api';

interface Feed { id: string; name: string; url: string; lastSyncedAt: string | null; lastError: string | null; blocks: number; exportPath: string }
interface Room { id: string; number: string; type: string; exportPath: string; feeds: Feed[] }

const absolute = (path: string) => {
  const base = getApiUrl();
  const root = /^https?:\/\//.test(base) ? base : `${window.location.origin}${base}`;
  return `${root.replace(/\/$/, '')}${path}`;
};

function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex gap-2">
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} className="flex-1 min-w-0 px-2 py-1.5 border rounded text-xs font-mono bg-gray-50" />
      <button type="button" onClick={() => void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
        className="px-2 border rounded text-xs inline-flex items-center gap-1 hover:bg-gray-50">{done ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}</button>
    </div>
  );
}

/**
 * Calendar sync (iCal) with Airbnb, Booking.com and others. Paste each channel's calendar address into the room here,
 * and paste the room's Faida address into the channel: nights sold in one place close in the others.
 */
export default function CalendarSyncPanel() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState<string | null>(null);
  const [name, setName] = useState('Airbnb');
  const [url, setUrl] = useState('');
  const { data: rooms = [], isLoading, error } = useQuery<Room[]>({ queryKey: ['hotel-calendar'], queryFn: () => api.get('/hotel-calendar') });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['hotel-calendar'] });
  const add = useMutation({
    mutationFn: (roomId: string) => api.post(`/hotel-calendar/rooms/${roomId}/feeds`, { name, url }),
    onSuccess: () => { toast.success(`${name} calendar added`); setAdding(null); setUrl(''); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const sync = useMutation({ mutationFn: (roomId: string) => api.post(`/hotel-calendar/rooms/${roomId}/sync`, {}), onSuccess: () => { toast.success('Calendars refreshed'); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const remove = useMutation({ mutationFn: (feedId: string) => api.delete(`/hotel-calendar/feeds/${feedId}`), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });

  if (error) return <p className="text-sm text-red-600">{(error as Error).message}</p>;
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 flex gap-3">
        <CalendarClock className="w-5 h-5 flex-none mt-0.5" />
        <div className="space-y-1">
          <p><b>How it works.</b> In Airbnb (Calendar, Availability, Sync calendars) or Booking.com (Rates & Availability, Sync calendars):</p>
          <ol className="list-decimal pl-5">
            <li>Export the channel's calendar address and add it to the room below. Faida checks it every 30 minutes and will not let the desk sell those nights.</li>
            <li>Copy the room's Faida address shown under that channel and import it there, so bookings taken here close the nights online.</li>
          </ol>
        </div>
      </div>

      {isLoading ? <div className="h-24 bg-gray-100 rounded-xl animate-pulse" /> : rooms.length === 0 ? (
        <p className="text-sm text-gray-500">Add rooms first (Restaurant & Hotel, Rooms).</p>
      ) : rooms.map((r) => (
        <section key={r.id} className="rounded-xl border bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Room {r.number} <span className="text-gray-400 font-normal text-sm">{r.type}</span></h3>
            <div className="flex gap-2">
              {r.feeds.length > 0 && <button type="button" onClick={() => sync.mutate(r.id)} className="text-sm px-3 py-1.5 border rounded inline-flex items-center gap-1 hover:bg-gray-50"><RefreshCw className="w-3.5 h-3.5" /> Refresh now</button>}
              <button type="button" onClick={() => setAdding(adding === r.id ? null : r.id)} className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add channel</button>
            </div>
          </div>

          {adding === r.id && (
            <div className="grid sm:grid-cols-[10rem_1fr_auto] gap-2 items-end">
              <label className="text-xs font-medium text-gray-600">Channel
                <select value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full border rounded px-2 py-1.5 text-sm">
                  {['Airbnb', 'Booking.com', 'Expedia', 'VRBO', 'Google', 'Other'].map((n) => <option key={n}>{n}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-gray-600">The channel's calendar address (.ics)
                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.airbnb.com/calendar/ical/....ics" className="mt-1 w-full border rounded px-2 py-1.5 text-sm" />
              </label>
              <button type="button" disabled={!url.startsWith('https://') || add.isPending} onClick={() => add.mutate(r.id)} className="px-3 py-1.5 bg-green-600 text-white rounded text-sm disabled:opacity-50">{add.isPending ? 'Checking…' : 'Add'}</button>
            </div>
          )}

          {r.feeds.length === 0 ? (
            <div className="text-sm text-gray-600 space-y-1">
              <p>No channels yet. This room's Faida calendar, for any channel to import:</p>
              <CopyField value={absolute(r.exportPath)} label={`Room ${r.number} calendar address`} />
            </div>
          ) : (
            <ul className="divide-y border rounded">
              {r.feeds.map((f) => (
                <li key={f.id} className="p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{f.name}</span>
                    <span className={f.lastError ? 'text-red-600 flex items-center gap-1' : 'text-gray-500'}>
                      {f.lastError ? <><AlertTriangle className="w-3.5 h-3.5" /> {f.lastError}</> : f.lastSyncedAt ? `${f.blocks} booked period${f.blocks === 1 ? '' : 's'} · checked ${new Date(f.lastSyncedAt).toLocaleString('en-KE', { timeStyle: 'short', dateStyle: 'short' })}` : 'Not checked yet'}
                    </span>
                    <button type="button" onClick={() => remove.mutate(f.id)} aria-label={`Remove ${f.name}`} className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Import this address into {f.name}:</p>
                    <CopyField value={absolute(f.exportPath)} label={`Faida calendar for ${f.name}`} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
