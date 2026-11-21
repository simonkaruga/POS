import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronDown, ChevronUp, FileCheck2, Phone, RefreshCw, ShieldCheck, Undo2, X } from 'lucide-react';
import { api } from '../lib/api';
import { Badge, Button, EmptyState, ErrorState, PageHeader, Segmented, StatTile } from '../components/ui';
import { useDialog } from '../components/Dialog';

interface Line { seq: number; name: string; qty: number; unit: string; priceKes: number; taxType: string; totalKes: number }
interface SupplierInvoice {
  id: string;
  spplrTin: string;
  spplrNm: string;
  spplrInvcNo: number;
  rcptTyCd: string;
  salesDt: string;
  totAmtCents: number;
  totTaxAmtCents: number;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'FAILED';
  invcNo: number | null;
  error: string | null;
  note: string | null;
  supplierId: string | null;
  purchaseOrderId: string | null;
  lines: Line[];
}
interface Bucket { count: number; totalCents: number; vatCents: number }
interface Summary {
  year: number;
  confirmed: Bucket;
  pending: Bucket;
  rejected: Bucket;
  uncovered: {
    count: number;
    valueCents: number;
    orders: Array<{ purchaseOrderId: string; poNumber: string; supplierInvoiceNumber: string | null; valueCents: number; lastReceived: string | null; supplier: { id: string; name: string; kraPin: string | null; phone: string | null } }>;
  };
  lastFetchedAt: string | null;
}
interface PurchaseOrderLite { id: string; poNumber: string; status: string; supplier?: { name: string } }

const kes = (cents: number) => `KES ${(cents / 100).toLocaleString('en-KE', { maximumFractionDigits: 0 })}`;
const day = (yyyymmdd: string) => (/^\d{8}$/.test(yyyymmdd) ? new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T12:00:00`).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const kraStamp = (s: string | null) => (s && /^\d{14}$/.test(s) ? new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:00+03:00`).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

const STATUS: Record<SupplierInvoice['status'], { label: string; tone: 'warning' | 'success' | 'neutral' | 'danger' }> = {
  PENDING: { label: 'To review', tone: 'warning' },
  CONFIRMED: { label: 'Confirmed at KRA', tone: 'success' },
  REJECTED: { label: 'Not ours', tone: 'neutral' },
  FAILED: { label: 'KRA refused', tone: 'danger' },
};

/**
 * Supplier eTIMS invoices. Since January 2026 KRA checks the expenses on an income-tax return against eTIMS: this is
 * where an owner sees every invoice suppliers filed against the business PIN, confirms the real ones to KRA, and finds
 * the goods received that no eTIMS invoice covers yet, while there is still time to ask the supplier for one.
 */
