/**
 * Card payments (Visa, Mastercard) for online-shop orders, through Paystack.
 *
 * The customer pays in Paystack's popup; its "success" callback runs in their browser and proves nothing. An order is
 * marked paid only after Paystack itself, asked from here with the secret key, says the transaction succeeded, for at
 * least the order's total, in shillings. Anything else (no key, Paystack unreachable, a short or foreign payment)
 * leaves the order unpaid.
 */
export interface CardCheck {
  paid: boolean;
  /** Why it is not paid, in words for the customer. */
  reason?: string;
}

type FetchFn = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export async function verifyCardPayment(
  reference: string,
  expectedCents: number,
  secretKey: string | undefined,
  fetchFn: FetchFn = fetch as unknown as FetchFn,
): Promise<CardCheck> {
  if (!secretKey) return { paid: false, reason: 'Card payments are not set up for this shop yet.' };
  if (!/^[A-Za-z0-9._=-]{6,100}$/.test(reference)) return { paid: false, reason: 'That payment reference is not valid.' };
  let body: { status?: boolean; data?: { status?: string; amount?: number; currency?: string; reference?: string } };
  try {
    const res = await fetchFn(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { paid: false, reason: `The card payment could not be checked (Paystack ${res.status}).` };
    body = (await res.json()) as typeof body;
  } catch {
    return { paid: false, reason: 'The card payment could not be checked. Try again in a moment.' };
  }
  const d = body.data;
  if (body.status !== true || d?.status !== 'success') return { paid: false, reason: 'The card payment did not go through.' };
  if (d.reference && d.reference !== reference) return { paid: false, reason: 'That payment is for something else.' };
  if ((d.currency ?? 'KES').toUpperCase() !== 'KES') return { paid: false, reason: 'The card was charged in the wrong currency.' };
  if (typeof d.amount !== 'number' || d.amount < expectedCents) return { paid: false, reason: 'The card was charged less than the order total.' };
  return { paid: true };
}

/** A fresh Paystack reference for one attempt at paying an order: the order number and a random tail. */
export function cardReference(orderNumber: string, random = Math.random): string {
  const safe = orderNumber.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40) || 'ORDER';
  return `${safe}-CARD-${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`;
}
