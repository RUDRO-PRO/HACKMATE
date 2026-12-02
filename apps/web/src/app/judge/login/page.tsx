'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ClipboardCheck,
  KeyRound,
  LoaderCircle,
  Mail,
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

export default function JudgeLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'pin'>('email');
  const [email, setEmail] = useState('');
  const [events, setEvents] = useState<DiscoveredEvent[]>([]);
  const [selected, setSelected] = useState<DiscoveredEvent | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (readStaffSession()) router.replace('/judge');
  }, [router]);

  async function discover(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const normalized = email.trim().toLowerCase();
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
      }
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  function pickEvent(ev: DiscoveredEvent): void {
    setSelected(ev);
    setPin('');
    setError('');
    setStep('pin');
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
      router.replace('/judge');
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
          <Link href="/" className="inline-flex items-center gap-2 text-xs font-semibold text-muted hover:text-amber">
            <ArrowLeft size={14} />
            All Portals
          </Link>
          <span className="pill font-mono text-[11px] text-emerald">
            <ShieldCheck size={13} />
            No Event ID needed
          </span>
        </div>

        <div className="mb-6 flex items-center gap-3">
          <span className="rounded-control border border-outline bg-card p-3 text-sky-400">
            <ClipboardCheck size={24} />
          </span>
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-muted">HACKMATE STAFF</p>
            <h1 className="text-xl font-bold">Judge &amp; Mentor Portal</h1>
          </div>
        </div>

        <section className="panel p-6 sm:p-7">
          {step === 'email' ? (
            <>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-amber">STEP 1 OF 2</span>
                <span className="text-xs text-muted">Email Discovery</span>
              </div>
              <h2 className="mt-2 text-xl font-bold">Find your hackathon</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Enter your invited email to see every live hackathon assigned to you.
              </p>

              <form onSubmit={(e) => { void discover(e); }} className="mt-5 space-y-4">
                <label className="block">
                  <span className="label">Invited email address</span>
                  <div className="relative">
                    <Mail size={16} className="pointer-events-none absolute left-3.5 top-3.5 text-muted" />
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
                      placeholder="judge@example.com"
                      className="pl-10"
                    />
                  </div>
                </label>

                {coldStart && busy && (
                  <p role="status" className="notice text-xs text-amber">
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
                        className="group w-full rounded-control border border-outline bg-surface p-4 text-left transition-colors hover:border-amber/60 hover:bg-raised"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-ink group-hover:text-amber">{ev.hackathonName}</p>
                            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                              <Calendar size={12} />
                              {new Date(ev.eventDate).toLocaleDateString()} • Invited as {ev.staffName}
                            </p>
                          </div>
                          <span
                            className={`pill shrink-0 border-0 font-mono text-[11px] font-bold uppercase ${
                              isMentor ? 'bg-sky-500/15 text-sky-400' : 'bg-amber-dim text-amber'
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
                          <span className="font-semibold text-amber">Enter PIN →</span>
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
                  <span className="font-mono text-xs text-amber">STEP 2 OF 2</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => { setStep('email'); setError(''); }}
                    className="text-xs font-semibold text-muted hover:text-amber"
                  >
                    ← Change event
                  </button>
                </div>

                <div className="mt-3 rounded-control border border-outline bg-surface p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-bold">{selected.hackathonName}</h2>
                    <span
                      className={`pill border-0 font-mono text-[11px] font-bold uppercase ${
                        selected.role === 'mentor' ? 'bg-sky-500/15 text-sky-400' : 'bg-amber-dim text-amber'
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
                    <p role="status" className="notice text-xs text-amber">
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
