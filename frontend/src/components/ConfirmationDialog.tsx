import { useEffect, useRef, useState, type ReactNode } from 'react';
import { messageOf } from '@/lib/api';

export function Modal({ title, children, close, busy }: { title: string; children: ReactNode; close: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog aria-busy={busy} ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <h2 className="mb-4 text-xl font-semibold">{title}</h2>{children}
  </dialog>;
}

export default function ConfirmationDialog({ title, description, children, exact, requireReason, close, confirm }: {
  children?: ReactNode;
  title: string; description: string; exact: string; requireReason?: boolean; close: () => void;
  confirm: (body: { confirmation: string; reason: string }) => Promise<void>;
}) {
  const [confirmation, setConfirmation] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const valid = confirmation === exact && (!requireReason || !!reason.trim());
  return <Modal title={title} close={close} busy={busy}>
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault();
      if (!valid || busy) return;
      setBusy(true);
      try { await confirm({ confirmation, reason }); close(); }
      catch (err) { setError(messageOf(err)); setBusy(false); }
    }}>
      <p className="text-sm leading-6 text-secondary">{description}</p>
      {children}
      {requireReason && <label className="block">Archive reason<textarea required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>}
      <label className="block">Type <strong className="whitespace-pre-wrap break-words">{exact}</strong> to confirm
        <input autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)} />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn-primary" aria-live="polite" disabled={busy || !valid}>{busy ? 'Saving…' : title}</button></div>
    </form>
  </Modal>;
}
