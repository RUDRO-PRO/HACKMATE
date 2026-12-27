'use client';

import { useEffect, useState } from 'react';
import HackMateLogo from '@/components/HackMateLogo';

const LETTERS = ['H', 'A', 'C', 'K', 'M', 'A', 'T', 'E'] as const;
const TOTAL_SEGMENTS = 10;

let prewarmSent = false;

function firePrewarmPing(): void {
  if (prewarmSent || typeof window === 'undefined') return;
  const raw = process.env.NEXT_PUBLIC_API_URL;
  if (!raw) return;
  const base = raw.replace(/\/$/, '');
  if (!base) return;
  prewarmSent = true;
  void fetch(`${base}/health`, {
    method: 'GET',
    cache: 'no-store',
  }).catch(() => {
    // Silent non-blocking wake-up ping
  });
}

function useElapsedStatus(override?: string): { status: string; elapsedMs: number } {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  let status = override ?? 'CONNECTING VENUE FLOOR...';
  if (elapsedMs >= 6000) status = 'SYNCING VENUE DATA · HANG TIGHT...';
  else if (elapsedMs >= 2500) status = 'WAKING RENDER SERVER · ALMOST THERE...';
  return { status, elapsedMs };
}

function useBootPercent(exiting: boolean): number {
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    if (exiting) {
      setPercent(100);
      return;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setPercent(92);
      return;
    }

    let rafId = 0;
    const startedAt = performance.now();

    const tick = (now: number): void => {
      const elapsed = now - startedAt;
      let next: number;
      if (elapsed <= 750) {
        // Fast crisp ease-out from 0% to 92%
        const t = Math.max(0, Math.min(1, elapsed / 750));
        const eased = 1 - Math.pow(1 - t, 3);
        next = Math.round(eased * 92);
      } else {
        // Slow realistic creep up to 98% while waiting on slow servers
        const extra = Math.min(6, Math.floor((elapsed - 750) / 1400));
        next = 92 + extra;
      }
      setPercent((curr) => (curr === next ? curr : next));
      if (next < 98) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [exiting]);

  return exiting ? 100 : percent;
}

export interface HackMateLoaderProps {
  variant?: 'fullscreen' | 'inline';
  statusText?: string;
  exiting?: boolean;
  label?: string;
}

