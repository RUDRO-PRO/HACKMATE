'use client';
import { notify } from '@/lib/feedback';
import { Skeleton } from '@/components/Skeleton';
import dynamic from 'next/dynamic';
import { Results, HistoryButton } from './Results';
const ConfirmationDialog = dynamic(() => import('@/components/ConfirmationDialog'), { ssr: false });

import { usePreference, useDebouncedValue } from '@/lib/organizerState';

import { memo, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import TeamDetails from '@/components/TeamDetails';
import AuthAudioPlayer, { savedAudioId } from '@/components/AuthAudioPlayer';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  LoaderCircle,
  Mail,
  RefreshCw,
  Search,
  Send,
  Trophy,
} from 'lucide-react';
import {
  api,
  cached,
  eventPath,
  messageOf,
  onCacheInvalidate,
  POSITIVE_CHIPS,
  useConsole,
  type CheckpointStatus,
  type Hackathon,
  type LeaderboardResponse,
  type LeaderboardRow,
  type MentorNote,
  type OrganizerEvaluation,
  type Overview,
  type ReportJobStatus,
  type TeamCoverage,
} from '@/lib/api';

interface DisplayRow extends Omit<LeaderboardRow, 'rank'> {
  rank: number | null;
  coverage: TeamCoverage | null;
}

const CHECKPOINT_STYLE: Record<CheckpointStatus, { label: string; cls: string }> = {
  on_track: { label: 'On Track', cls: 'border-emerald/40 bg-emerald-dim text-emerald-ink' },
  needs_help: { label: 'Needs Help', cls: 'border-outline-strong bg-elevated text-[#111111]' },
  blocked: { label: 'Blocked', cls: 'border-rose/40 bg-rose-dim text-rose' },
};

const cachedBoards = new Map<string, { data: LeaderboardResponse; time: Date }>();
onCacheInvalidate((eventId) => {
  if (!eventId) { cachedBoards.clear(); return; }
  for (const key of cachedBoards.keys()) {
    if (key.includes(':' + eventId + ':')) cachedBoards.delete(key);
  }
});
const inFlight = new Map<string, Promise<LeaderboardResponse>>();
function boardRequest(key: string, path: string) {
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = api<LeaderboardResponse>(path, { retries: 0, timeout: 12000 }).finally(() =>
    inFlight.delete(key),
  );
  inFlight.set(key, request);
  return request;
}


const card = 'rounded-xl border-2 border-[#111111] bg-card shadow-[4px_4px_0px_#111111]';
const pill = 'rounded-full border-2 border-[#111111] px-3 py-1.5 text-xs font-bold aria-pressed:bg-[#F15A14] disabled:opacity-40';
function rankColor(rank: number) {
  return rank === 1 ? 'bg-[#F15A14] text-[#111111]' : rank === 2 ? 'bg-[#111111] text-white' : 'bg-[#E7E5E4] text-[#111111]';
}

function scoreDetail(team: DisplayRow, mode: 'raw' | 'zscore') {
  const z = (team.zScore >= 0 ? '+' : '') + team.zScore.toFixed(2) + 'σ';
  return mode === 'raw' ? 'Z ' + z : 'Raw ' + team.rawAvgScore.toFixed(2) + ' · ' + z;
}

function reportSummary(job: ReportJobStatus) {
  return `${job.generated} generated · ${job.fallback} fallback · ${job.failed} failed`;
}

const RankingRow = memo(function RankingRow({team,isExpanded,setExpandedId,mode,target}:{
  team:DisplayRow; isExpanded:boolean; setExpandedId:(id:string|null)=>void; mode:'raw'|'zscore';target?:number
}) {
  const label = String(team.tableNumber ?? '').replace(/^(?:T-?)?(\d+)$/i, (_, n: string) => 'T-' + n.padStart(2, '0'));
  const judgeCount = team.coverage?.judgeCount ?? 0;
  const isUnderJudged = team.coverage?.isUnderJudged ?? judgeCount === 0;
  const coverageStatus=!team.evaluationCount ? 'Not evaluated' : isUnderJudged ? 'Partial' : 'Complete';
  const finalScore = mode === 'raw' ? team.rawAvgScore : team.normalizedScore;
  return (
    <tr
      onClick={(e) => {
        if (!(e.target as Element).closest('button,dialog,a'))
          setExpandedId(isExpanded ? null : team.teamId);
      }}
      className={`cursor-pointer transition-colors hover:bg-raised/60 ${
        team.rank === 1 && team.evaluationCount ? 'bg-elevated/55' : ''
      } ${isExpanded ? 'bg-raised/70' : ''}`}
    >
      <td>
        {team.rank !== null && team.evaluationCount > 0 ? (
          <span className={team.rank <= 3 ? 'inline-flex rounded-md border-2 border-[#111111] px-2 py-1 font-extrabold ' + rankColor(team.rank) : 'font-bold text-[#57534E]'}>#{team.rank}</span>
        ) : (
          <span className="font-sans text-xs text-muted">—</span>
        )}
      </td>

      <td>
        <div className="flex items-center gap-2">
          <span className="shrink-0 rounded-md border-2 border-[#111111] bg-[#F15A14] px-1.5 py-0.5 text-xs font-bold">{label}</span>
          <strong className="max-w-48 truncate" title={team.name}>{team.name}</strong>
        </div>
        <p className="mt-1 text-xs text-[#57534E]">{team.teamCode}</p>
      </td>
      <td>
        {team.coverage?.checks.map((check) => (
          <span
            key={check.round}
            className="mr-2 inline-block whitespace-nowrap text-xs text-secondary"
          >
            R{check.round} · {check.submitted}/{target}
          </span>
        ))}
      </td>
      <td className="text-right font-semibold font-sans">
        {team.evaluationCount ? finalScore.toFixed(2) : '—'}
        {!!team.evaluationCount && <small className="block whitespace-nowrap text-muted">{scoreDetail(team, mode)}</small>}
      </td>
      <td>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold">
          <i className={'size-2 rounded-full ' + (!team.evaluationCount ? 'bg-[#A8A29E]' : isUnderJudged ? 'bg-[#F15A14]' : 'bg-[#15803D]')}/>
          {coverageStatus}
        </span>
      </td>
      <td className="text-right text-muted">
        <button
          type="button"
          aria-expanded={isExpanded}
          title="Evaluation details"
          aria-label={(isExpanded ? 'Collapse details for ' : 'Expand details for ') + team.name}
          onClick={(e) => {
            e.stopPropagation();
            setExpandedId(isExpanded ? null : team.teamId);
          }}
          className="inline-grid size-10 place-items-center rounded-lg hover:bg-raised hover:text-[#111111]"
        >
          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </td>
    </tr>
  );
});

