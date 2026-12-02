'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LoaderCircle, LockKeyhole, Radio, RefreshCw } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import { activeKey, api, ConsoleContext, messageOf, readSession, type Hackathon, type Session } from '@/lib/api';

export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<Hackathon[]>([]);
  const [activeId, setActiveId] = useState('');
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  const refreshEvents = useCallback(async (selectedId?: string): Promise<void> => {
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
      const preferred = selectedId ?? current;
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
    setActiveId(id);
    if (session) {
      try { localStorage.setItem(activeKey(session.organizer.id), id); } catch {}
    }
  };

  if (!session || loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <LoaderCircle className="animate-spin text-amber" size={28} aria-label="Loading organizer console" />
          <p className="text-sm font-medium text-muted">
            {coldStart ? 'Waking up the HackMate API server (Render cold start may take up to 60s)…' : 'Loading organizer console…'}
          </p>
        </div>
      </main>
    );
  }

  const active = events.find((event) => event.id === activeId) ?? null;
  const title = pathname.endsWith('/judges')
    ? 'Judges & Mentors'
    : pathname.endsWith('/leaderboard')
      ? 'Live Leaderboard & Coverage'
      : pathname.endsWith('/certificates')
        ? 'Certificate Template Studio'
        : 'Setup, Rounds & Team Roster';

  return (
    <ConsoleContext.Provider value={{ session, events, active, selectEvent, refreshEvents, emailEnabled }}>
      <div className="min-h-screen bg-surface md:flex">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-outline bg-surface/95 px-6 py-4 backdrop-blur-md">
            <div>
              <p className="mb-1 font-mono text-xs uppercase tracking-wider text-amber">
                {active?.name ?? 'EVENT CONFIGURATION'} • ORGANIZER CONSOLE
              </p>
              <h1 className="page-title">{title}</h1>
            </div>
            <div className="flex items-center gap-2">
              {active && (
                <span className="pill font-mono text-muted">
                  ROUND {active.activeRound} / {active.rounds?.length || 1}
                </span>
              )}
              <span
                className={`pill font-mono uppercase ${
                  active?.status === 'published'
                    ? 'border-emerald/40 bg-emerald-dim text-emerald-ink'
                    : active?.status === 'live'
                      ? 'border-amber/40 bg-amber-dim text-amber'
                      : 'text-muted'
                }`}
              >
                {active?.status === 'live' ? <Radio size={13} /> : <LockKeyhole size={13} />}
                {active ? active.status : 'NO EVENT'}
              </span>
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
          <main key={activeId} className="mx-auto max-w-[1700px] p-4 md:p-6">
            {children}
          </main>
        </div>
      </div>
    </ConsoleContext.Provider>
  );
}
