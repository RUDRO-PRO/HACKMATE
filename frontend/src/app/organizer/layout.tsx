'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LockKeyhole, Radio, RefreshCw } from 'lucide-react';
import Readiness from '@/components/Readiness';
import Sidebar from '@/components/Sidebar';
import HackMateLoader from '@/components/HackMateLoader';
import { activeKey, api, cached, ConsoleContext, messageOf, readSession, type Hackathon, type Session } from '@/lib/api';

function normalizeEvent(event: Hackathon): Hackathon {
  if (typeof event?.id !== 'string' || !event.id || typeof event.name !== 'string' ||
      !['draft', 'live', 'published'].includes(event.status)) throw new Error('Incomplete event data. Please retry.');
  const rounds = Array.isArray(event.rounds) ? event.rounds.filter(Boolean).map((round, index) => ({
    ...round,
    roundNumber: index + 1,
    name: typeof round.name === 'string' ? round.name : '',
    criteria: Array.isArray(round.criteria) ? round.criteria.filter(c => typeof c?.name === 'string' && typeof c.id === 'string') : [],
    weight: Number.isFinite(round.weight) ? round.weight : 1,
    totalMaxScore: Number.isFinite(round.totalMaxScore) ? round.totalMaxScore : 0,
  })) : [];
  return {
    ...event, rounds,
    activeRound: rounds.some(r => r.roundNumber === event.activeRound) ? event.activeRound : 1,
    targetJudgeCount: Number.isInteger(event.targetJudgeCount) ? event.targetJudgeCount : 1,
    date: typeof event.date === 'string' ? event.date : '',
    tieBreakers: Array.isArray(event.tieBreakers) ? event.tieBreakers.filter(s => typeof s === 'string') : [],
    closedRounds: Array.isArray(event.closedRounds) ? event.closedRounds : [],
  };
}

export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<Hackathon[]>([]);
  const requestVersion = useRef(0);
  const selectionVersion = useRef(0);
  const [activeId, setActiveId] = useState('');
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  const refreshEvents = useCallback(async (selectedId?: string): Promise<void> => {
    const request = ++requestVersion.current;
    const selectionAtStart = selectionVersion.current;
    const saved = readSession();
    if (!saved) return;
    setColdStart(false);
    type Events = { hackathons: Hackathon[]; emailEnabled: boolean };
    const path = '/api/organizer/hackathons';
    const apply = (response: Events) => {
      if (request !== requestVersion.current || readSession()?.token !== saved.token) return;
      setColdStart(false);
      const list = (response?.hackathons ?? []).filter(Boolean).map(normalizeEvent);
      setEvents(list);
      setEmailEnabled(Boolean(response?.emailEnabled));
      setActiveId((current) => {
        const preferred = selectionAtStart === selectionVersion.current ? selectedId ?? current : current;
        let stored = '';
        try { stored = localStorage.getItem(activeKey(saved.organizer.id)) ?? ''; } catch {}
        return (
          list.find((event) => event.id === preferred)?.id ??
          list.find((event) => event.id === stored)?.id ??
          list[0]?.id ??
          ''
        );
      });
      setError('');
      setLoading(false);
    };
    if (request === 1) {
      const hit = cached<Events>(path);
      if (hit) apply(hit.data);
    }
    apply(await api<Events>(path, { timeout: 120_000, onColdStart: () => setColdStart(true) }));
  }, []);

  useLayoutEffect(() => {
    const saved = readSession();
    if (!saved) {
      router.replace('/login');
      return;
    }
    setSession(saved);
    void refreshEvents()
      .catch((reason: unknown) => {
        // Keep the loader mounted while an invalid session redirects to login.
        if (readSession()?.token !== saved.token) return;
        setError(messageOf(reason));
        setLoading(false);
        setColdStart(false);
      });

    const check = (): void => {
      if (!readSession() || readSession()?.token !== saved.token) window.location.replace('/login');
    };
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, [refreshEvents, router]);

  useEffect(() => {
    if (session && activeId) {
      try { localStorage.setItem(activeKey(session.organizer.id), activeId); } catch {}
    }
  }, [session, activeId]);

  const selectEvent = (id: string): void => {
    selectionVersion.current++;
    setActiveId(id);
    if (session) {
      try { localStorage.setItem(activeKey(session.organizer.id), id); } catch {}
    }
  };

  const commitEvent = (value: Hackathon, select = false) => {
    const event = normalizeEvent(value);
    requestVersion.current++;
    setEvents(current => current.some(item => item.id === event.id)
      ? current.map(item => item.id === event.id ? event : item)
      : [event, ...current]);
    if (select) selectEvent(event.id);
    setError('');
  };

  if (!session || loading) {
    return (
      <HackMateLoader
        variant="fullscreen"
        statusText={coldStart ? 'WAKING LIVE SERVER · ALMOST READY...' : 'LOADING ORGANIZER CONSOLE...'}
      />
    );
  }

  const active = events.find((event) => event.id === activeId) ?? null;
  const title = pathname.endsWith('/floor') ? 'Live Floor Command' : pathname.endsWith('/history') ? 'Events Archive / History' : pathname.endsWith('/judges')
    ? 'Judges & Mentors'
    : pathname.endsWith('/leaderboard')
      ? 'Ranking'
      : pathname.endsWith('/certificates')
        ? 'Certificate Studio'
        : 'Setup & Teams';

  return (
    <ConsoleContext.Provider value={{ session, events, active, selectEvent, commitEvent, refreshEvents, emailEnabled }}>
      <div className="min-h-dvh bg-surface text-[#111111] hm-operations">
        <Sidebar onError={setError} />
        <div className="min-w-0 flex-1">
          <header className="border-b border-outline bg-surface">
            <div className="hm-console-header flex flex-wrap items-center justify-between gap-2 pl-3 pr-3 py-2 md:py-3">
              <div className="min-w-0 max-w-full lg:flex-1">

                <h1 className="page-title text-[#111111]">{title}</h1>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Readiness/>
                {active && (
                  <span className="hidden lg:inline-flex items-center rounded-md border-2 border-[#111111] bg-card px-2.5 py-1 font-mono text-xs font-bold tabular-num text-[#111111]">
                    Round {active.activeRound} / {active.rounds?.length || 1}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border-2 border-[#111111] px-2.5 py-1 font-mono text-xs font-extrabold uppercase tracking-[0.04em] ${
                    active?.status === 'published'
                      ? 'bg-[#15803D] text-[#FFFFFF]'
                      : active?.status === 'live' || active?.status === 'draft'
                        ? 'bg-[#F15A14] text-[#111111]'
                        : 'bg-card text-[#111111]'
                  }`}
                >
                  {active?.status === 'live' ? <Radio size={13} strokeWidth={2.4} /> : <LockKeyhole size={13} strokeWidth={2.4} />}
                  {active?.status === 'live' && pathname.endsWith('/setup') ? 'Published' : active?.status ?? 'NO EVENT'}
                </span>
              </div>
            </div>
          </header>

          {error && (
            <div role="alert" className="error mx-6 mt-6 flex items-center justify-between gap-4">
              <span>{error}</span>
              <button
                className="btn"
                onClick={() => {
                  void refreshEvents().catch((reason: unknown) => setError(messageOf(reason)));
                }}
              >
                <RefreshCw size={16} />
                Retry
              </button>
            </div>
          )}
          <main key={activeId} className="hm-workspace mx-auto p-3 pb-24 md:pb-8 lg:p-4 xl:p-5">
            {children}
          </main>
        </div>
      </div>
    </ConsoleContext.Provider>
  );
}
