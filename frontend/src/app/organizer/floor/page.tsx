'use client';
import { Skeleton } from '@/components/Skeleton';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpDown, Copy, Eye, EyeOff, Printer, Search } from 'lucide-react';
import { api, API_BASE, ApiError, cached, type Overview, type StaffMember, type LeaderboardResponse, type OrganizerEvaluation, copyText, eventPath, messageOf, useConsole, type Hackathon } from '@/lib/api';
import { useDebouncedValue } from '@/lib/organizerState';
import { Modal } from '@/components/ConfirmationDialog';
import styles from './floor.module.css';

type Table = {
  teamName?: string; evaluations?: { judgeName: string; timestamp: string | null; score?: number | null }[];
  changedAt?: number; teamId: string; teamCode: string; name: string; tableNumber: string;
  members: string[]; judges: { name: string; at: string | null; score?: number | null | undefined }[];
};
type Person = { tablesScoredCount?: number; id: string; name: string; email: string; role: 'judge' | 'mentor'; count: number };
type Snapshot = {
  event: Hackathon; tables: Table[]; staff: Person[]; pin: string | null;
  staffPulse?: Person[]; deskCheckIn?: { pin: string | null };
  recentActivity?: {timestamp: string; teamName: string; tableNumber: string; judgedCount: number}[];
  incompleteRounds?: number[]; ready: boolean; targetJudgesPerTeam: number;
};
const list = <T,>(rows: T[] | null | undefined): T[] => Array.isArray(rows) ? rows.filter(Boolean) : [];
const text = (value: unknown) => typeof value === 'string' ? value : '';
const numbers = 'font-sans tabular-nums font-bold';
const panel = 'min-w-0 rounded-xl border-2 border-[#111111] bg-card shadow-[3px_3px_0_#111111]';
const labels = ['All', 'Waiting', 'In Progress', 'Done'];
const status = [
  { dot: '#A8A29E', ink: '#57534E', name: 'Waiting' },
  { dot: '#F15A14', ink: '#C2410C', name: 'In progress' },
  { dot: '#15803D', ink: '#15803D', name: 'Done' },
] as const;

function tableLabel(raw: string) {
  const match = /^(?:(.+?)\s*(?:\/|-)\s*)?(?:T-?)?(\d+)$/i.exec(raw.trim().replace(/^T-(\d+)$/i, '$1'));
  return match ? { code: 'T-' + match[2]!.padStart(2, '0'), room: match[1]?.trim() } : { code: raw, room: '' };
}

function lastScore(table: Table) {
  return table.judges.reduce((latest, j) => Math.max(latest, Date.parse(j.at ?? '') || 0), 0);
}

function elapsed(at: number, now: number) {
  const minutes = Math.floor((now - at) / 60000);
  if (!at) return '';
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + 'm ago';
  return Math.floor(minutes / 60) + 'h ago';
}

const Tile = memo(function Tile({ table, target, inspect, now }: { table: Table; target: number; inspect: () => void; now: number }) {
  const { code, room } = tableLabel(table.tableNumber);
  const count = table.judges.length;
  const done = count >= target;
  const state = status[done ? 2 : count ? 1 : 0];
  return <button onClick={inspect} className={'relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-xl border-2 border-[#111111] p-2.5 pl-3.5 text-left shadow-[2px_2px_0px_#111111] touch-manipulation transition-transform hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none sm:gap-3 sm:p-3 sm:pl-4 ' + (done ? 'bg-[#F0FDF4]' : 'bg-card')}>
    <span className="absolute inset-y-0 left-0" style={{ width: count ? 4 : 3, background: count ? state.dot : '#D6D3D1' }}/>
    {table.changedAt && <span key={table.changedAt} className={styles.highlight} aria-hidden/>}
    <span className="flex w-full flex-wrap items-center justify-between gap-1">
      <strong title={table.tableNumber} className={numbers + ' truncate text-base'}>{code}</strong>
      <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{color: state.ink}}>
        <i className="size-2 rounded-full" style={{background: state.dot}}/>{state.name}
      </span>
    </span>
    <span className="block w-full">
      <strong className="block truncate text-sm" title={table.name}>{table.name}</strong>
      {room && room !== code && <span className="block truncate text-xs text-[#57534E]" title={room}>{room}</span>}
    </span>
    <span className="mt-auto flex w-full items-center gap-2">
      <span aria-hidden className="flex h-2 flex-1 gap-1 overflow-hidden rounded-sm">
        {target <= 8 ? Array.from({ length: target }, (_, i) => <i key={i} className="flex-1 rounded-sm" style={{ background: i < count ? state.dot : '#E7E5E4' }} />)
          : <span className="w-full bg-[#E7E5E4]"><i className="block h-full transition-[width]" style={{ width: Math.min(100, count / target * 100) + '%', background: state.dot }} /></span>}
      </span>
      <span className={numbers + ' whitespace-nowrap text-xs'}>{count} / {target}<span className="sr-only"> judged</span></span>
    </span>
    {!!count && <span className="-mt-2 text-[11px] tabular-nums text-[#57534E]">{elapsed(lastScore(table), now)}</span>}
  </button>;
});

