'use client';

import { useEffect, useState } from 'react';
import { Skeleton } from './Skeleton';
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
    keepalive: true,
    cache: 'no-store',
  }).catch(() => {
    // Silent non-blocking wake-up ping
  });
}

const milestones = [30, 65, 100];
const telemetry = ['BOOT_SEQ: 0x04', 'RENDER_SYNC: WARM', 'PASSES: READY'];
const stickers = ['OFFLINE-SAFE', 'Z-SCORE', 'LIVE FLOOR'];

function Keycaps({ small = false }: { small?: boolean }) {
  return (
    <div aria-hidden="true" className={small ? 'flex flex-wrap justify-center gap-1.5' : 'flex w-full justify-center gap-1 sm:gap-2'}>
      {LETTERS.map((letter, i) => (
        <span key={i} className={small ? 'hm-boot-key hm-boot-small h-8 w-7 text-xs' : 'hm-boot-key h-10 w-9 text-base sm:h-14 sm:w-[52px] sm:text-xl'}
          style={{ '--order': i, '--tilt': i % 2 ? '6deg' : '-6deg' } as React.CSSProperties}>
          <span className="hm-boot-face">
            {letter}
            <span className="hm-boot-accent">{letter}</span>
          </span>
        </span>
      ))}
    </div>
  );
}

export interface HackMateLoaderProps {
  variant?: 'fullscreen' | 'inline';
  statusText?: string;
  exiting?: boolean;
  label?: string;
}

export default function HackMateLoader({ variant = 'fullscreen', statusText, label }: HackMateLoaderProps) {
  const status = statusText ?? 'CONNECTING VENUE FLOOR...';
  if (variant === 'inline') {
    return (
      <div role="status" aria-live="polite" aria-label={label ?? status}
        className="flex flex-col items-center justify-center gap-3 py-4">
        <Keycaps small />
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#57534E]">{status}</p>
      </div>
    );
  }

  return <Skeleton label={label ?? status}/>;
}

