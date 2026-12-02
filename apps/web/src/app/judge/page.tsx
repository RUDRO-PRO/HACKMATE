'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  ListChecks,
  LoaderCircle,
  LogOut,
  MapPin,
  MessageSquarePlus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import QrScannerModal from '@/components/QrScannerModal';
import {
  logoutStaff,
  messageOf,
  NEGATIVE_CHIPS,
  POSITIVE_CHIPS,
  readStaffSession,
  staffApi,
  type BundleTeam,
  type CheckpointStatus,
  type EvaluationSyncResult,
  type JudgeBundle,
  type MentorNote,
  type MyEvaluation,
  type Round,
  type StaffSession,
} from '@/lib/api';

type WorkspaceTab = 'finder' | 'checklist';

const CHECKPOINT_OPTIONS: { value: CheckpointStatus; label: string; desc: string; activeCls: string }[] = [
  { value: 'on_track', label: 'On Track', desc: 'Healthy progress', activeCls: 'border-emerald bg-emerald-dim text-emerald-ink' },
  { value: 'needs_help', label: 'Needs Help', desc: 'Unblocking guidance', activeCls: 'border-amber bg-amber-dim text-amber' },
  { value: 'blocked', label: 'Blocked', desc: 'Urgent attention', activeCls: 'border-rose bg-rose-dim text-rose' },
];

