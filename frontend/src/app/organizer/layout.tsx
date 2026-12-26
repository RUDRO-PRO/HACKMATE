'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LockKeyhole, Radio, RefreshCw } from 'lucide-react';
import Readiness from '@/components/Readiness';
import Sidebar from '@/components/Sidebar';
import { activeKey, api, ConsoleContext, messageOf, readSession, type Hackathon, type Session } from '@/lib/api';

export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<Hackathon[]>([]);
  const selectionVersion = useRef(0);
  const [activeId, setActiveId] = useState('');
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  const refreshEvents = useCallback(async (selectedId?: string): Promise<void> => {
    const selectionAtStart = selectionVersion.current;
    const saved = readSession();
    if (!saved) return;
    setColdStart(false);
    const response = await api<{ hackathons: Hackathon[]; emailEnabled: boolean }>('/api/organizer/hackathons', {
      timeout: 120_000,
      onColdStart: () => setColdStart(true),
    });
    if (readSession()?.token !== saved.token) return;
    setColdStart(false);
    setEvents(response.hackathons);
    setEmailEnabled(response.emailEnabled);
    setActiveId((current) => {
      const preferred = selectionAtStart === selectionVersion.current ? selectedId ?? current : current;
      let stored = '';
      try { stored = localStorage.getItem(activeKey(saved.organizer.id)) ?? ''; } catch {}
      return (
        response.hackathons.find((event) => event.id === preferred)?.id ??
        response.hackathons.find((event) => event.id === stored)?.id ??
        response.hackathons[0]?.id ??
        ''
      );
    });
    setError('');
  }, []);

  useEffect(() => {
    const saved = readSession();
    if (!saved) {
      router.replace('/login');
      return;
    }
    setSession(saved);
    void refreshEvents()
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => { setLoading(false); setColdStart(false); });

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

  if (!session || loading) {
    return (
      <main className="hm-operations grid min-h-screen place-items-center px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="hm-skeleton" aria-hidden="true"/>
          <p role="status" className="text-sm font-medium text-muted">
            {coldStart ? 'Waking up the HackMate API server (Render cold start may take up to 60s)…' : 'Loading organizer console…'}
          </p>
        </div>
      </main>
    );
  }

  const active = events.find((event) => event.id === activeId) ?? null;
  const title = pathname.endsWith('/history') ? 'Events Archive / History' : pathname.endsWith('/judges')
    ? 'Judges & Mentors'
    : pathname.endsWith('/leaderboard')
      ? 'Live Leaderboard'
      : pathname.endsWith('/certificates')
        ? 'Certificate Studio'
        : 'Setup & Teams';

  return (
    <ConsoleContext.Provider value={{ session, events, active, selectEvent, refreshEvents, emailEnabled }}>
      <div className="min-h-screen hm-operations md:flex">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-outline bg-surface">
            <div className="hm-console-header flex flex-wrap items-center justify-between gap-2 pl-16 pr-3 py-2 md:py-3">
              <div className="min-w-0 max-w-full lg:flex-1">
                <p title={active?.name} className="truncate mb-1 text-xs text-muted">
                  {active?.name ?? 'Event configuration'}
                </p>
                <h1 className="page-title">{title}</h1>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Readiness/>
                {active && (
                  <span className="pill hidden lg:inline-flex tabular-num font-mono text-secondary">
                    Round {active.activeRound} / {active.rounds?.length || 1}
                  </span>
                )}
                <span
                  className={`pill font-mono uppercase ${
                    active?.status === 'published'
                      ? 'border-emerald/35 bg-emerald-dim text-emerald-ink'
                      : active?.status === 'live'
                        ? 'border-white/30 bg-white text-black font-semibold'
                        : 'text-muted'
                  }`}
                >
                  {active?.status === 'live' ? <Radio size={13} /> : <LockKeyhole size={13} />}
                  {active ? active.status : 'NO EVENT'}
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
          <main key={activeId} className="hm-workspace mx-auto p-3 lg:p-4 xl:p-5">
            {children}
          </main>
        </div>
      </div>
    </ConsoleContext.Provider>
  );
}
