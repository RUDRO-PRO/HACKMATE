'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BarChart3, CheckCircle2, Clock3, LoaderCircle, LockKeyhole, Mail, RefreshCw, Search, Send, ShieldCheck, Trophy, UsersRound, X } from 'lucide-react';
import { api, eventPath, messageOf, useConsole, type Hackathon, type LeaderboardRow, type Overview } from '@/lib/api';

export default function LeaderboardPage() {
  const { active, refreshEvents } = useConsole();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [mode, setMode] = useState<'raw' | 'zscore'>(active?.normalizationEnabled ? 'zscore' : 'raw');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const mutation = useRef(false);
  useEffect(() => {
    if (!active) { setLoading(false); return; }
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const [list, stats] = await Promise.all([
            api<LeaderboardRow[]>(`${eventPath(active.id)}/leaderboard?limit=50&ranking=${mode}`, { signal: controller.signal }),
            api<Overview>(`${eventPath(active.id)}/overview`, { signal: controller.signal }),
          ]);
          if (!controller.signal.aborted) { setRows(list); setOverview(stats); setError(''); setUpdatedAt(new Date()); }
        }
      } catch (reason) { if (!controller.signal.aborted) setError(messageOf(reason)); }
      finally { if (!controller.signal.aborted) { setLoading(false); timer = setTimeout(() => { void load(); }, 10_000); } }
    };
    void load(); return () => { controller.abort(); clearTimeout(timer); };
  }, [active?.id, mode, refresh]);
  const current = overview?.hackathon ?? active;
  const published = current?.status === 'published';
  const filtered = rows.filter((row) => `${row.name} ${row.teamCode} ${row.tableNumber}`.toLowerCase().includes(search.trim().toLowerCase()));
  async function publish(): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true; setBusy('publish'); setError('');
    try {
      await api<{ id: string; status: 'published' }>(`${eventPath(active.id)}/publish`, { method: 'PATCH' });
      setOverview((value) => value ? { ...value, hackathon: { ...value.hackathon, status: 'published' } } : value);
      dialog.current?.close(); setNotice('Results published. Judge scoring is now closed.');
      await refreshEvents(); setRefresh((value) => value + 1);
    } catch (reason) { setError(messageOf(reason)); dialog.current?.close(); } finally { mutation.current = false; setBusy(''); }
  }
  async function toggleEmail(): Promise<void> {
    if (!active || mutation.current) return;
    mutation.current = true; setBusy('email'); setError('');
    try {
      const event = await api<Hackathon>(`${eventPath(active.id)}/email-schedule`, { method: 'PATCH', body: { enabled: !current?.autoEmailAt } });
      setOverview((value) => value ? { ...value, hackathon: event } : value);
      setNotice(event.autoEmailAt ? `Scorecards scheduled for ${new Date(event.autoEmailAt).toLocaleString()}. Only published results will be sent.` : 'Pending scorecard email delivery disabled.');
      await refreshEvents(); setRefresh((value) => value + 1);
    } catch (reason) { setError(messageOf(reason)); } finally { mutation.current = false; setBusy(''); }
  }
  if (!active) return <section className="panel p-8"><h2 className="text-xl font-bold">Select a hackathon to view its results</h2><Link href="/organizer/setup" className="btn-primary mt-5">Open Setup & Teams</Link></section>;
  const metrics = [
    { label: 'Total Teams', value: overview?.totalTeams ?? '—', detail: 'Registered tables', icon: UsersRound },
    { label: 'Judging Progress', value: overview ? `${Math.round(overview.judgingProgress)}%` : '—', detail: overview ? `${overview.evaluationCount} / ${overview.totalTeams * overview.verifiedJudges} possible evaluations` : 'Waiting for data', icon: BarChart3 },
    { label: 'Verified Judges', value: overview?.verifiedJudges ?? '—', detail: 'Verified accounts • not online presence', icon: ShieldCheck },
    { label: 'Result Status', value: published ? 'Published' : 'Locked', detail: published ? 'Scoring closed' : 'Private until published', icon: LockKeyhole },
  ];
  return <div className="space-y-5"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(({ label, value, detail, icon: Icon }) => <section key={label} className="panel p-5"><div className="mb-4 flex items-center justify-between text-muted"><h2 className="text-sm font-semibold">{label}</h2><Icon size={18} /></div><p className={`font-mono text-3xl ${label === 'Result Status' && published ? 'text-emerald' : 'text-ink'}`}>{value}</p><p className="mt-2 text-xs leading-5 text-muted">{detail}</p></section>)}</div>
    {error && <p role="alert" className="error">{error} Displayed results may be stale.</p>}{notice && <p role="status" className="notice text-emerald">{notice}</p>}
    <section className="panel overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline p-4"><div className="flex min-w-0 flex-1 flex-wrap items-center gap-3"><label className="relative min-w-48 flex-1"><Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-muted" /><input aria-label="Search ranked teams" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search team or table..." className="bg-surface pl-10" /></label><div className="flex rounded-control border border-outline bg-surface p-1">{(['raw', 'zscore'] as const).map((value) => <button key={value} onClick={() => setMode(value)} aria-pressed={mode === value} className={`rounded-lg px-3 py-2 text-xs font-semibold ${mode === value ? 'bg-amber text-surface' : 'text-muted'}`}>{value === 'raw' ? 'Raw Score' : 'Z-Score Normalized'}</button>)}</div></div><button className="btn-primary" disabled={published || !rows.length || Boolean(busy) || loading || Boolean(error)} onClick={() => dialog.current?.showModal()}>{published ? <CheckCircle2 size={17} /> : <Send size={17} />}{published ? 'Results Published' : 'Publish Results to Teams'}</button></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline px-4 py-3"><div className="flex flex-wrap items-center gap-3"><button role="switch" aria-checked={Boolean(current?.autoEmailAt)} aria-label="Auto-email scorecards in 24 hours" disabled={Boolean(busy) || (!overview?.emailEnabled && !current?.autoEmailAt)} onClick={() => { void toggleEmail(); }} className="flex items-center gap-3 rounded text-xs text-muted"><span className={`flex h-5 w-9 items-center rounded-full p-0.5 ${current?.autoEmailAt ? 'bg-amber' : 'bg-outline'}`}><span className={`h-4 w-4 rounded-full bg-ink transition-transform ${current?.autoEmailAt ? 'translate-x-4' : ''}`} /></span><Mail size={14} />Auto-email scorecards in 24h</button>{!overview?.emailEnabled && <span className="text-xs text-muted">Email sender not configured</span>}</div><div className="flex items-center gap-3 text-xs text-muted"><Clock3 size={13} /><span>{updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Connecting…'}</span><button onClick={() => setRefresh((value) => value + 1)} aria-label="Refresh leaderboard" className="rounded p-2 hover:text-amber"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /></button></div></div>
      {current?.autoEmailAt && <div className="border-b border-outline px-4 py-3 text-xs text-muted">Scheduled {new Date(current.autoEmailAt).toLocaleString()} • {overview?.emailed ?? 0} scorecards sent{overview?.emailErrors ? ` • ${overview.emailErrors} delivery errors; check sender configuration` : ''}. Results must be published first.</div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[850px]"><thead className="bg-raised/50"><tr><th>Rank</th><th>Team</th><th>Category Breakdown</th><th>Raw Avg</th><th>Normalized</th><th>AI Feedback</th></tr></thead><tbody>{loading && !rows.length ? <tr><td colSpan={6} className="h-48 text-center"><LoaderCircle className="mx-auto animate-spin text-amber" aria-label="Loading leaderboard" /></td></tr> : filtered.length === 0 ? <tr><td colSpan={6} className="h-48 text-center text-muted">{rows.length ? 'No ranked teams match your search.' : 'No evaluations yet. Results appear as judges sync their scores.'}</td></tr> : filtered.map((team) => <tr key={team.teamId} className={`hover:bg-raised/40 ${team.rank === 1 ? 'bg-amber-dim/30' : ''}`}><td><span className={`flex items-center gap-2 font-mono text-lg ${team.rank <= 3 ? 'text-amber' : 'text-muted'}`}>{team.rank === 1 && <Trophy size={16} />}#{String(team.rank).padStart(2, '0')}</span></td><td><p className="font-semibold">{team.name}</p><p className="mt-1 font-mono text-xs text-muted">{team.teamCode}</p><p className="mt-1 text-xs text-muted">{team.evaluationCount} evaluations</p></td><td><div className="flex max-w-56 flex-wrap gap-2">{current?.rubric.map((item) => { const score = team.categoryScores[item.id] ?? 0; return <div key={item.id} title={`${item.label}: ${score.toFixed(2)} / ${item.maxScore}`} className="w-12"><span className="block truncate text-[10px] text-muted">{item.label}</span><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-amber" style={{ width: `${Math.min(100, Math.max(0, score / item.maxScore * 100))}%` }} /></div><span className="mt-1 block font-mono text-[10px] text-muted">{score.toFixed(1)}</span></div>; })}</div></td><td className="font-mono text-base">{team.rawAvgScore.toFixed(1)}</td><td className="font-mono text-base text-emerald">{team.normalizedScore.toFixed(1)}<span className="ml-1 text-xs text-muted">/100</span></td><td><span className={`pill ${team.feedbackStatus === 'ready' ? 'bg-emerald-dim text-emerald-ink' : 'text-muted'}`}>{team.feedbackStatus === 'ready' ? <CheckCircle2 size={12} /> : <Clock3 size={12} />}{team.feedbackStatus === 'ready' ? 'Ready' : 'Pending'}</span></td></tr>)}</tbody></table></div>
      <footer className="flex flex-wrap justify-between gap-3 border-t border-outline px-4 py-4 text-xs text-muted"><span>{filtered.length} of {rows.length} ranked teams • Top 50</span><span>Published ranking: {current?.normalizationEnabled ? 'Z-score normalized' : 'Raw average'}. Display toggle does not change publishing settings.</span></footer>
    </section><p className="text-xs leading-6 text-muted">Judges with at least 3 evaluations and nonzero variance are standardized, then their Z-scores are min-max rescaled to 0-100. Other evaluations retain raw scores. Team scores average these values. Rankings can shift while judging is in progress.</p>
    <dialog ref={dialog} aria-labelledby="publish-title" onCancel={(event) => { if (busy) event.preventDefault(); }}><div className="mb-5 flex items-center justify-between"><h2 id="publish-title" className="text-xl font-bold">Publish results?</h2><button className="rounded-full bg-raised p-2" aria-label="Close publish confirmation" disabled={Boolean(busy)} onClick={() => dialog.current?.close()}><X size={18} /></button></div><p className="text-sm leading-7 text-muted">This closes judge scoring and publishes results for <strong className="text-ink">{active.name}</strong> using {current?.normalizationEnabled ? 'Z-score normalization' : 'raw average scores'}. {overview?.judgedTeams ?? 0} of {overview?.totalTeams ?? 0} teams have received a score.</p>{overview && overview.judgingProgress < 100 && <p className="mt-4 rounded-control bg-amber-dim p-3 text-sm text-amber">Judging is {overview.judgingProgress.toFixed(1)}% complete. Unscored teams receive a zero-score report after evaluated teams.</p>}<div className="mt-6 flex justify-end gap-3"><button className="btn" disabled={Boolean(busy)} onClick={() => dialog.current?.close()}>Keep Locked</button><button className="btn-primary" disabled={Boolean(busy)} onClick={() => { void publish(); }}>{busy === 'publish' && <LoaderCircle size={16} className="animate-spin" />}Publish Results</button></div></dialog>
  </div>;
}
