'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
} from 'react';
import {
  ArrowRight,
  Calendar,
  ClipboardCheck,
  LoaderCircle,
  LockKeyhole,
  Mail,
  QrCode,
  Radio,
  ShieldCheck,
  UserCheck,
  Zap,
} from 'lucide-react';
import HackMateLoader from '@/components/HackMateLoader';
import SecretInput from '@/components/SecretInput';
import {
  API_BASE,
  ApiError,
  api,
  messageOf,
  readSession,
  readStaffSession,
  staffApi,
  storeSession,
  storeStaffSession,
  type DiscoveredEvent,
  type Session,
  type StaffIdentity,
} from '@/lib/api';

export type LoginRole = 'organizer' | 'staff' | 'team';

const ROLE_OPTIONS: ReadonlyArray<{ role: LoginRole; path: string; label: string }> = [
  { role: 'organizer', path: '/login', label: 'Organizer' },
  { role: 'staff', path: '/judge/login', label: 'Judge & Mentor' },
  { role: 'team', path: '/team/login', label: 'Team Pass' },
];

const ROLE_META: Record<LoginRole, { path: string; label: string }> = {
  organizer: { path: '/login', label: 'Organizer' },
  staff: { path: '/judge/login', label: 'Judge & Mentor' },
  team: { path: '/team/login', label: 'Team Pass' },
};

type TickerSegment = { text: string; highlight?: boolean };

const TICKER_HEADLINES: ReadonlyArray<{ id: string; segments: ReadonlyArray<TickerSegment> }> = [
  { id: 'ship-fast', segments: [{ text: 'SHIP FAST, SLEEP LATER' }] },
  {
    id: 'offline-first',
    segments: [
      { text: 'BAD VENUE WI-FI? ' },
      { text: 'OFFLINE-FIRST', highlight: true },
      { text: ' INDEXEDDB NEVER DROPS A SCORE' },
    ],
  },
  {
    id: 'z-score',
    segments: [
      { text: 'Z-SCORE', highlight: true },
      { text: ' NORMALIZED FOR FAIR JUDGING' },
    ],
  },
  { id: 'pitches', segments: [{ text: '3-MINUTE PITCHES. ZERO SPREADSHEET CHAOS.' }] },
  {
    id: 'voice',
    segments: [
      { text: '30s VOICE', highlight: true },
      { text: ' NOTES FOR REAL JUDGE FEEDBACK' },
    ],
  },
  {
    id: 'qr-certs',
    segments: [{ text: 'QR TABLE CHECK-IN TO OFFICIAL CERTIFICATES IN ONE FLOW' }],
  },
  {
    id: 'floors',
    segments: [
      { text: 'BUILT FOR ' },
      { text: '36-HOUR FLOORS', highlight: true },
    ],
  },
];

const WAVE_STEP_MS = 35;

function renderWaveText(text: string, startIndex: number): { nodes: React.ReactNode[]; nextIndex: number } {
  const words = text.split(' ');
  let idx = startIndex;
  const nodes: React.ReactNode[] = [];
  words.forEach((word, wIdx) => {
    const chars = Array.from(word).map((ch) => {
      const delay = `${idx * WAVE_STEP_MS}ms`;
      idx += 1;
      return (
        <span
          key={`${wIdx}-${idx}`}
          className="poster-wave-char"
          style={{ '--wave-d': delay } as CSSProperties}
        >
          {ch}
        </span>
      );
    });
    nodes.push(
      <span key={`word-${wIdx}-${startIndex}`} className="poster-wave-word">
        {chars}
      </span>,
    );
    if (wIdx < words.length - 1) {
      nodes.push(' ');
    }
  });
  return { nodes, nextIndex: idx };
}

function buildJudgeRedirect(eventId?: string | null, teamCode?: string | null): string {
  const qs = new URLSearchParams();
  if (eventId) qs.set('e', eventId);
  if (teamCode) qs.set('t', teamCode);
  const query = qs.toString();
  return query ? `/judge?${query}` : '/judge';
}

