'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  Mic,
  Pause,
  Play,
  Radar,
  ShieldCheck,
  Shuffle,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import ScrollReveal from '@/components/ScrollReveal';

type RoleKey = 'organizers' | 'judges' | 'mentors' | 'teams';

interface RoleConfig {
  key: RoleKey;
  label: string;
  headline: string;
  wins: [string, string, string];
  ctaLabel: string;
  ctaHref: string;
}

const ROLE_TABS: readonly RoleConfig[] = [
  {
    key: 'organizers',
    label: 'Organizers',
    headline: 'Run 100+ tables without spreadsheet chaos.',
    wins: [
      'CSV roster + 6-char PINs',
      'Live 15s floor coverage',
      '1-click Z-score publish & certs',
    ],
    ctaLabel: 'Launch Organizer Console',
    ctaHref: '/login',
  },
  {
    key: 'judges',
    label: 'Judges',
    headline: 'Score a team in 90 seconds on any phone.',
    wins: [
      'Scan table QR',
      'Tap sliders + 30s voice note',
      '100% offline IndexedDB queue',
    ],
    ctaLabel: 'Open Judge Pass',
    ctaHref: '/judge/login',
  },
  {
    key: 'mentors',
    label: 'Mentors',
    headline: 'Log real guidance without touching judge scores.',
    wins: [
      'Separate mentor check-ins',
      'Private team notes',
      'Zero rubric clutter',
    ],
    ctaLabel: 'Open Mentor Check-In',
    ctaHref: '/judge/login',
  },
  {
    key: 'teams',
    label: 'Teams',
    headline: 'Get real feedback and your certificate instantly.',
    wins: [
      'Private 6-char PIN scorecard',
      'Round-by-round breakdown',
      '1-tap official PDF cert',
    ],
    ctaLabel: 'Unlock Team Scorecard',
    ctaHref: '/team/login',
  },
];

const MINI_WAVEFORM = [30, 58, 40, 82, 50, 96, 66, 86, 44, 72, 92, 54];
const MENTOR_TAGS = ['On Track', 'Strong Demo', 'Needs Scope Cut', 'Polish UX'] as const;
const COVERAGE_STAGES = [
  { covered: 18, total: 24, label: '6 tables need a judge' },
  { covered: 22, total: 24, label: '2 tables remaining' },
  { covered: 24, total: 24, label: 'All clear · ready to publish' },
] as const;

