import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { messageOf } from '@/lib/api';

export function Modal({ title, children, close, busy }: { title: string; children: ReactNode; close: () => void; busy?: boolean }) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trigger = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!busy) close();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [busy, close]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-busy={busy}
        aria-label={title}
        tabIndex={-1}
        className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border-2 border-[#111111] bg-[#FFFFFF] p-6 text-[#111111] shadow-[8px_8px_0px_#111111] outline-none"
      >
        <h2 className="mb-4 text-xl font-extrabold text-[#111111]">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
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
      <p className="text-sm leading-6 text-[#57534E]">{description}</p>
      {children}
      {requireReason && <label className="block text-sm font-bold text-[#111111]">Archive reason<textarea required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 border-2 border-[#111111] bg-[#FFFFFF] text-[#111111]" /></label>}
      <label className="block text-sm font-bold text-[#111111]">Type <strong className="whitespace-pre-wrap break-words">{exact}</strong> to confirm
        <input autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)} className="mt-1 border-2 border-[#111111] bg-[#FFFFFF] text-[#111111]" />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn-primary" aria-live="polite" disabled={busy || !valid}>{busy ? 'Saving…' : title}</button></div>
    </form>
  </Modal>;
}
