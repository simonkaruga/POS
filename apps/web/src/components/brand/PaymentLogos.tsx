/**
 * Acceptance marks for the ways a customer can pay: M-PESA, Visa and Mastercard.
 *
 * Drawn here as small inline SVGs (no network, no image files) in each brand's colours, sized to sit in a button or
 * beside a price. They are acceptance marks, shown only where that payment is actually taken. For print or signage
 * use the official artwork from Safaricom, Visa and Mastercard's merchant brand kits.
 */
import { cn } from '../ui';

interface LogoProps { className?: string; title?: string }

/** Mastercard: the two interlocking circles. */
export function MastercardLogo({ className, title = 'Mastercard' }: LogoProps) {
  return (
    <svg viewBox="0 0 48 30" className={cn('h-6 w-auto', className)} role="img" aria-label={title}>
      <title>{title}</title>
      <rect width="48" height="30" rx="4" fill="#fff" />
      <circle cx="18" cy="15" r="10" fill="#EB001B" />
      <circle cx="30" cy="15" r="10" fill="#F79E1B" />
      <path d="M24 7a10 10 0 0 1 0 16a10 10 0 0 1 0-16z" fill="#FF5F00" />
    </svg>
  );
}

/** Visa: the blue italic wordmark on white. */
export function VisaLogo({ className, title = 'Visa' }: LogoProps) {
  return (
    <svg viewBox="0 0 48 30" className={cn('h-6 w-auto', className)} role="img" aria-label={title}>
      <title>{title}</title>
      <rect width="48" height="30" rx="4" fill="#fff" />
      <text x="24" y="20.5" textAnchor="middle" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900"
        fontStyle="italic" fontSize="14" letterSpacing="-0.5" fill="#1A1F71">VISA</text>
    </svg>
  );
}

/** M-PESA: the green wordmark. */
export function MpesaLogo({ className, title = 'M-PESA' }: LogoProps) {
  return (
    <svg viewBox="0 0 64 30" className={cn('h-6 w-auto', className)} role="img" aria-label={title}>
      <title>{title}</title>
      <rect width="64" height="30" rx="4" fill="#fff" />
      <text x="32" y="20" textAnchor="middle" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900"
        fontSize="13" letterSpacing="-0.3" fill="#39B54A">M-PESA</text>
    </svg>
  );
}

/** "We take Visa and Mastercard": the two card marks side by side. */
export function CardLogos({ className, size = 'h-6' }: { className?: string; size?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <VisaLogo className={cn(size, 'rounded border border-gray-200')} />
      <MastercardLogo className={cn(size, 'rounded border border-gray-200')} />
    </span>
  );
}

/** Every way the shop takes money: M-PESA, Visa, Mastercard. */
export function PaymentLogos({ className, size = 'h-6', mpesa = true, cards = true }: { className?: string; size?: string; mpesa?: boolean; cards?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)} aria-label="We accept">
      {mpesa && <MpesaLogo className={cn(size, 'rounded border border-gray-200')} />}
      {cards && <CardLogos size={size} />}
    </span>
  );
}
