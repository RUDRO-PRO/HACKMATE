'use client';

import { useEffect, useState } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import { feedbackEvent, type Feedback } from '@/lib/feedback';

function burst() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'pointer-events-none fixed inset-0 z-[2147483644] h-full w-full print:hidden';
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  document.body.append(canvas);
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  const palette = ['#F15A14', '#111111', '#15803D', '#E5B84B'];
  const pieces = Array.from({ length: 48 }, (_, i) => ({
    vx: (Math.random() - .5) * Math.min(820, width),
    vy: -height * (.22 + Math.random() * .57),
    spin: (Math.random() - .5) * 18,
    color: palette[i % palette.length]!,
  }));
  const start = performance.now();
  let frame: number;
  const draw = (now: number) => {
    const t = Math.max(0, (now - start) / 1200);
    ctx.clearRect(0, 0, width, height);
    if (t >= 1) { canvas.remove(); return; }
    ctx.globalAlpha = Math.min(1, (1 - t) * 4);
    for (const piece of pieces) {
      ctx.save();
      ctx.translate(width / 2 + piece.vx * t, height * (.38 + t * t) + piece.vy * t);
      ctx.rotate(piece.spin * t);
      ctx.fillStyle = piece.color;
      ctx.fillRect(-3, -1.5, 6, 3);
      ctx.restore();
    }
    frame = requestAnimationFrame(draw);
  }
  frame = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(frame); canvas.remove(); };
}

function shortcut(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key !== '/' && e.key !== 'Escape') return;
  const dialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],dialog[open]'))
    .filter(el => el.getClientRects().length).at(-1);
  if (e.key === 'Escape') {
    const close = dialog?.querySelector<HTMLButtonElement>('button[aria-label^="Close"]');
    if (!close) return;
    // Use the dialog's own close guard and avoid dismissing a second dialog underneath.
    e.preventDefault();
    e.stopPropagation();
    close.click();
    return;
  }
  if (e.target instanceof HTMLElement && (e.target.isContentEditable ||
      e.target.closest('input,textarea,select,[role="textbox"],[role="combobox"]'))) return;
  const search = Array.from((dialog ?? document).querySelectorAll<HTMLInputElement>(
    'input[type="search"],input[aria-label^="Search" i],input[placeholder^="Search" i]'
  )).find(input => !input.disabled && input.getClientRects().length && !input.closest('[inert],[aria-hidden="true"]'));
  if (search) { e.preventDefault(); search.focus(); }
}

export default function Interactions() {
  const [toast, setToast] = useState<Feedback>();
  useEffect(() => {
    let timer: number;
    let stop: (() => void) | undefined;
    const receive = (e: Event) => {
      const detail = (e as CustomEvent<Feedback>).detail;
      window.clearTimeout(timer);
      setToast(detail);
      timer = window.setTimeout(() => setToast(undefined), 2500);
      if (detail.celebrate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stop?.();
        stop = burst();
      }
    };
    window.addEventListener(feedbackEvent, receive);
    window.addEventListener('keydown', shortcut, true);
    return () => {
      window.removeEventListener(feedbackEvent, receive);
      window.removeEventListener('keydown', shortcut, true);
      window.clearTimeout(timer);
      stop?.();
    };
  }, []);
  return <div className="pointer-events-none fixed inset-x-4 bottom-6 z-[2147483645] flex justify-center print:hidden" role="status" aria-atomic="true">
      {toast && <div className="flex max-w-sm items-center gap-2 rounded-xl border-2 border-[#111111] bg-white px-4 py-3 text-sm font-bold text-[#111111] shadow-[3px_3px_0px_#111111]">
        {toast.kind === 'success' ? <Check size={18} strokeWidth={3} className="shrink-0 text-[#15803D]"/> :
          toast.kind === 'error' ? <CircleAlert size={18} className="shrink-0 text-red-700"/> :
          <span className="size-2 shrink-0 rounded-full bg-[#F15A14]"/>}
        <span className="break-words">{toast.message}</span>
      </div>}
    </div>;
}
