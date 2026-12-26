'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LockKeyhole, Radio, RefreshCw } from 'lucide-react';
import Readiness from '@/components/Readiness';
import Sidebar from '@/components/Sidebar';
import HackMateLoader from '@/components/HackMateLoader';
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
      ? 'Live Leaderboard'
      : pathname.endsWith('/certificates')
        ? 'Certificate Studio'
        : 'Setup & Teams';

  return (
    <ConsoleContext.Provider value={{ session, events, active, selectEvent, refreshEvents, emailEnabled }}>
      <div className="min-h-screen bg-[#FAF9F5] text-[#111111] hm-operations">
        <Sidebar onError={setError} />
        <div className="min-w-0 flex-1">
          <header className="border-b border-outline bg-[#FAF9F5]">
            <div className="hm-console-header flex flex-wrap items-center justify-between gap-2 pl-3 pr-3 py-2 md:py-3">
              <div className="min-w-0 max-w-full lg:flex-1">

                <h1 className="page-title text-[#111111]">{title}</h1>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Readiness/>
                {active && (
                  <span className="hidden lg:inline-flex items-center rounded-md border-2 border-[#111111] bg-[#FFFFFF] px-2.5 py-1 font-mono text-xs font-bold tabular-num text-[#111111]">
                    Round {active.activeRound} / {active.rounds?.length || 1}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border-2 border-[#111111] px-2.5 py-1 font-mono text-xs font-extrabold uppercase tracking-[0.04em] ${
                    active?.status === 'published'
                      ? 'bg-[#15803D] text-[#FFFFFF]'
                      : active?.status === 'live' || active?.status === 'draft'
                        ? 'bg-[#F15A14] text-[#111111]'
                        : 'bg-[#FFFFFF] text-[#111111]'
                  }`}
                >
                  {active?.status === 'live' ? <Radio size={13} strokeWidth={2.4} /> : <LockKeyhole size={13} strokeWidth={2.4} />}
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
