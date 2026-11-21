import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import { api } from '../../lib/api';

/** A Pochi la Biashara payment M-PESA's SMS told Faida about (see the SMS inbox in Settings). */
interface PochiArrival {
  id: string;
  code: string;
  amountCents: number;
  customerName: string;
  phone: string;
  /** PENDING (usable), MATCHED (already paid a sale), SUSPECT (not sent by M-PESA: never accept). */
  status: 'PENDING' | 'MATCHED' | 'SUSPECT' | string;
  createdAt: string;
}

const MPESA_CODE = /^[A-Z0-9]{10}$/;
const fmt = (cents: number) => `KES ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const ago = (iso: string) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return new Date(iso).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' });
};

interface Props {
  totalCents: number;
  isProcessing: boolean;
  onConfirm: (code: string) => void;
}

/**
 * Taking a Pochi la Biashara payment. With the SMS inbox set up, the payments M-PESA has confirmed appear here within
 * seconds and the cashier taps the right one; the server still checks it. Without the inbox, the cashier types the code
 * from the customer's message and the server makes sure it is a real code that has never paid for another sale.
 */
export default function PochiPanel({ totalCents, isProcessing, onConfirm }: Props) {
  const [code, setCode] = useState('');
  const { data: inbox } = useQuery<{ active: boolean }>({
    queryKey: ['sms-inbox-active'],
    queryFn: () => api.get('/payments/sms-inbox'),
    staleTime: 60_000,
    retry: false,
  });
  const inboxOn = inbox?.active === true;
  const { data: arrivals = [], isFetching } = useQuery<PochiArrival[]>({
    queryKey: ['pochi-recent'],
    queryFn: () => api.get('/payments/pochi/recent'),
    refetchInterval: 4000,
    enabled: inbox ? inboxOn : true,
  });

  const open = useMemo(() => arrivals.filter((a) => a.status === 'PENDING' || a.status === 'SUSPECT'), [arrivals]);
  const exact = open.filter((a) => a.status === 'PENDING' && a.amountCents === totalCents);
  // One exact match is almost certainly this customer: pick it, the cashier still confirms.
  useEffect(() => {
    if (!code && exact.length === 1) setCode(exact[0].code);
  }, [exact.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const typed = code.replace(/\s+/g, '').toUpperCase();
  const picked = arrivals.find((a) => a.code === typed);
  const suspect = picked?.status === 'SUSPECT';
  const short = picked && picked.status === 'PENDING' && picked.amountCents < totalCents;
  const valid = MPESA_CODE.test(typed) && !suspect && !short && (!inboxOn || picked?.status === 'PENDING');

  return (
    <div className="space-y-4">
      <div className="bg-green-50 border border-green-200 rounded-xl p-3">
        <p className="text-sm font-semibold text-green-800 mb-0.5 flex items-center gap-1.5"><Wallet className="w-4 h-4" /> Pochi la Biashara · {fmt(totalCents)}</p>
        <p className="text-xs text-green-700">
          {inboxOn
            ? 'Payments M-PESA confirms on your Pochi phone appear below. Tap the customer\'s payment, then confirm.'
            : 'Ask for the M-Pesa message and type its code. Faida refuses a code that has already paid for another sale. Set up the SMS inbox in Settings and payments will appear here by themselves.'}
        </p>
      </div>

      {inboxOn && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>Arrived in the last 12 hours</span>
            {isFetching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          </div>
          {open.length === 0 ? (
            <div className="text-sm text-gray-500 border border-dashed border-gray-300 rounded-xl p-4 text-center">
              Waiting for M-PESA's message… it usually arrives a few seconds after the customer pays.
            </div>
          ) : (
            <ul className="space-y-2 max-h-56 overflow-y-auto" aria-label="Pochi payments that arrived">
              {open.map((a) => {
                const isSuspect = a.status === 'SUSPECT';
                const selected = typed === a.code;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => setCode(a.code)}
                      aria-pressed={selected}
                      className={`w-full text-left rounded-xl border p-3 transition-colors ${
                        isSuspect ? 'border-red-300 bg-red-50' : selected ? 'border-green-500 bg-green-50 ring-2 ring-green-200' : 'border-gray-200 hover:border-green-400'
                      }`}
                    >
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="font-semibold text-gray-900 truncate">{a.customerName}</span>
                        <span className={`font-bold ${a.amountCents === totalCents && !isSuspect ? 'text-green-700' : 'text-gray-900'}`}>{fmt(a.amountCents)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-gray-500 mt-0.5">
                        <span className="font-mono">{a.code}{a.phone ? ` · ${a.phone}` : ''}</span>
                        <span>{ago(a.createdAt)}</span>
                      </div>
                      {isSuspect && (
                        <p className="mt-1.5 text-xs font-semibold text-red-700 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Not sent by M-PESA. Do not accept.</p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div>
        <label htmlFor="pochi-code" className="block text-sm font-medium text-gray-700 mb-1">M-Pesa code</label>
        <input
          id="pochi-code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={12}
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. SKL3ABCD12"
          className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl font-mono text-lg tracking-widest uppercase focus:outline-none focus:border-green-500"
        />
        {suspect && <p className="mt-1.5 text-sm text-red-700 font-medium">This message did not come from M-PESA. Ask the customer to pay again.</p>}
        {short && <p className="mt-1.5 text-sm text-amber-700">M-PESA received {fmt(picked!.amountCents)}, less than the bill. Take the rest another way first.</p>}
        {inboxOn && MPESA_CODE.test(typed) && !picked && <p className="mt-1.5 text-sm text-gray-500">No message for this code yet. Wait a moment for the SMS.</p>}
        {picked?.status === 'PENDING' && !short && (
          <p className="mt-1.5 text-sm text-green-700 flex items-center gap-1"><ShieldCheck className="w-4 h-4" /> Confirmed by M-PESA: {picked.customerName}, {fmt(picked.amountCents)}</p>
        )}
      </div>

      <button
        type="button"
        onClick={() => onConfirm(typed)}
        disabled={!valid || isProcessing}
        className="w-full py-3.5 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
      >
        {isProcessing ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
        {isProcessing ? 'Processing…' : `Confirm Pochi payment · ${fmt(totalCents)}`}
      </button>
    </div>
  );
}
