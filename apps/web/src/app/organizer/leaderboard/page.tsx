'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  ExternalLink,
  LoaderCircle,
  Mail,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCheck,
  UsersRound,
  X,
} from 'lucide-react';
import {
  api,
  ApiError,
  eventPath,
  messageOf,
  POSITIVE_CHIPS,
  useConsole,
  type CheckpointStatus,
  type Hackathon,
  type LeaderboardResponse,
  type LeaderboardRow,
  type MentorNote,
  type OrganizerEvaluation,
  type Overview,
  type SavedTeam,
  type TeamCoverage,
} from '@/lib/api';

interface DisplayRow {
  teamId: string;
  name: string;
  teamCode: string;
  tableNumber: string;
  rank: number | null;
  rawAvgScore: number;
  normalizedScore: number;
  zScore: number;
  evaluationCount: number;
  categoryScores: Record<string, number>;
  roundScores: LeaderboardRow['roundScores'];
  feedbackStatus: 'ready' | 'pending';
  coverage: TeamCoverage | null;
}

const CHECKPOINT_STYLE: Record<CheckpointStatus, { label: string; cls: string }> = {
  on_track: { label: 'On Track', cls: 'border-emerald/40 bg-emerald-dim text-emerald-ink' },
  needs_help: { label: 'Needs Help', cls: 'border-amber/40 bg-amber-dim text-amber' },
  blocked: { label: 'Blocked', cls: 'border-rose/40 bg-rose-dim text-rose' },
};