export default function LeaderboardPage() {
  const { active, refreshEvents, session } = useConsole();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [mentorNotes, setMentorNotes] = useState<MentorNote[]>([]);
  const [evaluations, setEvaluations] = useState<OrganizerEvaluation[] | null>(null);
  const [roundFilter, setRoundFilter] = usePreference<'all' | number>('round', 'all');
  const [mode, setMode] = usePreference<'raw' | 'zscore'>(
    'scores',
    active?.normalizationEnabled ? 'zscore' : 'raw',
  );
  const [pageIndex, setPage] = useState(0);
  const [status, setStatus] = useState('all');
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [order, setOrder] = useState('rank');
  const [search, setSearch] = usePreference('search', '');
  const debouncedSearch = useDebouncedValue(search, 120);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [reportJob, setReportJob] = useState<ReportJobStatus | null>(null);
  const [reportError, setReportError] = useState('');
  const [reportPoll, setReportPoll] = useState(0);
  const [refresh, setRefresh] = useState(0);
  useEffect(()=>{
    const refreshBoard=()=>setRefresh(v=>v+1);
    window.addEventListener('hm-refresh',refreshBoard);
    return ()=>window.removeEventListener('hm-refresh',refreshBoard);
  },[]);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [fitWarnings, setFitWarnings] = useState(0);
  const [glyphWarnings, setGlyphWarnings] = useState(0);
  const [release, setRelease] = useState(false);
  const [review, setReview] = useState<LeaderboardResponse>();
  const [connectionError, setConnectionError] = useState(false);
  const mutation = useRef(false);
  useEffect(() => { setPage(0); }, [active?.id, roundFilter, mode, search, status, order]);

  useEffect(() => {
    if (roundFilter !== 'all' && !active?.rounds?.some((r) => r.roundNumber === roundFilter))
      setRoundFilter('all');
    setExpandedId(null);
  }, [active?.id, active?.normalizationEnabled]);

  useEffect(() => {
    setReportJob(null);
    setReportError('');
  }, [active?.id]);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const key = [session.token, active.id, mode, roundFilter].join(':');
    const roundQuery = `roundNumber=${roundFilter}`;
    const boardPath = `${eventPath(active.id)}/leaderboard?limit=all&ranking=${mode}&${roundQuery}`;
    const overviewPath = eventPath(active.id) + '/overview';
    const localHit = cachedBoards.get(key);
    const apiHit = cached<LeaderboardResponse>(boardPath);
    const ovHit = cached<Overview>(overviewPath);
    const initialBoard = localHit?.data ?? apiHit?.data ?? null;
    setExpandedId(null);
    setEvaluations(null);
    setMentorNotes([]);
    setBoard(initialBoard);
    if (ovHit?.data) setOverview(ovHit.data);
    setUpdatedAt(localHit?.time ?? (apiHit ? new Date(apiHit.ts) : null));
    setLoading(!initialBoard);

    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const [leaderboardRes, stats] = await Promise.all([
            boardRequest(key, boardPath),
            api<Overview>(overviewPath, { signal: controller.signal }),
          ]);
          if (controller.signal.aborted) return;
          const time = new Date();
          cachedBoards.set(key, { data: leaderboardRes, time });
          if (cachedBoards.size > 12) cachedBoards.delete(cachedBoards.keys().next().value!);
          setBoard(previous=>JSON.stringify(previous)===JSON.stringify(leaderboardRes)?previous:leaderboardRes);
          setOverview(stats);
          window.dispatchEvent(new CustomEvent('hackmate:roster', { detail: stats }));
          setLoading(false);
          setUpdatedAt(time);
          setConnectionError(false);
          setError('');
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setConnectionError(true);
          setError(messageOf(reason));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(() => {
            void load();
          }, 10_000);
        }
      }
    };

    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active?.id, mode, roundFilter, refresh]);

  const [detailsError, setDetailsError] = useState('');
  useEffect(() => {
    if (!active || !expandedId) return;
    const controller = new AbortController();
    const suffix = '?teamId=' + encodeURIComponent(expandedId) + (roundFilter === 'all' ? '' : '&roundNumber=' + roundFilter);
    const load = <T,>(route: string) =>
      api<T[]>(eventPath(active.id) + route + suffix, { signal: controller.signal });
    setDetailsError('');
    void Promise.all([load<MentorNote>('/mentor-notes'), load<OrganizerEvaluation>('/evaluations')])
      .then(([notes, scores]) => {
        if (controller.signal.aborted) return;
        setMentorNotes(notes);
        setEvaluations(scores);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setDetailsError(messageOf(reason));
      });
    return () => controller.abort();
  }, [active?.id, expandedId, roundFilter, updatedAt]);

  const current = overview?.hackathon ?? active;
  const published = current?.status === 'published';
  const rounds = current?.rounds ?? [];
  const activeRoundsFilter =
    roundFilter === 'all' ? rounds : rounds.filter((r) => r.roundNumber === roundFilter);

  const notesByTeam = useMemo(() => {
    const grouped = new Map<string, MentorNote[]>();
    for (const note of mentorNotes) {
      const notes = grouped.get(note.teamId);
      if (notes) notes.push(note);
      else grouped.set(note.teamId, [note]);
    }
    return grouped;
  }, [mentorNotes]);

  const rankedRows = useMemo<DisplayRow[]>(() => {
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
          ...cov,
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

    rows.sort((a, b) => Number(!a.evaluationCount) - Number(!b.evaluationCount) ||
      (mode === 'raw' ? b.rawAvgScore - a.rawAvgScore : b.normalizedScore - a.normalizedScore || b.zScore - a.zScore));
    if (mode === 'raw') {
      // Rank the display copies before filtering so search and pagination preserve shared places.
      let rawRank = 1;
      rows.forEach((row, index) => {
        if (!row.evaluationCount) return;
        if (row.rawAvgScore !== rows[index - 1]?.rawAvgScore) rawRank = index + 1;
        row.rank = rawRank;
      });
    }
    return rows;
  }, [board, mode]);

  const displayRows = useMemo(() => {
    const rows = rankedRows
      .filter((row) => {
        if (status === 'pending' && !row.coverage?.isUnderJudged) return false;
        if (status === 'partial' && (!row.evaluationCount || !row.coverage?.isUnderJudged)) return false;
        if (status === 'complete' && row.coverage?.isUnderJudged !== false) return false;
        if (status === 'none' && row.evaluationCount) return false;
        const q = debouncedSearch.trim().toLowerCase();
        if (!q) return true;
        return `${row.name} ${row.teamCode} ${row.tableNumber}`.toLowerCase().includes(q);
      });
    if (order === 'name') return rows.sort((a, b) => a.name.localeCompare(b.name));
    if (order === 'table') return rows.sort((a, b) =>
      String(a.tableNumber).localeCompare(String(b.tableNumber), undefined, { numeric: true }));
    return rows;
  }, [rankedRows, status, order, debouncedSearch]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observedRunning = reportJob?.running ?? false;
    const poll = async (): Promise<void> => {
      try {
        const status = await api<ReportJobStatus>(`${eventPath(active.id)}/generate-reports/status`, {
          signal: controller.signal,
          timeout: 60000,
        });
        if (controller.signal.aborted) return;
        setReportJob(status);
        if (status.running) {
          observedRunning = true;
          timer = setTimeout(() => {
            void poll();
          }, 2500);
        } else if (observedRunning) {
          setNotice('AI reports · ' + reportSummary(status));
          if (status.error) setReportError(status.error);
          setRefresh((value) => value + 1);
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(`Could not check report progress: ${messageOf(reason)}`);
          timer = setTimeout(() => {
            void poll();
          }, 2500);
        }
      }
    };
    void poll();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [active?.id, reportPoll]);

  async function generateReports(options: { retryFailed?: boolean; teamId?: string } = {}): Promise<void> {
    if (!active || mutation.current || reportJob?.running) return;
    mutation.current = true;
    setBusy('reports');
    setReportError('');
    setError('');
    setNotice('');
    try {
      const result = await api<{ started: boolean; total: number; status: ReportJobStatus }>(
        `${eventPath(active.id)}/generate-reports?async=1`,
        { method: 'POST', body: options, timeout: 120000 },
      );
      setReportJob(result.status);
      setReportPoll((value) => value + 1);
    } catch (reason) {
      setReportError(messageOf(reason));
      // A lost response may still have started the worker; recover its status.
      setReportPoll((value) => value + 1);
    } finally {
      mutation.current = false;
      setBusy('');
    }
  }

  async function publish(confirmation: string): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true;
    setBusy('publish');
    setError('');
    try {
      const result = await api<{ id: string; status: 'published' }>(`${eventPath(active.id)}/publish-results`, {
        method: 'PATCH',
        retries: 0,
        body: { confirmation, releaseCertificates: release },
      });
      if (result.status === 'published') notify('Results published.', 'success', true);
      setOverview((value) =>
        value ? { ...value, hackathon: { ...value.hackathon, status: result.status, certificatesReleased: release } } : value,
      );
      setPublishOpen(false);
      setNotice('Results published. Private team scorecards are unlocked and judging is now closed.');
      await refreshEvents();
      setRefresh((value) => value + 1);
    } catch (reason) {
      notify('Results publication failed.', 'error');
      setError(messageOf(reason));
      setPublishOpen(false);
    } finally {
      mutation.current = false;
      setBusy('');
    }
  }

  async function toggleEmail(): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true;
    const prevOverview = overview;
    const nextEnabled = !current?.autoEmailAt;
    const optimisticDate = nextEnabled ? new Date(Date.now() + 86_400_000).toISOString() : null;
    setOverview((value) => (value ? { ...value, hackathon: { ...value.hackathon, autoEmailAt: optimisticDate } } : value));
    setBusy('email');
    setError('');
    try {
      const event = await api<Hackathon>(`${eventPath(active.id)}/email-schedule`, {
        successToast: 'Email schedule saved.',
        method: 'PATCH',
        body: { enabled: nextEnabled },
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
      setOverview(prevOverview);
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
  const retryCount = reportJob ? reportJob.fallback + reportJob.failed : 0;
  const pages = Math.max(1, Math.ceil(displayRows.length / 10));
  const page = Math.min(pageIndex, pages - 1);
  const start = page * 10;
  const pageRows = displayRows.slice(start, start + 10);
  const podium = rankedRows.filter(t => t.evaluationCount && t.rank !== null && t.rank <= 3);
  const readiness = summary?.totalTeams ? Math.floor(100 * summary.fullyEvaluated / summary.totalTeams) : 0;
  const filtered = status !== 'all' || search.trim() !== '' || order !== 'rank' || roundFilter !== 'all';
  const resetFilters = () => {
    setSearch('');
    setStatus('all');
    setOrder('rank');
    setRoundFilter('all');
    setExpandedId(null);
  };
  const officialMode = current?.normalizationEnabled ? 'zscore' : 'raw';
  const method = current?.normalizationEnabled ? 'Judge-adjusted scores' : 'Raw scores';
  const viewLabel = mode !== officialMode ? 'Alternative preview only'
    : roundFilter !== 'all' ? 'Round standings'
    : published ? 'Published rankings' : current?.finalizedAt ? 'Final rankings' : 'Provisional rankings';

  const pending = summary && summary.totalTeams - summary.fullyEvaluated;
  const joint = rankedRows.filter(
    (row, i, rows) => row.evaluationCount && rows[i - 1]?.rank === row.rank,
  );
  const renderExpandedDetails = (
    team: DisplayRow,
    teamMentorNotes: MentorNote[],
    teamEvals: OrganizerEvaluation[] | null,
  ) => (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <strong>{team.name} · {team.teamCode}</strong>
        <span>AI report · {team.feedbackStatus}</span>
        {team.coverage?.checks.filter(c => c.submitted < board!.targetJudgeCount).map(c =>
          <span key={c.round}>Round {c.round} · {board!.targetJudgeCount - c.submitted} more required</span>
        )}
        <HistoryButton eventId={active.id} teamId={team.teamId} />
        <button
          className="text-xs underline"
          disabled={reportJob?.running}
          onClick={() => void generateReports({ teamId: team.teamId })}
        >
          Regenerate report
        </button>
        {team.roundScores.length > 0 ? (
          roundFilter === 'all' && rounds.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {team.roundScores.map((rs) => (
                <div
                  key={rs.roundNumber}
                  className="rounded border border-outline bg-surface px-2 py-1 text-[11px]"
                >
                  <span className="font-sans text-muted">
                    R{rs.roundNumber} (×{rs.weight}):{' '}
                  </span>
                  <span className="tabular-nums font-semibold text-[#111111]">
                    {rs.evaluationCount
                      ? `${(mode === 'raw' ? rs.rawAvgScore : rs.normalizedScore).toFixed(1)}%`
                      : '—'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex max-w-md flex-wrap gap-2.5">
              {activeRoundsFilter.flatMap((r) =>
                r.criteria.map((c) => {
                  const key =
                    activeRoundsFilter.length === 1 && roundFilter !== 'all'
                      ? c.id
                      : rounds.length === 1
                        ? c.id
                        : `r${r.roundNumber}_${c.id}`;
                  const val = team.categoryScores[key];
                  return (
                    <div
                      key={key}
                      title={
                        val !== undefined
                          ? `${c.name}: ${val.toFixed(1)} / ${c.maxScore}`
                          : c.name
                      }
                      className="w-16"
                    >
                      <span className="block truncate text-[10px] text-muted">
                        {c.name}
                      </span>
                      <div className="mt-1 hm-track">
                        <div
                          className="h-full rounded-full bg-signal"
                          style={{
                            width: `${val !== undefined ? Math.min(100, (val / c.maxScore) * 100) : 0}%`,
                          }}
                        />
                      </div>
                      <span className="tabular-nums mt-0.5 block font-sans text-[10px] text-muted">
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
      </div>
      <TeamDetails team={team} />
      {detailsError ? (
        <p role="alert" className="error">
          {detailsError} · Refresh the leaderboard to retry.
        </p>
      ) : !evaluations ? (
        <Skeleton label="Loading evaluation details"/>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
          {/* Individual Judge Evaluations */}
          <div className="rounded-control border border-outline bg-card p-3.5 sm:p-4">
            <h3 className="flex flex-wrap items-center justify-between gap-1 text-sm font-semibold text-[#111111]">
              <span>Individual Judge Scores &amp; Notes</span>
              <span className="font-sans text-xs text-muted">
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
                    <div
                      key={ev.id}
                      className="rounded-lg border border-outline bg-raised p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#111111]">{ev.judgeName}</span>
                        <span className="rounded border border-outline bg-elevated px-2 py-0.5 font-sans text-[11px] text-secondary">
                          Round {ev.roundNumber}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(roundObj?.criteria ?? []).map((crit) => {
                          const score = ev.scores?.[crit.id];
                          return (
                            <span
                              key={crit.id}
                              className="tabular-nums rounded border border-outline bg-surface px-2 py-1 font-sans text-[11px]"
                            >
                              {crit.name}:{' '}
                              <strong
                                className={
                                  typeof score === 'number'
                                    ? 'text-[#111111]'
                                    : 'text-muted'
                                }
                              >
                                {typeof score === 'number'
                                  ? `${score}/${crit.maxScore}`
                                  : 'Skipped'}
                              </strong>
                            </span>
                          );
                        })}
                      </div>
                      {ev.quickTags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {ev.quickTags.map((tag) => {
                            const pos = (POSITIVE_CHIPS as readonly string[]).includes(
                              tag,
                            );
                            return (
                              <span
                                key={tag}
                                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                  pos
                                    ? 'bg-emerald-dim text-emerald-ink'
                                    : 'bg-rose-dim text-rose'
                                }`}
                              >
                                {tag}
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {ev.voiceAudioUrl && savedAudioId(ev.voiceAudioUrl) && (
                        <AuthAudioPlayer
                          path={`${eventPath(active.id)}/audio/${savedAudioId(ev.voiceAudioUrl)}`}
                          token={session.token}
                        />
                      )}
                      {ev.rawComment && (
                        <p className="mt-2 text-xs leading-5 text-secondary">
                          “{ev.rawComment}”
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : teamEvals === null &&
              team.roundScores.some((r) => r.evaluationCount > 0) ? (
              <div className="mt-3 space-y-2 text-xs text-muted">
                <p>
                  Assigned judges:{' '}
                  <strong className="text-[#111111]">
                    {team.coverage?.judgeNames.join(', ') || '—'}
                  </strong>
                </p>
                {team.roundScores.map((rs) => (
                  <div
                    key={rs.roundNumber}
                    className="rounded border border-outline bg-raised p-2.5"
                  >
                    <span className="font-sans text-[#111111]">Round {rs.roundNumber}</span>
                    : {rs.evaluationCount} evals • Raw {rs.rawAvgScore.toFixed(1)}%
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">
                No judge evaluations submitted for this filter yet.
              </p>
            )}
          </div>

          {/* Mentor Check-in Notes */}
          <div className="rounded-control border border-outline bg-card p-3.5 sm:p-4">
            <h3 className="flex items-center justify-between text-sm font-semibold text-[#111111]">
              <span>Mentor Check-In Notes</span>
              <span className="font-sans text-xs text-secondary">
                {teamMentorNotes.length}{' '}
                {teamMentorNotes.length === 1 ? 'note' : 'notes'}
              </span>
            </h3>

            {teamMentorNotes.length > 0 ? (
              <div className="mt-3 space-y-3">
                {teamMentorNotes.map((mn) => {
                  const statusCfg = CHECKPOINT_STYLE[mn.checkpointStatus];
                  return (
                    <div
                      key={mn._id}
                      className="rounded-lg border border-outline bg-raised p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#111111]">
                            {mn.mentorName}
                          </span>
                          <span className="font-sans text-[11px] text-muted">
                            R{mn.roundNumber}
                          </span>
                        </div>
                        <span
                          className={`pill border text-[11px] font-semibold ${statusCfg.cls}`}
                        >
                          {statusCfg.label}
                        </span>
                      </div>
                      {mn.note && (
                        <p className="mt-2 text-xs leading-5 text-secondary">
                          {mn.note}
                        </p>
                      )}
                      {mn.suggestions.length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
                          {mn.suggestions.map((s, idx) => (
                            <li key={idx}>{s}</li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-2 font-sans text-[10px] text-muted">
                        {new Date(mn.createdAt).toLocaleString()}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">
                No mentor check-ins logged for this team yet.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-1 items-start gap-5 px-3 py-4 font-sans tabular-nums text-[#111111] lg:grid-cols-[1fr_340px] lg:gap-6 lg:px-6 lg:py-5" style={{fontFeatureSettings: '"zero" 0'}}>
      <div className="min-w-0 space-y-5">
      {connectionError && (
        <button className="btn" onClick={() => setRefresh((v) => v + 1)}>
          Connection lost — Retry
        </button>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice border-emerald/35 text-emerald-ink">
          {notice}
        </p>
      )}

      {podium.length ? (
        <section aria-label="Podium" className="no-scrollbar flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:pb-0">
          {[1, 2, 3].map(rank => {
            const winners = podium.filter(t => t.rank === rank);
            return <article key={rank} className={'min-w-[200px] shrink-0 snap-start rounded-xl border-2 border-[#111111] p-3.5 shadow-[2px_2px_0_#111111] sm:min-w-0 sm:p-4 sm:shadow-[3px_3px_0_#111111] ' + rankColor(rank)}>
              <div className="flex items-center justify-between text-sm font-extrabold">
                <span>#{rank}</span>{rank === 1 && <Trophy size={18}/>}
              </div>
              {winners.length ? winners.map(t => <div key={t.teamId} className="mt-3">
                <h3 className="truncate text-base font-bold" title={t.name}>{t.name}</h3>
                <p className="text-2xl font-extrabold">{(mode === 'raw' ? t.rawAvgScore : t.normalizedScore).toFixed(2)}
                  {mode === 'zscore' && <span className="ml-2 text-xs">{t.zScore >= 0 ? '+' : ''}{t.zScore.toFixed(2)}σ</span>}
                </p>
              </div>) : <p className="mt-3 text-xl">—</p>}
            </article>;
          })}
        </section>
      ) : board && <div className={card + ' flex flex-wrap items-center justify-between gap-2 p-4 text-sm'}>
        <strong>Provisional Rankings — No evaluations yet</strong>
        <Link className="font-bold underline underline-offset-4" href="/organizer/floor">Open Live Floor →</Link>
      </div>}
      <section className={card + ' hm-rankings overflow-hidden'}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
          {/* Round Selector */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setRoundFilter('all')}
              aria-pressed={roundFilter === 'all'}
              className={pill}
            >
              Overall
            </button>
            {rounds.map((r) => (
              <button
                key={r.roundNumber}
                type="button"
                onClick={() => setRoundFilter(r.roundNumber)}
                aria-pressed={roundFilter === r.roundNumber}
                className={pill}
              >
                Round {r.roundNumber}
              </button>
            ))}
          </div>

          {/* Raw vs Z-Score Toggle */}
          <div className="flex flex-wrap gap-1.5">
            {(['raw', 'zscore'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                aria-pressed={mode === value}
                className={pill}
              >
                {value === 'raw' ? 'Raw' : 'Z-Score'}
              </button>
            ))}
          </div>

        </div>
        <div className="flex flex-wrap items-center gap-2 p-4">
          <label className="relative min-w-0 flex-1 basis-48">
            <Search size={15} className="pointer-events-none absolute left-3 top-2.5 text-muted" />
            <input
              aria-label="Search teams or rooms"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Team, room or ID"
              className="w-full rounded-lg border-2 border-[#111111] bg-card py-2 pl-9 text-xs"
            />
          </label>

          <button className="btn sm:hidden" aria-expanded={filtersOpen} aria-controls="board-filters"
            onClick={()=>setFiltersOpen(!filtersOpen)}>Filters{status!=='all'||order!=='rank'?' •':''}</button>
          <div id="board-filters" className={(filtersOpen?'flex':'hidden')+' flex-wrap gap-2 sm:flex'}
            onKeyDown={e=>{if(e.key==='Escape'){setFiltersOpen(false);document.querySelector<HTMLButtonElement>('[aria-controls=board-filters]')?.focus()}}}>
          <select
            className="w-auto rounded-lg border-2 border-[#111111] bg-card px-2 py-2 text-xs text-[#111111]"
            aria-label="Evaluation status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="none">Not evaluated</option>
            <option value="partial">Partial</option>
            <option value="complete">Complete</option>
          </select>
          <select
            className="w-auto rounded-lg border-2 border-[#111111] bg-card px-2 py-2 text-xs text-[#111111]"
            aria-label="Sort teams"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          >
            <option value="rank">Rank order</option>
            <option value="name">Team A–Z</option>
            <option value="table">Room / table</option>
          </select>
          </div>
          {filtered && <button type="button" className="text-xs underline" onClick={resetFilters}>Reset filters</button>}
        </div>

        {/* Mobile Rank Cards (<md) */}
        <div className="space-y-2.5 p-3 md:hidden">
          {loading && !board ? (
            <div role="status" aria-label="Loading leaderboard" className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-20 animate-pulse motion-reduce:animate-none rounded-xl border-2 border-[#111111]/15 bg-raised" />
              ))}
            </div>
          ) : displayRows.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted">
              {!board ? (
                'Rankings unavailable. Retry above.'
              ) : board.summary.totalTeams ? (
                <button className="btn" onClick={resetFilters}>No matches · Clear filters</button>
              ) : (
                <Link href="/organizer/setup" className="btn-primary">Import teams</Link>
              )}
            </div>
          ) : (
            pageRows.map((team) => {
              const isExpanded = expandedId === team.teamId;
              const teamMentorNotes = notesByTeam.get(team.teamId) ?? [];
              const teamEvals = isExpanded
                ? (evaluations?.filter((e) => e.teamId === team.teamId) ?? null)
                : null;
              const label = String(team.tableNumber ?? '').replace(/^(?:T-?)?(\d+)$/i, (_, n: string) => 'T-' + n.padStart(2, '0'));
              const judgeCount = team.coverage?.judgeCount ?? 0;
              const isUnderJudged = team.coverage?.isUnderJudged ?? judgeCount === 0;
              const coverageStatus = !team.evaluationCount ? 'Not evaluated' : isUnderJudged ? 'Partial' : 'Complete';
              const finalScore = mode === 'raw' ? team.rawAvgScore : team.normalizedScore;

              return (
                <article
                  key={team.teamId}
                  className="overflow-hidden rounded-xl border-2 border-[#111111] bg-card shadow-[2px_2px_0px_#111111]"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : team.teamId)}
                    className="flex min-h-[68px] w-full items-center gap-3 p-3.5 text-left touch-manipulation active:bg-surface"
                  >
                    <div className="shrink-0">
                      {team.rank !== null && team.evaluationCount > 0 ? (
                        <span
                          className={
                            team.rank <= 3
                              ? 'inline-flex min-w-[38px] justify-center rounded-md border-2 border-[#111111] px-2 py-1 font-sans text-xs font-extrabold tabular-nums ' + rankColor(team.rank)
                              : 'inline-flex min-w-[38px] justify-center font-sans text-xs font-extrabold tabular-nums text-[#57534E]'
                          }
                        >
                          #{team.rank}
                        </span>
                      ) : (
                        <span className="inline-flex min-w-[38px] justify-center text-xs font-bold text-muted">—</span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 rounded border border-[#111111] bg-[#F15A14] px-1.5 py-0.5 font-sans text-[10px] font-extrabold tabular-nums text-[#111111]">
                          {label}
                        </span>
                        <strong className="min-w-0 truncate text-sm font-extrabold text-[#111111]">
                          {team.name}
                        </strong>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#57534E]">
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#111111]/20 bg-raised px-2 py-0.5">
                          <i className={'size-2 rounded-full ' + (!team.evaluationCount ? 'bg-[#A8A29E]' : isUnderJudged ? 'bg-[#F15A14]' : 'bg-[#15803D]')} />
                          {coverageStatus}
                        </span>
                        {team.coverage?.checks.map((check) => (
                          <span key={check.round} className="font-sans tabular-nums">
                            R{check.round} {check.submitted}/{board?.targetJudgeCount}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <strong className="block font-sans text-lg font-extrabold leading-none tabular-nums text-[#111111]">
                        {team.evaluationCount ? finalScore.toFixed(2) : '—'}
                      </strong>
                      {!!team.evaluationCount && (
                        <span className="mt-0.5 block font-sans text-[10px] font-bold tabular-nums text-[#57534E]">
                          {scoreDetail(team, mode)}
                        </span>
                      )}
                      <span className="mt-1 inline-flex items-center text-muted">
                        {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t-2 border-[#111111] bg-raised p-3.5">
                      {renderExpandedDetails(team, teamMentorNotes, teamEvals)}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {/* Desktop Ranked Table (md+) */}
        <div className="hidden max-h-[65dvh] overflow-auto scroll-pt-12 md:block" tabIndex={0} role="region" aria-label="Team rankings and evaluation coverage">
          <table className="w-full min-w-[680px] text-left font-sans text-sm tabular-nums [&_th]:px-3 [&_th]:py-3 [&_th]:text-xs [&_th]:uppercase [&_td]:border-t [&_td]:border-stone-200 [&_td]:px-3 [&_td]:py-3">
            <thead className="sticky top-0 z-10 border-b-2 border-[#111111] bg-raised text-[#111111] [&_th]:font-semibold [&_th]:text-[#111111]">
              <tr>
                <th className="w-20">{mode === 'raw' ? 'Raw rank' : 'Rank'}</th>

                <th>Team &amp; Table</th>
                <th>Coverage</th>
                <th className="text-right">{mode === 'raw' ? 'Raw score' : 'Normalized score'}</th>
                <th>Status</th>
                <th className="text-right">Details</th>
              </tr>
            </thead>
            <tbody>
              {loading && !board ? (
                <tr>
                  <td colSpan={6} className="h-48 text-center">
                    <div role="status" aria-label="Loading leaderboard" className="space-y-3">
                      {[1, 2, 3].map((n) => (
                        <div key={n} className="h-8 animate-pulse motion-reduce:animate-none rounded border-2 border-[#111111]/15 bg-raised" />
                      ))}
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="h-48 text-center text-muted">
                    {!board ? (
                      'Rankings unavailable. Retry above.'
                    ) : board.summary.totalTeams ? (
                      <button
                        className="btn"
                        onClick={resetFilters}
                      >
                        No matches · Clear filters
                      </button>
                    ) : (
                      <Link href="/organizer/setup" className="btn-primary">
                        Import teams
                      </Link>
                    )}
                  </td>
                </tr>
              ) : (
                pageRows.map((team) => {
                  const isExpanded = expandedId === team.teamId;
                  const teamMentorNotes = notesByTeam.get(team.teamId) ?? [];
                  const teamEvals = isExpanded
                    ? (evaluations?.filter((e) => e.teamId === team.teamId) ?? null)
                    : null;

                  return (
                    <Fragment key={team.teamId}>
                      <RankingRow team={team} isExpanded={isExpanded} setExpandedId={setExpandedId} mode={mode} target={board?.targetJudgeCount}/>

                      {/* Expanded Row: Individual Judge Scores/Notes + Mentor Check-In Notes */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="bg-surface p-5">
                            {renderExpandedDetails(team, teamMentorNotes, teamEvals)}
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

        <div className="flex flex-wrap justify-between gap-2 border-t border-stone-200 px-4 py-2 text-xs font-semibold"><span>{viewLabel}</span><a href="#publication" className="underline lg:hidden">{published ? 'Review & export ↓' : 'Review & publish ↓'}</a></div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#111111] px-4 py-3 text-xs">
          <span>Showing {displayRows.length ? start + 1 : 0}–{start + pageRows.length} of {displayRows.length} teams</span>
          <div className="flex items-center gap-2">
            <button className={pill} disabled={!page} onClick={() => setPage(page - 1)}>Prev</button>
            <strong>{page + 1} / {pages}</strong>
            <button className={pill} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </footer>
      </section>
      </div>
      <aside className="min-w-0 space-y-5 lg:sticky lg:top-4">
        <section className={card + ' p-4'}>
          <h2 className="text-lg font-extrabold">Evaluation Snapshot</h2>
          <dl className="mt-3 grid grid-cols-2 gap-2">
            {Object.entries({Teams: summary?.totalTeams, Evaluated: summary?.fullyEvaluated, Pending: pending, Evaluations: summary?.totalEvaluations}).map(([label,value]) =>
              <div key={label} className="rounded-lg border-2 border-[#111111] bg-raised px-3 py-2 shadow-[2px_2px_0_#111111]">
                <dt className="text-xs font-semibold text-[#57534E]">{label}</dt>
                <dd className="text-xl font-extrabold">{value ?? '—'}</dd>
              </div>)}
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
            <Clock3 size={13}/>{updatedAt ? 'Updated ' + updatedAt.toLocaleTimeString() : loading ? <Skeleton variant="inline" label="Loading rankings"/> : 'Awaiting data'}
            <button type="button" onClick={() => setRefresh((value) => value + 1)} title="Refresh leaderboard" aria-label="Refresh leaderboard" className="ml-auto rounded-md border-2 border-[#111111] p-1.5">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''}/>
            </button>
          </div>
        </section>
      <section id="publication" className={card + ' scroll-mt-20 space-y-3 p-4 text-sm leading-relaxed'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">Review &amp; Publish</h2>
          <span className="rounded-full border border-[#111111] bg-raised px-2 py-1 text-[10px] font-bold uppercase">
            {published ? 'Published' : current?.finalizedAt ? 'Finalized' : current?.status}
          </span>
        </div>
        <div className="space-y-1 text-xs">
          <div className="flex justify-between font-bold">
            <span>{roundFilter === 'all' ? 'Overall readiness' : 'Round ' + roundFilter + ' readiness'}</span>
            <span>{summary?.fullyEvaluated ?? '—'} / {summary?.totalTeams ?? '—'}</span>
          </div>
          <div role="progressbar" aria-label="Evaluation readiness" aria-valuenow={readiness} className="h-2.5 overflow-hidden rounded-full border border-[#111111] bg-raised">
            <div className={readiness === 100 ? 'h-full bg-[#15803D]' : 'h-full bg-[#F15A14]'} style={{width: readiness + '%'}}/>
          </div>
        </div>
        <div className="space-y-2 text-xs">
          <div>
            <strong>Official method · {method}</strong>
            <p className="text-secondary">Ties follow {active.tieBreakers.join(' → ')} → joint rank</p>
          </div>
          <div>
            <strong>Certificates · {current?.certificatesReleased && published ? 'Released' : current?.certificateTemplate ? 'Held' : 'No template'}</strong>
            <p className="text-secondary">AI reports and certificates are optional for publication.</p>
          </div>
        </div>
          <details className="rounded-lg bg-raised p-2 text-xs leading-6 text-secondary">
            <summary className="cursor-pointer font-bold">
              How scores are calculated · Official {active.normalizationEnabled ? 'judge-adjusted' : 'raw'}{' '}
              policy
            </summary>
            <p>
              Complete means at least {board?.targetJudgeCount ?? '—'} judges in each selected round. Partial
              teams have submissions below target in one or more rounds. Active staff have verified, unrevoked
              access.
            </p>
            <p>Round weights · {rounds.map((r) => 'R' + r.roundNumber + ' × ' + r.weight).join(' · ')}</p>
            <p className="mt-3">
              Raw scores average each scored criterion, divide the sum by its covered maximum and weight the
              scored rounds. Judge adjustment compares each total to that judge’s round average in standard
              deviations (Z-score). The round’s Z-score range maps to 0–100. Each scored criterion shifts
              proportionally within its limits. Fewer than three scores, no variation or no usable range means
              raw marks apply. Adjustment cannot correct different judging assignments. Switching views never changes official results.
            </p>
            <p>Ties: {active.tieBreakers.join(' → ')} → joint rank.</p>
          </details>
        <div className="flex flex-col items-start gap-2 text-xs">
          <strong>{viewLabel}</strong>
          {!!pending && roundFilter !== 'all' && <button className="underline" onClick={() => { setSearch(''); setStatus('pending'); }}>View pending teams ({pending})</button>}
        {board && roundFilter === 'all' && !!pending && (
          <button className="underline" onClick={() => {
            setSearch(''); setStatus('pending');
            document.querySelector('.hm-rankings')?.scrollIntoView();
          }}>Review {pending} incomplete teams · {board.summary.unjudgedTeams} without scores</button>
        )}
        {current?.status === 'draft' && (
          <Link className="underline" href="/organizer/setup">
            Start judging in Setup &amp; Teams to enable finalization.
          </Link>
        )}
        {current?.status === 'live' && !current.finalizedAt && (
          <p>Review coverage and finalize the overall rankings before publishing. AI reports are optional.</p>
        )}
        </div>
        {!!joint?.length && (
          <p>Shared ranks in this view · {[...new Set(joint.map((t) => '#' + t.rank))].join(', ')}</p>
        )}
        {board && current && (
          <Results
            board={board}
            event={current}
            refresh={async () => {
              await refreshEvents();
              setOverview(null);
              setRefresh((v) => v + 1);
            }}
          />
        )}
        {current?.finalizedAt && !published && current.certificateTemplate && (
          <label className="block text-sm">
            <input type="checkbox" checked={release} onChange={(e) => setRelease(e.target.checked)} /> Publish
            results &amp; release certificates together
          </label>
        )}
        {reportJob && reportJob.total > 0 && (
          <section className="panel space-y-2 p-4 text-sm">
            <strong>
              AI reports · {reportJob.completed + reportJob.failed} / {reportJob.total}
            </strong>
            <progress
              className="block w-full accent-white"
              value={reportJob.completed + reportJob.failed}
              max={reportJob.total}
            />
            <p role="status">
              {reportSummary(reportJob)}
              {reportJob.running && ` · ${reportJob.total - reportJob.completed - reportJob.failed} processing`}
            </p>
            {retryCount > 0 && (
              <>
                <p>AI unavailable for some teams. You can still publish results and certificates.</p>
                <button
                  className="btn"
                  disabled={reportJob.running}
                  onClick={() => void generateReports({ retryFailed: true })}
                >
                  Retry {retryCount} {retryCount === 1 ? 'report' : 'reports'}
                </button>
              </>
            )}
          </section>
        )}
        {reportError && <p role="alert" className="error">{reportError}</p>}
        <div className="grid gap-3">
          <button
            type="button"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-card px-3 py-2 font-bold shadow-[2px_2px_0_#111111] touch-manipulation disabled:opacity-50"
            disabled={Boolean(busy) || Boolean(reportJob?.running) || loading || !board?.summary.totalTeams}
            onClick={() => {
              void generateReports();
            }}
          >
            {(busy === 'reports' || reportJob?.running) && (
              <LoaderCircle size={16} className="animate-spin" />
            )}
            {reportJob?.running
              ? `Generating AI reports: ${reportJob.completed + reportJob.failed} / ${reportJob.total} teams…`
              : busy === 'reports'
                ? 'Starting report generation…'
                : 'Generate AI Reports'}
          </button>
          <button
            type="button"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-3 py-3 text-[13px] font-extrabold shadow-[3px_3px_0_#111111] touch-manipulation disabled:opacity-50"
            disabled={published || !current?.finalizedAt || Boolean(busy)}
            onClick={async () => {
              if(mutation.current)return;
              mutation.current=true;
              setBusy('review');
              try {
                if (release) {
                  const checks = await api<{ missing: string[]; overflow: string[]; glyphReview?: string[] }>(
                    eventPath(active.id) + '/certificates/preflight',
                  );
                  if (checks.missing.length)
                    throw new Error(
                      'Upload missing fonts in Certificate Studio or publish without certificates.',
                    );
                  setFitWarnings(checks.overflow.length);
                  setGlyphWarnings(checks.glyphReview?.length ?? 0);
                }
                const official = await api<LeaderboardResponse>(
                  eventPath(active.id) + '/leaderboard?roundNumber=all&ranking=legacy&limit=all',
                );
                setReview(official);
                setPublishOpen(true);
              } catch (err) {
                setError(messageOf(err));
                window.scrollTo({top:0});
              } finally {
                mutation.current=false;
                setBusy('');
              }
            }}
          >
            {published ? <CheckCircle2 size={17} /> : <Send size={17} />}
            {busy==='review'?'Checking results…':published ? 'Results Published' : 'End Hackathon & Publish Results'}
          </button>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(current?.autoEmailAt)}
          title="Auto-email scorecards in 24 hours"
          aria-label="Auto-email scorecards in 24 hours"
          disabled={Boolean(busy) || (!overview?.emailEnabled && !current?.autoEmailAt)}
          onClick={() => {
            void toggleEmail();
          }}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg border-2 border-[#111111]/20 bg-raised px-3 text-xs font-semibold text-[#111111] hover:border-[#111111] sm:w-auto sm:border-0 sm:bg-transparent sm:px-0 sm:font-normal sm:text-muted"
        >
          <span
            className={`flex h-5 w-9 items-center rounded-full border border-[#111111] p-0.5 transition-colors ${current?.autoEmailAt ? 'bg-signal' : 'bg-raised'}`}
          >
            <span
              className={`h-3.5 w-3.5 rounded-full border border-[#111111] transition-transform ${current?.autoEmailAt ? 'translate-x-4 bg-card' : 'bg-[#57534E]'}`}
            />
          </span>
          <Mail size={14} />
          Auto-email 24h
        </button>

        {!overview?.emailEnabled && (
          <p className="text-xs text-muted">Scheduled delivery requires email configuration.</p>
        )}
        <Link href="/organizer/certificates" className="inline-block underline">
          Continue to 05 Awards &amp; Certs →
        </Link>
      </section>
      </aside>
      {publishOpen && review && (
        <ConfirmationDialog
          title="Publish results"
          exact={active.name}
          close={() => setPublishOpen(false)}
          description="Teams will be able to open their private scorecards. This publishes the overall results across all rounds."
          confirm={({ confirmation }) => publish(confirmation)}
        >
          <section className="space-y-2 border-y border-outline py-3 text-sm tabular-nums">
            <strong>Official method · {method}</strong>
            <p className="text-xs text-secondary">Ties follow {active.tieBreakers.join(' → ')} → joint rank</p>
            <p>{review.summary.totalTeams} teams · {review.summary.totalEvaluations} submitted evaluations</p>
            <p>{review.summary.totalTeams - review.summary.fullyEvaluated} below target · {review.summary.unjudgedTeams} unranked</p>
            {review.leaderboard.filter(t => t.evaluationCount).slice(0, 3).map(t => (
              <div className="flex gap-3" key={t.teamId}>
                <span>#{t.rank}</span><span className="min-w-0 flex-1 break-words">{t.name}</span>
                <span>{(officialMode === 'zscore' ? t.normalizedScore : t.rawAvgScore).toFixed(2)}</span>
              </div>
            ))}
            <p className="text-secondary">AI reports ready · {review.leaderboard.filter(t => t.feedbackStatus === 'ready').length} of {review.summary.totalTeams} (optional)</p>
            <p>{release ? 'Release certificates with results' : 'Certificates will stay on hold'}</p>
            {release && fitWarnings > 0 && <p className="notice">{fitWarnings} names will shrink below the minimum size. Cancel to review them in Certificate Studio.</p>}
            {release && glyphWarnings > 0 && <p className="notice">{glyphWarnings} names use characters outside the bundled font range. Check their PDF previews in Certificate Studio.</p>}
          </section>
        </ConfirmationDialog>
      )}
    </div>
  );
}