function formatTimer(totalSec: number): string {
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function BuiltForEveryRoleSection() {
  const [activeKey, setActiveKey] = useState<RoleKey>('organizers');

  // Role-specific interactive mini-widget states
  const [coverageIdx, setCoverageIdx] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSec, setTimerSec] = useState(165); // 02:45
  const [voiceOn, setVoiceOn] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>(['On Track']);
  const [certUnlocked, setCertUnlocked] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSec((curr) => (curr <= 0 ? 165 : curr - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const activeRole = ROLE_TABS.find((r) => r.key === activeKey) ?? ROLE_TABS[0]!;
  const coverage = COVERAGE_STAGES[coverageIdx]!;
  const coveragePct = Math.round((coverage.covered / coverage.total) * 100);

  function toggleTag(tag: string): void {
    setSelectedTags((curr) =>
      curr.includes(tag) ? curr.filter((t) => t !== tag) : [...curr, tag],
    );
  }

  return (
    <section
      id="features"
      className="border-t-2 border-[#111111] bg-[#FAF9F5] py-16 text-[#111111]"
    >
      <div className="mx-auto max-w-5xl px-6 sm:px-8">
        <ScrollReveal>
          <div className="flex flex-col items-start justify-between gap-5 lg:flex-row lg:items-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-[#111111] sm:text-4xl">
              Built for every role.
            </h2>

            <div
              role="tablist"
              aria-label="Choose a HackMate role"
              className="no-scrollbar flex w-full snap-x snap-mandatory gap-2 overflow-x-auto pb-1 lg:w-auto lg:flex-wrap lg:gap-2.5 lg:overflow-visible lg:pb-0"
            >
              {ROLE_TABS.map((role) => {
                const active = role.key === activeKey;
                return (
                  <button
                    key={role.key}
                    type="button"
                    role="tab"
                    id={`role-tab-${role.key}`}
                    aria-selected={active}
                    aria-controls={`role-panel-${role.key}`}
                    onClick={() => setActiveKey(role.key)}
                    className={`min-h-[44px] shrink-0 snap-start whitespace-nowrap rounded-lg border-2 border-[#111111] px-4 py-2 font-mono text-xs font-extrabold uppercase tracking-[0.05em] shadow-[2px_2px_0px_#111111] touch-manipulation transition-[transform,background-color,color,box-shadow] duration-150 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none lg:shadow-[3px_3px_0px_#111111] ${
                      active
                        ? 'bg-[#F15A14] text-[#111111]'
                        : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]'
                    }`}
                  >
                    {role.label}
                  </button>
                );
              })}
            </div>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={60} className="mt-8">
          <div className="overflow-hidden rounded-2xl border-2 border-[#111111] bg-[#FFFFFF] shadow-[6px_6px_0px_#111111]">
            <div
              key={activeRole.key}
              role="tabpanel"
              id={`role-panel-${activeRole.key}`}
              aria-labelledby={`role-tab-${activeRole.key}`}
              className="role-panel-enter grid grid-cols-1 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]"
            >
              {/* Left Copy + 3 Wins + Direct Portal CTA */}
              <div className="flex flex-col justify-between p-6 sm:p-8">
                <div>
                  <span className="inline-block rounded border-2 border-[#111111] bg-[#F15A14] px-2.5 py-0.5 font-mono text-[10px] font-black uppercase tracking-[0.08em] text-[#111111]">
                    {activeRole.label}
                  </span>
                  <h3 className="mt-4 text-2xl font-extrabold leading-tight tracking-tight text-[#111111] sm:text-3xl">
                    {activeRole.headline}
                  </h3>

                  <ul className="mt-5 space-y-2.5">
                    {activeRole.wins.map((win) => (
                      <li
                        key={win}
                        className="flex items-center gap-2.5 text-sm font-bold text-[#111111]"
                      >
                        <span
                          aria-hidden="true"
                          className="grid size-5 shrink-0 place-items-center rounded border-2 border-[#111111] bg-[#edf9ef] text-[#15803D]"
                        >
                          <Check size={12} strokeWidth={3} />
                        </span>
                        <span>{win}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7">
                  <Link
                    href={activeRole.ctaHref}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border-2 border-[#111111] bg-[#111111] px-5 py-2.5 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#FAF9F5] shadow-[3px_3px_0px_#F15A14] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#F15A14] hover:text-[#111111] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111]"
                  >
                    {activeRole.ctaLabel}
                    <ArrowRight size={14} strokeWidth={2.5} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {/* Right Interactive Mini-Widget */}
              <div className="flex flex-col justify-center border-t-2 border-[#111111] bg-[#FAF9F5] p-6 sm:p-8 md:border-l-2 md:border-t-0">
                {activeRole.key === 'organizers' && (
                  <div className="rounded-xl border-2 border-[#111111] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111111]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                        Floor Coverage
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-black uppercase ${
                          coverage.covered === coverage.total
                            ? 'bg-[#15803D] text-[#FAF9F5]'
                            : 'bg-[#fff1e4] text-[#111111]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full ${
                            coverage.covered === coverage.total ? 'bg-[#FAF9F5]' : 'bg-[#F15A14]'
                          }`}
                        />
                        {coverage.covered}/{coverage.total}
                      </span>
                    </div>

                    <div className="mt-3 h-3 overflow-hidden rounded border-2 border-[#111111] bg-[#FAF9F5]">
                      <div
                        className="h-full transition-[width,background-color] duration-300 ease-out"
                        style={{
                          width: `${coveragePct}%`,
                          backgroundColor:
                            coverage.covered === coverage.total ? '#15803D' : '#F15A14',
                        }}
                      />
                    </div>
                    <p className="mt-2 font-mono text-xs font-bold text-[#57534E]">
                      {coverage.label}
                    </p>

                    <button
                      type="button"
                      onClick={() => setCoverageIdx((i) => (i + 1) % COVERAGE_STAGES.length)}
                      className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-3 py-2 font-mono text-xs font-extrabold uppercase tracking-[0.05em] text-[#111111] shadow-[2px_2px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5]"
                    >
                      <Radar size={14} strokeWidth={2.4} aria-hidden="true" />
                      Ping floor coverage
                    </button>
                  </div>
                )}

                {activeRole.key === 'judges' && (
                  <div className="rounded-xl border-2 border-[#111111] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111111]">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                      Pitch Timer &amp; Voice
                    </span>
                    <button
                      type="button"
                      onClick={() => setTimerRunning((curr) => !curr)}
                      className="mt-3 flex w-full items-center justify-between rounded-lg border-2 border-[#111111] bg-[#FAF9F5] px-3.5 py-2.5 text-[#111111] transition-colors hover:bg-[#fff1e4]"
                    >
                      <span className="inline-flex items-center gap-2 font-mono text-2xl font-extrabold tabular-num">
                        <Timer size={18} strokeWidth={2.2} aria-hidden="true" />
                        {formatTimer(timerSec)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded border border-[#111111] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase text-[#111111]">
                        {timerRunning ? <Pause size={10} aria-hidden="true" /> : <Play size={10} aria-hidden="true" />}
                        {timerRunning ? 'Pause' : 'Start'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setVoiceOn((curr) => !curr)}
                      className={`mt-3 flex w-full items-center justify-between gap-2 rounded-lg border-2 px-3 py-2.5 transition-colors ${
                        voiceOn
                          ? 'border-[#111111] bg-[#fff1e4] text-[#111111]'
                          : 'border-[#F15A14] bg-[#FAF9F5] text-[#111111] hover:bg-[#fff1e4]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase">
                        <Mic size={14} strokeWidth={2.3} className="text-[#F15A14]" aria-hidden="true" />
                        {voiceOn ? 'Recording' : '30s Voice'}
                      </span>
                      <span className="flex h-5 items-center gap-[2px]" aria-hidden="true">
                        {MINI_WAVEFORM.map((h, i) => (
                          <span
                            key={i}
                            className={`w-[2.5px] rounded-full ${voiceOn ? 'hm-eq-bar bg-[#F15A14]' : 'bg-[#F15A14]/65'}`}
                            style={{
                              height: `${h}%`,
                              animationDelay: voiceOn ? `${(i % 5) * 95}ms` : undefined,
                            }}
                          />
                        ))}
                      </span>
                    </button>
                  </div>
                )}

                {activeRole.key === 'mentors' && (
                  <div className="rounded-xl border-2 border-[#111111] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111111]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                        Quick Check-In Tags
                      </span>
                      <span className="font-mono text-[10px] font-extrabold text-[#111111]">
                        {selectedTags.length} selected
                      </span>
                    </div>

                    <div className="mt-3.5 flex flex-wrap gap-2">
                      {MENTOR_TAGS.map((tag) => {
                        const active = selectedTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(tag)}
                            className={`rounded-full border-2 border-[#111111] px-3 py-1.5 font-mono text-[11px] font-extrabold transition-colors ${
                              active
                                ? 'bg-[#15803D] text-[#FAF9F5]'
                                : 'bg-[#FAF9F5] text-[#111111] hover:bg-[#F15A14] hover:text-[#111111]'
                            }`}
                          >
                            {active ? `✓ ${tag}` : `+ ${tag}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeRole.key === 'teams' && (
                  <div className="overflow-hidden rounded-xl border-2 border-[#111111] bg-[#FFFFFF] shadow-[4px_4px_0px_#111111]">
                    <div className="border-b-2 border-[#111111] bg-[#F15A14] px-4 py-2 font-mono text-[10px] font-black uppercase tracking-[0.08em] text-[#111111]">
                      Official Certificate
                    </div>
                    <div className="flex items-center justify-between gap-3 p-4">
                      <div>
                        <p className="font-mono text-xs font-extrabold text-[#111111]">
                          6-CHAR PIN
                        </p>
                        <p className="mt-0.5 text-xs font-medium text-[#57534E]">
                          Scorecard + PDF
                        </p>
                      </div>
                      {certUnlocked ? (
                        <span className="wf-seal-stamp inline-flex items-center gap-1 rounded border-2 border-[#111111] bg-[#F15A14] px-2.5 py-1 font-mono text-[10px] font-black uppercase text-[#111111] shadow-[2px_2px_0px_#111111]">
                          <ShieldCheck size={12} aria-hidden="true" />
                          Verified
                        </span>
                      ) : null}
                    </div>
                    <div className="border-t border-[#111111]/10 bg-[#FAF9F5] px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setCertUnlocked((curr) => !curr)}
                        className="w-full rounded-lg border-2 border-[#111111] bg-[#111111] px-3 py-2 font-mono text-xs font-extrabold uppercase tracking-[0.05em] text-[#FAF9F5] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                      >
                        {certUnlocked ? 'Lock Preview' : 'Unlock Cert ✓'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}

interface LetterPreset {
  fill: string;
  shadow: string;
}

type LetterVisualStyle = 'solid' | 'hollow' | 'striped';
type ShuffleMode = 'wave' | 'split-flap' | 'scramble' | 'domino' | 'style-mix';

const SHUFFLE_MODES: readonly ShuffleMode[] = [
  'wave',
  'split-flap',
  'scramble',
  'domino',
  'style-mix',
];

const SCRAMBLE_GLYPHS = ['#', '/', '0', '1', '*', '+'] as const;
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 880.0, 1046.5] as const;

const WORDMARK_PALETTE: readonly LetterPreset[] = [
  { fill: '#F15A14', shadow: '#111111' }, // Signal Orange
  { fill: '#111111', shadow: '#F15A14' }, // Carbon Black w/ Orange block depth
  { fill: '#FAF9F5', shadow: '#111111' }, // Warm Cream
  { fill: '#15803D', shadow: '#111111' }, // Forest Green
  { fill: '#F59E0B', shadow: '#111111' }, // Amber Gold
  { fill: '#FB923C', shadow: '#111111' }, // Warm Coral
];

const WORDMARK_CHARS = ['H', 'a', 'c', 'k', 'M', 'a', 't', 'e'] as const;
const LETTER_STYLES: readonly LetterVisualStyle[] = ['solid', 'striped', 'hollow'];

interface LetterState {
  colorIdx: number;
  tilt: number;
  style: LetterVisualStyle;
  bounceKey: number;
}

const INITIAL_LETTERS: LetterState[] = [
  { colorIdx: 0, tilt: -2, style: 'solid', bounceKey: 0 }, // H
  { colorIdx: 2, tilt: 2, style: 'solid', bounceKey: 0 },  // a
  { colorIdx: 3, tilt: -1.5, style: 'solid', bounceKey: 0 }, // c
  { colorIdx: 4, tilt: 2.5, style: 'solid', bounceKey: 0 }, // k
  { colorIdx: 1, tilt: -2, style: 'solid', bounceKey: 0 }, // M
  { colorIdx: 5, tilt: 2, style: 'solid', bounceKey: 0 },  // a
  { colorIdx: 0, tilt: -2.5, style: 'solid', bounceKey: 0 }, // t
  { colorIdx: 2, tilt: 1.5, style: 'solid', bounceKey: 0 }, // e
];

function getAudioContext(ref: React.MutableRefObject<AudioContext | null>): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ref.current) {
    try {
      ref.current = new Ctor();
    } catch {
      return null;
    }
  }
  const ctx = ref.current;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function playShuffleCascade(ctxRef: React.MutableRefObject<AudioContext | null>): void {
  const ctx = getAudioContext(ctxRef);
  if (!ctx) return;
  const now = ctx.currentTime;

  PENTATONIC_HZ.forEach((freq, i) => {
    const t = now + i * 0.035;

    // Warm marimba-like triangle pluck
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);

    // Crisp mechanical split-flap micro-click
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'sine';
    clickOsc.frequency.setValueAtTime(1600, t);
    clickOsc.frequency.exponentialRampToValueAtTime(420, t + 0.014);
    clickGain.gain.setValueAtTime(0.045, t);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
    clickOsc.connect(clickGain);
    clickGain.connect(ctx.destination);
    clickOsc.start(t);
    clickOsc.stop(t + 0.018);
  });
}

function playLetterPop(ctxRef: React.MutableRefObject<AudioContext | null>): void {
  const ctx = getAudioContext(ctxRef);
  if (!ctx) return;
  const t = ctx.currentTime;

  // Damped keycap pop (~40ms)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(380, t);
  osc.frequency.exponentialRampToValueAtTime(125, t + 0.042);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.13, t + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.052);

  // Subtle top click
  const clickOsc = ctx.createOscillator();
  const clickGain = ctx.createGain();
  clickOsc.type = 'sine';
  clickOsc.frequency.setValueAtTime(1400, t);
  clickOsc.frequency.exponentialRampToValueAtTime(520, t + 0.012);
  clickGain.gain.setValueAtTime(0.04, t);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
  clickOsc.connect(clickGain);
  clickGain.connect(ctx.destination);
  clickOsc.start(t);
  clickOsc.stop(t + 0.016);
}

function buildExtrudedShadow(color: string): string {
  return [1, 2, 3, 4, 5, 6].map((d) => `${d}px ${d}px 0 ${color}`).join(', ');
}

export function HackMateShuffleWordmark() {
  const [letters, setLetters] = useState<LetterState[]>(INITIAL_LETTERS);
  const [displayChars, setDisplayChars] = useState<string[]>([...WORDMARK_CHARS]);
  const [activeMode, setActiveMode] = useState<ShuffleMode>('wave');
  const [modeIndex, setModeIndex] = useState(-1);
  const [muted, setMuted] = useState(false);
  const [scrambling, setScrambling] = useState(false);
  const [shuffleNonce, setShuffleNonce] = useState(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const scrambleTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      scrambleTimersRef.current.forEach((id) => window.clearTimeout(id));
      scrambleTimersRef.current = [];
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  function clearScrambleTimers(): void {
    scrambleTimersRef.current.forEach((id) => window.clearTimeout(id));
    scrambleTimersRef.current = [];
  }

  function handleShuffleAll(): void {
    clearScrambleTimers();
    const nextIdx = (modeIndex + 1) % SHUFFLE_MODES.length;
    const nextMode = SHUFFLE_MODES[nextIdx]!;
    setModeIndex(nextIdx);
    setActiveMode(nextMode);
    setShuffleNonce((n) => n + 1);

    if (!muted) {
      playShuffleCascade(audioCtxRef);
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    setLetters((curr) => {
      let prevColor = -1;
      return curr.map((item, i) => {
        let colorIdx = Math.floor(Math.random() * WORDMARK_PALETTE.length);
        if (colorIdx === prevColor) {
          colorIdx = (colorIdx + 1) % WORDMARK_PALETTE.length;
        }
        prevColor = colorIdx;
        const tilt = Number((Math.random() * 6 - 3).toFixed(1));
        let style: LetterVisualStyle = 'solid';
        if (nextMode === 'style-mix') {
          // Ensure a crisp mix of hollow, striped, and solid on every style-mix click
          style = LETTER_STYLES[(i + nextIdx + Math.floor(Math.random() * 3)) % LETTER_STYLES.length]!;
        } else if (nextMode === 'wave') {
          style = 'solid';
        } else {
          style = item.style;
        }
        return { colorIdx, tilt, style, bounceKey: item.bounceKey + 1 };
      });
    });

    if (nextMode === 'scramble' && !reducedMotion) {
      setScrambling(true);
      const tickCount = 3;
      for (let step = 0; step < tickCount; step += 1) {
        const timerId = window.setTimeout(() => {
          setDisplayChars(
            WORDMARK_CHARS.map(
              (_, i) => SCRAMBLE_GLYPHS[(step * 3 + i + Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)) % SCRAMBLE_GLYPHS.length]!,
            ),
          );
        }, step * 45);
        scrambleTimersRef.current.push(timerId);
      }
      const settleId = window.setTimeout(() => {
        setDisplayChars([...WORDMARK_CHARS]);
        setScrambling(false);
      }, 180);
      scrambleTimersRef.current.push(settleId);
    } else {
      setScrambling(false);
      setDisplayChars([...WORDMARK_CHARS]);
    }
  }

  function handleCycleLetter(idx: number): void {
    if (!muted) {
      playLetterPop(audioCtxRef);
    }
    setActiveMode('wave');
    setLetters((curr) =>
      curr.map((item, i) => {
        if (i !== idx) return item;
        const nextColor = (item.colorIdx + 1) % WORDMARK_PALETTE.length;
        const nextStyleIdx = (LETTER_STYLES.indexOf(item.style) + 1) % LETTER_STYLES.length;
        const nextTilt =
          item.tilt >= 0
            ? -Math.max(1.5, Math.abs(item.tilt))
            : Math.max(1.5, Math.abs(item.tilt));
        return {
          colorIdx: nextColor,
          tilt: nextTilt,
          style: LETTER_STYLES[nextStyleIdx]!,
          bounceKey: item.bounceKey + 1,
        };
      }),
    );
  }

  function animationClassFor(bounceKey: number): string {
    if (bounceKey === 0) return '';
    if (activeMode === 'split-flap') return 'hm-wm-flap';
    if (activeMode === 'domino') return 'hm-wm-domino';
    return 'hm-wm-bounce';
  }

  return (
    <section
      aria-label="Interactive HackMate wordmark"
      data-shuffle-mode={activeMode}
      className="mx-auto flex w-full max-w-6xl flex-col-reverse overflow-hidden px-3 pb-8 pt-10 sm:px-6 md:flex-col md:pt-12"
    >
      <div className="mt-4 flex items-center justify-center gap-3 md:mb-3 md:mt-0 md:justify-end md:gap-2">
        <button
          type="button"
          onClick={() => setMuted((curr) => !curr)}
          aria-label={muted ? 'Unmute shuffle sound' : 'Mute shuffle sound'}
          title={muted ? 'Sound muted' : 'Sound on'}
          className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border-2 border-[#111111] px-3 py-1.5 shadow-[2px_2px_0px_#111111] touch-manipulation transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none md:min-h-[38px] md:min-w-[38px] md:px-2.5 md:shadow-[3px_3px_0px_#111111] ${
            muted
              ? 'bg-[#EFECE4] text-[#57534E] hover:bg-[#111111] hover:text-[#FAF9F5]'
              : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#F15A14] hover:text-[#111111]'
          }`}
        >
          {muted ? (
            <VolumeX size={16} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Volume2 size={16} strokeWidth={2.4} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={handleShuffleAll}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border-2 border-[#111111] bg-[#FFFFFF] px-5 py-1.5 font-mono text-xs font-extrabold uppercase tracking-[0.05em] text-[#111111] shadow-[2px_2px_0px_#111111] touch-manipulation transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#F15A14] hover:text-[#111111] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none md:min-h-[38px] md:px-4 md:shadow-[3px_3px_0px_#111111]"
        >
          <Shuffle size={14} strokeWidth={2.4} aria-hidden="true" />
          Shuffle
        </button>
      </div>

      <div className="flex max-w-full flex-nowrap items-center justify-center gap-[clamp(1px,0.7vw,10px)] overflow-hidden py-3">
        {WORDMARK_CHARS.map((origChar, idx) => {
          const state = letters[idx]!;
          const preset = WORDMARK_PALETTE[state.colorIdx]!;
          const shownChar = displayChars[idx] ?? origChar;
          const animClass = animationClassFor(state.bounceKey);
          const staggerMs =
            shuffleNonce > 0
              ? activeMode === 'domino'
                ? idx * 45
                : activeMode === 'split-flap'
                  ? idx * 35
                  : idx * 38
              : 0;
          const isStriped = state.style === 'striped';
          const isHollow = state.style === 'hollow';
          const depthColor = isHollow
            ? preset.fill === '#FAF9F5'
              ? '#F15A14'
              : preset.fill
            : preset.shadow;

          return (
            <button
              key={`${idx}-${state.bounceKey}`}
              type="button"
              data-letter-style={state.style}
              aria-label={`Change style and color of letter ${origChar}`}
              onClick={() => handleCycleLetter(idx)}
              className={`hm-wm-letter relative inline-grid shrink-0 select-none place-items-center bg-transparent p-0 font-black leading-none tracking-[-0.03em] transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-[#F15A14] ${
                scrambling ? 'font-mono' : 'font-sans'
              } ${animClass}`}
              style={
                {
                  fontSize: 'clamp(1.9rem, 10.6vw, 8.5rem)',
                  '--wm-tilt': `${state.tilt}deg`,
                  '--wm-domino-start': idx % 2 === 0 ? '-6deg' : '6deg',
                  animationDelay: `${staggerMs}ms`,
                } as React.CSSProperties
              }
            >
              {/* Back hard 3D block depth layer (clean for solid, hollow & striped alike) */}
              {(isStriped || isHollow) && (
                <span
                  aria-hidden="true"
                  className="col-start-1 row-start-1 block"
                  style={{
                    color: depthColor,
                    WebkitTextStroke: 'clamp(2px, 0.34vw, 4px) #111111',
                    paintOrder: 'stroke fill',
                    transform: 'translate(5px, 5px)',
                  }}
                >
                  {shownChar}
                </span>
              )}

              {/* Front crisp glyph layer */}
              <span
                className="relative col-start-1 row-start-1 block"
                style={
                  isStriped
                    ? {
                        color: 'transparent',
                        backgroundImage: `repeating-linear-gradient(-45deg, ${
                          preset.fill === '#FAF9F5' ? '#F15A14' : preset.fill
                        } 0 8px, #FAF9F5 8px 13px)`,
                        WebkitBackgroundClip: 'text',
                        backgroundClip: 'text',
                        WebkitTextStroke: 'clamp(2px, 0.34vw, 4px) #111111',
                        paintOrder: 'stroke fill',
                      }
                    : isHollow
                      ? {
                          color: '#FAF9F5',
                          WebkitTextStroke: 'clamp(2.5px, 0.36vw, 4.5px) #111111',
                          paintOrder: 'stroke fill',
                        }
                      : {
                          color: preset.fill,
                          WebkitTextStroke: 'clamp(2px, 0.34vw, 4px) #111111',
                          paintOrder: 'stroke fill',
                          textShadow: buildExtrudedShadow(preset.shadow),
                        }
                }
              >
                {shownChar}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