export default function LeaderboardPage() {
  const { active, refreshEvents } = useConsole();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [teams, setTeams] = useState<SavedTeam[]>([]);
  const [mentorNotes, setMentorNotes] = useState<MentorNote[]>([]);
  const [evaluations, setEvaluations] = useState<OrganizerEvaluation[] | null>(null);
  const [roundFilter, setRoundFilter] = useState<'all' | number>('all');
  const [mode, setMode] = useState<'raw' | 'zscore'>(active?.normalizationEnabled ? 'zscore' : 'raw');
  const [needsJudgesOnly, setNeedsJudgesOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const mutation = useRef(false);

  useEffect(() => {
    setRoundFilter('all');
    setMode(active?.normalizationEnabled ? 'zscore' : 'raw');
    setExpandedId(null);
  }, [active?.id, active?.normalizationEnabled]);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);

    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const roundQuery = `roundNumber=${roundFilter}`;
          const [leaderboardRes, coverageRes, stats, savedTeams, notes, evals] = await Promise.all([
            api<LeaderboardResponse>(`${eventPath(active.id)}/leaderboard?limit=500&ranking=${mode}&${roundQuery}`, { signal: controller.signal }),
            api<LeaderboardResponse>(`${eventPath(active.id)}/coverage?${roundQuery}`, { signal: controller.signal }),
            api<Overview>(`${eventPath(active.id)}/overview`, { signal: controller.signal }),
            api<SavedTeam[]>(`${eventPath(active.id)}/teams`, { signal: controller.signal }),
            api<MentorNote[]>(
              `${eventPath(active.id)}/mentor-notes${roundFilter === 'all' ? '' : `?${roundQuery}`}`,
              { signal: controller.signal },
            ),
            api<OrganizerEvaluation[]>(
              `${eventPath(active.id)}/evaluations${roundFilter === 'all' ? '' : `?${roundQuery}`}`,
              { signal: controller.signal },
            ).catch((err: unknown) => {
              if (err instanceof ApiError && err.status === 404) return null;
              throw err;
            }),
          ]);
          if (!controller.signal.aborted) {
            setBoard({
              ...leaderboardRes,
              teamCoverage: coverageRes.teamCoverage,
              judgeCoverage: coverageRes.judgeCoverage,
              summary: coverageRes.summary,
              targetJudgeCount: coverageRes.targetJudgeCount,
            });
            setOverview(stats);
            setTeams(savedTeams);
            setMentorNotes(notes);
            setEvaluations(evals);
            setError('');
            setUpdatedAt(new Date());
          }
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(messageOf(reason));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(() => { void load(); }, 10_000);
        }
      }
    };

    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active?.id, mode, roundFilter, refresh]);

  const current = overview?.hackathon ?? active;
  const published = current?.status === 'published';
  const rounds = current?.rounds ?? [];
  const activeRoundsFilter = roundFilter === 'all' ? rounds : rounds.filter((r) => r.roundNumber === roundFilter);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const displayRows = useMemo<DisplayRow[]>(() => {
    if (!board) return [];
    const covMap = new Map(board.teamCoverage.map((c) => [c.teamId, c]));
    const rankedMap = new Map(board.leaderboard.map((r) => [r.teamId, r]));

    const rows: DisplayRow[] = board.leaderboard.map((row) => ({
      ...row,
      coverage: covMap.get(row.teamId) ?? null,
    }));

    // Merge unjudged teams from coverage so "Needs Judges" highlights 0-judge tables even before publishing
    for (const cov of board.teamCoverage) {
      if (!rankedMap.has(cov.teamId)) {
        rows.push({
          teamId: cov.teamId,
          name: cov.name,
          teamCode: teamMap.get(cov.teamId)?.teamCode ?? '',
          tableNumber: cov.tableNumber,
          rank: null,
          rawAvgScore: 0,
          normalizedScore: 0,
          zScore: 0,
          evaluationCount: 0,
          categoryScores: {},
          roundScores: [],
          feedbackStatus: 'pending',
          coverage: cov,
        });
      }
    }

    return rows.filter((row) => {
      if (needsJudgesOnly) {
        const isUnder = row.coverage ? row.coverage.isUnderJudged : row.evaluationCount === 0;
        if (!isUnder) return false;
      } else if (!published && row.rank === null) {
        // By default before publishing, keep ranked teams in main view unless Needs Judges is active
        return false;
      }
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return `${row.name} ${row.teamCode} ${row.tableNumber}`.toLowerCase().includes(q);
    });
  }, [board, needsJudgesOnly, published, search, teamMap]);

  async function generateReports(): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true;
    setBusy('reports');
    setError('');
    setNotice('');
    try {
      const res = await api<{ generated: number; warnings: { teamId: string; messages: string[] }[] }>(
        `${eventPath(active.id)}/generate-reports`,
        { method: 'POST', body: {}, timeout: 600_000 },
      );
      const warningCount = res.warnings.length;
      setNotice(
        `AI Reports & GitHub audits generated for ${res.generated} teams.${
          warningCount ? ` (${warningCount} teams used fallback feedback — check AI provider settings.)` : ''
        }`,
      );
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      mutation.current = false;
      setBusy('');
    }
  }

  async function publish(): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true;
    setBusy('publish');
    setError('');
    try {
      await api<{ id: string; status: 'published' }>(`${eventPath(active.id)}/publish-results`, {
        method: 'PATCH',
        body: {},
      });
      setOverview((value) => (value ? { ...value, hackathon: { ...value.hackathon, status: 'published' } } : value));
      dialog.current?.close();
      setNotice('Results published! Private team scorecards are unlocked and judging is now closed.');
      await refreshEvents();
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(messageOf(reason));
      dialog.current?.close();
    } finally {
      mutation.current = false;
      setBusy('');
    }
  }

  async function toggleEmail(): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true;
    setBusy('email');
    setError('');
    try {
      const event = await api<Hackathon>(`${eventPath(active.id)}/email-schedule`, {
        method: 'PATCH',
        body: { enabled: !current?.autoEmailAt },
      });
      setOverview((value) => (value ? { ...value, hackathon: event } : value));
      setNotice(
        event.autoEmailAt
          ? `Scorecards scheduled for ${new Date(event.autoEmailAt).toLocaleString()}. Only published results will be sent.`
          : 'Pending scorecard email delivery disabled.',
      );
      await refreshEvents();
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      mutation.current = false;
      setBusy('');
    }
  }

  if (!active) {
    return (
      <section className="panel p-8">
        <h2 className="text-xl font-bold">Select a hackathon to view its leaderboard</h2>
        <Link href="/organizer/setup" className="btn-primary mt-5">
          Open Setup &amp; Teams
        </Link>
      </section>
    );
  }

  const summary = board?.summary;
  const unjudgedCount = summary?.unjudgedTeams ?? 0;
  const underJudgedCount = board?.teamCoverage.filter((t) => t.isUnderJudged).length ?? 0;

  return (
    <div className="space-y-5">
      {/* Coverage Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <section className="panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>Total Teams</span>
            <UsersRound size={15} />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold">{summary?.totalTeams ?? '—'}</p>
          <p className="mt-1 text-[11px] text-muted">Target: {board?.targetJudgeCount ?? current?.targetJudgeCount ?? 1} judges/team</p>
        </section>

        <section className="panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>Judged Teams</span>
            <CheckCircle2 size={15} className="text-emerald" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald">{summary?.judgedTeams ?? '—'}</p>
          <p className="mt-1 text-[11px] text-muted">
            {roundFilter === 'all' ? 'Across all rounds' : `Round ${roundFilter}`}
          </p>
        </section>

        <section
          className={`panel p-4 ${
            unjudgedCount > 0 ? 'border-rose/50 bg-rose-dim/40' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span className={unjudgedCount > 0 ? 'text-rose' : ''}>Unjudged Teams</span>
            <AlertTriangle size={15} className={unjudgedCount > 0 ? 'text-rose' : 'text-muted'} />
          </div>
          <p className={`mt-2 font-mono text-2xl font-bold ${unjudgedCount > 0 ? 'text-rose' : 'text-ink'}`}>
            {summary?.unjudgedTeams ?? '—'}
          </p>
          <p className="mt-1 text-[11px] text-muted">
            {underJudgedCount} total under target
          </p>
        </section>

        <section className="panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>Total Evaluations</span>
            <BarChart3 size={15} className="text-amber" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold">{summary?.totalEvaluations ?? '—'}</p>
          <p className="mt-1 text-[11px] text-muted">Submitted score sheets</p>
        </section>

        <section className="panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>Active Judges</span>
            <ShieldCheck size={15} className="text-amber" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold">{summary?.totalJudges ?? '—'}</p>
          <p className="mt-1 text-[11px] text-muted">Verified invitations</p>
        </section>

        <section className="panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>Active Mentors</span>
            <UserCheck size={15} className="text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-sky-400">{summary?.totalMentors ?? '—'}</p>
          <p className="mt-1 text-[11px] text-muted">{mentorNotes.length} check-in notes</p>
        </section>
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice border-emerald/30 text-emerald-ink">{notice}</p>}

      {/* Main Leaderboard Card */}
      <section className="panel overflow-hidden">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline p-4">
          <div className="flex flex-wrap items-center gap-3">
            {/* Round Selector */}
            <div className="flex flex-wrap rounded-control border border-outline bg-surface p-1">
              <button
                type="button"
                onClick={() => setRoundFilter('all')}
                aria-pressed={roundFilter === 'all'}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  roundFilter === 'all' ? 'bg-amber text-surface' : 'text-muted hover:text-ink'
                }`}
              >
                Overall
              </button>
              {rounds.map((r) => (
                <button
                  key={r.roundNumber}
                  type="button"
                  onClick={() => setRoundFilter(r.roundNumber)}
                  aria-pressed={roundFilter === r.roundNumber}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    roundFilter === r.roundNumber ? 'bg-amber text-surface' : 'text-muted hover:text-ink'
                  }`}
                >
                  Round {r.roundNumber}
                </button>
              ))}
            </div>

            {/* Raw vs Z-Score Toggle */}
            <div className="flex rounded-control border border-outline bg-surface p-1">
              {(['raw', 'zscore'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setMode(value)}
                  aria-pressed={mode === value}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    mode === value ? 'bg-amber text-surface' : 'text-muted hover:text-ink'
                  }`}
                >
                  {value === 'raw' ? 'Raw Score' : 'Z-Score Normalized'}
                </button>
              ))}
            </div>

            {/* Needs Judges Filter */}
            <button
              type="button"
              onClick={() => setNeedsJudgesOnly((v) => !v)}
              aria-pressed={needsJudgesOnly}
              className={`inline-flex min-h-9 items-center gap-2 rounded-control border px-3 py-1.5 text-xs font-semibold ${
                needsJudgesOnly
                  ? 'border-rose bg-rose-dim text-rose'
                  : underJudgedCount > 0
                    ? 'border-amber/40 bg-amber-dim/60 text-amber hover:border-amber'
                    : 'border-outline bg-surface text-muted hover:text-ink'
              }`}
            >
              <AlertTriangle size={14} />
              Needs Judges ({underJudgedCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn"
              disabled={Boolean(busy) || loading || !board?.summary.totalTeams}
              onClick={() => { void generateReports(); }}
            >
              {busy === 'reports' ? <LoaderCircle size={16} className="animate-spin" /> : <Sparkles size={16} className="text-amber" />}
              {busy === 'reports' ? 'Generating AI Reports…' : 'Generate AI Reports'}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={published || current?.status !== 'live' || Boolean(busy) || loading}
              onClick={() => dialog.current?.showModal()}
            >
              {published ? <CheckCircle2 size={17} /> : <Send size={17} />}
              {published ? 'Results Published' : 'Publish Results'}
            </button>
          </div>
        </div>

        {/* Search, Auto-email, Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline px-4 py-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="relative min-w-56">
              <Search size={15} className="pointer-events-none absolute left-3 top-3 text-muted" />
              <input
                aria-label="Search teams or rooms"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team, room / table, or code"
                className="bg-surface py-2 pl-9 text-xs"
              />
            </label>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(current?.autoEmailAt)}
              aria-label="Auto-email scorecards in 24 hours"
              disabled={Boolean(busy) || (!overview?.emailEnabled && !current?.autoEmailAt)}
              onClick={() => { void toggleEmail(); }}
              className="flex items-center gap-2.5 rounded text-xs text-muted"
            >
              <span className={`flex h-5 w-9 items-center rounded-full p-0.5 ${current?.autoEmailAt ? 'bg-amber' : 'bg-outline'}`}>
                <span className={`h-4 w-4 rounded-full bg-ink transition-transform ${current?.autoEmailAt ? 'translate-x-4' : ''}`} />
              </span>
              <Mail size={14} />
              Auto-email 24h
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-muted">
            <span
              className={`pill font-mono uppercase ${
                published ? 'border-emerald/40 bg-emerald-dim text-emerald-ink' : 'text-amber'
              }`}
            >
              {published ? 'PUBLISHED' : current?.status.toUpperCase()}
            </span>
            <Clock3 size={13} />
            <span>{updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Connecting…'}</span>
            <button
              type="button"
              onClick={() => setRefresh((value) => value + 1)}
              aria-label="Refresh leaderboard"
              className="rounded p-1.5 hover:text-amber"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Ranked Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px]">
            <thead className="bg-raised/50">
              <tr>
                <th className="w-20">Rank</th>
                <th>Team &amp; Room / Table</th>
                <th>Coverage</th>
                <th>Round / Criteria Breakdown</th>
                <th>Final Score</th>
                <th>AI Feedback</th>
                <th className="w-12"></th>
              </tr>
            </thead>
            <tbody>
              {loading && !board ? (
                <tr>
                  <td colSpan={7} className="h-48 text-center">
                    <LoaderCircle className="mx-auto animate-spin text-amber" aria-label="Loading leaderboard" />
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="h-48 text-center text-muted">
                    {needsJudgesOnly
                      ? 'All teams meet the target judge count!'
                      : board?.summary.totalTeams
                        ? 'No matching teams or evaluations yet. Toggle "Needs Judges" to view unjudged rooms.'
                        : 'No teams imported yet.'}
                  </td>
                </tr>
              ) : (
                displayRows.map((team) => {
                  const isExpanded = expandedId === team.teamId;
                  const judgeCount = team.coverage?.judgeCount ?? 0;
                  const isUnderJudged = team.coverage?.isUnderJudged ?? judgeCount === 0;
                  const teamMentorNotes = mentorNotes.filter((n) => n.teamId === team.teamId);
                  const teamEvals = evaluations?.filter((e) => e.teamId === team.teamId) ?? null;
                  const finalScore = mode === 'raw' ? team.rawAvgScore : team.normalizedScore;

                  const teamDetails = teamMap.get(team.teamId);
                  const hasDetails = Boolean(
                    teamDetails &&
                      (teamDetails.track ||
                        teamDetails.projectTitle ||
                        teamDetails.leaderName ||
                        teamDetails.members.length > 0 ||
                        teamDetails.githubUrl ||
                        teamDetails.liveUrl),
                  );

                  return (
                    <Fragment key={team.teamId}>
                      <tr
                        onClick={() => setExpandedId(isExpanded ? null : team.teamId)}
                        className={`cursor-pointer transition-colors hover:bg-raised/40 ${
                          team.rank === 1 ? 'bg-amber-dim/25' : ''
                        } ${isExpanded ? 'bg-raised/30' : ''}`}
                      >
                        <td>
                          {team.rank !== null ? (
                            <span className={`flex items-center gap-1.5 font-mono text-base font-bold ${team.rank <= 3 ? 'text-amber' : 'text-muted'}`}>
                              {team.rank === 1 && <Trophy size={15} />}#{String(team.rank).padStart(2, '0')}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-muted">—</span>
                          )}
                        </td>

                        <td>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-ink">{team.name}</span>
                            <span className="inline-flex items-center gap-1 rounded border border-amber/30 bg-amber-dim px-2 py-0.5 font-mono text-[11px] font-semibold text-amber">
                              <MapPin size={11} />
                              {team.tableNumber}
                            </span>
                          </div>
                          {team.teamCode && <p className="mt-1 font-mono text-xs text-muted">{team.teamCode}</p>}
                        </td>

                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`pill border-0 font-mono text-[11px] font-semibold ${
                                judgeCount === 0
                                  ? 'bg-rose-dim text-rose'
                                  : isUnderJudged
                                    ? 'bg-amber-dim text-amber'
                                    : 'bg-emerald-dim text-emerald-ink'
                              }`}
                            >
                              {judgeCount} {judgeCount === 1 ? 'judge' : 'judges'}
                            </span>
                            {(team.coverage?.mentorNoteCount ?? teamMentorNotes.length) > 0 && (
                              <span className="pill border-sky-500/30 bg-sky-500/10 text-[11px] text-sky-400">
                                <MessageSquare size={11} />
                                {team.coverage?.mentorNoteCount ?? teamMentorNotes.length} mentor
                              </span>
                            )}
                          </div>
                        </td>

                        <td>
                          {team.roundScores.length > 0 ? (
                            roundFilter === 'all' && rounds.length > 1 ? (
                              <div className="flex flex-wrap gap-2">
                                {team.roundScores.map((rs) => (
                                  <div
                                    key={rs.roundNumber}
                                    className="rounded border border-outline bg-surface px-2 py-1 text-[11px]"
                                  >
                                    <span className="font-mono text-muted">R{rs.roundNumber} (×{rs.weight}): </span>
                                    <span className="font-mono font-semibold text-ink">
                                      {rs.evaluationCount ? `${(mode === 'raw' ? rs.rawAvgScore : rs.normalizedScore).toFixed(1)}%` : '—'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="flex max-w-md flex-wrap gap-2.5">
                                {activeRoundsFilter.flatMap((r) =>
                                  r.criteria.map((c) => {
                                    const key = activeRoundsFilter.length === 1 && roundFilter !== 'all' ? c.id : rounds.length === 1 ? c.id : `r${r.roundNumber}_${c.id}`;
                                    const val = team.categoryScores[key];
                                    return (
                                      <div key={key} title={`${c.name}: ${val !== undefined ? val.toFixed(1) : 'N/A'} / ${c.maxScore}`} className="w-16">
                                        <span className="block truncate text-[10px] text-muted">{c.name}</span>
                                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised">
                                          <div
                                            className="h-full rounded-full bg-amber"
                                            style={{ width: `${val !== undefined ? Math.min(100, (val / c.maxScore) * 100) : 0}%` }}
                                          />
                                        </div>
                                        <span className="mt-0.5 block font-mono text-[10px] text-muted">
                                          {val !== undefined ? `${val.toFixed(1)}/${c.maxScore}` : '—'}
                                        </span>
                                      </div>
                                    );
                                  }),
                                )}
                              </div>
                            )
                          ) : (
                            <span className="text-xs text-muted">Awaiting first evaluation</span>
                          )}
                        </td>

                        <td>
                          {team.evaluationCount > 0 ? (
                            <div>
                              <span className="font-mono text-lg font-bold text-emerald">{finalScore.toFixed(1)}</span>
                              <span className="ml-1 text-xs text-muted">/100</span>
                              <p className="font-mono text-[11px] text-muted">
                                {mode === 'raw' ? `Norm ${team.normalizedScore.toFixed(1)}` : `Raw ${team.rawAvgScore.toFixed(1)}`}
                              </p>
                            </div>
                          ) : (
                            <span className="font-mono text-sm text-muted">—</span>
                          )}
                        </td>

                        <td>
                          <span className={`pill ${team.feedbackStatus === 'ready' ? 'bg-emerald-dim text-emerald-ink' : 'text-muted'}`}>
                            {team.feedbackStatus === 'ready' ? <CheckCircle2 size={12} /> : <Clock3 size={12} />}
                            {team.feedbackStatus === 'ready' ? 'Ready' : 'Pending'}
                          </span>
                        </td>

                        <td className="text-right text-muted">
                          <button
                            type="button"
                            aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedId(isExpanded ? null : team.teamId);
                            }}
                            className="rounded p-1.5 hover:text-amber"
                          >
                            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                          </button>
                        </td>
                      </tr>

                      {/* Expanded Row: Individual Judge Scores/Notes + Mentor Check-In Notes */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={7} className="bg-surface/90 p-5">
                            {hasDetails && teamDetails && (
                              <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-control border border-outline bg-card px-4 py-3 text-xs">
                                {teamDetails.track && (
                                  <span className="rounded bg-raised px-2 py-0.5 font-medium text-ink">
                                    {teamDetails.track}
                                  </span>
                                )}
                                {teamDetails.projectTitle && (
                                  <span className="font-semibold text-ink">{teamDetails.projectTitle}</span>
                                )}
                                {teamDetails.leaderName && (
                                  <span className="text-muted">Lead: {teamDetails.leaderName}</span>
                                )}
                                {teamDetails.members.length > 0 && (
                                  <span className="text-muted">Members: {teamDetails.members.join(', ')}</span>
                                )}
                                {teamDetails.githubUrl && (
                                  <a
                                    href={teamDetails.githubUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                                  >
                                    GitHub <ExternalLink size={11} />
                                  </a>
                                )}
                                {teamDetails.liveUrl && (
                                  <a
                                    href={teamDetails.liveUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-emerald hover:underline"
                                  >
                                    Live Demo <ExternalLink size={11} />
                                  </a>
                                )}
                              </div>
                            )}
                            <div className="grid gap-5 lg:grid-cols-2">
                              {/* Individual Judge Evaluations */}
                              <div className="rounded-control border border-outline bg-card p-4">
                                <h3 className="flex items-center justify-between text-sm font-bold">
                                  <span>Individual Judge Scores &amp; Notes</span>
                                  <span className="font-mono text-xs text-muted">
                                    {team.coverage?.judgeNames.length
                                      ? `Judges: ${team.coverage.judgeNames.join(', ')}`
                                      : 'No judges yet'}
                                  </span>
                                </h3>

                                {teamEvals && teamEvals.length > 0 ? (
                                  <div className="mt-3 space-y-3">
                                    {teamEvals.map((ev) => {
                                      const roundObj = rounds.find((r) => r.roundNumber === ev.roundNumber);
                                      return (
                                        <div key={ev.id} className="rounded-lg border border-outline bg-surface p-3">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="font-semibold text-ink">{ev.judgeName}</span>
                                            <span className="rounded bg-amber-dim px-2 py-0.5 font-mono text-[11px] text-amber">
                                              Round {ev.roundNumber}
                                            </span>
                                          </div>
                                          <div className="mt-2 flex flex-wrap gap-2">
                                            {(roundObj?.criteria ?? []).map((crit) => {
                                              const score = ev.scores?.[crit.id];
                                              return (
                                                <span
                                                  key={crit.id}
                                                  className="rounded border border-outline bg-raised px-2 py-1 font-mono text-[11px]"
                                                >
                                                  {crit.name}:{' '}
                                                  <strong className={typeof score === 'number' ? 'text-amber' : 'text-muted'}>
                                                    {typeof score === 'number' ? `${score}/${crit.maxScore}` : 'Skipped'}
                                                  </strong>
                                                </span>
                                              );
                                            })}
                                          </div>
                                          {ev.quickTags.length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                              {ev.quickTags.map((tag) => {
                                                const pos = (POSITIVE_CHIPS as readonly string[]).includes(tag);
                                                return (
                                                  <span
                                                    key={tag}
                                                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                                      pos ? 'bg-emerald-dim text-emerald-ink' : 'bg-rose-dim text-rose'
                                                    }`}
                                                  >
                                                    {tag}
                                                  </span>
                                                );
                                              })}
                                            </div>
                                          )}
                                          {ev.rawComment && (
                                            <p className="mt-2 text-xs leading-5 text-muted">“{ev.rawComment}”</p>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : teamEvals === null && team.roundScores.some((r) => r.evaluationCount > 0) ? (
                                  <div className="mt-3 space-y-2 text-xs text-muted">
                                    <p>
                                      Assigned judges: <strong className="text-ink">{team.coverage?.judgeNames.join(', ') || '—'}</strong>
                                    </p>
                                    {team.roundScores.map((rs) => (
                                      <div key={rs.roundNumber} className="rounded border border-outline bg-surface p-2.5">
                                        <span className="font-mono text-amber">Round {rs.roundNumber}</span>: {rs.evaluationCount} evals • Raw {rs.rawAvgScore.toFixed(1)}%
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="mt-3 text-xs text-muted">No judge evaluations submitted for this filter yet.</p>
                                )}
                              </div>

                              {/* Mentor Check-in Notes */}
                              <div className="rounded-control border border-outline bg-card p-4">
                                <h3 className="flex items-center justify-between text-sm font-bold">
                                  <span>Mentor Check-In Notes</span>
                                  <span className="font-mono text-xs text-sky-400">
                                    {teamMentorNotes.length} {teamMentorNotes.length === 1 ? 'note' : 'notes'}
                                  </span>
                                </h3>

                                {teamMentorNotes.length > 0 ? (
                                  <div className="mt-3 space-y-3">
                                    {teamMentorNotes.map((mn) => {
                                      const statusCfg = CHECKPOINT_STYLE[mn.checkpointStatus];
                                      return (
                                        <div key={mn._id} className="rounded-lg border border-outline bg-surface p-3">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                              <span className="font-semibold text-ink">{mn.mentorName}</span>
                                              <span className="font-mono text-[11px] text-muted">R{mn.roundNumber}</span>
                                            </div>
                                            <span className={`pill border text-[11px] font-semibold ${statusCfg.cls}`}>
                                              {statusCfg.label}
                                            </span>
                                          </div>
                                          {mn.note && <p className="mt-2 text-xs leading-5 text-ink/90">{mn.note}</p>}
                                          {mn.suggestions.length > 0 && (
                                            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
                                              {mn.suggestions.map((s, idx) => (
                                                <li key={idx}>{s}</li>
                                              ))}
                                            </ul>
                                          )}
                                          <p className="mt-2 font-mono text-[10px] text-muted">
                                            {new Date(mn.createdAt).toLocaleString()}
                                          </p>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <p className="mt-3 text-xs text-muted">No mentor check-ins logged for this team yet.</p>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <footer className="flex flex-wrap justify-between gap-3 border-t border-outline px-4 py-4 text-xs text-muted">
          <span>Showing {displayRows.length} teams</span>
          <span>
            Published ranking policy: {current?.normalizationEnabled ? 'Z-score normalized' : 'Raw weighted average'}. Click any row to inspect judge evaluations &amp; mentor check-ins.
          </span>
        </footer>
      </section>

      {/* Publish Confirmation Dialog */}
      <dialog
        ref={dialog}
        aria-labelledby="publish-title"
        onCancel={(event) => { if (busy) event.preventDefault(); }}
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 id="publish-title" className="text-xl font-bold">Publish results?</h2>
          <button
            type="button"
            className="rounded-full bg-raised p-2"
            aria-label="Close publish confirmation"
            disabled={Boolean(busy)}
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-sm leading-7 text-muted">
          This closes judge scoring and mentor check-ins, and publishes private scorecards for{' '}
          <strong className="text-ink">{active.name}</strong> using{' '}
          {current?.normalizationEnabled ? 'Z-score normalization' : 'raw weighted average scores'}.{' '}
          {summary?.judgedTeams ?? 0} of {summary?.totalTeams ?? 0} teams have been judged.
        </p>

        {summary && summary.unjudgedTeams > 0 && (
          <p className="mt-4 rounded-control border border-amber/40 bg-amber-dim p-3 text-sm text-amber">
            {summary.unjudgedTeams} teams still have zero evaluations and will receive an unjudged scorecard.
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => dialog.current?.close()}>
            Keep Live
          </button>
          <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => { void publish(); }}>
            {busy === 'publish' && <LoaderCircle size={16} className="animate-spin" />}
            Publish Results
          </button>
        </div>
      </dialog>
    </div>
  );
}