type FloorData = Snapshot & { time: string; person: string; now: number; activity: string[] };

function trackScores(previous: FloorData | undefined, next: Omit<FloorData, 'activity'>): FloorData {
  const round = next.event.activeRound;
  if (!previous || previous.event.activeRound !== round) {
    const activity = list(next.recentActivity).filter(e => Number.isFinite(Date.parse(text(e.timestamp))) && Number.isInteger(e.judgedCount))
      .slice(0,4).map(e => new Date(e.timestamp).toTimeString().slice(0,8) + ' · ' + tableLabel(text(e.tableNumber)).code +
        ' ' + text(e.teamName) + (e.judgedCount === next.targetJudgesPerTeam ? ' · Round ' + round + ' Done' : ' (' + e.judgedCount + '/' + next.targetJudgesPerTeam + ')'));
    return { ...next, activity };
  }
  const prior = new Map(previous.tables.map(t => [t.teamId, t]));
  const changes: Table[] = [];
  const tables = next.tables.map(t => {
    const old = prior.get(t.teamId);
    if (!old) return t;
    if (t.judges.length > old.judges.length) {
      changes.push(t);
      return { ...t, changedAt: next.now };
    }
    return old.changedAt && next.now - old.changedAt < 1800 ? { ...t, changedAt: old.changedAt } : t;
  });
  const entries = changes.sort((a,b) => lastScore(b) - lastScore(a)).map(t => {
    const count = t.judges.length;
    const target = next.targetJudgesPerTeam;
    const time = new Date(lastScore(t) || next.now).toTimeString().slice(0,8);
    const finished = count >= target && prior.get(t.teamId)!.judges.length < target;
    return time + ' · ' + tableLabel(t.tableNumber).code + ' ' + t.name +
      (finished ? ' · Round ' + round + ' Done' : ' (' + count + '/' + target + ')');
  });
  return { ...next, tables, activity: [...entries, ...previous.activity].slice(0,4) };
}

// Keep older Render deployments usable during a rolling update.
async function readFloor(active: Hackathon, person: string, signal: AbortSignal, legacyUntil: { current: number }): Promise<Snapshot> {
  const path = eventPath(active.id);
  if (Date.now() >= legacyUntil.current) {
    try {
      return await api<Snapshot>(path + '/floor' + (person ? '?staffId=' + encodeURIComponent(person) : ''), { signal });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404 && /route not found/i.test(error.message))) throw error;
      legacyUntil.current = Date.now() + 60000;
    }
  }
  const [stats, passes, coverage] = await Promise.all([
    api<Overview>(path + '/overview', { signal }),
    api<StaffMember[]>(path + '/staff', { signal }),
    api<LeaderboardResponse>(path + '/coverage?roundNumber=all', { signal }),
  ]);
  const event = stats?.hackathon;
  if (event?.id !== active.id || !Array.isArray(coverage?.teamCoverage)) throw new Error('Floor data unavailable. Check the backend deployment.');
  const scores = await api<OrganizerEvaluation[]>(path + '/evaluations?roundNumber=' + event.activeRound, { signal });
  const visits = new Map<string, Map<string, Table['judges'][number]>>();
  for (const score of list(scores)) {
    if (score.roundNumber !== event.activeRound) continue;
    const team = visits.get(score.teamId) ?? new Map<string, Table['judges'][number]>();
    team.set(score.judgeId, { name: score.judgeName, at: score.updatedAt ?? null });
    visits.set(score.teamId, team);
  }
  const tables = list(coverage.teamCoverage).map(t => ({
    teamId: t.teamId, teamCode: t.teamCode, name: t.name, tableNumber: t.tableNumber,
    members: list(t.members), judges: Array.from(visits.get(t.teamId)?.values() ?? []),
  }));
  const enabled = list(passes).filter(s => s.verified && !s.revokedAt);
  const staff = enabled.map(s => ({ id: s.id, name: s.name, role: s.role, email: s.email, count: list(s.rounds).find(r => r.roundNumber === event.activeRound)?.teamCount ?? 0 }));
  return { event, tables, staff, pin: enabled.find(s => s.id === person)?.pin ?? null,
    ready: tables.length > 0 && coverage.teamCoverage.every(t => t?.isUnderJudged === false),
    targetJudgesPerTeam: coverage.targetJudgeCount ?? event.targetJudgeCount };
}

