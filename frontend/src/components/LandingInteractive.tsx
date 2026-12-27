'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import ScrollReveal from '@/components/ScrollReveal';

const ROUND_PRESETS = {
  round1: {
    scores: [82, 76, 85] as [number, number, number],
    quote: '“Strong concept. Show us the full user journey in your next demo.”',
  },
  final: {
    scores: [94, 88, 91] as [number, number, number],
    quote: '“The live demo made the impact clear. Next, test it with a larger group.”',
  },
};

const CRITERIA_LABELS = ['Innovation', 'Execution', 'Presentation'] as const;
const BASELINE_MEAN = 72;
const BASELINE_STD = 12;

function formatSigma(val: number): string {
  const z = (val - BASELINE_MEAN) / BASELINE_STD;
  return `${z >= 0 ? '+' : ''}${z.toFixed(2)}σ`;
}

function rankFromSigma(z: number): string {
  if (z >= 1.1) return 'Rank #1';
  if (z >= 0.45) return 'Rank #2';
  if (z >= -0.15) return 'Rank #3';
  if (z >= -0.7) return 'Rank #5';
  return 'Rank #8';
}

function dynamicFeedback(scores: [number, number, number], final: boolean): string {
  const preset = final ? ROUND_PRESETS.final : ROUND_PRESETS.round1;
  if (
    scores[0] === preset.scores[0] &&
    scores[1] === preset.scores[1] &&
    scores[2] === preset.scores[2]
  ) {
    return preset.quote;
  }
  const entries = CRITERIA_LABELS.map((label, i) => ({ label, value: scores[i] ?? 0 }));
  const sorted = [...entries].sort((a, b) => b.value - a.value);
  const top = sorted[0]!;
  const low = sorted[sorted.length - 1]!;
  if (top.value - low.value <= 8) {
    return top.value >= 85
      ? `“Well-balanced build across every rubric axis (${Math.round(
          (scores[0] + scores[1] + scores[2]) / 3,
        )}/100 avg). Ready for final stage.”`
      : `“Consistent baseline across criteria. Sharpen ${low.label.toLowerCase()} to break into the top tier.”`;
  }
  return `“Strong ${top.label.toLowerCase()} (${top.value}/100). Prioritise ${low.label.toLowerCase()} (${low.value}/100) before the next judging round.”`;
}

