'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { openLogin } from '../lib/inventory-client';
import { useBackLayer } from '../lib/use-navigation';
// `failed` shows SignOutFailed, because the menu holding this button may be closed or covered by the time the answer arrives.
export default function SignOut({failed}:{failed:()=>void}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const refresh = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pageshow', refresh);
    return () => window.removeEventListener('pageshow', refresh);
  }, []);
  async function signOut() {
    if (pending.current) return;
    pending.current = true; setBusy(true);
    try {
      const response = await fetch('/api/v1/auth/logout', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error();
      openLogin();
    } catch { pending.current = false; setBusy(false); failed(); }
  }
  return <div className="owner-controls"><button type="button" className="quiet" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button></div>;
}

// Above everything, whatever is open by then. Closing it leaves the screen, its drafts and its saves as they were.
export function SignOutFailed({close}:{close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null), message = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const panel = dialog.current!;
    // Starts at the words, which a short window may have to scroll. The button comes after them.
    const show = () => { panel.showModal(); message.current?.focus(); };
    show();
    // A dialog opened later, such as a move review drawn again when the phone turns, would cover this one.
    const above = new MutationObserver(changes => {
      if (panel.open && changes.some(({ target }) => target !== panel && target instanceof HTMLDialogElement && target.matches(':modal'))) { panel.close(); show(); }
    });
    above.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => { above.disconnect(); panel.close(); };
  }, []);
  useBackLayer('sign-out-failed', dialog, true, close, { above: true });
  return <dialog ref={dialog} className="message-dialog" aria-label="Sign out" onClose={() => { if (!dialog.current?.open) close(); }}>
    <p ref={message} className="error" role="alert" tabIndex={-1}>Sign out could not be confirmed. Try again.</p>
    <button type="button" onClick={close}>Close</button>
  </dialog>;
}