export default function SupplierInvoicesPage() {
  const qc = useQueryClient();
  const { prompt } = useDialog();
  const [filter, setFilter] = useState<'OPEN' | 'CONFIRMED' | 'REJECTED' | 'ALL'>('OPEN');
  const [open, setOpen] = useState<string | null>(null);
  const year = new Date().getFullYear();

  const summary = useQuery<Summary>({ queryKey: ['etims-purchases-summary', year], queryFn: () => api.get(`/etims/purchases/summary?year=${year}`) });
  const list = useQuery<SupplierInvoice[]>({ queryKey: ['etims-purchases', filter], queryFn: () => api.get(`/etims/purchases?status=${filter}`) });
  const orders = useQuery<PurchaseOrderLite[]>({ queryKey: ['purchase-orders-lite'], queryFn: () => api.get('/suppliers/purchase-orders'), staleTime: 60_000 });
  const linkable = useMemo(() => (orders.data ?? []).filter((o) => ['RECEIVED', 'PARTIALLY_RECEIVED', 'CLOSED', 'APPROVED'].includes(o.status)), [orders.data]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['etims-purchases'] });
    void qc.invalidateQueries({ queryKey: ['etims-purchases-summary'] });
  };
  const sync = useMutation({
    mutationFn: () => api.post<{ fetched: number; added: number }>('/etims/purchases/sync', {}),
    onSuccess: (r) => { toast.success(r.added ? `${r.added} new supplier invoice${r.added === 1 ? '' : 's'} from KRA` : 'Up to date: no new supplier invoices'); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const confirm = useMutation({
    mutationFn: (v: { id: string; purchaseOrderId?: string | null }) => api.post(`/etims/purchases/${v.id}/confirm`, { purchaseOrderId: v.purchaseOrderId }),
    onSuccess: () => { toast.success('Confirmed at KRA'); refresh(); },
    onError: (e: Error) => { toast.error(e.message); refresh(); },
  });
  const reject = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.post(`/etims/purchases/${v.id}/reject`, { reason: v.reason }),
    onSuccess: () => { toast.success('Marked as not yours'); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const reopen = useMutation({ mutationFn: (id: string) => api.post(`/etims/purchases/${id}/reopen`, {}), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const link = useMutation({
    mutationFn: (v: { id: string; purchaseOrderId: string | null }) => api.patch(`/etims/purchases/${v.id}/link`, { purchaseOrderId: v.purchaseOrderId }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  async function askReject(inv: SupplierInvoice) {
    const reason = await prompt({ title: `Not yours: ${inv.spplrNm} #${inv.spplrInvcNo}`, placeholder: 'e.g. never delivered, wrong PIN, duplicate' });
    if (reason?.trim()) reject.mutate({ id: inv.id, reason: reason.trim() });
  }

  const s = summary.data;
  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      <PageHeader
        title="Supplier eTIMS invoices"
        subtitle="Every invoice your suppliers filed on KRA eTIMS against your PIN. Confirm the real ones and find purchases with no eTIMS invoice before you file your return."
        icon={<FileCheck2 className="w-6 h-6" />}
        actions={<Button icon={<RefreshCw className="w-4 h-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>Fetch from KRA</Button>}
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex gap-3">
        <AlertTriangle className="w-5 h-5 flex-none mt-0.5" />
        <p>
          <b>Why this matters:</b> from 1 January 2026, KRA checks the income and expenses on your tax return against eTIMS. A purchase
          with no eTIMS invoice behind it can be disallowed. Faida fetches new invoices from KRA every morning. Last fetched: <b>{kraStamp(s?.lastFetchedAt ?? null)}</b>.
        </p>
      </div>

      {summary.error ? (
        <ErrorState error={summary.error} subject="the summary" onRetry={() => void summary.refetch()} />
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile label={`Covered in ${year}`} value={s ? kes(s.confirmed.totalCents) : '…'} note={s ? `${s.confirmed.count} confirmed · VAT ${kes(s.confirmed.vatCents)}` : undefined} tone="success" icon={<ShieldCheck className="w-4 h-4" />} />
          <StatTile label="Waiting for you" value={s ? kes(s.pending.totalCents) : '…'} note={s ? `${s.pending.count} invoice${s.pending.count === 1 ? '' : 's'} to review` : undefined} />
          <StatTile label="Goods with no eTIMS invoice" value={s ? kes(s.uncovered.valueCents) : '…'} note={s ? `${s.uncovered.count} received order${s.uncovered.count === 1 ? '' : 's'}` : undefined} tone={s?.uncovered.count ? 'danger' : 'neutral'} icon={<AlertTriangle className="w-4 h-4" />} />
          <StatTile label="Marked not ours" value={s ? String(s.rejected.count) : '…'} note={s ? kes(s.rejected.totalCents) : undefined} />
        </div>
      )}

      {s && s.uncovered.count > 0 && (
        <section className="rounded-xl border border-red-200 bg-white" aria-labelledby="uncovered-title">
          <div className="p-4 border-b border-red-100">
            <h2 id="uncovered-title" className="font-semibold text-gray-900">Received, but no eTIMS invoice linked yet</h2>
            <p className="text-sm text-gray-600">Ask these suppliers for an eTIMS invoice with your KRA PIN on it. When it arrives here, link it to the order.</p>
          </div>
          <ul className="divide-y divide-gray-100">
            {s.uncovered.orders.slice(0, 8).map((o) => (
              <li key={o.purchaseOrderId} className="p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-medium text-gray-900">{o.supplier.name} <span className="text-gray-500 font-normal">· {o.poNumber}</span></p>
                  <p className="text-gray-500">{o.supplier.kraPin ? `PIN ${o.supplier.kraPin}` : 'No KRA PIN saved for this supplier'}{o.lastReceived ? ` · received ${new Date(o.lastReceived).toLocaleDateString('en-KE')}` : ''}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-gray-900">{kes(o.valueCents)}</span>
                  {o.supplier.phone && <a href={`tel:${o.supplier.phone}`} className="inline-flex items-center gap-1 text-blue-700 font-medium"><Phone className="w-4 h-4" /> Call</a>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          items={[{ id: 'OPEN', label: 'To review' }, { id: 'CONFIRMED', label: 'Confirmed' }, { id: 'REJECTED', label: 'Not ours' }, { id: 'ALL', label: 'All' }]}
        />
      </div>

      {list.error ? (
        <ErrorState error={list.error} subject="supplier invoices" onRetry={() => void list.refetch()} />
      ) : list.isLoading ? (
        <div className="h-40 rounded-xl bg-gray-100 animate-pulse" />
      ) : !list.data?.length ? (
        <EmptyState
          icon={<FileCheck2 className="w-6 h-6" />}
          title={filter === 'OPEN' ? 'Nothing to review' : 'No supplier invoices here'}
          description={filter === 'OPEN' ? 'New invoices your suppliers file against your PIN appear here. Use "Fetch from KRA" to check now.' : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {list.data.map((inv) => {
            const st = STATUS[inv.status];
            const expanded = open === inv.id;
            return (
              <li key={inv.id} className="rounded-xl border border-gray-200 bg-white">
                <div className="p-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-gray-900">{inv.spplrNm}</p>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {inv.rcptTyCd === 'R' && <Badge tone="neutral">Credit note</Badge>}
                    </div>
                    <p className="text-sm text-gray-500 mt-0.5">
                      Invoice #{inv.spplrInvcNo} · {day(inv.salesDt)} · PIN {inv.spplrTin}{inv.invcNo ? ` · our purchase no. ${inv.invcNo}` : ''}
                    </p>
                    {inv.status === 'FAILED' && inv.error && <p className="text-sm text-red-700 mt-1">{inv.error}</p>}
                    {inv.status === 'REJECTED' && inv.note && <p className="text-sm text-gray-600 mt-1">Reason: {inv.note}</p>}
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold text-gray-900 tabular-nums">{kes(inv.totAmtCents)}</p>
                    <p className="text-xs text-gray-500">VAT {kes(inv.totTaxAmtCents)}</p>
                  </div>
                </div>

                <div className="px-4 pb-4 flex flex-wrap items-center gap-2">
                  {inv.status !== 'REJECTED' && (
                    <label className="text-sm text-gray-600 flex items-center gap-2">
                      <span className="whitespace-nowrap">Purchase order</span>
                      <select
                        value={inv.purchaseOrderId ?? ''}
                        onChange={(e) => link.mutate({ id: inv.id, purchaseOrderId: e.target.value || null })}
                        className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm max-w-[16rem]"
                        aria-label={`Purchase order for ${inv.spplrNm} invoice ${inv.spplrInvcNo}`}
                      >
                        <option value="">Not linked</option>
                        {linkable.map((o) => <option key={o.id} value={o.id}>{o.poNumber}{o.supplier?.name ? ` · ${o.supplier.name}` : ''}</option>)}
                      </select>
                    </label>
                  )}
                  <div className="flex-1" />
                  <Button variant="ghost" size="sm" icon={expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} onClick={() => setOpen(expanded ? null : inv.id)}>
                    {inv.lines.length} line{inv.lines.length === 1 ? '' : 's'}
                  </Button>
                  {(inv.status === 'PENDING' || inv.status === 'FAILED') && (
                    <>
                      <Button variant="secondary" size="sm" icon={<X className="w-4 h-4" />} onClick={() => void askReject(inv)}>Not ours</Button>
                      <Button variant="success" size="sm" icon={<Check className="w-4 h-4" />} loading={confirm.isPending && confirm.variables?.id === inv.id} onClick={() => confirm.mutate({ id: inv.id, purchaseOrderId: inv.purchaseOrderId })}>
                        {inv.status === 'FAILED' ? 'Try again' : 'Confirm at KRA'}
                      </Button>
                    </>
                  )}
                  {inv.status === 'REJECTED' && <Button variant="ghost" size="sm" icon={<Undo2 className="w-4 h-4" />} onClick={() => reopen.mutate(inv.id)}>Reopen</Button>}
                </div>

                {expanded && (
                  <div className="border-t border-gray-100 overflow-x-auto">
                    <table className="w-full text-sm min-w-[520px]">
                      <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wide">
                        <tr><th className="text-left px-4 py-2">Item</th><th className="text-right px-4 py-2">Qty</th><th className="text-right px-4 py-2">Price</th><th className="text-center px-4 py-2">Tax</th><th className="text-right px-4 py-2">Total</th></tr>
                      </thead>
                      <tbody>
                        {inv.lines.map((l) => (
                          <tr key={l.seq} className="border-t border-gray-100">
                            <td className="px-4 py-2 text-gray-900">{l.name}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{l.qty} {l.unit}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{l.priceKes.toLocaleString('en-KE')}</td>
                            <td className="px-4 py-2 text-center">{l.taxType}</td>
                            <td className="px-4 py-2 text-right tabular-nums font-medium">{l.totalKes.toLocaleString('en-KE')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