export default function JudgeWorkspacePage() {
  const router = useRouter();
  const [session, setSession] = useState<StaffSession | null>(null);
  const [bundle, setBundle] = useState<JudgeBundle | null>(null);
  const [myEvaluations, setMyEvaluations] = useState<MyEvaluation[]>([]);
  const [myNotes, setMyNotes] = useState<MentorNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Navigation & filter state
  const [tab, setTab] = useState<WorkspaceTab>('finder');
  const [selectedRoundNum, setSelectedRoundNum] = useState<number>(1);
  const [search, setSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<BundleTeam | null>(null);

  // Judge Scoring form state
  const [scores, setScores] = useState<Record<string, number | null>>({});
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [rawComment, setRawComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Mentor Check-in form state
  const [checkpointStatus, setCheckpointStatus] = useState<CheckpointStatus>('on_track');
  const [mentorNote, setMentorNote] = useState('');
  const [suggestionDraft, setSuggestionDraft] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const loadWorkspace = useCallback(async (currentSession: StaffSession, preserveRound = false): Promise<void> => {
    setColdStart(false);
    setError('');
    try {
      const [bundleRes, historyRes] = await Promise.all([
        staffApi<JudgeBundle>('/api/judge/hackathon-bundle?version=2', {
          timeout: 120_000,
          onColdStart: () => setColdStart(true),
        }),
        currentSession.staff.role === 'judge'
          ? staffApi<MyEvaluation[]>('/api/judge/my-evaluations', { timeout: 60_000 })
          : staffApi<MentorNote[]>('/api/judge/my-mentor-notes', { timeout: 60_000 }),
      ]);
      setBundle(bundleRes);
      if (!preserveRound) {
        setSelectedRoundNum(bundleRes.hackathon.activeRound || 1);
      }
      if (currentSession.staff.role === 'judge') {
        setMyEvaluations(historyRes as MyEvaluation[]);
      } else {
        setMyNotes(historyRes as MentorNote[]);
      }
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setLoading(false);
      setColdStart(false);
    }
  }, []);

  useEffect(() => {
    const saved = readStaffSession();
    if (!saved) {
      router.replace('/judge/login');
      return;
    }
    setSession(saved);
    void loadWorkspace(saved);
    const onStorage = (): void => {
      if (!readStaffSession() || readStaffSession()?.token !== saved.token) {
        window.location.replace('/judge/login');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [loadWorkspace, router]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const activeRound: Round | null = useMemo(() => {
    if (!bundle?.hackathon.rounds?.length) return null;
    return (
      bundle.hackathon.rounds.find((r) => r.roundNumber === selectedRoundNum) ??
      bundle.hackathon.rounds.find((r) => r.isActive) ??
      bundle.hackathon.rounds[0] ??
      null
    );
  }, [bundle, selectedRoundNum]);

  const openTeamForScoring = useCallback(
    (team: BundleTeam, targetRound?: number): void => {
      if (!bundle || !session) return;
      const roundNumber = targetRound ?? selectedRoundNum;
      if (targetRound !== undefined) setSelectedRoundNum(targetRound);
      const roundObj =
        bundle.hackathon.rounds.find((r) => r.roundNumber === roundNumber) ??
        bundle.hackathon.rounds[0];

      setSelectedTeam(team);
      setError('');

      if (session.staff.role === 'judge' && roundObj) {
        const existing = myEvaluations.find(
          (ev) => ev.teamId === team.id && ev.roundNumber === roundObj.roundNumber,
        );
        const initialScores: Record<string, number | null> = {};
        for (const crit of roundObj.criteria) {
          const savedVal = existing?.scores?.[crit.id];
          if (existing) {
            initialScores[crit.id] =
              typeof savedVal === 'number'
                ? Math.min(crit.maxScore, Math.max(0, savedVal))
                : null;
          } else {
            initialScores[crit.id] = Math.round(crit.maxScore * 0.5);
          }
        }
        setScores(initialScores);
        setQuickTags(existing?.quickTags ?? []);
        setRawComment(existing?.rawComment ?? '');
      } else {
        setCheckpointStatus('on_track');
        setMentorNote('');
        setSuggestionDraft('');
        setSuggestions([]);
      }
      setTab('finder');
    },
    [bundle, myEvaluations, selectedRoundNum, session],
  );

  // Sync scoring inputs if judge switches round while a team is open
  useEffect(() => {
    if (!selectedTeam || !activeRound || session?.staff.role !== 'judge') return;
    const existing = myEvaluations.find(
      (ev) => ev.teamId === selectedTeam.id && ev.roundNumber === activeRound.roundNumber,
    );
    const nextScores: Record<string, number | null> = {};
    for (const crit of activeRound.criteria) {
      const savedVal = existing?.scores?.[crit.id];
      if (existing) {
        nextScores[crit.id] =
          typeof savedVal === 'number'
            ? Math.min(crit.maxScore, Math.max(0, savedVal))
            : null;
      } else {
        nextScores[crit.id] = Math.round(crit.maxScore * 0.5);
      }
    }
    setScores(nextScores);
    setQuickTags(existing?.quickTags ?? []);
    setRawComment(existing?.rawComment ?? '');
  }, [activeRound?.roundNumber, selectedTeam?.id]);

  const filteredTeams = useMemo(() => {
    const teams = bundle?.teams ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter((t) =>
      `${t.tableNumber} ${t.name} ${t.teamCode} ${t.projectTitle} ${t.track}`.toLowerCase().includes(q),
    );
  }, [bundle, search]);

  const teamMap = useMemo(() => {
    return new Map((bundle?.teams ?? []).map((t) => [t.id, t]));
  }, [bundle]);

  const scoredStats = useMemo(() => {
    if (!activeRound) return { scoredCount: 0, earned: 0, max: 0, pct: null as number | null };
    let earned = 0;
    let max = 0;
    let scoredCount = 0;
    for (const crit of activeRound.criteria) {
      const val = scores[crit.id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        scoredCount++;
        earned += val;
        max += crit.maxScore;
      }
    }
    return {
      scoredCount,
      earned,
      max,
      pct: max > 0 ? (earned / max) * 100 : null,
    };
  }, [activeRound, scores]);

  const isRoundEditable =
    bundle?.hackathon.status === 'live' &&
    activeRound?.roundNumber === bundle?.hackathon.activeRound;

  async function submitEvaluation(): Promise<void> {
    if (!selectedTeam || !activeRound || !session || submitting) return;
    if (scoredStats.scoredCount === 0) {
      setError('Score at least one criterion (or un-skip one) before submitting.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const existing = myEvaluations.find(
        (ev) => ev.teamId === selectedTeam.id && ev.roundNumber === activeRound.roundNumber,
      );
      const res = await staffApi<EvaluationSyncResult[]>('/api/judge/evaluations/sync', {
        method: 'POST',
        body: {
          evaluations: [
            {
              teamId: selectedTeam.id,
              roundNumber: activeRound.roundNumber,
              scores,
              quickTags,
              rawComment: rawComment.trim(),
              voiceAudioUrl: existing?.voiceAudioUrl ?? '',
              clientUpdatedAt: new Date().toISOString(),
            },
          ],
        },
      });
      const updated = await staffApi<MyEvaluation[]>('/api/judge/my-evaluations');
      setMyEvaluations(updated);
      const status = res[0]?.status;
      setToast(
        status === 'ignored'
          ? `A newer evaluation already existed for ${selectedTeam.name}.`
          : `Score synced for ${selectedTeam.name} (${selectedTeam.tableNumber})!`,
      );
      setSelectedTeam(null);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitMentorNote(): Promise<void> {
    if (!selectedTeam || !activeRound || !session || submitting) return;
    const pendingSuggestions = suggestionDraft.trim()
      ? [...suggestions, suggestionDraft.trim()]
      : suggestions;
    setSubmitting(true);
    setError('');
    try {
      await staffApi<MentorNote>('/api/judge/mentor-notes', {
        method: 'POST',
        body: {
          teamId: selectedTeam.id,
          roundNumber: activeRound.roundNumber,
          checkpointStatus,
          note: mentorNote.trim(),
          suggestions: pendingSuggestions,
        },
      });
      const notes = await staffApi<MentorNote[]>('/api/judge/my-mentor-notes');
      setMyNotes(notes);
      setToast(`Check-in logged for ${selectedTeam.name} (${selectedTeam.tableNumber})!`);
      setSelectedTeam(null);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setSubmitting(false);
    }
  }

  if (!session || loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <LoaderCircle className="animate-spin text-amber" size={28} />
          <p className="text-sm text-muted">
            {coldStart ? 'Waking up the HackMate API server (up to 60s)…' : 'Loading staff workspace…'}
          </p>
        </div>
      </main>
    );
  }

  const isMentor = session.staff.role === 'mentor';
  const checklistCount = isMentor ? myNotes.length : myEvaluations.length;

  return (
    <div className="min-h-screen bg-surface pb-20">
      {/* Sticky Mobile-First Header */}
      <header className="sticky top-0 z-20 border-b border-outline bg-surface/95 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                  isMentor ? 'bg-sky-500/15 text-sky-400' : 'bg-amber-dim text-amber'
                }`}
              >
                {session.staff.role}
              </span>
              <span className="truncate text-xs text-muted">{session.staff.name}</span>
            </div>
            <h1 className="mt-1 truncate text-base font-bold">
              {bundle?.hackathon.name ?? 'HackMate Staff Workspace'}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-label="Refresh workspace"
              onClick={() => { void loadWorkspace(session, true); }}
              className="btn min-h-9 px-2.5 py-1.5"
            >
              <RefreshCw size={15} />
            </button>
            <button
              type="button"
              onClick={logoutStaff}
              aria-label="Log out"
              className="btn min-h-9 px-2.5 py-1.5 text-xs"
            >
              <LogOut size={15} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        {/* Toast & Error Alerts */}
        {toast && (
          <div role="status" className="notice flex items-center gap-2 border-emerald/40 bg-emerald-dim text-sm text-emerald-ink">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{toast}</span>
          </div>
        )}
        {error && <p role="alert" className="error text-sm">{error}</p>}

        {/* Round Selector & Workspace Tabs */}
        {bundle && (
          <div className="space-y-3">
            {/* Round Switcher (defaults to activeRound) */}
            <div className="panel flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted">Round</span>
              <div className="flex flex-wrap gap-1.5">
                {bundle.hackathon.rounds.map((r) => {
                  const selected = r.roundNumber === selectedRoundNum;
                  return (
                    <button
                      key={r.roundNumber}
                      type="button"
                      onClick={() => setSelectedRoundNum(r.roundNumber)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        selected
                          ? isMentor
                            ? 'bg-sky-400 text-surface'
                            : 'bg-amber text-surface'
                          : 'bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      R{r.roundNumber}: {r.name}
                      {r.isActive ? ' • Active' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isRoundEditable && (
              <p className="notice flex items-center gap-2 border-amber/40 bg-amber-dim/40 text-xs text-amber">
                <AlertTriangle size={15} className="shrink-0" />
                {bundle.hackathon.status !== 'live'
                  ? `Event status is ${bundle.hackathon.status.toUpperCase()}. New submissions are closed.`
                  : `Viewing Round ${selectedRoundNum} (read-only). Switch to Active Round ${bundle.hackathon.activeRound} to submit.`}
              </p>
            )}

            {/* Mode Tabs (Team Finder vs Checklist) */}
            {!selectedTeam && (
              <div className="grid grid-cols-2 gap-1 rounded-control border border-outline bg-card p-1">
                <button
                  type="button"
                  onClick={() => setTab('finder')}
                  className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold ${
                    tab === 'finder'
                      ? isMentor
                        ? 'bg-sky-400 text-surface'
                        : 'bg-amber text-surface'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Search size={15} />
                  Find Team / Scan QR
                </button>
                <button
                  type="button"
                  onClick={() => setTab('checklist')}
                  className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold ${
                    tab === 'checklist'
                      ? isMentor
                        ? 'bg-sky-400 text-surface'
                        : 'bg-amber text-surface'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <ListChecks size={15} />
                  {isMentor ? `My Mentored Teams (${checklistCount})` : `My Scored Teams (${checklistCount})`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* SELECTED TEAM: JUDGE SCORING OR MENTOR CHECK-IN */}
        {selectedTeam && activeRound ? (
          <section className="space-y-4">
            <button
              type="button"
              onClick={() => { setSelectedTeam(null); setError(''); }}
              className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-amber"
            >
              <ArrowLeft size={16} />
              Back to teams
            </button>

            {/* Team Details Header Card */}
            <div className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-amber/40 bg-amber-dim px-2.5 py-1 font-mono text-xs font-bold text-amber">
                    <MapPin size={13} />
                    {selectedTeam.tableNumber}
                  </span>
                  <h2 className="mt-3 text-xl font-bold">{selectedTeam.name}</h2>
                  {selectedTeam.projectTitle && (
                    <p className="mt-1 text-sm font-medium text-ink/90">{selectedTeam.projectTitle}</p>
                  )}
                </div>

                <div className="text-right">
                  <span className="font-mono text-xs text-muted">{selectedTeam.teamCode}</span>
                  {selectedTeam.track && (
                    <span className="mt-1.5 block rounded bg-raised px-2 py-0.5 text-xs text-muted">
                      {selectedTeam.track}
                    </span>
                  )}
                </div>
              </div>

              {selectedTeam.leaderName && (
                <p className="mt-3 text-xs text-muted">
                  Lead: <span className="text-ink">{selectedTeam.leaderName}</span>
                </p>
              )}
              {selectedTeam.members && selectedTeam.members.length > 0 && (
                <p className="mt-2 flex items-center gap-2 text-xs text-muted">
                  <Users size={14} className="shrink-0 text-amber" />
                  <span>{selectedTeam.members.join(', ')}</span>
                </p>
              )}

              {(selectedTeam.githubUrl || selectedTeam.liveUrl) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {selectedTeam.githubUrl && (
                    <a
                      href={selectedTeam.githubUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn min-h-9 px-3 py-1.5 text-xs text-sky-400"
                    >
                      GitHub Repo <ExternalLink size={13} />
                    </a>
                  )}
                  {selectedTeam.liveUrl && (
                    <a
                      href={selectedTeam.liveUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn min-h-9 px-3 py-1.5 text-xs text-emerald"
                    >
                      Live Demo <ExternalLink size={13} />
                    </a>
                  )}
                </div>
              )}
            </div>

            {!isMentor ? (
              /* JUDGE SCORING CARD */
              <div className="space-y-4">
                {/* Live Percentage Summary */}
                <div className="panel flex items-center justify-between gap-4 p-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
                      Round {activeRound.roundNumber} • {activeRound.name}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Scoring {scoredStats.scoredCount} of {activeRound.criteria.length} criteria
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-2xl font-bold text-amber">
                      {scoredStats.pct !== null ? `${scoredStats.pct.toFixed(1)}%` : '—'}
                    </p>
                    {scoredStats.max > 0 && (
                      <p className="font-mono text-[11px] text-muted">
                        {Number(scoredStats.earned.toFixed(2))} / {scoredStats.max} pts
                      </p>
                    )}
                  </div>
                </div>

                {/* Per-Criterion Sliders + Skip Toggle */}
                <div className="space-y-3">
                  {activeRound.criteria.map((crit) => {
                    const value = scores[crit.id];
                    const skipped = value === null || value === undefined;
                    const step = Number.isInteger(crit.maxScore) && crit.maxScore >= 5 ? 1 : 0.5;
                    return (
                      <div
                        key={crit.id}
                        className={`panel p-4 transition-opacity ${skipped ? 'opacity-65' : ''}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-ink">{crit.name}</p>
                            <p className="font-mono text-xs text-muted">Max {crit.maxScore} pts</p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!isRoundEditable || submitting}
                              aria-pressed={skipped}
                              onClick={() =>
                                setScores((curr) => ({
                                  ...curr,
                                  [crit.id]: skipped ? Math.round(crit.maxScore * 0.5) : null,
                                }))
                              }
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                                skipped
                                  ? 'border-amber/50 bg-amber-dim text-amber'
                                  : 'border-outline bg-surface text-muted hover:text-ink'
                              }`}
                            >
                              {skipped ? 'Skipped (Not Scoring)' : 'Skip'}
                            </button>
                          </div>
                        </div>

                        {!skipped ? (
                          <div className="mt-4 flex items-center gap-3">
                            <input
                              type="range"
                              aria-label={`${crit.name} slider`}
                              min={0}
                              max={crit.maxScore}
                              step={step}
                              disabled={!isRoundEditable || submitting}
                              value={value}
                              onChange={(e) =>
                                setScores((curr) => ({
                                  ...curr,
                                  [crit.id]: Math.min(crit.maxScore, Math.max(0, Number(e.target.value))),
                                }))
                              }
                              className="h-2 flex-1 cursor-pointer accent-amber"
                            />
                            <input
                              type="number"
                              aria-label={`${crit.name} numeric score`}
                              min={0}
                              max={crit.maxScore}
                              step="0.01"
                              disabled={!isRoundEditable || submitting}
                              value={value}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                setScores((curr) => ({
                                  ...curr,
                                  [crit.id]: Number.isFinite(parsed)
                                    ? Math.min(crit.maxScore, Math.max(0, parsed))
                                    : 0,
                                }))
                              }}
                              className="w-20 bg-surface py-2 text-center font-mono text-sm font-bold text-amber"
                            />
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-muted">
                            Omitted from your submission — will not average as 0.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 1-Tap Quick Feedback Chips */}
                <div className="panel p-4">
                  <p className="label">1-TAP QUICK FEEDBACK CHIPS</p>
                  <div className="flex flex-wrap gap-2">
                    {[...POSITIVE_CHIPS, ...NEGATIVE_CHIPS].map((chip) => {
                      const active = quickTags.includes(chip);
                      const isPositive = (POSITIVE_CHIPS as readonly string[]).includes(chip);
                      return (
                        <button
                          key={chip}
                          type="button"
                          disabled={!isRoundEditable || submitting}
                          aria-pressed={active}
                          onClick={() =>
                            setQuickTags((curr) =>
                              curr.includes(chip) ? curr.filter((t) => t !== chip) : [...curr, chip],
                            )
                          }
                          className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? isPositive
                                ? 'border-emerald bg-emerald-dim text-emerald-ink'
                                : 'border-rose bg-rose-dim text-rose'
                              : 'border-outline bg-surface text-muted hover:text-ink'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>

                  <label className="mt-4 block">
                    <span className="label">Judge Comment (optional)</span>
                    <textarea
                      rows={3}
                      maxLength={5000}
                      disabled={!isRoundEditable || submitting}
                      value={rawComment}
                      onChange={(e) => setRawComment(e.target.value)}
                      placeholder="Short feedback for the team and AI synthesis…"
                      className="text-sm"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={!isRoundEditable || submitting || scoredStats.scoredCount === 0}
                  onClick={() => { void submitEvaluation(); }}
                  className="btn-primary w-full py-4 text-base"
                >
                  {submitting ? <LoaderCircle size={18} className="animate-spin" /> : <Send size={18} />}
                  {submitting ? 'Syncing Evaluation…' : 'Save & Sync Evaluation'}
                </button>
              </div>
            ) : (
              /* MENTOR CHECK-IN CARD */
              <div className="space-y-4">
                <div className="panel p-4">
                  <p className="label">CHECKPOINT STATUS (ROUND {activeRound.roundNumber})</p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {CHECKPOINT_OPTIONS.map((opt) => {
                      const selected = checkpointStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!isRoundEditable || submitting}
                          onClick={() => setCheckpointStatus(opt.value)}
                          className={`rounded-control border p-3 text-left transition-colors ${
                            selected ? opt.activeCls : 'border-outline bg-surface text-muted hover:text-ink'
                          }`}
                        >
                          <p className="text-sm font-bold">{opt.label}</p>
                          <p className="mt-0.5 text-[11px] opacity-80">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  <label className="mt-4 block">
                    <span className="label">Mentorship Notes</span>
                    <textarea
                      rows={4}
                      maxLength={5000}
                      disabled={!isRoundEditable || submitting}
                      value={mentorNote}
                      onChange={(e) => setMentorNote(e.target.value)}
                      placeholder="What did you review, what risks exist, and how is the team progressing?"
                      className="text-sm"
                    />
                  </label>

                  <div className="mt-4">
                    <span className="label">Actionable Suggestions</span>
                    <div className="flex gap-2">
                      <input
                        value={suggestionDraft}
                        disabled={!isRoundEditable || submitting || suggestions.length >= 20}
                        onChange={(e) => setSuggestionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && suggestionDraft.trim()) {
                            e.preventDefault();
                            setSuggestions((curr) => [...curr, suggestionDraft.trim()]);
                            setSuggestionDraft('');
                          }
                        }}
                        placeholder="Add a concrete next step and press Add…"
                        className="flex-1 py-2.5 text-sm"
                      />
                      <button
                        type="button"
                        disabled={!isRoundEditable || !suggestionDraft.trim() || suggestions.length >= 20}
                        onClick={() => {
                          setSuggestions((curr) => [...curr, suggestionDraft.trim()]);
                          setSuggestionDraft('');
                        }}
                        className="btn min-h-10 px-3"
                      >
                        <Plus size={16} />
                        Add
                      </button>
                    </div>

                    {suggestions.length > 0 && (
                      <ul className="mt-3 space-y-2">
                        {suggestions.map((s, idx) => (
                          <li
                            key={idx}
                            className="flex items-center justify-between gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-xs"
                          >
                            <span>{s}</span>
                            <button
                              type="button"
                              aria-label="Remove suggestion"
                              onClick={() => setSuggestions((curr) => curr.filter((_, i) => i !== idx))}
                              className="text-muted hover:text-rose"
                            >
                              <X size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!isRoundEditable || submitting}
                  onClick={() => { void submitMentorNote(); }}
                  className="btn-primary w-full bg-sky-400 py-4 text-base text-surface hover:bg-sky-300"
                >
                  {submitting ? <LoaderCircle size={18} className="animate-spin" /> : <MessageSquarePlus size={18} />}
                  {submitting ? 'Saving Check-In…' : 'Log Mentor Check-In'}
                </button>
              </div>
            )}
          </section>
        ) : tab === 'finder' ? (
          /* TEAM FINDER TAB */
          <section className="space-y-4">
            <div className="panel space-y-3 p-4">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className={`btn-primary w-full py-3.5 text-sm ${
                  isMentor ? 'bg-sky-400 text-surface hover:bg-sky-300' : ''
                }`}
              >
                <QrCode size={18} />
                Scan Table QR
              </button>

              <label className="relative block">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-3.5 text-muted" />
                <input
                  aria-label="Search by Room, Table, or Team Name"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by Room / Table or Team Name"
                  className="pl-10"
                />
              </label>
            </div>

            <div className="space-y-2.5">
              {filteredTeams.length === 0 ? (
                <div className="panel p-8 text-center text-sm text-muted">
                  No teams matched your search.
                </div>
              ) : (
                filteredTeams.map((team) => {
                  const roundEval = !isMentor
                    ? myEvaluations.find(
                        (e) => e.teamId === team.id && e.roundNumber === selectedRoundNum,
                      )
                    : null;
                  const teamMentorNotesCount = isMentor
                    ? myNotes.filter((n) => n.teamId === team.id && n.roundNumber === selectedRoundNum).length
                    : 0;

                  return (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => openTeamForScoring(team)}
                      className="panel flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:border-amber/60 hover:bg-raised"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded border border-amber/30 bg-amber-dim px-2 py-0.5 font-mono text-xs font-bold text-amber">
                            <MapPin size={11} />
                            {team.tableNumber}
                          </span>
                          {team.track && (
                            <span className="rounded bg-raised px-2 py-0.5 text-[11px] text-muted">
                              {team.track}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 truncate text-base font-bold text-ink">{team.name}</p>
                        {team.projectTitle && (
                          <p className="mt-0.5 truncate text-xs text-muted">{team.projectTitle}</p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        {!isMentor ? (
                          roundEval ? (
                            <span className="pill border-emerald/40 bg-emerald-dim font-mono text-xs text-emerald-ink">
                              <CheckCircle2 size={12} />
                              {roundEval.scoreGiven !== null ? `${roundEval.scoreGiven.toFixed(1)}%` : 'Scored'}
                            </span>
                          ) : (
                            <span className="pill font-mono text-xs text-muted">Score →</span>
                          )
                        ) : teamMentorNotesCount > 0 ? (
                          <span className="pill border-sky-400/40 bg-sky-500/15 font-mono text-xs text-sky-400">
                            <UserCheck size={12} />
                            {teamMentorNotesCount} logged
                          </span>
                        ) : (
                          <span className="pill font-mono text-xs text-muted">Check in →</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        ) : (
          /* MY CHECKLIST TAB */
          <section className="space-y-3">
            {!isMentor ? (
              myEvaluations.length === 0 ? (
                <div className="panel p-10 text-center">
                  <ClipboardCheck className="mx-auto mb-3 text-amber" size={30} />
                  <h2 className="text-lg font-bold">No teams scored yet</h2>
                  <p className="mt-2 text-sm text-muted">
                    Scan a table QR or pick a team to submit your first evaluation.
                  </p>
                </div>
              ) : (
                myEvaluations.map((ev) => {
                  const team = teamMap.get(ev.teamId);
                  const canEdit =
                    bundle?.hackathon.status === 'live' &&
                    ev.roundNumber === bundle.hackathon.activeRound;
                  return (
                    <article key={ev.id} className="panel p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-amber">
                              #{ev.serialNumber}
                            </span>
                            {(ev.tableNumber ?? team?.tableNumber) && (
                              <span className="rounded border border-outline bg-surface px-2 py-0.5 font-mono text-xs text-ink">
                                {ev.tableNumber ?? team?.tableNumber}
                              </span>
                            )}
                            <span className="rounded bg-amber-dim px-2 py-0.5 font-mono text-[11px] text-amber">
                              Round {ev.roundNumber}
                            </span>
                          </div>
                          <h3 className="mt-2 font-bold text-ink">{ev.teamName ?? team?.name ?? 'Team'}</h3>
                        </div>

                        <div className="text-right">
                          <p className="font-mono text-xl font-bold text-emerald">
                            {ev.scoreGiven !== null ? `${ev.scoreGiven.toFixed(1)}%` : '—'}
                          </p>
                          <p className="text-[11px] text-muted">
                            {new Date(ev.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>

                      {ev.quickTags.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {ev.quickTags.map((tag) => (
                            <span key={tag} className="rounded-full border border-outline bg-surface px-2.5 py-0.5 text-[11px] text-muted">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {ev.rawComment && (
                        <p className="mt-2 text-xs leading-5 text-muted">“{ev.rawComment}”</p>
                      )}

                      {team && (
                        <div className="mt-3 flex justify-end border-t border-outline pt-3">
                          <button
                            type="button"
                            onClick={() => openTeamForScoring(team, ev.roundNumber)}
                            className="btn min-h-9 px-3 py-1.5 text-xs"
                          >
                            <SlidersHorizontal size={13} />
                            {canEdit ? 'Edit Score' : 'View Score'}
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })
              )
            ) : myNotes.length === 0 ? (
              <div className="panel p-10 text-center">
                <UserCheck className="mx-auto mb-3 text-sky-400" size={30} />
                <h2 className="text-lg font-bold">No mentor check-ins yet</h2>
                <p className="mt-2 text-sm text-muted">
                  Scan a table QR or choose a team to log your first mentorship check-in.
                </p>
              </div>
            ) : (
              myNotes.map((mn, index) => {
                const team = teamMap.get(mn.teamId);
                const statusInfo = CHECKPOINT_OPTIONS.find((o) => o.value === mn.checkpointStatus)!;
                return (
                  <article key={mn._id} className="panel p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-sky-400">#{index + 1}</span>
                          {team && (
                            <span className="rounded border border-outline bg-surface px-2 py-0.5 font-mono text-xs text-ink">
                              {team.tableNumber}
                            </span>
                          )}
                          <span className="rounded bg-raised px-2 py-0.5 font-mono text-[11px] text-muted">
                            Round {mn.roundNumber}
                          </span>
                        </div>
                        <h3 className="mt-2 font-bold text-ink">{team?.name ?? 'Team'}</h3>
                      </div>
                      <span className={`pill border text-[11px] font-semibold ${statusInfo.activeCls}`}>
                        {statusInfo.label}
                      </span>
                    </div>

                    {mn.note && <p className="mt-3 text-xs leading-5 text-ink/90">{mn.note}</p>}
                    {mn.suggestions.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
                        {mn.suggestions.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-3 flex items-center justify-between border-t border-outline pt-3">
                      <span className="font-mono text-[10px] text-muted">
                        {new Date(mn.createdAt).toLocaleString()}
                      </span>
                      {team && (
                        <button
                          type="button"
                          onClick={() => openTeamForScoring(team, mn.roundNumber)}
                          className="btn min-h-8 px-3 py-1 text-xs"
                        >
                          Log Follow-up
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </section>
        )}
      </main>

      {bundle && (
        <QrScannerModal
          open={scannerOpen}
          hackathonId={bundle.hackathon.id}
          teams={bundle.teams}
          onClose={() => setScannerOpen(false)}
          onDetected={(team) => {
            setScannerOpen(false);
            openTeamForScoring(team);
          }}
        />
      )}
    </div>
  );
}