export function SampleScorecard() {
  const [final, setFinal] = useState(false);
  const [mode, setMode] = useState<'raw' | 'z'>('raw');
  const [scores, setScores] = useState<[number, number, number]>([82, 76, 85]);
  const [entered, setEntered] = useState(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    if (
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      typeof IntersectionObserver === 'undefined'
    ) {
      setEntered(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setEntered(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const avg = (scores[0] + scores[1] + scores[2]) / 3;
  const zAvg = (avg - BASELINE_MEAN) / BASELINE_STD;
  const rankLabel = rankFromSigma(zAvg);

  function selectRound(isFinal: boolean): void {
    setFinal(isFinal);
    setScores(isFinal ? [...ROUND_PRESETS.final.scores] : [...ROUND_PRESETS.round1.scores]);
  }

  function setCriterionScore(idx: number, nextVal: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVal)));
    setScores((curr) => {
      const next: [number, number, number] = [curr[0], curr[1], curr[2]];
      next[idx] = clamped;
      return next;
    });
  }

  function updateFromPointer(idx: number, e: PointerEvent<HTMLDivElement>): void {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setCriterionScore(idx, pct);
  }

  return (
    <div ref={wrapRef} className="hm-score neo-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-[#111111]">Sample scorecard</h3>
          <p className="mt-0.5 text-xs font-medium text-[#57534E]">
            Drag any bar or tap − / + to judge live
          </p>
        </div>
        <div className="hm-switch" role="group" aria-label="Preview round">
          {['Round 1', 'Final'].map((name, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={final === Boolean(i)}
              onClick={() => selectRound(Boolean(i))}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      {/* Mode toggle + Live Normalized Z-Score badge */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-y-2 border-[#111111]/10 py-3">
        <div
          className="inline-flex rounded-lg border-2 border-[#111111] bg-[#FAF9F5] p-0.5"
          role="group"
          aria-label="Score display mode"
        >
          {(['raw', 'z'] as const).map((val) => {
            const active = mode === val;
            return (
              <button
                key={val}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(val)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.04em] transition-colors ${
                  active
                    ? 'bg-[#F15A14] text-[#111111]'
                    : 'bg-transparent text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]'
                }`}
              >
                {val === 'raw' ? 'Raw' : 'Z-Score'}
              </button>
            );
          })}
        </div>

        <span
          aria-live="polite"
          className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-mono text-xs font-bold tabular-num text-[#FAF9F5]"
        >
          <span className="text-[#F15A14]">{`${zAvg >= 0 ? '+' : ''}${zAvg.toFixed(2)}σ`}</span>
          <span aria-hidden="true" className="text-[#FAF9F5]/40">
            ·
          </span>
          <span>{rankLabel}</span>
        </span>
      </div>

      <div aria-live="polite" aria-atomic="false">
        {CRITERIA_LABELS.map((label, i) => {
          const val = scores[i] ?? 0;
          const isDragging = draggingIdx === i;
          return (
            <div key={label} className="mt-4">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-sm text-[#111111]">
                <span className="font-semibold">{label}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Decrease ${label}`}
                    onClick={() => setCriterionScore(i, val - 2)}
                    className="grid size-6 place-items-center rounded border-2 border-[#111111] bg-[#FFFFFF] font-mono text-xs font-extrabold text-[#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5]"
                  >
                    −
                  </button>
                  <strong className="min-w-[60px] text-center font-mono text-xs font-bold tabular-num text-[#111111]">
                    {mode === 'raw' ? `${val}/100` : formatSigma(val)}
                  </strong>
                  <button
                    type="button"
                    aria-label={`Increase ${label}`}
                    onClick={() => setCriterionScore(i, val + 2)}
                    className="grid size-6 place-items-center rounded border-2 border-[#111111] bg-[#FFFFFF] font-mono text-xs font-extrabold text-[#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5]"
                  >
                    +
                  </button>
                </div>
              </div>
              <div
                role="slider"
                tabIndex={0}
                aria-label={`${label} score`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={val}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    setCriterionScore(i, val + 2);
                  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    setCriterionScore(i, val - 2);
                  }
                }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDraggingIdx(i);
                  updateFromPointer(i, e);
                }}
                onPointerMove={(e) => {
                  if (draggingIdx === i) updateFromPointer(i, e);
                }}
                onPointerUp={() => setDraggingIdx(null)}
                onPointerCancel={() => setDraggingIdx(null)}
                className="hm-track relative select-none touch-none"
              >
                <span
                  style={{
                    width: entered ? `${val}%` : '0%',
                    transition: isDragging ? 'none' : undefined,
                  }}
                />
              </div>
            </div>
          );
        })}

        <p className="hm-score-quote mt-5 text-sm leading-6 text-[#57534E]">
          {dynamicFeedback(scores, final)}
        </p>
      </div>
    </div>
  );
}

const WORKFLOW_STEPS = [
  {
    num: '01',
    stage: 'SETUP',
    copy: 'Import the roster, set the scoring criteria and print the QR cards.',
  },
  {
    num: '02',
    stage: 'SCORE',
    copy: 'Judges score each project. Mentors record guidance separately.',
  },
  {
    num: '03',
    stage: 'SYNC',
    copy: 'Check for missing evaluations and ask staff to sync before publishing.',
  },
  {
    num: '04',
    stage: 'CERTS',
    copy: 'Each team signs in with its team ID and PIN to collect its results.',
  },
] as const;

const PIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createSamplePinPair(seed: number): { table: string; teamId: string; pin: string } {
  const num = String(((seed * 7 + 3) % 59) + 1).padStart(2, '0');
  let pin = '';
  let x = seed * 9301 + 49297;
  for (let i = 0; i < 6; i += 1) {
    x = (x * 9301 + 49297) % 233280;
    pin += PIN_ALPHABET[x % PIN_ALPHABET.length];
  }
  return { table: `TABLE ${num}`, teamId: `CONV-T${num}`, pin };
}

export function HowItWorksShowcase() {
  const [activeStep, setActiveStep] = useState(0);
  const [userLocked, setUserLocked] = useState(false);

  // Step 01: live PIN generator (deterministic initial value avoids hydration mismatch)
  const [pinVersion, setPinVersion] = useState(0);
  const [passCreds, setPassCreds] = useState({ table: 'TABLE 01', teamId: 'CONV-T01', pin: 'A7K9M2' });

  // Step 02: 5 clickable judge dots (starts at 2/5 -> NEEDS JUDGE (2/5))
  const [judgeDots, setJudgeDots] = useState(2);

  // Step 03: Offline queue -> Syncing... -> Synced state machine
  const [syncState, setSyncState] = useState<'queued' | 'syncing' | 'synced'>('queued');
  const syncTimerRef = useRef<number | null>(null);

  // Step 04: Official certificate VERIFIED seal toggle
  const [certIssued, setCertIssued] = useState(false);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (userLocked) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      setActiveStep((curr) => (curr + 1) % WORKFLOW_STEPS.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [userLocked]);

  function handleSelect(idx: number): void {
    setUserLocked(true);
    setActiveStep(idx);
  }

  function handleGeneratePin(): void {
    setUserLocked(true);
    const nextVersion = pinVersion + 1;
    setPinVersion(nextVersion);
    setPassCreds(createSamplePinPair(nextVersion));
  }

  function handleSyncNow(): void {
    setUserLocked(true);
    if (syncState === 'syncing') return;
    setSyncState('syncing');
    if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      setSyncState('synced');
    }, 650);
  }

  function handleSimulateOffline(): void {
    setUserLocked(true);
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    setSyncState('queued');
  }

  const watermarkPhrase = 'HACKMATE • HACKMATE • HACKMATE • ';

  return (
    <section
      id="workflow"
      className="relative my-0.5 w-full overflow-hidden border-y-4 border-[#F15A14] bg-[#111111] py-20 text-[#FAF9F5] shadow-[0_-2px_0_#111111,0_2px_0_#111111]"
    >
      {/* Branded Hollow Typographic Watermark Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 flex select-none flex-col justify-between overflow-hidden py-4"
      >
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className={row === 1 ? 'wf-watermark-track wf-watermark-mid' : 'wf-watermark-track'}
          >
            {[0, 1].map((copy) => (
              <span
                key={copy}
                className={
                  row === 1
                    ? 'wf-watermark-text wf-watermark-text-mid shrink-0 whitespace-nowrap'
                    : 'wf-watermark-text shrink-0 whitespace-nowrap'
                }
              >
                {watermarkPhrase}
              </span>
            ))}
          </div>
        ))}
      </div>

      <div className="relative z-10 mx-auto grid max-w-6xl items-start gap-8 px-4 sm:gap-12 sm:px-12 md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <ScrollReveal className="md:sticky md:top-20">
          <span className="hm-kicker border-[#111111] text-[#111111]">
            From setup to results
          </span>
          <h2 className="text-4xl font-extrabold tracking-tight text-[#FAF9F5] sm:text-5xl">
            How it works
            <span className="ml-1 inline-block rotate-6 text-[#F15A14] transition-transform duration-150 hover:rotate-12">
              ?
            </span>
          </h2>
          <p className="mt-3 max-w-md text-base leading-7 text-[#FAF9F5]/80">
            One continuous workflow from CSV import to verified team certificates.
          </p>

          {/* Clickable stage pill strip */}
          <div
            className="mt-6 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-xl border-2 border-[#F15A14] bg-[#1A1A1C] p-2"
            role="group"
            aria-label="Workflow steps"
          >
            {WORKFLOW_STEPS.map((s, idx) => (
              <span key={s.stage} className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={activeStep === idx}
                  onClick={() => handleSelect(idx)}
                  className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.06em] transition-colors ${
                    activeStep === idx
                      ? 'bg-[#F15A14] text-[#111111]'
                      : 'border border-[#FAF9F5]/20 bg-[#111111] text-[#FAF9F5] hover:bg-[#FAF9F5] hover:text-[#111111]'
                  }`}
                >
                  {s.stage}
                </button>
                {idx < WORKFLOW_STEPS.length - 1 && (
                  <ArrowRight size={12} className="shrink-0 text-[#F15A14]" aria-hidden="true" />
                )}
              </span>
            ))}
          </div>

          {/* Interactive Mini-UI Live Preview Card */}
          <div className="mt-6 min-h-[196px] rounded-xl border-2 border-[#F15A14] bg-[#FAF9F5] p-5 text-[#111111] shadow-[5px_5px_0px_#F15A14]">
            <div key={activeStep} className="role-panel-enter">
              {activeStep === 0 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                      Step 01 · Roster Preview
                    </span>
                    <button
                      type="button"
                      onClick={handleGeneratePin}
                      className="rounded border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.04em] text-[#FAF9F5] transition-colors hover:bg-[#F15A14] hover:text-[#111111] active:translate-x-px active:translate-y-px"
                    >
                      Generate PIN
                    </button>
                  </div>
                  <div className="mt-4 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-3.5 shadow-[3px_3px_0px_#111111]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-extrabold text-[#111111]">
                        {passCreds.table}
                      </span>
                      <span
                        key={pinVersion}
                        className={`rounded border border-[#111111] bg-[#F15A14] px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#111111]${
                          pinVersion > 0 ? ' wf-pop-in' : ''
                        }`}
                      >
                        {passCreds.teamId} · {passCreds.pin}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs font-medium text-[#57534E]">
                      Encrypted 6-character PIN &amp; printable table QR ready in one upload.
                    </p>
                  </div>
                </div>
              )}

              {activeStep === 1 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                      Step 02 · Live Floor Tile
                    </span>
                    <span
                      className={`rounded border border-[#111111] px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        judgeDots === 5
                          ? 'bg-[#15803D] text-[#FAF9F5]'
                          : 'bg-[#F15A14] text-[#111111]'
                      }`}
                    >
                      {judgeDots === 5 ? 'Completed (5/5)' : `Needs judge (${judgeDots}/5)`}
                    </span>
                  </div>
                  <div className="mt-4 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-3.5 shadow-[3px_3px_0px_#111111]">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-mono text-lg font-extrabold text-[#111111]">
                        <span>TABLE</span>
                        <span>T-14</span>
                      </span>
                      <span className="font-mono text-xs font-bold tabular-num text-[#57534E]">
                        {judgeDots}/5 judged
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {[1, 2, 3, 4, 5].map((dot) => {
                        const filled = dot <= judgeDots;
                        return (
                          <button
                            key={dot}
                            type="button"
                            aria-label={`Set ${dot} of 5 judges scored`}
                            aria-pressed={filled}
                            onClick={() => {
                              setUserLocked(true);
                              setJudgeDots((curr) => (curr === dot ? dot - 1 : dot));
                            }}
                            style={filled ? { backgroundColor: '#15803D' } : undefined}
                            className={`size-6 rounded-full border-2 border-[#111111] transition-transform hover:scale-110 ${
                              filled ? 'bg-[#15803D]' : 'bg-[#FAF9F5] hover:bg-[#F15A14]'
                            }`}
                          />
                        );
                      })}
                      <span className="ml-1 text-[11px] font-medium text-[#57534E]">
                        Tap dots
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === 2 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                      Step 03 · Sync &amp; Check
                    </span>
                    <div className="flex items-center gap-2">
                      {syncState === 'synced' && (
                        <button
                          type="button"
                          onClick={handleSimulateOffline}
                          className="font-mono text-[10px] font-bold uppercase underline text-[#57534E] hover:text-[#111111]"
                        >
                          Simulate Offline
                        </button>
                      )}
                      {syncState !== 'synced' && (
                        <button
                          type="button"
                          disabled={syncState === 'syncing'}
                          onClick={handleSyncNow}
                          className="inline-flex items-center gap-1 rounded border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-[#FAF9F5] transition-colors hover:bg-[#F15A14] hover:text-[#111111] disabled:opacity-60"
                        >
                          <RefreshCw
                            size={10}
                            className={syncState === 'syncing' ? 'animate-spin' : undefined}
                            aria-hidden="true"
                          />
                          {syncState === 'syncing' ? 'Syncing...' : 'Sync now'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-3.5 shadow-[3px_3px_0px_#111111]">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-extrabold">
                      {syncState === 'queued' && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#111111] bg-[#fff2d5] px-2 py-1 text-[#803600]">
                          <WifiOff size={12} aria-hidden="true" />
                          2 Queued
                        </span>
                      )}
                      {syncState === 'syncing' && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#111111] bg-[#F15A14] px-2 py-1 text-[#111111]">
                          <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
                          Syncing...
                        </span>
                      )}
                      {syncState === 'synced' && (
                        <span className="wf-pop-in inline-flex items-center gap-1 rounded border border-[#111111] bg-[#15803D] px-2 py-1 text-[#FAF9F5]">
                          <CheckCircle2 size={12} aria-hidden="true" />
                          ✓ 0 Queued · Synced
                        </span>
                      )}
                    </div>
                    <p className="mt-2.5 text-xs font-medium text-[#57534E]">
                      {syncState === 'synced'
                        ? 'Zero dropped evaluations. Safe to publish results.'
                        : syncState === 'syncing'
                          ? 'Uploading queued evaluations from IndexedDB…'
                          : 'Saved locally in IndexedDB until venue Wi-Fi returns.'}
                    </p>
                  </div>
                </div>
              )}

              {activeStep === 3 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#57534E]">
                      Step 04 · Team Keepsake
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setUserLocked(true);
                        setCertIssued((curr) => !curr);
                      }}
                      className="rounded border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.04em] text-[#FAF9F5] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                    >
                      {certIssued ? 'Preview cert' : 'Issue pass'}
                    </button>
                  </div>
                  <div className="relative mt-4 overflow-hidden rounded-lg border-2 border-[#111111] bg-[#FFFFFF] shadow-[3px_3px_0px_#111111]">
                    <div className="flex items-center justify-between border-b-2 border-[#111111] bg-[#F15A14] px-3 py-1.5 font-mono text-[10px] font-black uppercase tracking-[0.08em] text-[#111111]">
                      <span>Official Certificate</span>
                      <Award size={13} aria-hidden="true" />
                    </div>
                    <div className="flex items-center justify-between gap-2 px-3 py-3.5">
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] font-bold text-[#111111]">
                          6-CHAR PIN · PRIVATE
                        </p>
                        <p className="mt-0.5 text-xs font-medium text-[#57534E]">
                          Scorecard + member PNG / PDF
                        </p>
                      </div>
                      {certIssued ? (
                        <span className="wf-seal-stamp inline-flex shrink-0 items-center gap-1 rounded border-2 border-[#111111] bg-[#F15A14] px-2 py-1 font-mono text-[10px] font-black uppercase text-[#111111] shadow-[2px_2px_0px_#111111]">
                          <ShieldCheck size={12} aria-hidden="true" />
                          Verified ✓
                        </span>
                      ) : (
                        <span className="rounded border-2 border-[#111111] bg-[#111111] px-2 py-1 font-mono text-[10px] font-bold text-[#FAF9F5]">
                          PDF
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </ScrollReveal>

        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-10 left-10 top-10 hidden border-l-2 border-dashed border-[#FAF9F5]/25 md:block"
          />
          <ol className="relative z-10 grid gap-4">
            {WORKFLOW_STEPS.map((step, idx) => {
              const active = activeStep === idx;
              return (
                <ScrollReveal key={step.num} delay={idx * 75}>
                  <li>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelect(idx)}
                      onMouseEnter={() => {
                        if (!userLocked) setActiveStep(idx);
                      }}
                      className={`flex w-full items-start gap-4 rounded-xl border-2 border-[#111111] p-4 text-left touch-manipulation transition-[transform,background-color,box-shadow] duration-150 hover:-translate-y-1 sm:gap-5 sm:p-6 ${
                        active
                          ? 'bg-[#F15A14] text-[#111111] shadow-[3px_3px_0px_#FAF9F5] sm:shadow-[5px_5px_0px_#FAF9F5]'
                          : 'bg-[#FAF9F5] text-[#111111] shadow-[3px_3px_0px_#F15A14] sm:shadow-[4px_4px_0px_#F15A14]'
                      }`}
                    >
                      <span
                        className={`tabular-num shrink-0 font-mono text-3xl font-extrabold leading-none sm:text-4xl ${
                          active ? 'text-[#111111]' : 'text-[#F15A14]'
                        }`}
                      >
                        {step.num}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-block rounded border border-[#111111] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] ${
                              active
                                ? 'bg-[#111111] text-[#FAF9F5]'
                                : 'bg-[#F15A14]/15 text-[#111111]'
                            }`}
                          >
                            {step.stage}
                          </span>
                          {active && (
                            <span className="shrink-0 rounded bg-[#111111] px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.04em] text-[#FAF9F5]">
                              ← TRY LIVE
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-base font-medium leading-7 text-[#111111]">
                          {step.copy}
                        </p>
                      </div>
                    </button>
                  </li>
                </ScrollReveal>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
