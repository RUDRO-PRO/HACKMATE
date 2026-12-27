import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import s from './setup.module.css';

export function SetupDialog({ title, busy, close, children, footer }: {
  title: string; busy: boolean; close: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const label = useId();
  useLayoutEffect(() => {
    const trigger = document.activeElement;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previous;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy && !event.defaultPrevented) close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [busy, close]);
  return createPortal(
    <div className={s.overlay + ' fixed inset-0 z-[1000] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4'}
      onMouseDown={event => { if (!busy && event.target === event.currentTarget) close(); }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={label} tabIndex={-1}
        className={s.dialog + (footer ? ' sm:max-w-3xl' : ' sm:max-w-5xl') + ' fixed inset-x-0 bottom-0 flex w-full max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl rounded-b-none border-2 border-b-0 border-[#111111] bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_0px_#111111] outline-none sm:static sm:w-[94vw] sm:max-h-[88dvh] sm:rounded-2xl sm:border-b-2 sm:pb-0 sm:shadow-[6px_6px_0px_#111111]'}
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
            'button:enabled, input:enabled, select:enabled, textarea:enabled, summary, a[href], [tabindex="0"]'
          )).filter(item => item.getClientRects().length);
          const first = items[0], last = items.at(-1);
          if (!first || !last) { event.preventDefault(); return; }
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
            event.preventDefault(); last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault(); first.focus();
          }
        }}>
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 border-b-2 border-[#111111] bg-white px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 id={label} className="min-w-0 text-lg font-extrabold leading-tight sm:text-xl">{title}</h2>
          <button type="button" className={s.button + ' min-h-[44px] min-w-[44px] shrink-0 sm:min-h-[32px] sm:min-w-[32px]'} aria-label="Close" onClick={close} disabled={busy}><X size={16}/></button>
        </div>
        <div className={'min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain ' + (footer ? 'space-y-4 p-4 sm:p-5' : 'p-4 sm:p-6')}>{children}</div>
        {footer}
      </div>
    </div>, document.body
  );
}

// A body portal escapes the table scroller without entering the browser's top layer.
export function ActionMenu({ label, trigger, children, disabled }: {
  label: string; trigger: ReactNode; children: ReactNode; disabled?: boolean;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const menu = ref.current!;
    function place() {
      if (!anchor.current) return;
      const box = anchor.current.getBoundingClientRect();
      const left = Math.min(box.right, window.innerWidth - 10) - menu.offsetWidth;
      menu.style.left = Math.max(8, left) + 'px';
      menu.style.top = (box.bottom + menu.offsetHeight + 10 > window.innerHeight
        ? Math.max(8, box.top - menu.offsetHeight - 6) : box.bottom + 6) + 'px';
    }
    place();
    menu.querySelector('button')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !anchor.current?.contains(target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  function close() {
    setOpen(false);
    anchor.current?.focus({ preventScroll: true });
  }
  return <>
    <button type="button" className={s.button} ref={anchor} disabled={disabled} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(!open)} aria-label={label} title={label}>{trigger}</button>
    {open && createPortal(<div id={id} ref={ref} className={s.menu + ' z-[1000]'}
      onKeyDown={e => { if (e.key === 'Escape') close(); }} onClick={close}>
      {children}
    </div>, document.body)}
  </>;
}