function BootScreen({ exiting, percent }: { exiting: boolean; percent: number }) {
  const status = 'CONNECTING VENUE FLOOR...';
  const filled = Math.min(TOTAL_SEGMENTS, Math.floor(percent / 10));
  const stage = milestones.filter(point => percent >= point).length;
  const lines = ['OFFLINE QUEUE ARMED', 'Z-SCORE ENGINE READY', exiting || percent >= 100 ? 'VENUE FLOOR CONNECTED' : status];
  const signal = exiting || percent >= 100 ? 2 : stage >= 1 ? 1 : 0;

  return (
    <div role="status" aria-live="polite" aria-label="Loading HackMate"
      className={`hm-boot fixed inset-0 z-[9999] isolate flex items-center justify-center overflow-hidden border-b-4 border-[#F15A14] bg-[#FAF9F5] px-3 text-[#111111] transition-transform duration-300 ease-[cubic-bezier(0.76,0,0.24,1)] motion-reduce:transition-opacity motion-reduce:duration-150 ${
        exiting ? 'pointer-events-none -translate-y-full motion-reduce:translate-y-0 motion-reduce:opacity-0' : 'translate-y-0'
      }`}
      data-complete={exiting}
      style={{ '--lock': '0ms', '--shutter': '300ms' } as React.CSSProperties}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="hm-loader-grid absolute -inset-8"/>
        <div className="hm-loader-sweep absolute inset-x-0 top-0 h-[1.5px] bg-[#F15A14]/25"/>
        {['left-3 top-3','right-3 top-3','bottom-4 left-3','bottom-4 right-3'].map(corner =>
          <svg key={corner} className={'hm-boot-cross absolute ' + corner} width="16" height="16" viewBox="0 0 16 16"
            style={{ transform: `rotate(${filled * 90}deg)` }}>
            <path d="M8 1V15M1 8H15" stroke="currentColor" strokeWidth="1.6"/>
          </svg>)}
        {stickers.map((text, i) =>
          <span key={text} className="hm-boot-sticker absolute hidden border-2 border-[#111111] bg-white px-2.5 py-1 font-mono text-[11px] font-bold shadow-[2px_2px_0px_#111111] md:block"
            data-index={i}>{text}</span>)}
      </div>

      <div className="hm-boot-heading absolute left-9 top-8 flex items-center gap-2 sm:left-12 sm:top-10">
        <HackMateLogo size={26} className="shrink-0" />
        <span className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#111111] bg-white px-2 py-1 font-mono text-[10px] font-bold tracking-[0.06em] shadow-[2px_2px_0px_#111111] sm:text-xs">
          <span className="size-2 animate-pulse rounded-full bg-[#F15A14]" />
          HACKMATE OS // {exiting || percent >= 100 ? 'READY' : 'BOOTING'}
        </span>
      </div>
      <span aria-hidden="true" className="hm-boot-live absolute right-9 top-10 flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-widest sm:right-12 sm:top-11">
        <span className="size-2 animate-pulse rounded-full bg-[#15803D]"/>
        <span className="hidden sm:inline">LIVE</span>
      </span>

      <div className="hm-boot-stage flex w-full max-w-xl flex-col items-center gap-6">
        <Keycaps/>
        <div aria-hidden="true" className="flex w-64 max-w-full gap-1 rounded-lg border-2 border-[#111111] bg-white p-1 shadow-[3px_3px_0px_#111111] sm:w-80">
          {Array.from({ length: TOTAL_SEGMENTS }, (_, i) =>
            <span key={i} className="relative h-3.5 flex-1 rounded-[3px] border border-[#111111]/15 bg-[#EFECE4]">
              {i < filled && <span className="hm-boot-block absolute -inset-px rounded-[3px] border border-[#111111] bg-[#F15A14]"
                data-leading={i === filled - 1 && !exiting}>
                {exiting && <span className="hm-boot-green absolute inset-0 bg-[#15803D]"/>}
              </span>}
            </span>)}
        </div>
        <ul className="w-64 max-w-full space-y-1.5 font-mono text-[11px] font-bold uppercase tracking-wider sm:w-80">
          {lines.map((line, i) => (
            <li key={i} className={'flex gap-2 ' + (i < stage ? 'text-[#15803D]' : i === stage ? 'text-[#F15A14]' : 'text-[#57534E]')}>
              <span className="whitespace-pre">{i < stage ? '[ ✓ ]' : i === stage ? '[ ● ]' : '[ · ]'}</span>
              <span>{line}{i === stage && <span aria-hidden="true" className="hm-boot-cursor"> █</span>}</span>
            </li>
          ))}
        </ul>
      </div>

      <div aria-hidden="true" className="hm-boot-hud absolute bottom-10 left-12 hidden items-center gap-3 font-mono text-[11px] font-bold tracking-wider sm:flex">
        <span className="flex h-5 items-end gap-0.5">
          {[0, 1, 2, 3].map(i => <span key={i} className="hm-boot-signal h-full w-1 bg-[#F15A14]" style={{ animationDelay: `${-i * 130}ms` }}/>)}
        </span>
        <span key={signal} className="hm-boot-readout">{telemetry[signal]}</span>
      </div>
      <div aria-hidden="true" className="hm-boot-counter absolute bottom-8 right-9 font-sans text-5xl font-black leading-none tracking-tighter tabular-nums sm:bottom-10 sm:right-12 sm:text-7xl">{String(percent).padStart(2, '0')}<span className="text-[#F15A14]">%</span></div>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2 border-t-2 border-[#111111] bg-[#F15A14]"/>
    </div>
  );
}

export function InitialSplashLoader() {
  const [phase, setPhase] = useState<'visible' | 'exiting' | 'done'>('visible');
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    firePrewarmPing();

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const countDurationMs = reducedMotion ? 160 : 680;
    const exitDelayMs = reducedMotion ? 200 : 740;
    const doneDelayMs = reducedMotion ? 360 : 1060;

    let rafId = 0;
    const startedAt = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - startedAt) / countDurationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(eased * 100);
      setPercent((curr) => (curr === next ? curr : next));
      if (t < 1) rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    const exitTimer = window.setTimeout(() => {
      setPercent(100);
      setPhase('exiting');
    }, exitDelayMs);
    const doneTimer = window.setTimeout(() => {
      setPhase('done');
    }, doneDelayMs);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  return phase === 'done' ? null : <BootScreen exiting={phase === 'exiting'} percent={percent} />;
}
