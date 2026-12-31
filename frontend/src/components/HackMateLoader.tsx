'use client';

import { useEffect } from 'react';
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

  return <BootScreen status={status} label={label ?? status} />;
}

function BootScreen({ status, label }: { status: string; label: string }) {
  return (
    <div role="status" aria-live="polite" aria-label={label}
      className="hm-boot fixed inset-0 z-[9999] isolate flex items-center justify-center overflow-hidden border-b-4 border-[#F15A14] bg-surface px-3 text-[#111111]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="hm-loader-grid absolute -inset-8"/>
        {['left-3 top-3','right-3 top-3','bottom-4 left-3','bottom-4 right-3'].map(corner =>
          <svg key={corner} className={'hm-boot-cross absolute ' + corner} width="16" height="16" viewBox="0 0 16 16">
            <path d="M8 1V15M1 8H15" stroke="currentColor" strokeWidth="1.6"/>
          </svg>)}
        {stickers.map((text, i) =>
          <span key={text} className="hm-boot-sticker absolute hidden border-2 border-[#111111] bg-card px-2.5 py-1 font-mono text-[11px] font-bold shadow-[2px_2px_0px_#111111] md:block"
            data-index={i}>{text}</span>)}
      </div>

      <div className="hm-boot-heading absolute left-9 top-8 flex items-center gap-2 sm:left-12 sm:top-10">
        <HackMateLogo size={26} className="shrink-0" />
        <span className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#111111] bg-card px-2 py-1 font-mono text-[10px] font-bold tracking-[0.06em] shadow-[2px_2px_0px_#111111] sm:text-xs">
          <span className="size-2 animate-pulse rounded-full bg-[#F15A14]" />
          HACKMATE OS // BOOTING
        </span>
      </div>
      <span aria-hidden="true" className="hm-boot-live absolute right-9 top-10 flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-widest sm:right-12 sm:top-11">
        <span className="size-2 animate-pulse rounded-full bg-[#15803D]"/>
        <span className="hidden sm:inline">LIVE</span>
      </span>

      <div className="hm-boot-stage flex w-full max-w-xl flex-col items-center gap-6">
        <Keycaps/>
        <div aria-hidden="true" className="flex w-64 max-w-full gap-1 rounded-lg border-2 border-[#111111] bg-card p-1 shadow-[3px_3px_0px_#111111] sm:w-80">
          {Array.from({ length: TOTAL_SEGMENTS }, (_, i) =>
            <span key={i} className="relative h-3.5 flex-1 rounded-[3px] border border-[#111111]/15 bg-raised">
              <span className="hm-boot-block absolute -inset-px rounded-[3px] border border-[#111111] bg-[#F15A14]"
                style={{ animationDelay: `${i * 90 - 900}ms` }} />
            </span>)}
        </div>
        <p className="text-center font-mono text-[11px] font-bold uppercase tracking-wider text-muted">{status}</p>
      </div>

      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2 border-t-2 border-[#111111] bg-[#F15A14]"/>
    </div>
  );
}

export function ServerPrewarm() {
  useEffect(firePrewarmPing, []);
  return null;
}
