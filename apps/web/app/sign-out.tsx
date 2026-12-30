'use client';
import { useEffect, useRef, useState } from 'react';
import { openLogin } from '../lib/inventory-client';
// `failed` lets the screen show this message, which may be hidden by the time the answer arrives.
export default function SignOut({failed}:{failed:()=>void}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), message = useRef<HTMLParagraphElement>(null);
  // The menu may be taller than a small window.
  useEffect(() => { if (error) message.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
  useEffect(() => {
    const refresh = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pageshow', refresh);
    return () => window.removeEventListener('pageshow', refresh);
  }, []);
  async function signOut() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const response = await fetch('/api/v1/auth/logout', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error();
      openLogin();
    } catch { setError('Sign out could not be confirmed. Try again.'); pending.current = false; setBusy(false); failed(); }
  }
  return <div className="owner-controls"><button type="button" className="quiet" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button>{error && <p ref={message} className="error" role="alert">{error}</p>}</div>;
}
