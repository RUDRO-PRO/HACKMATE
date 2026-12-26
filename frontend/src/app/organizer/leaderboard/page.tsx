'use client';
import { Results, HistoryButton } from './Results';
import ConfirmationDialog from '@/components/ConfirmationDialog';

import { usePreference } from '@/lib/organizerState';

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


const RankingRow = memo(function RankingRow({team,isExpanded,setExpandedId,mode,target}:{
  team:DisplayRow; isExpanded:boolean; setExpandedId:(id:string|null)=>void; mode:'raw'|'zscore';target?:number
}) {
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
          <span
            className={`tabular-num flex items-center gap-1.5 font-mono text-base font-semibold ${team.rank <= 3 ? 'text-[#111111]' : 'text-muted'}`}
          >
            {team.rank === 1 && <Trophy size={15} className="text-[#111111]" />}#
            {String(team.rank).padStart(2, '0')}
          </span>
        ) : (
          <span className="font-mono text-xs text-muted">—</span>
        )}
      </td>

      <td>
        <strong>{team.name}</strong>
        <p className="text-xs text-muted">{team.teamCode}</p>
        <div className="hm-mobile-coverage text-xs text-secondary">
          Table {team.tableNumber} · {coverageStatus}
          <p>{team.coverage?.checks.map(check=>'R'+check.round+' '+check.submitted+'/'+target).join(' · ')}</p>
        </div>
      </td>
      <td>{team.tableNumber}</td>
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
      <td className="text-right font-semibold font-mono">
        {team.evaluationCount ? finalScore.toFixed(2) : '—'}
        {mode==='zscore' && !!team.evaluationCount && <small className="block">{team.zScore>=0?'+':''}{team.zScore.toFixed(2)}σ</small>}
      </td>
      <td>
        <span className="pill whitespace-nowrap">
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
  const [status, setStatus] = useState('all');
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [order, setOrder] = useState('rank');
  const [search, setSearch] = usePreference('search', '');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [reportJob, setReportJob] = useState<ReportJobStatus | null>(null);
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

  useEffect(() => {
    if (roundFilter !== 'all' && !active?.rounds?.some((r) => r.roundNumber === roundFilter))
      setRoundFilter('all');
    setExpandedId(null);
  }, [active?.id, active?.normalizationEnabled]);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const key = [session.token, active.id, mode, roundFilter].join(':');
    const cached = cachedBoards.get(key);
    setExpandedId(null);
    setEvaluations(null);
    setMentorNotes([]);
    setBoard(cached?.data ?? null);
    setUpdatedAt(cached?.time ?? null);
    setLoading(!cached);

    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const roundQuery = `roundNumber=${roundFilter}`;
          const leaderboardRes = await boardRequest(
            key,
            `${eventPath(active.id)}/leaderboard?limit=all&ranking=${mode}&${roundQuery}`,
          );
          if (controller.signal.aborted) return;
          const time = new Date();
          cachedBoards.set(key, { data: leaderboardRes, time });
          if (cachedBoards.size > 12) cachedBoards.delete(cachedBoards.keys().next().value!);
          setBoard(previous=>JSON.stringify(previous)===JSON.stringify(leaderboardRes)?previous:leaderboardRes);
          setLoading(false);
          setUpdatedAt(time);
          setConnectionError(false);
          const stats = await api<Overview>(eventPath(active.id) + '/overview', {
            signal: controller.signal,
          });
          if (!controller.signal.aborted) {
            setOverview(stats);
            window.dispatchEvent(new CustomEvent('hackmate:roster', { detail: stats }));
            setError('');
          }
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
    const suffix = roundFilter === 'all' ? '' : '?roundNumber=' + roundFilter;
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
  }, [active?.id, !!expandedId, roundFilter, updatedAt]);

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

    return rows
      .filter((row) => {
        if (status === 'pending' && !row.coverage?.isUnderJudged) return false;
        if (status === 'partial' && (!row.evaluationCount || !row.coverage?.isUnderJudged)) return false;
        if (status === 'complete' && row.coverage?.isUnderJudged !== false) return false;
        if (status === 'none' && row.evaluationCount) return false;
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return `${row.name} ${row.teamCode} ${row.tableNumber}`.toLowerCase().includes(q);
      })
      .sort((a, b) =>
        order === 'name'
          ? a.name.localeCompare(b.name)
          : order === 'table'
            ? String(a.tableNumber).localeCompare(String(b.tableNumber), undefined, { numeric: true })
            : 0,
      );
  }, [board, status, order, search]);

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
          setNotice(
            `Reports saved for ${status.completed} / ${status.total} teams.${status.failed ? ` ${status.failed} teams need a retry.` : ''}${status.warnings.length ? ` ${status.warnings.length} teams have generation warnings.` : ''}`,
          );
          if (status.error) setError(status.error);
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
      setError(messageOf(reason));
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
      setOverview((value) =>
        value ? { ...value, hackathon: { ...value.hackathon, status: result.status, certificatesReleased: release } } : value,
      );
      setPublishOpen(false);
      setNotice('Results published. Private team scorecards are unlocked and judging is now closed.');
      await refreshEvents();
      setRefresh((value) => value + 1);
    } catch (reason) {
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
  const joint = board?.leaderboard.filter(
    (row, i, rows) => row.evaluationCount && rows[i - 1]?.rank === row.rank,
  );
  return (
    <div className="space-y-3">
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

      {board?.leaderboard.some(t=>t.evaluationCount && t.rank<=3) && <section aria-label="Podium" className="grid gap-4 sm:grid-cols-3 pb-3">
        {board.leaderboard.filter(t=>t.evaluationCount && t.rank<=3).map(t=>
          <div className="neo-card flex items-center gap-4 p-4 min-w-0" key={t.teamId}>
            <b className="burst w-14 shrink-0 font-mono text-lg">#{t.rank}</b>
            <div className="min-w-0"><h3 className="text-lg">{t.name}</h3>
              <p className="font-mono text-sm">{mode==='raw'?t.rawAvgScore.toFixed(2):t.normalizedScore.toFixed(2)+' · '+(t.zScore>=0?'+':'')+t.zScore.toFixed(2)+'σ'}</p>
            </div>
          </div>)}
      </section>}
      <dl className="hm-board-stats neo-card-flat hm-flush grid grid-cols-3 divide-x divide-y divide-[#bab5ab]/60 overflow-hidden bg-white lg:grid-cols-6 lg:divide-y-0">
        {Object.entries({
          Teams: summary?.totalTeams,
          Complete: summary?.fullyEvaluated,
          Pending: pending,
          Evaluations: summary?.totalEvaluations,
          'Judge access': summary?.totalJudges,
          'Mentor access': summary?.totalMentors,
        }).map(([label, value]) => (
          <div key={label} className="bg-white px-3 py-3 text-[#111111] xl:px-5">
            <dt className="text-xs font-medium text-[#57534E]">{label}</dt>
            <dd className="mt-1 font-mono tabular-num text-xl font-semibold text-[#111111]">{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <section className="hm-rankings panel hm-flush overflow-clip">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{viewLabel}</strong>
            {summary && !summary.totalEvaluations && <span className="text-muted">No evaluations yet</span>}
            {!!pending && (
              <button
                className="underline underline-offset-4"
                onClick={() => {
                  setSearch('');
                  setStatus('pending');
                }}
              >
                View pending teams ({pending})
              </button>
            )}
          </div>
          <a href="#publication" className="text-xs font-medium underline underline-offset-4">
            {published ? 'Review & export ↓' : 'Review & publish ↓'}
          </a>
          {board && (
            <div className="h-1.5 w-full overflow-hidden rounded border border-[#111111]/20 bg-[#FAF9F5]">
              <div
                className="h-full bg-signal"
                style={{
                  width: (100 * board.summary.fullyEvaluated) / Math.max(1, board.summary.totalTeams) + '%',
                }}
              />
            </div>
          )}
        </div>
        <div className="hm-filters flex flex-wrap items-center gap-2 p-3">
          {/* Round Selector */}
          <div className="hm-segment">
            <button
              type="button"
              onClick={() => setRoundFilter('all')}
              aria-pressed={roundFilter === 'all'}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                roundFilter === 'all' ? 'bg-signal text-[#111111]' : 'text-muted hover:text-[#111111]'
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
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  roundFilter === r.roundNumber ? 'bg-signal text-[#111111]' : 'text-muted hover:text-[#111111]'
                }`}
              >
                Round {r.roundNumber}
              </button>
            ))}
          </div>

          {/* Raw vs Z-Score Toggle */}
          <div className="hm-segment">
            {(['raw', 'zscore'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                aria-pressed={mode === value}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  mode === value ? 'bg-signal text-[#111111]' : 'text-muted hover:text-[#111111]'
                }`}
              >
                {value === 'raw' ? 'Raw scores' : <>Z-score · <span>Judge-adjusted scores</span></>}
              </button>
            ))}
          </div>

          <details className="hm-method text-xs leading-6 text-secondary">
            <summary>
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
          <div aria-hidden="true" className="hidden basis-full lg:block" />
          <label className="relative min-w-0 flex-1 basis-48">
            <Search size={15} className="pointer-events-none absolute left-3 top-2.5 text-muted" />
            <input
              aria-label="Search teams or rooms"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Team, room or ID"
              className="bg-surface py-2 pl-9 text-xs"
            />
          </label>

          <button className="btn sm:hidden" aria-expanded={filtersOpen} aria-controls="board-filters"
            onClick={()=>setFiltersOpen(!filtersOpen)}>Filters{status!=='all'||order!=='rank'?' •':''}</button>
          <div id="board-filters" className={(filtersOpen?'flex':'hidden')+' flex-wrap gap-2 sm:flex'}
            onKeyDown={e=>{if(e.key==='Escape'){setFiltersOpen(false);document.querySelector<HTMLButtonElement>('[aria-controls=board-filters]')?.focus()}}}>
          <select
            className="w-auto bg-white py-2 text-xs text-[#111111]"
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
            className="w-auto bg-white py-2 text-xs text-[#111111]"
            aria-label="Sort teams"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          >
            <option value="rank">Rank order</option>
            <option value="name">Team A–Z</option>
            <option value="table">Room / table</option>
          </select>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {filtered && <button type="button" className="underline text-[#111111]" onClick={resetFilters}>Reset filters</button>}
            {summary && <span role="status">{displayRows.length} of {summary.totalTeams} teams</span>}
            <Clock3 size={13} />
            <span>
              {updatedAt
                ? `Updated ${updatedAt.toLocaleTimeString()}`
                : loading
                  ? 'Loading rankings…'
                  : 'Awaiting data'}
            </span>
            <button
              type="button"
              onClick={() => setRefresh((value) => value + 1)}
              title="Refresh leaderboard"
              aria-label="Refresh leaderboard"
              className="inline-grid size-10 place-items-center rounded-lg hover:bg-raised hover:text-[#111111]"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Ranked Table */}
        <div className="max-h-[65dvh] overflow-auto scroll-pt-12" tabIndex={0} role="region" aria-label="Team rankings and evaluation coverage">
          <table className="hm-table w-full min-w-[680px] tabular-num">
            <thead className="sticky top-0 z-10 border-b-2 border-[#111111] bg-[#FAF9F5] text-[#111111] [&_th]:font-semibold [&_th]:text-[#111111]">
              <tr>
                <th className="w-20">Rank</th>

                <th>Team</th>
                <th>Table</th>
                <th>Coverage</th>
                <th className="text-right">{roundFilter === 'all' ? 'Final' : 'Round'} score</th>
                <th>Status</th>
                <th aria-label="Details" />
              </tr>
            </thead>
            <tbody>
              {loading && !board ? (
                <tr>
                  <td colSpan={7} className="h-48 text-center">
                    <div role="status" aria-label="Loading leaderboard" className="space-y-3">
                      {[1, 2, 3].map((n) => (
                        <div key={n} className="h-8 animate-pulse rounded bg-raised" />
                      ))}
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="h-48 text-center text-muted">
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
                displayRows.map((team) => {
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
                          <td colSpan={7} className="bg-surface p-5">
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
                                        <span className="font-mono text-muted">
                                          R{rs.roundNumber} (×{rs.weight}):{' '}
                                        </span>
                                        <span className="tabular-num font-semibold text-[#111111]">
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
                                            <span className="tabular-num mt-0.5 block font-mono text-[10px] text-muted">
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
                              <div className="hm-skeleton" aria-label="Loading evaluation details" />
                            ) : (
                              <div className="grid gap-5 lg:grid-cols-2">
                                {/* Individual Judge Evaluations */}
                                <div className="rounded-control border border-outline bg-card p-4">
                                  <h3 className="flex items-center justify-between text-sm font-semibold text-[#111111]">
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
                                          <div
                                            key={ev.id}
                                            className="rounded-lg border border-outline bg-raised p-3"
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <span className="font-semibold text-[#111111]">{ev.judgeName}</span>
                                              <span className="rounded border border-outline bg-elevated px-2 py-0.5 font-mono text-[11px] text-secondary">
                                                Round {ev.roundNumber}
                                              </span>
                                            </div>
                                            <div className="mt-2 flex flex-wrap gap-2">
                                              {(roundObj?.criteria ?? []).map((crit) => {
                                                const score = ev.scores?.[crit.id];
                                                return (
                                                  <span
                                                    key={crit.id}
                                                    className="tabular-num rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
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
                                          <span className="font-mono text-[#111111]">Round {rs.roundNumber}</span>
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
                                <div className="rounded-control border border-outline bg-card p-4">
                                  <h3 className="flex items-center justify-between text-sm font-semibold text-[#111111]">
                                    <span>Mentor Check-In Notes</span>
                                    <span className="font-mono text-xs text-secondary">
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
                                                <span className="font-mono text-[11px] text-muted">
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
                                            <p className="mt-2 font-mono text-[10px] text-muted">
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
          <span>Showing {displayRows.length} {displayRows.length === 1 ? 'team' : 'teams'}</span>
          <span>
            Official ranking policy: {current?.normalizationEnabled ? 'Judge-adjusted scores' : 'Raw scores'}.
            Click any row to inspect judge evaluations &amp; mentor check-ins.
          </span>
        </footer>
      </section>

      <section id="publication" className="panel scroll-mt-36 space-y-3 p-4 text-sm">
        <h2 className="text-lg font-semibold">Review &amp; publish</h2>
        <div className="grid gap-3 text-sm md:grid-cols-2">
          <div>
            <strong>Official method · {method}</strong>
            <p className="text-secondary">Ties follow {active.tieBreakers.join(' → ')} → joint rank</p>
          </div>
          <div>
            <strong>Certificates · {current?.certificatesReleased && published ? 'Released' : current?.certificateTemplate ? 'Held' : 'No template'}</strong>
            <p className="text-secondary">AI reports and certificates are optional for publication.</p>
          </div>
        </div>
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
            <p>
              {reportJob.completed} completed · {reportJob.total - reportJob.completed - reportJob.failed}{' '}
              processing · {reportJob.failed} failed
            </p>
            {!!reportJob.failed && (
              <>
                <p>AI unavailable for some teams. You can still publish results and certificates.</p>
                <button
                  className="btn"
                  disabled={reportJob.running}
                  onClick={() => void generateReports({ retryFailed: true })}
                >
                  Retry Failed
                </button>
              </>
            )}
          </section>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn"
            disabled={Boolean(busy) || Boolean(reportJob?.running) || loading || !board?.summary.totalTeams}
            onClick={() => {
              void generateReports();
            }}
          >
            {(busy === 'reports' || reportJob?.running) && (
              <LoaderCircle size={16} className="animate-spin" />
            )}
            {reportJob?.running
              ? `Generating AI reports: ${reportJob.completed} / ${reportJob.total} teams…`
              : busy === 'reports'
                ? 'Starting report generation…'
                : 'Generate AI Reports'}
          </button>
          <button
            type="button"
            className="btn-primary"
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
            {busy==='review'?'Checking results…':published ? 'Results Published' : 'Publish Results'}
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
          className="flex items-center gap-2.5 rounded-full text-xs text-muted hover:text-[#111111]"
        >
          <span
            className={`flex h-5 w-9 items-center rounded-full border border-[#111111] p-0.5 transition-colors ${current?.autoEmailAt ? 'bg-signal' : 'bg-raised'}`}
          >
            <span
              className={`h-3.5 w-3.5 rounded-full border border-[#111111] transition-transform ${current?.autoEmailAt ? 'translate-x-4 bg-white' : 'bg-[#57534E]'}`}
            />
          </span>
          <Mail size={14} />
          Auto-email 24h
        </button>

        {!overview?.emailEnabled && (
          <p className="text-xs text-muted">Scheduled delivery requires email configuration.</p>
        )}
        <Link href="/organizer/certificates" className="inline-block underline">
          Review eligibility and release in Certificate Studio →
        </Link>
      </section>
      {publishOpen && review && (
        <ConfirmationDialog
          title="Publish results"
          exact={active.name}
          close={() => setPublishOpen(false)}
          description="Teams will be able to open their private scorecards. This publishes the overall results across all rounds."
          confirm={({ confirmation }) => publish(confirmation)}
        >
          <section className="space-y-2 border-y border-outline py-3 text-sm tabular-num">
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