function useFloor(active: Hackathon, person: string) {
  const { commitEvent } = useConsole();
  const [data, setData] = useState<FloorData | undefined>(() => {
    const snap = cached<Snapshot>(eventPath(active.id) + '/floor' + (person ? '?staffId=' + encodeURIComponent(person) : ''));
    if (!snap?.data?.event) return undefined;
    const now = Date.now();
    const tables = list(snap.data.tables).filter(t => text(t.teamId)).map(t => ({
      ...t, teamCode: text(t.teamCode), name: text(t.name ?? t.teamName), tableNumber: text(t.tableNumber),
      judges: (Array.isArray(t.judges) ? list(t.judges) : list(t.evaluations).map(e => ({ name: e.judgeName, at: e.timestamp, score: e.score })))
        .map(j => ({ name: text(j.name), at: text(j.at) || null, score: j.score })), members: list(t.members).map(text).filter(Boolean),
    }));
    const staff = list(snap.data.staff ?? snap.data.staffPulse).map(s => ({ ...s, count: s.count ?? s.tablesScoredCount ?? 0, role: text(s.role).toLowerCase() as Person['role'] })).filter(s => text(s.id) && text(s.name) && ['judge','mentor'].includes(s.role));
    return { ...snap.data, event: { ...active, ...snap.data.event }, tables, staff, pin: snap.data.pin ?? snap.data.deskCheckIn?.pin ?? null, person, now, time: new Date(now).toTimeString().slice(0,8), activity: [] };
  });
  const [error, fail] = useState('');
  const [roundError, setRoundError] = useState('');
  const [switching, setSwitching] = useState(false);
  const legacyUntil = useRef(0);
  const lastSigRef = useRef('');
  const loading = useRef<AbortController | null>(null);
  const queuedRefresh = useRef(false);
  const current = useRef({ active, commitEvent });
  current.current = { active, commitEvent };
  const id = active.id;
  const refresh = useCallback(async (): Promise<void> => {
    if (document.hidden || switching) return;
    if (loading.current) { queuedRefresh.current = true; return; }
    const controller = new AbortController();
    loading.current = controller;
    try {
      const result = await readFloor(current.current.active, person, controller.signal, legacyUntil);
      if (controller.signal.aborted) return;
      if (result?.event?.id !== id) throw new Error('Floor data unavailable.');
      const previous = current.current.active;
      const event = { ...previous, ...result.event, name: text(result.event.name) || previous.name,
        rounds: list(result.event.rounds ?? previous.rounds).filter(r => Number.isInteger(r.roundNumber)).map(r => ({
          ...r, name: text(r.name), criteria: list(r.criteria).filter(c => text(c.id) && text(c.name)),
        })),
        activeRound: Number.isInteger(result.event.activeRound) ? result.event.activeRound : previous.activeRound,
        closedRounds: list(result.event.closedRounds).filter(Number.isInteger) };
      if (previous.activeRound !== event.activeRound || previous.status !== event.status ||
          previous.finalizedAt !== event.finalizedAt || previous.targetJudgeCount !== event.targetJudgeCount ||
          JSON.stringify(previous.rounds) !== JSON.stringify(event.rounds) ||
          JSON.stringify(previous.closedRounds) !== JSON.stringify(event.closedRounds)) current.current.commitEvent(event);
      const tables = list(result.tables).filter(t => text(t.teamId)).map(t => ({
        ...t, teamCode: text(t.teamCode), name: text(t.name ?? t.teamName), tableNumber: text(t.tableNumber),
        judges: (Array.isArray(t.judges) ? list(t.judges) : list(t.evaluations).map(e => ({ name: e.judgeName, at: e.timestamp, score: e.score })))
          .map(j => ({ name: text(j.name), at: text(j.at) || null, score: j.score })), members: list(t.members).map(text).filter(Boolean),
      }));
      const staff = list(result.staff ?? result.staffPulse).map(s => ({ ...s, count: s.count ?? s.tablesScoredCount ?? 0, role: text(s.role).toLowerCase() as Person['role'] })).filter(s => text(s.id) && text(s.name) && ['judge','mentor'].includes(s.role));
      const pin = result.pin ?? result.deskCheckIn?.pin ?? null;
      const sig = JSON.stringify({ r: event.activeRound, s: event.status, f: event.finalizedAt, t: result.targetJudgesPerTeam, p: pin, tables, staff });
      if (sig === lastSigRef.current) {
        fail('');
        return;
      }
      lastSigRef.current = sig;
      const now = Date.now();
      const next = { ...result, event, tables, staff, pin, person, now, time: new Date(now).toTimeString().slice(0,8) };
      setData(old => trackScores(old, next));
      fail('');
    } catch (e) {
      if (!controller.signal.aborted) fail(messageOf(e));
    } finally {
      if (loading.current === controller) {
        loading.current = null;
        if (queuedRefresh.current) {
          queuedRefresh.current = false;
          void refresh();
        }
      }
    }
  }, [id, person, switching]);

  useEffect(() => {
    const cancel = () => { queuedRefresh.current = false; loading.current?.abort(); loading.current = null; };
    const resume = () => { if (document.hidden) cancel(); else void refresh(); };
    const manual = (e: Event) => {
      cancel();
      const job = refresh();
      if (e instanceof CustomEvent && Array.isArray(e.detail)) e.detail.push(job);
    };
    void refresh();
    const poll = () => { if (!loading.current) void refresh(); };
    let timer = setInterval(poll, 3000);
    const connection = new AbortController();
    let stream: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function connect() {
      try {
        const path = eventPath(id) + '/floor/stream';
        const { token } = await api<{ token: string }>(path + '-token', { signal: connection.signal, retries: 0 });
        if (connection.signal.aborted) return;
        stream = new EventSource(API_BASE + path + '?token=' + encodeURIComponent(token));
        stream.onopen = () => {
          clearInterval(timer);
          timer = setInterval(poll, 8000);
          void refresh();
        };
        stream.onmessage = () => void refresh();
        stream.onerror = () => {
          stream?.close();
          clearInterval(timer);
          timer = setInterval(poll, 3000);
          retry = setTimeout(connect, 5000);
        };
      } catch (error) {
        if (!connection.signal.aborted && !(error instanceof ApiError && error.status === 404)) {
          retry = setTimeout(connect, 15_000);
        }
      }
    }
    if (typeof EventSource !== 'undefined') void connect();
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel('hackmate-floor-sync');
      channel.onmessage = ({ data }) => {
        if (data?.hackathonId !== id || data.roundNumber !== active.activeRound || document.hidden) return;
        void refresh();
      };
    } catch { /* Polling remains available in restricted browser contexts. */ }
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    window.addEventListener('hm-refresh', manual);
    return () => {
      cancel();
      connection.abort();
      stream?.close();
      clearTimeout(retry);
      channel?.close();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('hm-refresh', manual);
    };
  }, [refresh, active.activeRound, id]);

  async function changeRound(activeRound: number) {
    if (switching || activeRound === active.activeRound) return;
    const prevEvent = current.current.active;
    const prevData = data;
    setRoundError('');
    setSwitching(true);
    lastSigRef.current = '';
    commitEvent({ ...prevEvent, activeRound, rounds: list(prevEvent.rounds).map(r => ({ ...r, isActive: r.roundNumber === activeRound })) });
    try {
      const update = await api<Pick<Hackathon, 'activeRound' | 'rounds'>>(eventPath(id) + '/active-round', { successToast: 'Active round updated.', method: 'PATCH', body: { activeRound } });
      if (update?.activeRound !== activeRound || !Array.isArray(update.rounds)) throw new Error('Round change not confirmed. Refresh the floor.');
      commitEvent({ ...prevEvent, ...update });
      setData(undefined);
    } catch (e) {
      commitEvent(prevEvent);
      setData(prevData);
      setRoundError(messageOf(e));
    }
    finally { setSwitching(false); }
  }
  return { data: data?.event.activeRound === active.activeRound ? data : undefined, error, roundError, refresh, switching, changeRound };
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [feedback, set] = useState('');
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => set(''), 2200);
    return () => clearTimeout(timer);
  }, [feedback]);
  return <button className={styles.action} disabled={!value} onClick={() => void copyText(value).then(() => set('Copied ✓')).catch(() => set('Copy failed'))}>
    <Copy size={13}/><span aria-live="polite">{feedback || label}</span>
  </button>;
}