function OrganizerForm() {
  const router = useRouter();
  const [register, setRegister] = useState(false);
  const [validation, setValidation] = useState('');
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');
  const [redirecting, setRedirecting] = useState(false);

  useLayoutEffect(() => {
    if (!readSession()) return;
    setRedirecting(true);
    router.replace('/organizer/setup');
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (register && Array.from(password).length < 6) {
      setError('Use at least 6 characters for your password.');
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError('Password must be at most 72 UTF-8 bytes.');
      return;
    }
    setBusy(true);
    setColdStart(false);
    setError('');
    try {
      const data = await api<Session>(`/api/auth/organizer/${register ? 'register' : 'login'}`, {
        method: 'POST',
        public: true,
        timeout: 90_000,
        onColdStart: () => setColdStart(true),
        body: {
          email: String(form.get('email')).trim().toLowerCase(),
          password,
          ...(register ? { name: String(form.get('name')).trim() } : {}),
        },
      });
      storeSession(data);
      setRedirecting(true);
      router.replace('/organizer/setup');
    } catch (reason) {
      setError(
        reason instanceof ApiError && reason.status === 401
          ? 'The email or password is incorrect. Check both and try again.'
          : reason instanceof ApiError && reason.status === 409
            ? 'An account with this email already exists. Try signing in.'
            : messageOf(reason),
      );
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  if (redirecting) {
    return createPortal(<HackMateLoader variant="fullscreen" statusText="LOADING ORGANIZER CONSOLE..." />, document.body);
  }

  return (
    <>
      <div
        role="group"
        aria-label="Organizer access"
        data-register={register}
        className="hm-tabs relative mb-5 grid grid-cols-2 gap-1 rounded-full border-2 border-[#111111] bg-[#111111] p-1"
      >
        <span aria-hidden="true" className="hm-tabs-thumb" />
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            disabled={busy}
            onClick={() => {
              setValidation('');
              setRegister(value);
              setError('');
            }}
            aria-pressed={register === value}
            className={`relative z-10 rounded-full py-2.5 text-sm transition-colors ${register === value ? 'font-bold text-[#111111]' : 'font-semibold text-surface/85 hover:text-[#F15A14]'}`}
          >
            {value ? 'Create account' : 'Sign in'}
          </button>
        ))}
      </div>

      <h2 className="text-xl font-semibold tracking-tight text-[#111111]">
        {register ? 'Create an organizer account' : 'Organizer sign-in'}
      </h2>
      <p className="mt-2 text-sm leading-6 text-[#57534E]">
        {register
          ? 'Set up your event, invite staff and import teams.'
          : 'Sign in to manage judging rounds, staff and results.'}
      </p>

      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="mt-6 space-y-4"
      >
        {register && (
          <label className="block">
            <span className="label">Full name</span>
            <input name="name" required maxLength={120} autoComplete="name" />
          </label>
        )}
        <label className="block">
          <span className="label">Organizer email</span>
          <input name="email" type="email" required maxLength={254} autoComplete="username" />
        </label>
        <SecretInput
          key={String(register)}
          label="Organizer password"
          name="password"
          required
          minLength={register ? 6 : undefined}
          autoComplete={register ? 'new-password' : 'current-password'}
          onChange={(e) => {
            const password = e.target.value;
            const length = Array.from(password).length;
            setValidation(
              new TextEncoder().encode(password).length > 72
                ? 'Use at most 72 UTF-8 bytes.'
                : register && length > 0 && length < 6
                  ? 'Add ' + (6 - length) + ' more characters.'
                  : '',
            );
          }}
          aria-describedby={register ? 'password-help' : undefined}
        />
        {validation && (
          <p aria-live="polite" className="text-xs">
            {validation}
          </p>
        )}
        {register && (
          <p id="password-help" className="text-xs leading-5 text-[#57534E]">
            Use at least 6 characters. A longer, unique passphrase is safer. Maximum 72 UTF-8 bytes.
          </p>
        )}
        {coldStart && busy && (
          createPortal(<HackMateLoader variant="fullscreen" statusText="WAKING LIVE SERVER · ALMOST READY..." />, document.body)
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button disabled={busy} className="btn-primary w-full">
          {busy && <LoaderCircle size={17} className="animate-spin" />}
          {busy
            ? register
              ? 'Creating account…'
              : 'Signing in…'
            : register
              ? 'Create organizer account'
              : 'Enter organizer console'}
        </button>
      </form>
    </>
  );
}

function StaffForm({ useUrlParams }: { useUrlParams: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetEventId = useUrlParams ? searchParams.get('e')?.trim() || '' : '';
  const targetTeamCode = useUrlParams ? searchParams.get('t')?.trim() || '' : '';
  const initialEmail = useUrlParams ? (searchParams.get('pass') || searchParams.get('email') || '').trim().toLowerCase() : '';
  const hasReauth = useUrlParams && searchParams.has('reauth');

  const identity = (value: string) => /^[a-f0-9]{24}$/.test(value) ? { passId: value } : { email: value };
  const [step, setStep] = useState<'email' | 'pin'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [events, setEvents] = useState<DiscoveredEvent[]>([]);
  const [selected, setSelected] = useState<DiscoveredEvent | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState(
    hasReauth
      ? 'Your session expired or access changed. Sign in with your current PIN. Pending work stays on this device.'
      : '',
  );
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
          body: identity(normalized),
        });
        setEvents(list);
        if (list.length === 0) {
          setError(
            'No live hackathons found for this email or pass ID. Draft events remain hidden until the organizer goes live.',
          );
          return;
        }
        if (targetEventId) {
          const matching = list.filter((ev) => ev.hackathonId === targetEventId);
          const firstMatch = matching[0];
          if (matching.length === 1 && firstMatch) {
            pickEvent(firstMatch);
          } else if (matching.length === 0) {
            setError(
              'This pass is not assigned to the requested hackathon, or that hackathon is not live yet.',
            );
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
      const emailMatches = !initialEmail || (existing.staff.email || existing.staff.id).toLowerCase() === initialEmail;
      const eventMatches = !targetEventId || existing.staff.hackathonId === targetEventId;
      if (emailMatches && eventMatches) {
        router.replace(
          buildJudgeRedirect(targetEventId || existing.staff.hackathonId, targetTeamCode || null),
        );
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
      const data = await staffApi<{ token: string; staff?: StaffIdentity; judge?: StaffIdentity }>(
        '/api/judge/login',
        {
          method: 'POST',
          public: true,
          timeout: 90_000,
          onColdStart: () => setColdStart(true),
          body: {
            ...identity(email.trim().toLowerCase()),
            hackathonId: selected.hackathonId,
            pin: pin.trim().toUpperCase(),
            role: selected.role,
          },
        },
      );
      const staff = data.staff ?? data.judge;
      if (!data.token || !staff) throw new Error('Invalid staff login response.');
      storeStaffSession({ token: data.token, staff });
      const redirectTeam =
        !targetEventId || selected.hackathonId === targetEventId ? targetTeamCode || null : null;
      router.replace(buildJudgeRedirect(selected.hackathonId, redirectTeam));
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  return (
    <>
      {(targetEventId || targetTeamCode) && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-control border border-outline-strong bg-raised px-3 py-2 text-xs text-[#111111]">
          <QrCode size={14} className="shrink-0 text-[#111111]" />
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
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#111111]">
              STEP 1 OF 2
            </span>
            <span className="text-xs text-[#57534E]">Staff check-in</span>
          </div>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-[#111111]">
            Find your hackathon
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#57534E]">
            Enter your invited email or pass ID to find your live hackathon.
          </p>

          <form
            onSubmit={(e) => {
              void discover(e);
            }}
            className="mt-5 space-y-4"
          >
            <label className="block">
              <span className="label">Invited email or pass ID</span>
              <div className="relative">
                <Mail size={16} className="pointer-events-none absolute left-3.5 top-4 text-muted" />
                <input
                  name="email"
                  type="text"
                  required
                  autoComplete="username"
                  autoFocus
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEvents([]);
                    setError('');
                  }}
                  placeholder="Email address or pass ID"
                  className="pl-10"
                />
              </div>
            </label>

            {coldStart && busy && (
              <span className="sr-only" role="status">
                Still connecting…
              </span>
            )}
            {error && (
              <p role="alert" className="error text-xs">
                {error}
              </p>
            )}

            <button type="submit" disabled={busy} className="btn-primary w-full">
              {busy ? <LoaderCircle size={17} className="animate-spin" /> : <ArrowRight size={17} />}
              {busy ? 'Discovering Events…' : 'Continue'}
            </button>
          </form>

          {events.length > 0 && (
            <div className="mt-6 space-y-3 border-t border-outline pt-5">
              <p className="font-mono text-xs uppercase tracking-wider text-[#57534E]">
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
                        <p className="font-semibold text-[#111111]">{ev.hackathonName}</p>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-[#57534E]">
                          <Calendar size={12} />
                          {new Date(ev.eventDate).toLocaleDateString()} • Invited as {ev.staffName}
                        </p>
                      </div>
                      <span
                        className={`pill shrink-0 font-mono text-[11px] font-semibold uppercase ${
                          isMentor
                            ? 'border-[#111111] bg-elevated text-[#111111]'
                            : 'border-[#111111] bg-signal text-[#111111]'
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
                      <span className="font-medium text-[#111111] group-hover:underline">
                        Enter PIN →
                      </span>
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
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#111111]">
                STEP 2 OF 2
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStep('email');
                  setError('');
                }}
                className="text-xs font-medium text-[#57534E] hover:text-[#111111]"
              >
                ← Change event
              </button>
            </div>

            <div className="mt-3 rounded-control border border-outline bg-raised p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-[#111111]">{selected.hackathonName}</h2>
                <span
                  className={`pill font-mono text-[11px] font-semibold uppercase ${
                    selected.role === 'mentor'
                      ? 'border-[#111111] bg-elevated text-[#111111]'
                      : 'border-[#111111] bg-signal text-[#111111]'
                  }`}
                >
                  {selected.role}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#57534E]">
                {email.trim().toLowerCase()} • Active Round {selected.activeRound}
              </p>
            </div>

            <form
              onSubmit={(e) => {
                void loginWithPin(e);
              }}
              className="mt-5 space-y-4"
            >
              <input type="hidden" name="email" autoComplete="username" value={email} />
              <SecretInput
                label={selected.role === 'mentor' ? 'Mentor access PIN' : 'Judge access PIN'}
                name="pin"
                required
                autoFocus
                minLength={6}
                maxLength={6}
                pattern="[A-Za-z2-9]{6}"
                title="6 letters or digits 2–9"
                autoComplete="current-password"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\s+/g, '').toUpperCase().slice(0, 6))}
                className="font-mono text-xl tracking-[0.35em]"
                aria-describedby="pin-help"
              />
              <p id="pin-help" className="text-xs text-[#57534E]">
                Enter the 6-character PIN from your organizer.
              </p>

              {coldStart && busy && (
                <span className="sr-only" role="status">
                  Still connecting…
                </span>
              )}
              {error && (
                <p role="alert" className="error text-xs">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || pin.trim().length !== 6}
                className="btn-primary w-full"
              >
                {busy && <LoaderCircle size={17} className="animate-spin" />}
                {busy
                  ? 'Entering Workspace…'
                  : `Enter ${selected.role === 'mentor' ? 'Mentor' : 'Judge'} Workspace`}
              </button>
            </form>
          </>
        )
      )}
    </>
  );
}

function formatTeamIdInput(raw: string, previous: string): string {
  const sanitized = raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, 100);
  const isDeleting = sanitized.length < previous.length;
  if (isDeleting) return sanitized;

  // Preserve custom/legacy hyphenated IDs (e.g. REST-0123456789-T1 or CONV-DE5E098A-T01)
  if (sanitized.includes('-')) {
    const partialMatch = /^([A-Z0-9]{4})-([0-9A-F]{8})([A-Z0-9]+)$/.exec(sanitized);
    if (partialMatch) {
      return `${partialMatch[1]}-${partialMatch[2]}-${partialMatch[3]}`.slice(0, 100);
    }
    return sanitized;
  }

  // Raw alphanumeric: keep short custom/legacy IDs (e.g. TEAM42) unhyphenated;
  // auto-format HackMate's XXXX-XXXXXXXX-TXX pattern once past the 12-char prefix+event segment.
  if (sanitized.length > 12) {
    const hackMateMatch = /^([A-Z0-9]{4})([0-9A-F]{8})(T[0-9]*)$/.exec(sanitized);
    if (hackMateMatch) {
      return `${hackMateMatch[1]}-${hackMateMatch[2]}-${hackMateMatch[3]}`.slice(0, 100);
    }
  }
  return sanitized;
}

function TeamForm({ readInitialCode }: { readInitialCode: boolean }) {
  const router = useRouter();
  const [teamCode, setTeamCode] = useState('');
  useEffect(() => {
    if (!readInitialCode) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('t') ?? params.get('teamCode');
    if (code && /^[a-z0-9_-]{1,80}$/i.test(code)) setTeamCode(code.toUpperCase());
  }, [readInitialCode]);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setColdStart(false);
    setError('');
    try {
      const { token, team } = await api<{
        token: string;
        team: { id: string; name: string; teamCode: string };
      }>('/api/auth/team/login', {
        method: 'POST',
        public: true,
        timeout: 90_000,
        onColdStart: () => setColdStart(true),
        body: { teamCode: teamCode.trim().toUpperCase(), pin: pin.trim().toUpperCase() },
      });
      if (
        typeof token !== 'string' ||
        !team ||
        typeof team.id !== 'string' ||
        typeof team.name !== 'string' ||
        typeof team.teamCode !== 'string'
      ) {
        throw new Error('The server returned an invalid session.');
      }
      localStorage.setItem(
        `hackmate.team:${API_BASE}`,
        JSON.stringify({ token, team: { id: team.id, name: team.name, teamCode: team.teamCode } }),
      );
      setPin('');
      router.replace('/team/scorecard');
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 401
          ? 'Check your Team ID and PIN against the credentials from your organizer.'
          : messageOf(cause),
      );
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  return (
    <>
      <span className="mb-5 grid size-11 place-items-center rounded-full border border-outline-strong bg-card text-black shadow-nav">
        <LockKeyhole size={20} />
      </span>
      <h2 className="page-title text-[#111111]">Private Scorecard</h2>
      <p className="mt-2 text-sm leading-6 text-[#57534E]">
        Sign in with the Team ID and 6-character PIN provided by your organizer.
      </p>

      <form className="mt-7 space-y-5" onSubmit={submit}>
        <label className="block">
          <span className="label">Team ID</span>
          <input
            required
            name="teamCode"
            autoComplete="username"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={100}
            value={teamCode}
            onChange={(e) => setTeamCode((prev) => formatTeamIdInput(e.target.value, prev))}
            placeholder="CONV-DE5E098A-T01"
            className="w-full rounded-lg border-2 border-[#111111] bg-card font-mono text-base font-bold uppercase tracking-[0.1em] text-[#111111] placeholder:font-medium placeholder:tracking-[0.06em] placeholder:text-[#57534E]/60 focus:shadow-[3px_3px_0px_#F15A14] focus:outline-none"
          />
        </label>
        <SecretInput
          label="Team access PIN"
          name="pin"
          required
          autoComplete="current-password"
          minLength={6}
          maxLength={6}
          pattern="[A-Za-z2-9]{6}"
          title="6 letters or digits 2–9"
          value={pin}
          onChange={(e) => setPin(e.target.value.toUpperCase())}
          className="font-mono tracking-widest"
        />
        {coldStart && busy && (
          <span className="sr-only" role="status">
            Still connecting…
          </span>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button disabled={busy} className="btn-primary w-full">
          {busy && <LoaderCircle size={17} className="animate-spin" />}
          {busy ? 'Signing in…' : 'Unlock scorecard'}
        </button>
      </form>
      <p className="mt-6 flex items-center justify-center gap-2 text-xs text-[#57534E]">
        <ShieldCheck size={14} className="text-[#111111]" />
        Private to your team
      </p>
    </>
  );
}

const headlineLine1 = renderWaveText('HackMate.', 0);
const headlineLine2 = renderWaveText('Judging', headlineLine1.nextIndex);
const headlineLine3 = renderWaveText('built to', headlineLine2.nextIndex);
const headlineLine4 = renderWaveText('flow.', headlineLine3.nextIndex);

export default function UnifiedLoginView({ initialRole }: { initialRole: LoginRole }) {
  const [activeRole, setActiveRole] = useState<LoginRole>(initialRole);
  const [hasSwitched, setHasSwitched] = useState(false);
  const [flipKey, setFlipKey] = useState(0);
  const [qr, setQr] = useState('');

  const tiltRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingTiltRef = useRef<{ rx: number; ry: number } | null>(null);

  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Partial<Record<LoginRole, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0, ready: false });

  const activeMeta = ROLE_META[activeRole];

  useEffect(() => {
    let current = true;
    import('qrcode')
      .then((q) => q.toDataURL(location.origin + activeMeta.path, { margin: 1, width: 180 }))
      .then((src) => {
        if (current) setQr(src);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [activeMeta.path]);

  useEffect(() => {
    function handlePopState(): void {
      const match = ROLE_OPTIONS.find((opt) => opt.path === window.location.pathname);
      if (match) {
        setActiveRole((curr) => {
          if (curr !== match.role) {
            setHasSwitched(true);
            setFlipKey((k) => k + 1);
          }
          return match.role;
        });
      }
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const measureIndicator = useCallback(() => {
    const nav = navRef.current;
    const activeEl = tabRefs.current[activeRole];
    if (!nav || !activeEl) return;
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true,
    });
  }, [activeRole]);

  useLayoutEffect(() => {
    measureIndicator();
  }, [measureIndicator]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureIndicator());
    observer.observe(nav);
    return () => observer.disconnect();
  }, [measureIndicator]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  function handlePosterPointerMove(event: PointerEvent<HTMLElement>): void {
    if (event.pointerType !== 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const tiltEl = tiltRef.current;
    if (!tiltEl) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    pendingTiltRef.current = { rx: -ny * 6, ry: nx * 6 };
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const target = tiltRef.current;
      const next = pendingTiltRef.current;
      if (!target || !next) return;
      target.style.transition = 'transform 90ms linear';
      target.style.transform = `perspective(900px) rotateX(${next.rx.toFixed(2)}deg) rotateY(${next.ry.toFixed(2)}deg)`;
    });
  }

  function handlePosterPointerLeave(): void {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const tiltEl = tiltRef.current;
    if (!tiltEl) return;
    tiltEl.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
    tiltEl.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg)';
  }

  function selectRole(nextRole: LoginRole): void {
    if (nextRole === activeRole) return;
    setActiveRole(nextRole);
    setHasSwitched(true);
    setFlipKey((k) => k + 1);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', ROLE_META[nextRole].path);
    }
  }

  return (
    <main className="hm-auth">
      <aside
        className="rays poster"
        onPointerMove={handlePosterPointerMove}
        onPointerLeave={handlePosterPointerLeave}
      >
        <div aria-hidden="true" className="poster-rays" />
        <Link href="/" className="neo-btn poster-pill-enter">
          HACKMATE // LIVE PORTAL
        </Link>
        <div aria-hidden="true" className="poster-art">
          <strong>
            {headlineLine1.nodes}
            <br />
            <span className="poster-outline">
              {headlineLine2.nodes}{' '}
              <br />
              {headlineLine3.nodes}{' '}
              <br />
              {headlineLine4.nodes}
            </span>
          </strong>
          <b className="burst burst-wobble">
            Offline
            <br />
            ready
          </b>
          <svg viewBox="0 0 600 600" fill="none" stroke="#111" strokeWidth="5" strokeLinecap="round">
            <path d="M480 332Q505 154 620 270" strokeWidth="22" />
            <path d="M481 330Q499 216 544 248T615 331" strokeWidth="10" />
            <path
              className="poster-float poster-float-squiggle"
              d="M178 424c18 0 9 45 33 30s25-32 37 1 24 6 35 0 11 29 27 29"
            />
            <path
              className="poster-float poster-float-star-1"
              d="M90 499l20-10m-20 0 20 10m-10-16v22"
            />
            <path
              className="poster-float poster-float-star-2"
              d="M430 41v18m-10-9h20"
            />
            <path
              className="poster-float poster-float-star-3"
              d="M555 555l18-12m-18 0 18 12m-9-18v24"
            />
          </svg>
          <div className="pass-anchor">
            <div ref={tiltRef} className="pass-tilt">
              <div key={flipKey} className={`pass neo-card${flipKey > 0 ? ' pass-flip' : ''}`}>
                <small>{activeMeta.label}</small>
                Live venue pass
                {qr && <img src={qr} alt="" />}
                <span>HackMate // Access</span>
              </div>
            </div>
          </div>
          <span className="sync-tag neo-btn poster-sync-enter">Live venue sync</span>
        </div>
      </aside>
      <div className="flex min-w-0 w-full max-w-full flex-col overflow-x-clip">
        {/* Compact 1-line Mobile Pass Header Strip (replaces tall poster on <lg) */}
        <div className="flex items-center justify-between gap-2 border-b-2 border-[#111111] bg-[#F15A14] px-3 py-2 text-[#111111] lg:hidden">
          <Link
            href="/"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border-2 border-[#111111] bg-raised px-2.5 font-sans text-[11px] font-extrabold uppercase tracking-tight text-[#111111]"
          >
            <span aria-hidden="true">←</span>
            HackMate
          </Link>
          <span className="truncate font-sans text-[11px] font-extrabold uppercase tracking-[0.04em] text-[#111111]">
            Live Venue Pass · {activeMeta.label}
          </span>
          <span className="shrink-0 rounded border border-[#111111] bg-[#111111] px-2 py-0.5 font-sans text-[10px] font-bold uppercase text-surface">
            Offline OK
          </span>
        </div>
        <div className="hm-ticker flex h-11 w-full max-w-full items-center overflow-hidden border-b-2 border-[#111111] bg-[#111111]">
          <Link
            href="/"
            aria-label="Back to HackMate home"
            className="live-btn flex h-full shrink-0 items-center gap-1.5 border-r-2 border-[#111111] bg-[#F15A14] px-3.5 font-mono text-xs font-extrabold tracking-[0.06em] text-[#111111] transition-colors hover:bg-surface"
          >
            <span aria-hidden="true">←</span>
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-[#111111] animate-pulse motion-reduce:animate-none"
            />
            <span>LIVE</span>
          </Link>
          <div className="ticker-viewport min-w-0 flex-1 overflow-hidden">
            <div className="ticker-track">
              {[0, 1].map((copy) => (
                <div
                  key={copy}
                  aria-hidden={copy === 1 ? 'true' : undefined}
                  className="flex shrink-0 items-center whitespace-nowrap font-mono text-xs font-extrabold tracking-[0.09em] text-surface"
                >
                  {TICKER_HEADLINES.map((headline, idx) => (
                    <span key={`${copy}-${headline.id}`} className="inline-flex items-center">
                      <span className="inline-flex items-center px-4 transition-colors hover:text-[#F15A14]">
                        {headline.segments.map((seg, sIdx) =>
                          seg.highlight ? (
                            <span
                              key={sIdx}
                              className="mx-1 rounded-sm bg-[#F15A14] px-1.5 py-0.5 font-black text-[#111111]"
                            >
                              {seg.text}
                            </span>
                          ) : (
                            <span key={sIdx}>{seg.text}</span>
                          ),
                        )}
                      </span>
                      <span aria-hidden="true" className="inline-flex items-center text-[#F15A14]">
                        {idx % 2 === 0 ? (
                          <Zap size={13} fill="currentColor" strokeWidth={2.2} />
                        ) : (
                          '//'
                        )}
                      </span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center p-4 sm:p-8">
          <section className="neo-card login-card-enter w-full max-w-lg p-4 sm:p-7">
            <h1 className="text-center text-2xl sm:text-3xl uppercase text-[#111111]">Unified login</h1>
            <nav
              ref={navRef}
              className="role-tabs"
              data-indicator-ready={indicator.ready}
              aria-label="Choose your role"
            >
              <span
                aria-hidden="true"
                className="role-tab-indicator"
                style={
                  indicator.ready
                    ? { transform: `translateX(${indicator.left}px)`, width: `${indicator.width}px` }
                    : undefined
                }
              />
              {ROLE_OPTIONS.map(({ role, label }) => (
                <button
                  ref={(el) => {
                    tabRefs.current[role] = el;
                  }}
                  type="button"
                  className="neo-btn"
                  key={role}
                  aria-pressed={role === activeRole}
                  data-active={role === activeRole ? 'true' : undefined}
                  onClick={() => selectRole(role)}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div
              key={activeRole}
              className={hasSwitched ? 'role-panel-enter' : undefined}
            >
              {activeRole === 'organizer' && <OrganizerForm />}
              {activeRole === 'staff' && (
                <Suspense
                  fallback={
                    <div className="grid place-items-center py-12">
                      <LoaderCircle className="animate-spin text-[#111111]" size={24} />
                    </div>
                  }
                >
                  <StaffForm useUrlParams={!hasSwitched && initialRole === 'staff'} />
                </Suspense>
              )}
              {activeRole === 'team' && (
                <TeamForm readInitialCode={!hasSwitched && initialRole === 'team'} />
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