export default function HackMateLoader({
  variant = 'fullscreen',
  statusText,
  exiting = false,
  label,
}: HackMateLoaderProps) {
  const { status: resolvedStatus } = useElapsedStatus(statusText);
  const percent = useBootPercent(variant === 'fullscreen' ? exiting : false);

  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={label ?? resolvedStatus}
        className="flex flex-col items-center justify-center gap-3 py-4"
      >
        <div className="flex flex-wrap items-center justify-center gap-1.5" aria-hidden="true">
          {LETTERS.map((ch, idx) => (
            <span
              key={`${ch}-${idx}`}
              className="hm-keycap-wave hm-keycap-wave-sm grid h-8 w-7 select-none place-items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] font-sans text-xs font-extrabold text-[#111111] shadow-[2px_2px_0px_#111111]"
              style={{ animationDelay: `${idx * 80}ms` }}
            >
              {ch}
            </span>
          ))}
        </div>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#57534E]">
          {resolvedStatus}
        </p>
      </div>
    );
  }

  const filledSegments = Math.min(TOTAL_SEGMENTS, Math.round(percent / 10));
  const queueArmed = percent >= 18;
  const zScoreReady = percent >= 48;
  const floorConnected = exiting || percent >= 100;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label ?? resolvedStatus}
      className={`hm-loader-grid fixed inset-0 z-[99990] flex flex-col items-center justify-center overflow-x-clip border-b-4 border-[#F15A14] px-3 sm:px-4 transition-transform duration-500 ease-[cubic-bezier(0.76,0,0.24,1)] motion-reduce:transition-opacity motion-reduce:duration-200 ${
        exiting
          ? 'pointer-events-none -translate-y-full motion-reduce:translate-y-0 motion-reduce:opacity-0'
          : 'translate-y-0 opacity-100'
      }`}
    >
      {/* Top-Left Hardware Spec Mark */}
      <div className="pointer-events-none absolute left-3 top-4 flex max-w-[calc(100%-5rem)] items-center gap-2 sm:left-8 sm:top-7 sm:gap-2.5">
        <HackMateLogo size={26} className="shrink-0" />
        <span className="inline-flex items-center gap-1.5 truncate rounded-md border-2 border-[#111111] bg-[#FFFFFF] px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#111111] shadow-[2px_2px_0px_#111111] sm:px-2.5 sm:text-xs sm:tracking-[0.08em]">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-[#F15A14] animate-pulse motion-reduce:animate-none"
          />
          HACKMATE OS // BOOTING
        </span>
      </div>

      {/* Top-Right Registration Crosshair + Blinking LIVE Dot */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-4 top-4 flex items-center gap-3 sm:right-8 sm:top-7"
      >
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#111111]">
          <span className="size-2 rounded-full bg-[#15803D] animate-pulse motion-reduce:animate-none" />
          <span className="hidden sm:inline">LIVE</span>
        </span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-[#111111]">
          <path d="M8 1.5V14.5M1.5 8H14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
        </svg>
      </div>

      {/* Center Stage: Keycaps + 10-Block Segmented Bar + 3-Line Micro Boot Checklist */}
      <div className="flex w-full max-w-xl flex-col items-center gap-6">
        {/* 8 Animated Keycap Letter Tiles */}
        <div className="flex max-w-full items-center justify-center gap-1 sm:gap-2" aria-hidden="true">
          {LETTERS.map((ch, idx) => (
            <span
              key={`${ch}-${idx}`}
              className="hm-keycap-wave grid h-10 w-9 shrink-0 select-none place-items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] font-sans text-base font-extrabold text-[#111111] shadow-[2px_2px_0px_#111111] sm:h-14 sm:w-12 sm:rounded-xl sm:text-xl sm:shadow-[4px_4px_0px_#111111]"
              style={
                {
                  animationDelay: `${idx * 80}ms`,
                  '--kc-tilt': idx % 2 === 0 ? '-4deg' : '4deg',
                } as React.CSSProperties
              }
            >
              {ch}
            </span>
          ))}
        </div>

        {/* Chunky 10-Block Segmented Hardware Progress Bar */}
        <div
          aria-hidden="true"
          className="flex w-64 gap-1 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-1 shadow-[3px_3px_0px_#111111] sm:w-80"
        >
          {Array.from({ length: TOTAL_SEGMENTS }).map((_, idx) => {
            const filled = idx < filledSegments;
            return (
              <span
                key={idx}
                className={`h-3.5 flex-1 rounded-[3px] border transition-colors duration-100 ${
                  filled
                    ? 'border-[#111111] bg-[#F15A14]'
                    : 'border-[#111111]/15 bg-[#EFECE4]'
                }`}
              />
            );
          })}
        </div>

        {/* Live 3-Line Micro Boot Checklist */}
        <ul className="w-64 space-y-1.5 font-mono text-[11px] font-bold uppercase tracking-wider sm:w-80">
          <li className={queueArmed ? 'text-[#15803D]' : 'text-[#57534E]'}>
            [{queueArmed ? ' ✓ ' : ' · '}] OFFLINE QUEUE ARMED
          </li>
          <li className={zScoreReady ? 'text-[#15803D]' : 'text-[#57534E]'}>
            [{zScoreReady ? ' ✓ ' : ' · '}] Z-SCORE ENGINE READY
          </li>
          <li className={floorConnected ? 'text-[#15803D]' : 'text-[#F15A14]'}>
            [{floorConnected ? ' ✓ ' : ' ● '}]{' '}
            {floorConnected ? 'VENUE FLOOR CONNECTED' : resolvedStatus}
          </li>
        </ul>
      </div>

      {/* Giant Monospace Percentage Counter (Bottom-Right Corner) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-5 right-5 select-none font-mono text-5xl font-black leading-none tracking-tighter tabular-nums text-[#111111] sm:bottom-8 sm:right-8 sm:text-7xl"
      >
        {String(percent).padStart(2, '0')}
        <span className="text-[#F15A14]">%</span>
      </div>
    </div>
  );
}

export function InitialSplashLoader() {
  const [phase, setPhase] = useState<'visible' | 'exiting' | 'done'>('visible');

  useEffect(() => {
    firePrewarmPing();

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const holdMs = reducedMotion ? 220 : 860;
    const exitMs = reducedMotion ? 220 : 540;

    let exitTimer: number | null = null;
    const holdTimer = window.setTimeout(() => {
      setPhase('exiting');
      exitTimer = window.setTimeout(() => {
        setPhase('done');
      }, exitMs);
    }, holdMs);

    return () => {
      window.clearTimeout(holdTimer);
      if (exitTimer !== null) window.clearTimeout(exitTimer);
    };
  }, []);

  if (phase === 'done') return null;

  return (
    <HackMateLoader
      variant="fullscreen"
      exiting={phase === 'exiting'}
      label="Loading HackMate"
    />
  );
}
