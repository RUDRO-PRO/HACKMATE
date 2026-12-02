'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ClipboardCheck,
  KeyRound,
  LoaderCircle,
  Mail,
  QrCode,
  Radio,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  messageOf,
  readStaffSession,
  staffApi,
  storeStaffSession,
  type DiscoveredEvent,
  type StaffIdentity,
} from '@/lib/api';

function buildJudgeRedirect(eventId?: string | null, teamCode?: string | null): string {
  const qs = new URLSearchParams();
  if (eventId) qs.set('e', eventId);
  if (teamCode) qs.set('t', teamCode);
  const query = qs.toString();
  return query ? `/judge?${query}` : '/judge';
}

function JudgeLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetEventId = searchParams.get('e')?.trim() || '';
  const targetTeamCode = searchParams.get('t')?.trim() || '';
  const initialEmail = searchParams.get('email')?.trim().toLowerCase() || '';

  const [step, setStep] = useState<'email' | 'pin'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [events, setEvents] = useState<DiscoveredEvent[]>([]);
  const [selected, setSelected] = useState<DiscoveredEvent | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');
  const autoDiscoveredRef = useRef(false);

  const pickEvent = useCallback((ev: DiscoveredEvent): void => {
    setSelected(ev);
    setPin('');
    setError('');
    setStep('pin');
  }, []);

  const runDiscover = useCallback(
    async (rawEmail: string): Promise<void> => {
      const normalized = rawEmail.trim().toLowerCase();
      if (!normalized) return;
      setBusy(true);
      setColdStart(false);
      setError('');
      try {
        const list = await staffApi<DiscoveredEvent[]>('/api/judge/discover', {
          method: 'POST',
          public: true,
          retries: 1,
          timeout: 90_000,
          onColdStart: () => setColdStart(true),
          body: { email: normalized },
        });
        setEvents(list);
        if (list.length === 0) {
          setError('No live hackathons found for this email. Draft events remain hidden until the organizer goes live.');
          return;
        }
        if (targetEventId) {
          const matching = list.filter((ev) => ev.hackathonId === targetEventId);
          const firstMatch = matching[0];
          if (matching.length === 1 && firstMatch) {
            pickEvent(firstMatch);
          } else if (matching.length === 0) {
            setError('Your email is not assigned to the requested hackathon, or that hackathon is not live yet.');
          }
        }
      } catch (reason) {
        setError(messageOf(reason));
      } finally {
        setBusy(false);
        setColdStart(false);
      }
    },
    [pickEvent, targetEventId],
  );

  useEffect(() => {
    const existing = readStaffSession();
    if (existing) {
      const emailMatches = !initialEmail || existing.staff.email.toLowerCase() === initialEmail;
      const eventMatches = !targetEventId || existing.staff.hackathonId === targetEventId;
      if (emailMatches && eventMatches) {
        router.replace(buildJudgeRedirect(targetEventId || existing.staff.hackathonId, targetTeamCode || null));
        return;
      }
    }
    if (initialEmail && !autoDiscoveredRef.current) {
      autoDiscoveredRef.current = true;
      setEmail(initialEmail);
      void runDiscover(initialEmail);
    }
  }, [initialEmail, router, runDiscover, targetEventId, targetTeamCode]);

  async function discover(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    await runDiscover(email);
  }

  async function loginWithPin(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !selected) return;
    setBusy(true);
    setColdStart(false);
    setError('');
    try {
      const data = await staffApi<{ token: string; staff?: StaffIdentity; judge?: StaffIdentity }>('/api/judge/login', {
        method: 'POST',
        public: true,
        timeout: 90_000,
        onColdStart: () => setColdStart(true),
        body: {
          email: email.trim().toLowerCase(),
          hackathonId: selected.hackathonId,
          pin: pin.trim().toUpperCase(),
          role: selected.role,
        },
      });
      const staff = data.staff ?? data.judge;
      if (!data.token || !staff) throw new Error('Invalid staff login response.');
      storeStaffSession({ token: data.token, staff });
      const redirectTeam = !targetEventId || selected.hackathonId === targetEventId ? targetTeamCode || null : null;
      router.replace(buildJudgeRedirect(selected.hackathonId, redirectTeam));
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col justify-center bg-surface px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2 text-xs font-medium text-muted hover:text-white">
            <ArrowLeft size={14} />
            Home
          </Link>
          <span className="pill text-[11px] text-secondary">
            <ShieldCheck size={13} className="text-emerald" />
            No Event ID needed
          </span>
        </div>

        <div className="mb-6 flex items-center gap-3.5">
          <span className="grid size-11 place-items-center rounded-full border border-outline-strong bg-white text-black shadow-nav">
            <ClipboardCheck size={21} />
          </span>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">HACKMATE STAFF</p>
            <h1 className="font-display text-2xl text-white">Judge &amp; Mentor Portal</h1>
          </div>
        </div>

        <section className="panel p-6 sm:p-7">
          {(targetEventId || targetTeamCode) && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-control border border-outline-strong bg-raised px-3 py-2 text-xs text-white">
              <QrCode size={14} className="shrink-0 text-white" />
              <span>
                {targetTeamCode
                  ? `Table code ${targetTeamCode} queued — sign in to open this team immediately.`
                  : 'Event check-in link detected — sign in to enter this hackathon.'}
              </span>
            </div>
          )}
          {step === 'email' ? (
            <>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-white">STEP 1 OF 2</span>
                <span className="text-xs text-muted">Email Discovery</span>
              </div>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-white">Find your hackathon</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Enter your invited email to see every live hackathon assigned to you.
              </p>

              <form onSubmit={(e) => { void discover(e); }} className="mt-5 space-y-4">
                <label className="block">
                  <span className="label">Invited email address</span>
                  <div className="relative">
                    <Mail size={16} className="pointer-events-none absolute left-3.5 top-3 text-muted" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      autoFocus
                      maxLength={254}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setEvents([]);
                        setError('');
                      }}
                      placeholder="Email address"
                      className="pl-10"
                    />
                  </div>
                </label>

                {coldStart && busy && (
                  <p role="status" className="notice text-xs text-secondary">
                    Waking up the HackMate API server — free-tier cold starts can take up to 60 seconds…
                  </p>
                )}
                {error && <p role="alert" className="error text-xs">{error}</p>}

                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy ? <LoaderCircle size={17} className="animate-spin" /> : <ArrowRight size={17} />}
                  {busy ? 'Discovering Events…' : 'Continue with Email'}
                </button>
              </form>

              {events.length > 0 && (
                <div className="mt-6 space-y-3 border-t border-outline pt-5">
                  <p className="font-mono text-xs uppercase tracking-wider text-muted">
                    Select an event ({events.length})
                  </p>
                  {events.map((ev) => {
                    const isMentor = ev.role === 'mentor';
                    return (
                      <button
                        key={`${ev.hackathonId}:${ev.role}`}
                        type="button"
                        onClick={() => pickEvent(ev)}
                        className="group w-full rounded-control border border-outline bg-raised p-4 text-left transition-colors hover:border-outline-strong hover:bg-elevated"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-white">{ev.hackathonName}</p>
                            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                              <Calendar size={12} />
                              {new Date(ev.eventDate).toLocaleDateString()} • Invited as {ev.staffName}
                            </p>
                          </div>
                          <span
                            className={`pill shrink-0 font-mono text-[11px] font-semibold uppercase ${
                              isMentor
                                ? 'border-outline-strong bg-elevated text-white'
                                : 'border-white/25 bg-white text-black'
                            }`}
                          >
                            {isMentor ? <UserCheck size={12} /> : <ClipboardCheck size={12} />}
                            {ev.role}
                          </span>
                        </div>

                        <div className="mt-3 flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-1.5 font-mono text-emerald-ink">
                            <Radio size={12} />
                            {ev.status.toUpperCase()} • ROUND {ev.activeRound}
                          </span>
                          <span className="font-medium text-white group-hover:underline">Enter PIN →</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            selected && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-white">STEP 2 OF 2</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => { setStep('email'); setError(''); }}
                    className="text-xs font-medium text-muted hover:text-white"
                  >
                    ← Change event
                  </button>
                </div>

                <div className="mt-3 rounded-control border border-outline bg-raised p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold text-white">{selected.hackathonName}</h2>
                    <span
                      className={`pill font-mono text-[11px] font-semibold uppercase ${
                        selected.role === 'mentor'
                          ? 'border-outline-strong bg-elevated text-white'
                          : 'border-white/25 bg-white text-black'
                      }`}
                    >
                      {selected.role}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {email.trim().toLowerCase()} • Active Round {selected.activeRound}
                  </p>
                </div>

                <form onSubmit={(e) => { void loginWithPin(e); }} className="mt-5 space-y-4">
                  <label className="block">
                    <span className="label">6-Character Access PIN</span>
                    <div className="relative">
                      <KeyRound size={16} className="pointer-events-none absolute left-3.5 top-4 text-muted" />
                      <input
                        type="password"
                        required
                        autoFocus
                        minLength={6}
                        maxLength={6}
                        pattern="[A-Za-z2-9]{6}"
                        autoComplete="one-time-code"
                        value={pin}
                        onChange={(e) => setPin(e.target.value.toUpperCase())}
                        placeholder="••••••"
                        className="pl-10 text-center font-mono text-xl tracking-[0.35em]"
                      />
                    </div>
                  </label>

                  {coldStart && busy && (
                    <p role="status" className="notice text-xs text-secondary">
                      Signing in — waking up the server may take up to 60 seconds…
                    </p>
                  )}
                  {error && <p role="alert" className="error text-xs">{error}</p>}

                  <button type="submit" disabled={busy || pin.trim().length !== 6} className="btn-primary w-full">
                    {busy && <LoaderCircle size={17} className="animate-spin" />}
                    {busy ? 'Entering Workspace…' : `Enter ${selected.role === 'mentor' ? 'Mentor' : 'Judge'} Workspace`}
                  </button>
                </form>
              </>
            )
          )}
        </section>
      </div>
    </main>
  );
}

export default function JudgeLoginPage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center bg-surface">
          <LoaderCircle className="animate-spin text-white" size={28} />
        </main>
      }
    >
      <JudgeLoginContent />
    </Suspense>
  );
}
