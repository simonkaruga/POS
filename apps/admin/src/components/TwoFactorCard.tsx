import { useEffect, useState } from 'react';
import { adminApi } from '../lib/api';
import { C } from '../generated/tokens';

/**
 * Two-factor sign-in for the super admin: scan a QR code with an authenticator app, prove it with a code, and from
 * then on every sign-in needs the password and a fresh code. Turning it off also needs a code.
 */
export default function TwoFactorCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => { adminApi.getTotpStatus().then((s) => setEnabled(s.enabled)).catch(() => setEnabled(null)); }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ text: (e as Error).message, ok: false }); } finally { setBusy(false); }
  };

  const codeInput = (
    <input
      aria-label="6-digit code" value={code} inputMode="numeric" autoComplete="one-time-code" placeholder="123456"
      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
      style={{ width: 120, padding: '0.5rem 0.75rem', background: C.input, border: `1px solid ${C.cardBorder}`, borderRadius: 8, color: C.text, letterSpacing: '0.2em', textAlign: 'center' }}
    />
  );
  const button = (label: string, onClick: () => void, color: string = C.blue) => (
    <button onClick={onClick} disabled={busy}
      style={{ padding: '0.5rem 1rem', background: color, color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: '0.8125rem', cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}>
      {label}
    </button>
  );

  return (
    <div style={{ background: C.card, border: `1px solid ${C.cardBorder}`, borderRadius: 14, padding: '1.25rem 1.5rem' }}>
      <div style={{ fontSize: '0.9375rem', fontWeight: 700, color: C.text, marginBottom: 4 }}>Two-factor sign-in</div>
      <div style={{ fontSize: '0.75rem', color: C.textMuted, marginBottom: 14 }}>
        {enabled === null ? 'Checking…'
          : enabled ? 'On. Signing in needs your password and a code from your authenticator app.'
          : 'Off. Anyone with this password can see every business. Turn it on with Google Authenticator or a similar app.'}
      </div>

      {enabled === false && !setup && button('Set up two-factor sign-in', () => run(async () => {
        const s = await adminApi.startTotpSetup();
        setSetup({ secret: s.secret, qrDataUrl: s.qrDataUrl });
      }))}

      {enabled === false && setup && (
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} style={{ borderRadius: 8, background: '#fff' }} />
          <div style={{ flex: 1, minWidth: 220, fontSize: '0.8125rem', color: C.textSecondary, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>1. Scan the code with your authenticator app, or type this key: <code style={{ color: C.text, wordBreak: 'break-all' }}>{setup.secret}</code></div>
            <div>2. Enter the 6-digit code it shows:</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {codeInput}
              {button('Turn on', () => run(async () => {
                await adminApi.confirmTotp(code); setEnabled(true); setSetup(null); setCode('');
                setMsg({ text: 'Two-factor sign-in is on.', ok: true });
              }))}
            </div>
          </div>
        </div>
      )}

      {enabled && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8125rem', color: C.textSecondary }}>To turn it off, enter a current code:</span>
          {codeInput}
          {button('Turn off', () => run(async () => {
            await adminApi.disableTotp(code); setEnabled(false); setCode('');
            setMsg({ text: 'Two-factor sign-in is off.', ok: true });
          }), C.red)}
        </div>
      )}

      {msg && <div role="status" style={{ marginTop: 12, fontSize: '0.8125rem', color: msg.ok ? C.green : C.red }}>{msg.text}</div>}
    </div>
  );
}