function PrintableQR({ url, title, subtitle, desk = false, pin }: {
  url: string; title: string; subtitle: string; desk?: boolean; pin?: string;
}) {
  const [src, setSrc] = useState('');
  const [error, fail] = useState('');
  useEffect(() => {
    let ignore = false;
    setSrc(''); fail('');
    import('qrcode').then(q => q.toDataURL(url, { margin: 4, width: 640, errorCorrectionLevel: 'M' }))
      .then(image => { if (!ignore) setSrc(image); }).catch(() => { if (!ignore) fail('QR unavailable.'); });
    return () => { ignore = true; };
  }, [url]);
  function print(secret = '') {
    const sheet = window.open('', '_blank');
    if (!sheet) { fail('Allow pop-ups to print.'); return; }
    const doc = sheet.document;
    doc.title = secret ? 'Private staff pass' : title;
    doc.body.style.cssText = 'text-align:center;font:18px sans-serif;color:#111111;padding:32px;overflow-wrap:anywhere';
    const line = (tag: string, value: string) => {
      const el = doc.createElement(tag);
      el.textContent = value;
      doc.body.append(el);
    };
    line('h1', title);
    line('h2', desk && !secret ? 'Staff check-in' : subtitle);
    const image = doc.createElement('img');
    image.width = 320;
    image.onload = () => { sheet.focus(); sheet.print(); };
    image.src = src;
    doc.body.append(image);
    if (secret) line('h2', 'PRIVATE STAFF PIN · ' + secret);
    line('p', url);
  }
  return <>
    {src && <a href={url} target="_blank" rel="noreferrer"><img className="mx-auto" width={desk ? 144 : 180} height={desk ? 144 : 180} src={src} alt={desk ? 'Staff check-in QR' : 'Table QR'} /></a>}
    <div className="flex flex-wrap justify-center gap-2">
      {desk && <CopyButton label="Copy Portal URL" value={url}/>}
      <button className={styles.action} disabled={!src} onClick={() => print()}><Printer size={14}/>{desk ? 'Print Desk QR' : 'Reprint Table QR'}</button>
      {pin && <button className={styles.action} disabled={!src} onClick={() => print(pin)}>Print private PIN</button>}
    </div>
    {error && <p role="alert" className="text-xs">{error}</p>}
  </>;
}

