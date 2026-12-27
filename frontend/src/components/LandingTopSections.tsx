'use client';

import { useEffect, useRef } from 'react';
import { AudioWaveform, Award, HardDriveDownload, Scale } from 'lucide-react';

const CELL_SIZE = 36;
const TRAIL_DURATION_MS = 450;

const BENEFIT_ITEMS = [
  { Icon: HardDriveDownload, label: '100% OFFLINE-SAFE' },
  { Icon: Scale, label: 'Z-SCORE FAIRNESS' },
  { Icon: AudioWaveform, label: '30s VOICE NOTES' },
  { Icon: Award, label: '1-CLICK CERTS' },
] as const;

function Crosshair({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      className={`pointer-events-none select-none text-[#111111]/75 ${className}`}
    >
      <path d="M8 1.5V14.5M1.5 8H14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
    </svg>
  );
}

export function BlueprintCrosshairs() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <Crosshair className="absolute left-3 top-3 sm:left-6 sm:top-6" />
      <Crosshair className="absolute right-3 top-3 sm:right-6 sm:top-6" />
      <Crosshair className="absolute bottom-3 left-3 sm:bottom-6 sm:left-6" />
      <Crosshair className="absolute bottom-3 right-3 sm:bottom-6 sm:right-6" />
    </div>
  );
}

export function HeroInteractiveCanvas() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const accentLeftRef = useRef<HTMLDivElement>(null);
  const accentTopRightRef = useRef<HTMLDivElement>(null);
  const accentBottomRightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const parent = host.parentElement;
    if (!parent) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId: number | null = null;
    const trail = new Map<string, number>();

    const resize = (): void => {
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(parent);

    const draw = (now: number): void => {
      ctx.clearRect(0, 0, width, height);

      for (const [key, stampedAt] of trail) {
        const age = now - stampedAt;
        if (age >= TRAIL_DURATION_MS) {
          trail.delete(key);
          continue;
        }
        const alpha = 1 - age / TRAIL_DURATION_MS;
        const commaIdx = key.indexOf(',');
        const col = Number(key.slice(0, commaIdx));
        const row = Number(key.slice(commaIdx + 1));
        const x = col * CELL_SIZE;
        const y = row * CELL_SIZE;

        ctx.fillStyle = `rgba(241, 90, 20, ${(0.18 * alpha).toFixed(3)})`;
        ctx.fillRect(x, y, CELL_SIZE, CELL_SIZE);

        ctx.strokeStyle = `rgba(241, 90, 20, ${(0.85 * alpha).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, CELL_SIZE - 1, CELL_SIZE - 1);
      }

      if (trail.size > 0) {
        rafId = window.requestAnimationFrame(draw);
      } else {
        rafId = null;
      }
    };

    const scheduleDraw = (): void => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return;
      const rect = parent.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;

      if (relX < 0 || relY < 0 || relX > rect.width || relY > rect.height) {
        return;
      }

      // Stamp exact 36x36 cell under cursor
      const col = Math.floor(relX / CELL_SIZE);
      const row = Math.floor(relY / CELL_SIZE);
      trail.set(`${col},${row}`, performance.now());
      scheduleDraw();

      // Gentle ±8px margin accent parallax (zero React state updates)
      const nx = rect.width ? (relX / rect.width - 0.5) * 2 : 0;
      const ny = rect.height ? (relY / rect.height - 0.5) * 2 : 0;
      if (accentLeftRef.current) {
        accentLeftRef.current.style.transform = `translate3d(${(-nx * 8).toFixed(1)}px, ${(-ny * 6).toFixed(1)}px, 0) rotate(-6deg)`;
      }
      if (accentTopRightRef.current) {
        accentTopRightRef.current.style.transform = `translate3d(${(nx * 8).toFixed(1)}px, ${(ny * 8).toFixed(1)}px, 0) rotate(12deg)`;
      }
      if (accentBottomRightRef.current) {
        accentBottomRightRef.current.style.transform = `translate3d(${(nx * 6).toFixed(1)}px, ${(-ny * 6).toFixed(1)}px, 0) rotate(-4deg)`;
      }
    };

    const onPointerLeave = (): void => {
      if (accentLeftRef.current) {
        accentLeftRef.current.style.transform = 'translate3d(0, 0, 0) rotate(-6deg)';
      }
      if (accentTopRightRef.current) {
        accentTopRightRef.current.style.transform = 'translate3d(0, 0, 0) rotate(12deg)';
      }
      if (accentBottomRightRef.current) {
        accentBottomRightRef.current.style.transform = 'translate3d(0, 0, 0) rotate(-4deg)';
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    parent.addEventListener('pointerleave', onPointerLeave, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      parent.removeEventListener('pointerleave', onPointerLeave);
      ro?.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Outer Margin Editorial Accents (Desktop Only) */}
      <div
        ref={accentLeftRef}
        className="absolute left-[5%] top-[38%] hidden select-none transition-transform duration-200 ease-out lg:block"
        style={{ transform: 'rotate(-6deg)' }}
      >
        <svg width="64" height="44" viewBox="0 0 64 44" fill="none">
          <path
            d="M22 8L6 22L22 36M42 8L58 22L42 36"
            stroke="#111111"
            strokeWidth="3.5"
            strokeLinecap="square"
            strokeLinejoin="miter"
            strokeOpacity="0.65"
          />
        </svg>
      </div>

      <div
        ref={accentTopRightRef}
        className="absolute right-[6%] top-[28%] hidden select-none transition-transform duration-200 ease-out lg:block"
        style={{ transform: 'rotate(12deg)' }}
      >
        <svg width="42" height="42" viewBox="0 0 42 42" fill="none">
          <path
            d="M21 2L25.5 16.5L40 21L25.5 25.5L21 40L16.5 25.5L2 21L16.5 16.5L21 2Z"
            fill="#F15A14"
            stroke="#111111"
            strokeWidth="2.2"
          />
        </svg>
      </div>

      <div
        ref={accentBottomRightRef}
        className="absolute bottom-[25%] right-[7%] hidden select-none transition-transform duration-200 ease-out lg:block"
        style={{ transform: 'rotate(-4deg)' }}
      >
        <span className="font-mono text-4xl font-black tracking-[-0.14em] text-[#111111]/75">
          <span className="text-[#F15A14]">/</span>/
        </span>
      </div>
    </div>
  );
}

export function HeroBenefitBar() {
  return (
    <div className="hm-hero-enter relative z-10 w-full max-w-4xl shrink-0" style={{ '--d': '0.44s' } as React.CSSProperties}>
      <div className="sm:overflow-hidden sm:rounded-xl sm:border-2 sm:border-[#111111] sm:bg-[#111111] sm:shadow-[5px_5px_0px_#111111]">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-[2px]">
          {BENEFIT_ITEMS.map(({ Icon, label }) => (
            <div
              key={label}
              className="group flex items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-2.5 py-3 text-center shadow-[2px_2px_0px_#111111] transition-colors hover:bg-[#fff1e4] sm:justify-start sm:rounded-none sm:border-0 sm:px-4 sm:py-3.5 sm:shadow-none"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#F15A14] text-[#111111] transition-transform duration-150 group-hover:scale-105">
                <Icon size={14} strokeWidth={2.4} aria-hidden="true" />
              </span>
              <span className="font-mono text-[10px] font-extrabold uppercase tracking-[0.03em] text-[#111111] sm:whitespace-nowrap sm:text-[11px]">
                {label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
