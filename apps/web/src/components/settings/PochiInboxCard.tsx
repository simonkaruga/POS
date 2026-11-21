import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle, Copy, Loader2, MessageSquare, RefreshCw, Wallet } from 'lucide-react';
import { api, getApiUrl } from '../../lib/api';

interface InboxSettings {
  active: boolean;
  path: string | null;
  lastReceivedAt: string | null;
  received: number;
  suspect: number;
}

/** The full address of the inbox: the API's own origin, which on the website is the same origin as the app. */
function inboxUrl(path: string): string {
  const base = getApiUrl();
  const absolute = /^https?:\/\//.test(base) ? base : `${window.location.origin}${base.startsWith('/') ? '' : '/'}${base}`;
  return `${absolute.replace(/\/$/, '')}${path}`;
}

/**
 * Pochi la Biashara has no Safaricom API, so the owner's Pochi phone forwards M-PESA's SMS here. Owner only: the
 * address is a secret, and changing it cuts off a phone that should no longer forward.
 */
export default function PochiInboxCard() {
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const { data, error, isLoading } = useQuery<InboxSettings>({ queryKey: ['sms-inbox'], queryFn: () => api.get('/payments/sms-inbox'), retry: false });
  const set = (d: InboxSettings) => { qc.setQueryData(['sms-inbox'], d); void qc.invalidateQueries({ queryKey: ['sms-inbox-active'] }); };
  const rotate = useMutation({ mutationFn: () => api.post<InboxSettings>('/payments/sms-inbox/rotate', {}), onSuccess: set });
  const disable = useMutation({ mutationFn: () => api.delete<InboxSettings>('/payments/sms-inbox'), onSuccess: set });

  // Only the owner manages it; for anyone else the card stays out of the way.
  if ((error as { status?: number } | null)?.status === 403) return null;
  const url = data?.path ? inboxUrl(data.path) : '';

  return (
    <section className="p-5 rounded-xl border border-gray-200 bg-white space-y-4" aria-labelledby="pochi-inbox-title">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-green-100 text-green-700 flex items-center justify-center flex-none"><Wallet className="w-5 h-5" /></div>
        <div>
          <h3 id="pochi-inbox-title" className="font-semibold text-gray-900">Pochi la Biashara: confirm payments automatically</h3>
          <p className="text-sm text-gray-600 mt-0.5">
            Safaricom gives no system access to Pochi, so Faida reads M-PESA's confirmation SMS instead. Your Pochi phone forwards
            them to a private address; the till then shows each payment as it arrives and refuses codes that never arrived, were
            already used, or did not come from M-PESA.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : !data?.active ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">Off. The till still takes Pochi: cashiers type the M-Pesa code, and Faida refuses a code that has already paid for another sale.</p>
          <button
            type="button"
            onClick={() => rotate.mutate()}
            disabled={rotate.isPending}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 disabled:opacity-50"
          >
            {rotate.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquare className="w-4 h-4" />} Turn on the SMS inbox
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Your private inbox address</label>
            <div className="flex gap-2">
              <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="flex-1 min-w-0 px-3 py-2.5 border border-gray-300 rounded-lg font-mono text-xs bg-gray-50" aria-label="SMS inbox address" />
              <button
                type="button"
                onClick={() => { void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50"
              >
                {copied ? <CheckCircle className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-xs text-gray-500 mt-1">Keep it private: anyone with it can post messages. Messages not sent by M-PESA are never accepted as payment.</p>
          </div>

          <ol className="list-decimal pl-5 space-y-1.5 text-sm text-gray-700">
            <li>On the phone that receives your Pochi payments, install an SMS forwarder app that can send messages to a web address (search the Play Store for "SMS forwarder webhook").</li>
            <li>Make a rule that forwards messages from <b>MPESA</b> only.</li>
            <li>Paste the address above as the destination, method <b>POST</b>, with the message text and the sender (fields such as <code className="text-xs bg-gray-100 px-1 rounded">text</code> and <code className="text-xs bg-gray-100 px-1 rounded">from</code>).</li>
            <li>Ask someone to send KES 1 to your Pochi. It should appear below within seconds.</li>
          </ol>

          <div className="grid grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg bg-gray-50 p-3"><div className="text-gray-500 text-xs">Last message</div><div className="font-semibold text-gray-900">{data.lastReceivedAt ? new Date(data.lastReceivedAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' }) : 'None yet'}</div></div>
            <div className="rounded-lg bg-gray-50 p-3"><div className="text-gray-500 text-xs">Payments received</div><div className="font-semibold text-gray-900">{data.received}</div></div>
            <div className={`rounded-lg p-3 ${data.suspect ? 'bg-red-50' : 'bg-gray-50'}`}><div className="text-gray-500 text-xs">Not from M-PESA</div><div className={`font-semibold ${data.suspect ? 'text-red-700' : 'text-gray-900'}`}>{data.suspect}</div></div>
          </div>
          {data.suspect > 0 && (
            <p className="flex items-start gap-2 text-sm text-red-700"><AlertTriangle className="w-4 h-4 mt-0.5 flex-none" /> Someone sent your Pochi phone a message pretending to be M-PESA. Faida did not accept it. Check the forwarder only forwards messages from MPESA.</p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => rotate.mutate()} disabled={rotate.isPending} className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
              <RefreshCw className="w-4 h-4" /> New address
            </button>
            <button type="button" onClick={() => disable.mutate()} disabled={disable.isPending} className="inline-flex items-center gap-2 px-4 py-2 border border-red-200 text-red-700 rounded-lg text-sm font-medium hover:bg-red-50 disabled:opacity-50">
              Turn off
            </button>
          </div>
          <p className="text-xs text-gray-500">A new address stops the old one at once: use it if a phone is lost or changes hands.</p>
        </div>
      )}
    </section>
  );
}