export default function Floor() {
  const { active } = useConsole();
  return active ? <LiveFloor key={active.id} active={active}/> : <Link className="btn-primary" href="/organizer/setup">Set up a hackathon</Link>;
}

function LiveFloor({ active }: { active: Hackathon }) {
  const [person, choose] = useState('');
  const [visiblePin, reveal] = useState('');
  const [filter, select] = useState(0);
  const [query, search] = useState('');
  const debouncedQuery = useDebouncedValue(query, 120);
  const [least, sort] = useState(false);
  const [detail, open] = useState('');
  const [mobilePane, setMobilePane] = useState<'grid' | 'pulse'>('grid');
  const close = useCallback(() => open(''), []);
  const { data, error, roundError, refresh, switching, changeRound } = useFloor(active, person);
  const staff = data?.staff ?? [];
  const selected = staff.find(s => s.id === person);
  const pin = !error && selected && data?.person === person ? text(data.pin) : '';
  const revealed = !!pin && pin === visiblePin;
  useEffect(() => {
    if (!visiblePin) return;
    const hide = () => reveal('');
    if (!revealed) { hide(); return; }
    const timer = setTimeout(hide, 30000);
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', hide); };
  }, [revealed, visiblePin]);
  const judges = staff.filter(p => p.role === 'judge').length;
  const tables = data?.tables ?? [];
  const target = data && Number.isInteger(data.targetJudgesPerTeam) && data.targetJudgesPerTeam > 0 ? data.targetJudgesPerTeam : 1;
  const groups = useMemo(() => [
    tables,
    tables.filter(t => !t.judges.length),
    tables.filter(t => t.judges.length && t.judges.length < target),
    tables.filter(t => t.judges.length >= target),
  ], [tables, target]);
  const completed = groups[3]!.length;
  const complete = tables.length > 0 && completed === tables.length;
  const rounds = list(active.rounds);
  const nextRound = rounds.find(r => r.roundNumber === active.activeRound + 1)?.roundNumber ?? list(data?.incompleteRounds).find(Number.isInteger);
  const percent = tables.length ? Math.floor(100 * completed / tables.length) : 0;
  const visible = useMemo(() => {
    const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const q = debouncedQuery.trim().toLowerCase();
    return groups[filter]!.filter(t => !q || [t.tableNumber, tableLabel(t.tableNumber).code, t.name, t.teamCode].join(' ').toLowerCase().includes(q))
      .sort((a,b) => (least && a.judges.length - b.judges.length)
        || order.compare(tableLabel(a.tableNumber).code, tableLabel(b.tableNumber).code)
        || order.compare(a.tableNumber, b.tableNumber));
  }, [groups, filter, debouncedQuery, least]);
  const inspected = tables.find(t => t.teamId === detail);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const portal = origin + '/judge/login?e=' + encodeURIComponent(active.id);
  return <>
    {roundError && <p role="alert" className="error mb-4">{roundError}</p>}
    {error && <div role="alert" className="error mb-4 flex items-center justify-between gap-2">
      <span>Floor sync failed. {error}</span><button className="btn" onClick={() => void refresh()}>Retry</button>
    </div>}
    {!data ? !error && <Skeleton label="Loading tables" variant="cards"/> :
    <div className="grid items-start gap-4 text-[#111111] md:gap-5 lg:grid-cols-[minmax(0,1fr)_296px]">
      {/* Mobile Pane Toggle (md:hidden) */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border-2 border-[#111111] bg-card p-1 shadow-[2px_2px_0px_#111111] md:hidden" role="tablist" aria-label="Floor view">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'grid'}
          onClick={() => setMobilePane('grid')}
          className={`min-h-[44px] rounded-lg font-sans text-xs font-extrabold tabular-nums transition-colors ${
            mobilePane === 'grid' ? 'border-2 border-[#111111] bg-[#F15A14] text-[#111111]' : 'text-[#57534E]'
          }`}
        >
          Floor Grid ({tables.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'pulse'}
          onClick={() => setMobilePane('pulse')}
          className={`min-h-[44px] rounded-lg font-sans text-xs font-extrabold transition-colors ${
            mobilePane === 'pulse' ? 'border-2 border-[#111111] bg-[#F15A14] text-[#111111]' : 'text-[#57534E]'
          }`}
        >
          Staff Pulse &amp; Desk QR
        </button>
      </div>
      <section className={`min-w-0 ${mobilePane === 'pulse' ? 'hidden md:block' : ''}`}>
        <div className={panel + ' p-3 sm:p-4'}>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            {rounds.length > 1 ? <select className={styles.input} aria-label="Active Round" value={active.activeRound}
              disabled={switching || !!active.finalizedAt || active.status === 'published'} onChange={e => void changeRound(Number(e.target.value))}>
              {rounds.map(r => <option key={r.roundNumber} value={r.roundNumber}>Round {r.roundNumber} · {r.name}</option>)}
            </select> : <strong className={numbers + ' text-sm'}>Round {active.activeRound}</strong>}
            <div className="flex flex-1 flex-wrap items-center gap-3">
              <strong className={numbers + ' whitespace-nowrap text-xs'}>{completed} / {tables.length} tables done ({percent}%)</strong>
              <div role="progressbar" aria-label="Tables done" aria-valuenow={percent} className="h-2.5 min-w-20 flex-1 overflow-hidden rounded-full border border-[#111111] bg-raised">
                <div className="h-full bg-[#15803D]" style={{ width: percent + '%' }}/>
              </div>
            </div>
            {!complete && active.finalizedAt && !error && <Link className="btn-primary ml-auto text-xs" href="/organizer/leaderboard">Finish Floor → Ranking</Link>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#111111]/20 pt-3">
            <div className="no-scrollbar flex w-full snap-x snap-mandatory gap-1.5 overflow-x-auto pb-1 sm:w-auto sm:flex-wrap sm:overflow-visible sm:pb-0">
              {labels.map((label,i) => <button key={label} className={styles.filter + ' shrink-0 snap-start'} aria-pressed={filter === i} onClick={() => select(i)}>
                {label} <span className={numbers}>({groups[i]!.length})</span>
              </button>)}
            </div>
            <label className="relative w-full min-w-0 sm:min-w-[185px] sm:flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2"/>
              <input type="search" aria-label="Search table, team, or room" className={styles.input} value={query} onChange={e => search(e.target.value)} placeholder="Search table, team, or room..."/>
            </label>
            <button className={styles.action} aria-pressed={least} onClick={() => sort(!least)} title="Toggle table number or least judged">
              <ArrowUpDown size={14}/>{least ? 'Least Judged' : 'Table #'}
            </button>
          </div>
        </div>
        {complete && !error && <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[#15803D] bg-[#F0FDF4] px-4 py-3 text-sm font-bold tabular-nums text-[#166534]">
          {data.ready ? <>
            <span>All Rounds Complete — {tables.length}/{tables.length} teams judged</span>
            <Link className={styles.advance} href="/organizer/leaderboard">Go to 04 Ranking →</Link>
          </> : <>
            <span>Round {active.activeRound} Complete — All {tables.length} teams judged</span>
            {!!nextRound && !active.finalizedAt && active.status !== 'published' &&
              <button className={styles.advance} disabled={switching} onClick={() => void changeRound(nextRound)}>Activate Round {nextRound} →</button>}
          </>}
        </div>}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-3">
          {visible.map(t => <Tile key={t.teamId} table={t} now={data.now} target={target} inspect={() => open(t.teamId)}/>)}
        </div>
        {!tables.length ? <div className={panel + ' p-5 text-sm'}>No tables yet. <Link className="underline" href="/organizer/setup">Import a roster</Link></div>
          : !visible.length && <p className="text-sm">No tables match. <button className="underline" onClick={() => { search(''); select(0); }}>Clear filters</button></p>}
      </section>
      <aside className={`min-w-0 space-y-4 lg:sticky lg:top-4 ${mobilePane === 'grid' ? 'hidden md:block' : ''}`}>
        <section className={panel + ' p-3'}>
          <h2 className={styles.heading}><span className={error ? 'text-[#F15A14]' : 'text-[#15803D]'}>●</span> Live staff pulse</h2>
          <p className={numbers + ' mt-1 text-[11px] text-[#57534E]'}>{error ? 'OFFLINE' : 'LIVE'} · Syncs every 3s · Last {data.time}</p>
          <div className={numbers + ' my-2 grid grid-cols-2 divide-x divide-[#111111] border-y border-[#111111] py-1 text-center text-xs'}>
            <span><b className="text-lg">{judges}</b> {judges === 1 ? 'Judge' : 'Judges'}</span><span><b className="text-lg">{staff.length - judges}</b> {staff.length - judges === 1 ? 'Mentor' : 'Mentors'}</span>
          </div>
          <ul className="max-h-24 overflow-y-auto text-xs">
            {staff.map(s => <li key={s.id} className="flex items-center gap-2 py-1">
              <strong title={s.name} className="flex-1 truncate">{s.name}</strong>
              <span className="rounded-full border border-[#111111] px-1.5 text-[10px] font-bold uppercase">{s.role}</span>
              <span className={numbers + ' text-[11px]'}>{Number.isInteger(s.count) ? s.count : 0} {s.role === 'mentor' ? 'visited' : 'scored'}</span>
            </li>)}
            {!staff.length && <li className="text-[#57534E]">No active staff yet.</li>}
          </ul>
          <div className="mt-3 border-t border-[#D6D3D1] pt-2">
            <h3 className="text-xs font-bold">Recent Activity</h3>
            <ol className="mt-1 space-y-1 text-xs tabular-nums text-[#57534E]" aria-live="polite">
              {data.activity.map((entry,i) => <li className="break-words" key={entry + i}>{entry}</li>)}
              {!data.activity.length && <li>No new scores since sync began.</li>}
            </ol>
          </div>
          <Link href="/organizer/judges" className={styles.action + ' mt-2 w-full'}>Manage / Invite Staff →</Link>
        </section>
        <section className={panel + ' p-3'}>
          <h2 className={styles.heading}>Judge desk check-in QR</h2>
          <label className={numbers + ' mt-2 block text-[11px] font-bold uppercase'} htmlFor="staff-pass">Private Staff PIN</label>
          <select id="staff-pass" className={styles.input + ' mt-1 w-full'} value={selected?.id ?? ''} onChange={e => { choose(e.target.value); reveal(''); }}>
            <option value="">Select a staff pass</option>
            {staff.map(s => <option key={s.id} value={s.id}>{s.name} · {s.role} · {text(s.email) || s.id}</option>)}
          </select>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className={numbers + ' flex-1 text-sm font-bold tracking-widest'}>{pin && revealed ? pin : '••••••'}</span>
            <button className={styles.action} aria-label={revealed ? 'Hide PIN' : 'Reveal PIN'} disabled={!pin} onClick={() => reveal(revealed ? '' : pin)}>
              {revealed ? <EyeOff size={15}/> : <Eye size={15}/>}
            </button>
            <CopyButton key={person} label="Copy PIN" value={pin}/>
          </div>
          {selected && data.person === person && !pin && !error && <p className="text-xs">PIN unavailable. Reset the pass in Judges &amp; Mentors.</p>}
          <PrintableQR desk url={portal} title={active.name} subtitle={selected ? selected.name + ' · ' + selected.role + ' · ' + (text(selected.email) || selected.id) : 'Staff check-in'} pin={pin}/>
        </section>
      </aside>
    </div>}
    {inspected && <Modal title={inspected.name} close={close}>
      <div className="space-y-3 py-2 text-sm">
        <strong className={numbers}>Table {inspected.tableNumber}</strong>
        <div className="flex flex-wrap items-center gap-2"><span className={numbers}>Team ID · {inspected.teamCode}</span><CopyButton label="Copy ID" value={inspected.teamCode}/></div>
        <p><b>Members</b> · {inspected.members.join(', ') || 'No names recorded'}</p>
        <h3 className={styles.heading}>Round {active.activeRound} · {inspected.judges.length}/{target} judged</h3>
        {inspected.judges.length ? inspected.judges.map((j,i) => <p className="flex flex-wrap justify-between gap-2" key={i}>
          <strong>{text(j.name)}{Number.isFinite(j.score) && " · " + j.score!.toFixed(1) + "%"}</strong><span className={numbers + ' text-xs'}>{j.at && Number.isFinite(Date.parse(j.at)) ? new Date(j.at).toLocaleString() : 'Time unavailable'}</span>
        </p>) : <p>No submissions this round.</p>}
        <PrintableQR url={origin + '/judge?e=' + encodeURIComponent(active.id) + '&t=' + encodeURIComponent(inspected.teamCode)}
          title={inspected.name} subtitle={inspected.tableNumber + ' · ' + inspected.teamCode}/>
      </div>
    </Modal>}
  </>;
}
