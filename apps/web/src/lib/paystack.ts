/** Load Paystack's card popup script once. Resolves when window.PaystackPop is ready. */
export function loadPaystack(): Promise<void> {
  if (typeof window !== 'undefined' && window.PaystackPop) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v1/inline.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load the card payment page. Check your connection.'));
    document.head.appendChild(script);
  });
}
