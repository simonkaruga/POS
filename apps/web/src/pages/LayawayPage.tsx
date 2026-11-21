import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Clock, Layers, Minus, Plus, Receipt, Search, Trash2, UserRound, Wallet, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { useActiveStoreId } from '../lib/useActiveStoreId';
import { AnimatedValue, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Segmented, StatTile } from '../components/ui';
import CustomerSelectModal from '../components/CustomerSelectModal';

interface Line { itemId: string; name: string; quantity: number; unitPriceCents: number; totalCents: number }
interface Layaway {
  id: string;
  customer: { name: string; phone?: string };
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  items: Line[];
  dueDate: string | null;
  createdAt: string;
  payments: Array<{ id: string; amountCents: number; method: string; reference: string | null; createdAt: string }>;
  sale: { id: string; receiptNumber: string | null } | null;
}
interface CatalogItem { id: string; name: string; retailPriceCents: number; barcode?: string | null }
type Method = 'CASH' | 'MPESA' | 'CARD' | 'BANK';

const kes = (cents: number) => `KES ${(cents / 100).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;
const METHODS: Array<{ id: Method; label: string }> = [{ id: 'CASH', label: 'Cash' }, { id: 'MPESA', label: 'M-Pesa' }, { id: 'CARD', label: 'Card' }, { id: 'BANK', label: 'Bank' }];

/** How a payment is taken: amount, method, and a reference for anything that is not cash. */
function PaymentFields({ amount, setAmount, method, setMethod, reference, setReference, max }: {
  amount: string; setAmount: (v: string) => void; method: Method; setMethod: (m: Method) => void; reference: string; setReference: (v: string) => void; max?: number;
}) {
  return (
    <div className="space-y-3">
      <Input label={`Amount (KES)${max ? ` · up to ${kes(max)}` : ''}`} type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" inputClassName="text-lg h-12" />
      <Segmented items={METHODS} value={method} onChange={setMethod} />
      {method !== 'CASH' && (
        <Input label={method === 'MPESA' ? 'M-Pesa code' : 'Reference'} value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder={method === 'MPESA' ? 'e.g. SKL3ABCD12' : 'Slip or reference number'} />
      )}
    </div>
  );
}

function NewLayawayModal({ businessId, storeId, onClose, onDone }: { businessId: string; storeId: string; onClose: () => void; onDone: () => void }) {
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Array<{ item: CatalogItem; quantity: number }>>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [reference, setReference] = useState('');
  const [dueDate, setDueDate] = useState('');

  const { data: catalog = [] } = useQuery<CatalogItem[]>({
    queryKey: ['layaway-items', businessId, storeId],
    queryFn: () => api.get(`/items?businessId=${businessId}&activeOnly=true${storeId ? `&storeId=${storeId}` : ''}`),
    enabled: !!businessId,
  });
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return catalog.filter((i) => i.name.toLowerCase().includes(q) || (i.barcode ?? '').includes(q)).slice(0, 6);
  }, [catalog, search]);
  const total = cart.reduce((s, l) => s + l.item.retailPriceCents * l.quantity, 0);
  const depositCents = Math.round(Number(amount || 0) * 100);

  const create = useMutation({
    mutationFn: () => api.post<Layaway & { completedSale: { receiptNumber: string | null } | null }>(`/businesses/${businessId}/layaway`, {
      storeId,
      customerId: customer!.id,
      items: cart.map((l) => ({ itemId: l.item.id, quantity: l.quantity })),
      deposit: { amountCents: depositCents, method, reference: reference.trim() || undefined },
      dueDate: dueDate || undefined,
    }),
    onSuccess: (r) => {
      toast.success(r.completedSale ? `Paid in full: receipt ${r.completedSale.receiptNumber}` : `Layaway opened for ${customer?.name}`);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const add = (item: CatalogItem) => {
    setCart((c) => (c.some((l) => l.item.id === item.id) ? c.map((l) => (l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l)) : [...c, { item, quantity: 1 }]));
    setSearch('');
  };
  const ready = !!customer && cart.length > 0 && depositCents > 0 && depositCents <= total && (method === 'CASH' || reference.trim().length > 0);

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="New layaway">
      <div className="modal-panel max-w-lg">
        <div className="modal-header flex items-center justify-between"><h2 className="modal-title">New layaway</h2><button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-gray-100"><X className="w-5 h-5" /></button></div>
        <div className="modal-body space-y-4">
          <button type="button" onClick={() => setPickCustomer(true)} className="w-full flex items-center gap-3 p-3 rounded-xl border border-gray-200 hover:border-brand-400 text-left">
            <UserRound className="w-5 h-5 text-gray-500" />
            <span className={customer ? 'font-semibold text-gray-900' : 'text-gray-500'}>{customer ? customer.name : 'Choose the customer'}</span>
          </button>

          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-3.5 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items by name or barcode" className="w-full pl-9 pr-3 py-3 border border-gray-200 rounded-xl text-sm" aria-label="Search items" />
            {matches.length > 0 && (
              <ul className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
                {matches.map((i) => (
                  <li key={i.id}><button type="button" onClick={() => add(i)} className="w-full flex justify-between px-3 py-2.5 text-sm hover:bg-brand-50"><span>{i.name}</span><span className="font-semibold">{kes(i.retailPriceCents)}</span></button></li>
                ))}
              </ul>
            )}
          </div>

          {cart.length > 0 && (
            <ul className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
              {cart.map((l) => (
                <li key={l.item.id} className="flex items-center gap-2 p-2.5 text-sm">
                  <span className="flex-1 min-w-0 truncate">{l.item.name}</span>
                  <button type="button" aria-label="Fewer" onClick={() => setCart((c) => c.map((x) => (x.item.id === l.item.id ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} className="p-1 rounded hover:bg-gray-100"><Minus className="w-4 h-4" /></button>
                  <span className="w-6 text-center tabular-nums">{l.quantity}</span>
                  <button type="button" aria-label="More" onClick={() => setCart((c) => c.map((x) => (x.item.id === l.item.id ? { ...x, quantity: x.quantity + 1 } : x)))} className="p-1 rounded hover:bg-gray-100"><Plus className="w-4 h-4" /></button>
                  <span className="w-24 text-right font-medium tabular-nums">{kes(l.item.retailPriceCents * l.quantity)}</span>
                  <button type="button" aria-label="Remove" onClick={() => setCart((c) => c.filter((x) => x.item.id !== l.item.id))} className="p-1 rounded hover:bg-red-50 text-red-600"><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
              <li className="flex justify-between p-2.5 font-bold"><span>Total, price held</span><span>{kes(total)}</span></li>
            </ul>
          )}

          <div>
            <p className="text-sm font-semibold text-gray-800 mb-2">Deposit today</p>
            <PaymentFields amount={amount} setAmount={setAmount} method={method} setMethod={setMethod} reference={reference} setReference={setReference} max={total || undefined} />
          </div>
          <Input label="Pay by (optional)" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <p className="text-xs text-gray-500">Prices are held at today's price. The goods are handed over, with a KRA receipt, when the last payment is in.</p>
        </div>
        <div className="modal-footer">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="success" disabled={!ready} loading={create.isPending} onClick={() => create.mutate()}>Open layaway</Button>
        </div>
      </div>
      {pickCustomer && <CustomerSelectModal businessId={businessId} onSelect={(id, name) => { setCustomer({ id, name }); setPickCustomer(false); }} onClose={() => setPickCustomer(false)} />}
    </div>
  );
}

export default function LayawayPage() {
  const queryClient = useQueryClient();
  const businessId = useAuthStore((s) => s.user?.businessId ?? '');
  const canCancel = useAuthStore((s) => ['OWNER', 'ADMIN', 'MANAGER'].includes(String(s.user?.role ?? '')));
  const storeId = useActiveStoreId();
  const [view, setView] = useState<'ACTIVE' | 'COMPLETED' | 'CANCELLED'>('ACTIVE');
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<Layaway | null>(null);
  const [cancelling, setCancelling] = useState<Layaway | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [reference, setReference] = useState('');
  const [keep, setKeep] = useState('');

  const { data: layaways = [], isLoading, error, refetch } = useQuery({
    queryKey: ['layaways', businessId],
    queryFn: () => api.get<Layaway[]>(`/businesses/${businessId}/layaway`),
    enabled: !!businessId,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['layaways', businessId] });
  const closePay = () => { setPaying(null); setAmount(''); setReference(''); setMethod('CASH'); };

  const payMutation = useMutation({
    mutationFn: (l: Layaway) => api.post<{ completedSale: { receiptNumber: string | null } | null }>(`/businesses/${businessId}/layaway/${l.id}/payment`, {
      amountCents: Math.round(Number(amount) * 100), method, reference: reference.trim() || undefined,
    }),
    onSuccess: (r) => {
      toast.success(r.completedSale ? `Fully paid. Receipt ${r.completedSale.receiptNumber}: hand over the goods.` : 'Payment recorded');
      refresh(); closePay();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const cancelMutation = useMutation({
    mutationFn: (l: Layaway) => api.post<{ refundedCents: number; keptCents: number }>(`/businesses/${businessId}/layaway/${l.id}/cancel`, { keepCents: Math.round(Number(keep || 0) * 100) }),
    onSuccess: (r) => { toast.success(`Cancelled. Refund ${kes(r.refundedCents)}${r.keptCents ? `, kept ${kes(r.keptCents)}` : ''}.`); refresh(); setCancelling(null); setKeep(''); },
    onError: (e: Error) => toast.error(e.message),
  });

  const active = layaways.filter((l) => l.status === 'ACTIVE');
  const shown = layaways.filter((l) => l.status === view);
  const outstanding = active.reduce((sum, l) => sum + l.remainingCents, 0);
  const held = active.reduce((sum, l) => sum + l.paidCents, 0);
  const overdue = active.filter((l) => l.dueDate && new Date(l.dueDate) < new Date()).length;

  return (
    <div className="p-3 sm:p-6 space-y-5">
      <PageHeader
        title="Layaway"
        subtitle="Goods held for customers who pay in instalments. Deposits go through the drawer; the last payment produces the KRA receipt."
        icon={<Layers className="w-5 h-5" />}
        actions={<Button icon={<Plus className="w-4 h-4" />} onClick={() => setCreating(true)} disabled={!storeId}>New layaway</Button>}
      />

      <div className="stagger grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Active layaways" value={<AnimatedValue value={active.length} />} note={overdue ? `${overdue} past their pay-by date` : undefined} tone={overdue ? 'danger' : 'neutral'} icon={<Layers className="w-4 h-4" />} />
        <StatTile label="Deposits held" value={<AnimatedValue value={held} format={kes} />} note="Owed back if cancelled" icon={<Wallet className="w-4 h-4" />} />
        <StatTile label="Still to collect" value={<AnimatedValue value={outstanding} format={kes} />} icon={<Clock className="w-4 h-4" />} />
      </div>

      <Segmented items={[{ id: 'ACTIVE', label: 'Active', count: active.length }, { id: 'COMPLETED', label: 'Completed' }, { id: 'CANCELLED', label: 'Cancelled' }]} value={view} onChange={setView} />

      <Card className="overflow-hidden">
        <CardHeader title={view === 'ACTIVE' ? 'Active layaways' : view === 'COMPLETED' ? 'Completed' : 'Cancelled'} />
        {error ? (
          <ErrorState error={error} subject="layaways" onRetry={() => void refetch()} />
        ) : isLoading ? (
          <div className="p-5 space-y-3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 w-full" />)}</div>
        ) : shown.length === 0 ? (
          <EmptyState icon={<Layers className="w-6 h-6" />} title={view === 'ACTIVE' ? 'No active layaways' : 'Nothing here yet'} description={view === 'ACTIVE' ? 'Open one with "New layaway": choose the customer, the items and the deposit.' : undefined} />
        ) : (
          <ul className="divide-y divide-gray-100">
            {shown.map((l) => {
              const progress = l.totalCents > 0 ? Math.min(100, (l.paidCents / l.totalCents) * 100) : 0;
              const late = l.status === 'ACTIVE' && l.dueDate && new Date(l.dueDate) < new Date();
              return (
                <li key={l.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-gray-900">{l.customer.name}</span>
                      {late && <Badge tone="danger">Past pay-by date</Badge>}
                      {l.sale?.receiptNumber && <Badge tone="success" icon={<Receipt className="w-3 h-3" />}>{l.sale.receiptNumber}</Badge>}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{(l.items ?? []).map((i) => `${i.quantity} × ${i.name}`).join(', ') || 'Items not recorded (older layaway)'}</p>
                    <div className="flex items-center gap-2 mt-2">
                      <div className="flex-1 max-w-xs bg-gray-200 rounded-full h-2 overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><div className="bar-fill bg-green-600 h-2 rounded-full" style={{ width: `${progress}%` }} /></div>
                      <span className="text-xs text-gray-600 tabular-nums">{kes(l.paidCents)} of {kes(l.totalCents)}</span>
                    </div>
                  </div>
                  {l.status === 'ACTIVE' && (
                    <div className="flex gap-2 sm:justify-end">
                      {canCancel && <Button size="sm" variant="ghost" onClick={() => setCancelling(l)}>Cancel</Button>}
                      <Button size="sm" onClick={() => { setPaying(l); setAmount(String(l.remainingCents / 100)); }}>Take payment · {kes(l.remainingCents)} left</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {creating && <NewLayawayModal businessId={businessId} storeId={storeId} onClose={() => setCreating(false)} onDone={() => { setCreating(false); refresh(); }} />}

      {paying && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Take a payment">
          <div className="modal-panel max-w-md">
            <div className="modal-header"><h2 className="modal-title">Payment: {paying.customer.name}</h2></div>
            <div className="modal-body space-y-3">
              <p className="text-sm text-gray-600">{kes(paying.remainingCents)} still to pay. The final payment completes the layaway and prints the KRA receipt.</p>
              <PaymentFields amount={amount} setAmount={setAmount} method={method} setMethod={setMethod} reference={reference} setReference={setReference} max={paying.remainingCents} />
            </div>
            <div className="modal-footer">
              <Button variant="secondary" onClick={closePay}>Back</Button>
              <Button variant="success" loading={payMutation.isPending} disabled={!amount || Number(amount) <= 0 || (method !== 'CASH' && !reference.trim())} onClick={() => payMutation.mutate(paying)}>Record payment</Button>
            </div>
          </div>
        </div>
      )}

      {cancelling && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Cancel layaway">
          <div className="modal-panel max-w-md">
            <div className="modal-header"><h2 className="modal-title">Cancel {cancelling.customer.name}'s layaway</h2></div>
            <div className="modal-body space-y-3">
              <p className="text-sm text-gray-600">Deposits of {kes(cancelling.paidCents)} go back the way they were paid, less any fee you agreed to keep.</p>
              <Input label="Fee kept (KES, optional)" type="number" min="0" step="0.01" value={keep} onChange={(e) => setKeep(e.target.value)} placeholder="0" />
              <p className="text-sm font-semibold">Refund: {kes(Math.max(0, cancelling.paidCents - Math.round(Number(keep || 0) * 100)))}</p>
            </div>
            <div className="modal-footer">
              <Button variant="secondary" onClick={() => setCancelling(null)}>Back</Button>
              <Button variant="danger" loading={cancelMutation.isPending} onClick={() => cancelMutation.mutate(cancelling)}>Cancel and refund</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
